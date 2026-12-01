import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { dirname, join, posix } from 'node:path';
import * as vscode from 'vscode';
import { imageByteLimit } from './images';
import { snapshotNotebook, snapshotNotebookFile } from './notebook';
import { BrowserNotInstalled, exportPdf } from './pdf';
import type { PaperSize } from './layout';

function siblingOf(uri: vscode.Uri, name: string): vscode.Uri {
    return uri.with({ path: posix.join(posix.dirname(uri.path), name), query: '', fragment: '' });
}

function resolveImage(reference: string, document: vscode.Uri): vscode.Uri {
    const path = decodeURIComponent(reference.split(/[?#]/)[0]);
    if (/^file:\/\//i.test(reference)) {
        const uri = vscode.Uri.parse(reference, true);
        if (document.scheme === 'file') return uri.with({ query: '', fragment: '' });
        if (document.scheme === 'vscode-remote' && !uri.authority) {
            return document.with({ path: uri.path, query: '', fragment: '' });
        }
        throw new Error('Cannot resolve a file URL from this document');
    }
    if (/^[A-Za-z]:[\\/]/.test(path)) {
        return document.with({ path: '/' + path.replace(/\\/g, '/'), query: '', fragment: '' });
    }
    if (/^[\w+.-]+:/.test(path)) throw new Error('Unsupported image URL scheme');
    if (path.startsWith('/')) return document.with({ path, query: '', fragment: '' });
    return siblingOf(document, path.replace(/\\/g, '/'));
}

function imageBase(uri: vscode.Uri, isUntitled: boolean): vscode.Uri | undefined {
    if (!isUntitled) return uri;
    if (uri.path.startsWith('/')) {
        const workspace = vscode.workspace.getWorkspaceFolder(uri) ?? vscode.workspace.workspaceFolders?.[0];
        return workspace ? workspace.uri.with({ path: uri.path }) : vscode.Uri.file(uri.path);
    }
    const root = vscode.workspace.workspaceFolders?.[0]?.uri;
    return root && vscode.Uri.joinPath(root, posix.basename(uri.path));
}

function isNotebookFile(uri: vscode.Uri): boolean {
    return /\.ipynb$/i.test(uri.path);
}

async function openNotebookSource(uri?: vscode.Uri): Promise<vscode.NotebookDocument | vscode.TextDocument | undefined> {
    const active = vscode.window.activeNotebookEditor?.notebook;
    if (!uri && active?.notebookType === 'jupyter-notebook') return active;

    const text = vscode.window.activeTextEditor?.document;
    if (!uri && text && isNotebookFile(text.uri)) return text;

    uri ??= (await vscode.window.showOpenDialog({
        title: 'Choose a notebook to export to PDF',
        filters: { 'Jupyter Notebook': ['ipynb'] }
    }))?.[0];
    if (!uri || !isNotebookFile(uri)) return undefined;

    const notebook = vscode.workspace.notebookDocuments.find(document =>
        document.notebookType === 'jupyter-notebook' && document.uri.toString() === uri.toString()
    );
    return notebook ?? vscode.workspace.openTextDocument(uri);
}

async function destinationExists(uri: vscode.Uri): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch (error) {
        if (error instanceof vscode.FileSystemError && error.code === 'FileNotFound') return false;
        throw error;
    }
}

function logInstaller(output: vscode.OutputChannel, signal: AbortSignal): Promise<void> {
    const cli = join(dirname(require.resolve('playwright-core/package.json')), 'cli.js');
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [cli, 'install', 'chromium', '--only-shell'], {
            env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
            windowsHide: true,
            signal
        });
        child.stdout.on('data', data => output.append(data.toString()));
        child.stderr.on('data', data => output.append(data.toString()));
        child.once('error', reject);
        child.once('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`The browser installer exited with status ${code}.`));
        });
    });
}

export function activate(context: vscode.ExtensionContext) {
    const output = vscode.window.createOutputChannel('Markdown to PDF');
    let installing: Promise<boolean> | undefined;
    let exporting = false;

    function installBrowser(): Promise<boolean> {
        installing ??= Promise.resolve(vscode.window.withProgress({
            title: 'Setting up the PDF browser',
            location: vscode.ProgressLocation.Notification,
            cancellable: true
        }, async (progress, token) => {
            const cancellation = new AbortController();
            const subscription = token.onCancellationRequested(() => cancellation.abort());
            const timeout = AbortSignal.timeout(240_000);
            const signal = AbortSignal.any([cancellation.signal, timeout]);
            try {
                progress.report({ message: 'Downloading or checking Chromium' });
                output.appendLine('Checking the Chromium installation.');
                await logInstaller(output, signal);
                void vscode.window.showInformationMessage('PDF browser is ready.');
                return true;
            } catch (error) {
                if (token.isCancellationRequested) return false;
                output.appendLine(String(error));
                const message = timeout.aborted ? 'PDF browser setup timed out.' : 'PDF browser setup failed.';
                void vscode.window.showErrorMessage(message, 'Show Log').then(answer => {
                    if (answer === 'Show Log') output.show(true);
                });
                return false;
            } finally {
                subscription.dispose();
            }
        })).finally(() => { installing = undefined; });
        return installing;
    }

    async function runExport(documentType: 'Markdown' | 'Notebook', uri?: vscode.Uri) {
        if (exporting) {
            void vscode.window.showInformationMessage('A PDF export is already in progress.');
            return;
        }
        exporting = true;
        try {
            const notebook = documentType === 'Notebook';
            const document = notebook ? await openNotebookSource(uri)
                : uri ? await vscode.workspace.openTextDocument(uri) : vscode.window.activeTextEditor?.document;
            if (!document && notebook) return;
            if (!document || (!notebook && 'languageId' in document && document.languageId !== 'markdown')) {
                void vscode.window.showWarningMessage('Open a Markdown document to export it.');
                return;
            }

            const source = 'notebookType' in document ? snapshotNotebook(document)
                : notebook ? snapshotNotebookFile(document.getText()) : document.getText();
            const base = imageBase(document.uri, document.isUntitled);
            const sourceName = posix.basename(document.uri.path) || 'Untitled';
            const title = sourceName.replace(/\.[^.]+$/, '') || sourceName;
            const target = await vscode.window.showSaveDialog({
                title: `Export ${documentType} to PDF`,
                defaultUri: base && siblingOf(base, `${title}.pdf`),
                filters: { PDF: ['pdf'] }
            });
            if (!target) return;
            const destination = /\.pdf$/i.test(target.path) ? target : target.with({ path: target.path + '.pdf' });
            if (destination.toString() === document.uri.toString()) {
                void vscode.window.showErrorMessage('Choose a PDF filename that differs from the source document.');
                return;
            }
            const configuration = vscode.workspace.getConfiguration('topdf', document.uri);
            const exportWithProgress = () => vscode.window.withProgress({
                title: `Exporting ${documentType} to PDF`,
                location: vscode.ProgressLocation.Notification,
                cancellable: true
            }, async (progress, token) => {
                const cancellation = new AbortController();
                const subscription = token.onCancellationRequested(() => cancellation.abort());
                try {
                    return await exportPdf({
                        source,
                        title,
                        paper: configuration.get<PaperSize>('paperSize', 'A4'),
                        remoteImages: configuration.get('loadRemoteImages', true),
                        signal: cancellation.signal,
                        report(stage) {
                            progress.report({ message: stage });
                            output.appendLine(stage);
                        },
                        async readLocalImage(reference) {
                            if (!base) throw new Error('Save the source document to resolve local images');
                            const image = resolveImage(reference, base);
                            const stat = await vscode.workspace.fs.stat(image);
                            if (stat.size > imageByteLimit) throw new Error('Image exceeds the 25 MB limit');
                            return vscode.workspace.fs.readFile(image);
                        }
                    });
                } finally {
                    subscription.dispose();
                }
            });
            let result;
            try {
                result = await exportWithProgress();
            } catch (error) {
                if (!(error instanceof BrowserNotInstalled)) throw error;
                if (notebook) {
                    void vscode.window.showInformationMessage(
                        'Run ToPdf: Set Up PDF Browser once to download Chromium, then export notebooks offline.'
                    );
                    return;
                }
                const setup = await vscode.window.showInformationMessage(error.message, { modal: true }, 'Set Up PDF Browser');
                if (setup !== 'Set Up PDF Browser' || !await installBrowser()) return;
                result = await exportWithProgress();
            }
            const replaceExisting = await destinationExists(destination);
            if (replaceExisting) {
                const replace = await vscode.window.showWarningMessage(
                    `Replace ${posix.basename(destination.path)}?`, { modal: true }, 'Replace'
                );
                if (replace !== 'Replace') return;
            }
            const temporary = siblingOf(destination, `.topdf-${randomUUID()}.tmp`);
            try {
                await vscode.workspace.fs.writeFile(temporary, result.pdf);
                await vscode.workspace.fs.rename(temporary, destination, { overwrite: replaceExisting });
            } catch (error) {
                await vscode.workspace.fs.delete(temporary).then(undefined, () => undefined);
                throw error;
            }
            const warnings = result.warnings;
            output.appendLine(`Saved PDF to ${destination.toString(true)}.`);
            if (warnings.length) {
                output.appendLine(`Warnings for ${destination.toString(true)}\n${warnings.map(warning => '- ' + warning).join('\n')}`);
                void vscode.window.showWarningMessage(
                    `PDF exported with ${warnings.length} ${warnings.length === 1 ? 'warning' : 'warnings'}.`, 'Show Details', 'Open PDF'
                ).then(handleResultAction);
            } else {
                void vscode.window.showInformationMessage('PDF exported.', 'Open PDF').then(handleResultAction);
            }

            async function handleResultAction(action: string | undefined) {
                if (action === 'Show Details') output.show(true);
                if (action === 'Open PDF') {
                    try {
                        await vscode.env.openExternal(destination);
                    } catch (error) {
                        output.appendLine(String(error));
                        void vscode.window.showErrorMessage('The saved PDF could not be opened.');
                    }
                }
            }
        } catch (error) {
            if (error instanceof DOMException && error.name === 'AbortError') return;
            output.appendLine(error instanceof Error ? error.stack ?? error.message : String(error));
            void vscode.window.showErrorMessage('The document could not be exported to PDF.', 'Show Log').then(answer => {
                if (answer === 'Show Log') output.show(true);
            });
        } finally {
            exporting = false;
        }
    }

    context.subscriptions.push(output,
        vscode.commands.registerCommand('topdf.export', (uri?: vscode.Uri) => runExport('Markdown', uri)),
        vscode.commands.registerCommand('topdf.exportNotebook', (uri?: vscode.Uri) => runExport(
            'Notebook', uri instanceof vscode.Uri ? uri : undefined
        )),
        vscode.commands.registerCommand('topdf.installBrowser', installBrowser));
}
