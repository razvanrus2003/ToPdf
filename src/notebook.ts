import { stripVTControlCharacters } from 'node:util';
import type { NotebookDocument } from 'vscode';
import type { NotebookSnapshot, PrintBlock } from './markdown';

const imageTypes = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/gif', 'image/webp'];
const stderr = 'application/vnd.code.notebook.stderr';
const stdout = 'application/vnd.code.notebook.stdout';
const errorType = 'application/vnd.code.notebook.error';
const widgetType = 'application/vnd.jupyter.widget-view+json';
const printableTypes = [
    errorType, ...imageTypes, 'text/html', 'text/markdown', 'text/latex',
    'text/plain', 'application/json', 'text/x-json'
];

interface OutputItem {
    mime: string;
    data: Uint8Array;
}

interface PrintCell {
    markdown: boolean;
    source: string;
    attachments?: unknown;
    outputs: readonly (readonly OutputItem[])[];
}

function traceback(source: string): string {
    try {
        const error = JSON.parse(source);
        if (typeof error?.stack === 'string' && error.stack) return error.stack;
        if (typeof error?.message === 'string') {
            return typeof error.name === 'string' && error.name ? `${error.name}: ${error.message}` : error.message;
        }
    } catch {
        // Some kernels return a plain-text traceback.
    }
    return source;
}

function attachmentsFrom(metadata: unknown): Map<string, string> {
    const attachments = new Map<string, string>();
    if (!metadata || typeof metadata !== 'object') return attachments;
    for (const [name, bundle] of Object.entries(metadata)) {
        if (!bundle || typeof bundle !== 'object') continue;
        for (const mime of imageTypes) {
            const value: unknown = Object.hasOwn(bundle, mime) ? bundle[mime] : undefined;
            if (typeof value !== 'string' && !(Array.isArray(value) && value.every(line => typeof line === 'string'))) continue;
            const payload = typeof value === 'string' ? value : value.join(mime === 'image/svg+xml' ? '\n' : '');
            const base64 = mime === 'image/svg+xml' && payload.trimStart().startsWith('<')
                ? Buffer.from(payload).toString('base64') : payload;
            attachments.set(name, `data:${mime};base64,${base64}`);
            break;
        }
    }
    return attachments;
}

export function snapshotNotebook(notebook: NotebookDocument): NotebookSnapshot {
    return snapshotCells(notebook.getCells().map(cell => {
        const source = cell.document.getText();
        // VS Code's NotebookCellKind.Markup has value 1.
        if (cell.kind === 1) {
            return { markdown: true, source, attachments: cell.metadata.attachments, outputs: [] };
        }
        return { markdown: false, source, outputs: cell.outputs.map(output => output.items) };
    }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function notebookText(value: unknown): string {
    if (typeof value === 'string') return value;
    if (Array.isArray(value) && value.every(line => typeof line === 'string')) return value.join('');
    return '';
}

function savedOutputItems(output: unknown): OutputItem[] {
    if (!isRecord(output)) return [];
    if (output.output_type === 'stream') {
        return [{ mime: output.name === 'stderr' ? stderr : stdout, data: Buffer.from(notebookText(output.text)) }];
    }
    if (output.output_type === 'error') {
        const stack = Array.isArray(output.traceback) ? output.traceback.join('\n') : notebookText(output.traceback);
        const error = { stack, name: output.ename, message: output.evalue };
        return [{ mime: errorType, data: Buffer.from(JSON.stringify(error)) }];
    }
    if (!isRecord(output.data)) return [];
    return Object.entries(output.data).map(([mime, value]) => {
        const json = mime === 'application/json' || mime.endsWith('+json') || mime === 'text/x-json';
        const content = json ? JSON.stringify(value) : notebookText(value);
        const encoding = imageTypes.includes(mime) && mime !== 'image/svg+xml' ? 'base64' : 'utf8';
        return { mime, data: Buffer.from(content, encoding) };
    });
}

export function snapshotNotebookFile(source: string): NotebookSnapshot {
    const notebook: unknown = JSON.parse(source);
    if (!isRecord(notebook) || notebook.nbformat !== 4 || !Array.isArray(notebook.cells)) {
        throw new Error('Expected a Jupyter notebook in nbformat 4.');
    }
    return snapshotCells(notebook.cells.map((cell: unknown, index: number) => {
        if (!isRecord(cell) || !['code', 'markdown', 'raw'].includes(String(cell.cell_type))) {
            throw new Error(`Invalid notebook cell ${index + 1}.`);
        }
        return {
            markdown: cell.cell_type === 'markdown',
            source: notebookText(cell.source),
            attachments: cell.attachments,
            outputs: Array.isArray(cell.outputs) ? cell.outputs.map(savedOutputItems) : []
        };
    }));
}

function snapshotCells(notebookCells: PrintCell[]): NotebookSnapshot {
    const warnings: string[] = [];
    const decoder = new TextDecoder();
    const cells = notebookCells.map(({ markdown, source, attachments, outputs }, index) => {
        if (markdown) {
            return [{ kind: 'markdown', source, attachments: attachmentsFrom(attachments) }] satisfies PrintBlock[];
        }

        const blocks: PrintBlock[] = [{ kind: 'code', source }];
        for (const items of outputs) {
            if (!items.length) continue;
            const streams = items.filter(item => item.mime === stdout || item.mime === stderr);
            if (streams.length) {
                blocks.push({ kind: 'text', source: stripVTControlCharacters(streams.map(item => decoder.decode(item.data)).join('')) });
                continue;
            }

            // Each rich output may supply several representations of the same result.
            const item = printableTypes.map(mime => items.find(candidate => candidate.mime === mime)).find(Boolean);
            if (!item) {
                const message = `Cell ${index + 1} has no printable representation for ${items.map(item => item.mime).join(', ')}.`;
                warnings.push(message);
                const widget = items.find(item => item.mime === widgetType);
                const source = widget
                    ? `Could not render content for '${widget.mime}'\n${decoder.decode(widget.data)}`
                    : `[${message}]`;
                blocks.push({ kind: 'text', source });
            } else if (imageTypes.includes(item.mime)) {
                const image = Buffer.from(item.data).toString('base64');
                blocks.push({ kind: 'html', source: `<p><img alt="Cell ${index + 1} output" src="data:${item.mime};base64,${image}"></p>` });
            } else {
                const text = decoder.decode(item.data);
                if (item.mime === 'text/html') blocks.push({ kind: 'html', source: text });
                else if (item.mime === 'text/markdown' || item.mime === 'text/latex') blocks.push({ kind: 'markdown', source: text });
                else blocks.push({ kind: 'text', source: stripVTControlCharacters(item.mime === errorType ? traceback(text) : text) });
            }
        }
        return blocks;
    });
    return { cells, warnings };
}
