import katex from 'katex';
import MarkdownIt from 'markdown-it';
import sanitizeHtml from 'sanitize-html';

const footnotes: MarkdownIt.PluginSimple = require('markdown-it-footnote');
export const documentOrigin = 'https://topdf.invalid';

interface DisplayBlock {
    kind: 'math' | 'mermaid';
    source: string;
}

interface RenderContext {
    blocks: DisplayBlock[];
    warnings: string[];
}

function findClosing(source: string, marker: string, start: number): number {
    for (let index = source.indexOf(marker, start); index >= 0; index = source.indexOf(marker, index + marker.length)) {
        let backslashes = 0;
        while (source[index - backslashes - 1] === '\\') backslashes++;
        if (backslashes % 2 === 0) return index;
    }
    return -1;
}

const markdown = new MarkdownIt({ html: true, linkify: true }).use(footnotes);
const validateLink = markdown.validateLink.bind(markdown);
markdown.validateLink = url => /^(?:file:\/\/|data:image\/|attachment:)/i.test(url) || validateLink(url);

markdown.inline.ruler.before('escape', 'math_inline', (state, silent) => {
    const start = state.pos;
    const source = state.src;
    const dollar = source[start] === '$';
    if (!dollar && !source.startsWith('\\(', start)) return false;
    const contentStart = start + (dollar ? 1 : 2);
    if (dollar && (!source[contentStart] || /[\s$]/.test(source[contentStart]))) return false;
    const marker = dollar ? '$' : '\\)';
    const end = findClosing(source, marker, contentStart);
    if (end <= contentStart || end + marker.length > state.posMax) return false;
    if (dollar && (/\s/.test(source[end - 1]) || /[\d$]/.test(source[end + 1] ?? ''))) return false;
    if (!silent) state.push('math_inline', '', 0).content = source.slice(contentStart, end);
    state.pos = end + marker.length;
    return true;
});

markdown.block.ruler.after('fence', 'math_display', (state, first, last, silent) => {
    const firstLine = state.src.slice(state.bMarks[first] + state.tShift[first], state.eMarks[first]);
    const opener = firstLine.startsWith('$$') ? '$$' : '\\[';
    if (!firstLine.startsWith(opener) || state.sCount[first] - state.blkIndent >= 4) return false;
    const closer = opener === '$$' ? '$$' : '\\]';
    const lines: string[] = [];
    for (let line = first; line < last; line++) {
        if (state.sCount[line] < state.blkIndent && !state.isEmpty(line)) break;
        const text = line === first ? firstLine.slice(opener.length) :
            state.src.slice(state.bMarks[line] + state.tShift[line], state.eMarks[line]);
        const end = findClosing(text, closer, 0);
        if (end !== -1 && !text.slice(end + closer.length).trim()) {
            lines.push(text.slice(0, end));
            if (!silent) {
                const token = state.push('math_display', '', 0);
                token.content = lines.join('\n').trim();
                token.map = [first, line + 1];
                state.line = line + 1;
            }
            return true;
        }
        lines.push(text);
    }
    return false;
}, { alt: ['paragraph', 'reference', 'blockquote', 'list'] });

function mathHtml(source: string, displayMode: boolean, warnings: string[]): string {
    try {
        return katex.renderToString(source, { displayMode, trust: false });
    } catch (error) {
        if (!(error instanceof katex.ParseError)) throw error;
        warnings.push(`A math expression could not be rendered: ${source.slice(0, 60)}`);
        return `<code>${markdown.utils.escapeHtml(source)}</code>`;
    }
}

function placeholder(context: RenderContext, block: DisplayBlock, tag: 'span' | 'div'): string {
    const index = context.blocks.push(block) - 1;
    return `<${tag} data-topdf-block="${index}"></${tag}>`;
}

markdown.renderer.rules.math_inline = (tokens, index, _options, context: RenderContext) =>
    placeholder(context, { kind: 'math', source: tokens[index].content }, 'span');
markdown.renderer.rules.math_display = (tokens, index, _options, context: RenderContext) =>
    placeholder(context, { kind: 'math', source: tokens[index].content }, 'div') + '\n';

const renderFence = markdown.renderer.rules.fence!;
markdown.renderer.rules.fence = (tokens, index, options, context: RenderContext, renderer) => {
    const token = tokens[index];
    if (token.info.trim().split(/\s+/)[0] === 'mermaid') {
        return placeholder(context, { kind: 'mermaid', source: token.content }, 'div') + '\n';
    }
    return renderFence(tokens, index, options, context, renderer);
};

markdown.core.ruler.after('inline', 'task_list', state => {
    for (let index = 2; index < state.tokens.length; index++) {
        const inline = state.tokens[index];
        if (inline.type !== 'inline' || state.tokens[index - 2].type !== 'list_item_open') continue;
        const first = inline.children?.[0];
        if (first?.type !== 'text') continue;
        const marker = /^\[([ xX])\]\s+/.exec(first.content);
        if (marker) first.content = (marker[1] === ' ' ? '☐ ' : '☑ ') + first.content.slice(marker[0].length);
    }
});

markdown.core.ruler.after('task_list', 'heading_anchors', state => {
    const used = new Set<string>();
    for (let index = 0; index < state.tokens.length - 1; index++) {
        const heading = state.tokens[index];
        if (heading.type !== 'heading_open') continue;
        const inline = state.tokens[index + 1];
        const text = inline.children?.map(token => token.content).join('') || inline.content;
        const slug = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s+/g, '-') || 'heading';
        let id = slug;
        for (let suffix = 1; used.has(id); suffix++) id = `${slug}-${suffix}`;
        used.add(id);
        heading.attrSet('id', id);
    }
});

export interface RenderedMarkdown {
    html: string;
    images: string[];
    diagrams: string[];
    warnings: string[];
}

export type PrintBlock =
    | { kind: 'markdown'; source: string; attachments?: ReadonlyMap<string, string> }
    | { kind: 'html' | 'code' | 'text'; source: string };

export interface NotebookSnapshot {
    cells: PrintBlock[][];
    warnings: string[];
}

export function renderMarkdown(source: string | NotebookSnapshot): RenderedMarkdown {
    const warnings = typeof source === 'string' ? [] : [...source.warnings];
    const images: string[] = [];
    const diagrams: string[] = [];
    const imageIndices = new Map<string, number>();
    function renderBlock(block: PrintBlock): string {
        if (block.kind === 'code' || block.kind === 'text') {
            const escaped = markdown.utils.escapeHtml(block.source);
            return block.kind === 'code' ? `<pre><code>${escaped}</code></pre>` : `<pre>${escaped}</pre>`;
        }
        const context: RenderContext = { blocks: [], warnings };
        const input = block.kind === 'markdown' ? markdown.render(block.source, context) : block.source;
        const cleaned = sanitizeHtml(input, {
            allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'del', 's', 'sup', 'sub', 'details', 'summary', 'mark', 'kbd', 'abbr'],
            allowedAttributes: {
                a: ['href', 'id', 'class', 'title'],
                img: ['src', 'alt', 'title', 'width', 'height'],
                '*': ['id', 'dir', 'lang'],
                code: ['class'],
                div: ['data-topdf-block'],
                span: ['data-topdf-block'],
                li: ['class'],
                ol: ['start', 'class'],
                section: ['class'],
                hr: ['class'],
                td: ['colspan', 'rowspan', 'style'],
                th: ['colspan', 'rowspan', 'style', 'scope'],
                details: ['open']
            },
            allowedStyles: { '*': { 'text-align': [/^(left|right|center)$/] } },
            transformTags: {
                img: (tagName, attributes) => {
                    if (attributes.src) {
                        const src = attributes.src;
                        let reference = src;
                        if (block.kind === 'markdown' && block.attachments && src.startsWith('attachment:')) {
                            try {
                                reference = block.attachments.get(decodeURIComponent(src.slice('attachment:'.length))) ?? src;
                            } catch {
                                // Let the image loader report the malformed reference.
                            }
                        }
                        let index = imageIndices.get(reference);
                        if (index === undefined) {
                            index = images.push(reference) - 1;
                            imageIndices.set(reference, index);
                        }
                        attributes.src = `${documentOrigin}/image/${index}`;
                    }
                    return { tagName, attribs: attributes };
                },
                details: (tagName, attributes) => ({ tagName, attribs: { ...attributes, open: '' } })
            }
        });
        return cleaned.replace(/<(span|div) data-topdf-block="(\d+)"><\/\1>/g, (original, tag: string, index: string) => {
            const block = context.blocks[Number(index)];
            if (!block) return original;
            if (block.kind === 'mermaid') {
                return `<div class="diagram" data-diagram="${diagrams.push(block.source) - 1}"></div>`;
            }
            return `<${tag} class="math-${tag === 'div' ? 'display' : 'inline'}">${mathHtml(block.source, tag === 'div', context.warnings)}</${tag}>`;
        });
    }
    const html = typeof source === 'string'
        ? renderBlock({ kind: 'markdown', source })
        : source.cells.map(cell => `<section class="notebook-cell">${cell.map(renderBlock).join('')}</section>`).join('\n');
    return { html, images, diagrams, warnings };
}
