import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { documentOrigin, renderMarkdown } from './markdown';
import type { NotebookSnapshot } from './markdown';
import { loadImage } from './images';
import type { ReadLocalImage } from './images';
import { fitPageContent, printArea, printStyles } from './layout';
import type { PaperSize } from './layout';

const katexDist = join(dirname(require.resolve('katex/package.json')), 'dist');

interface ExportOptions {
    source: string | NotebookSnapshot;
    title: string;
    paper: PaperSize;
    remoteImages: boolean;
    readLocalImage: ReadLocalImage;
    signal?: AbortSignal;
    report?: (stage: string) => void;
}

export class BrowserNotInstalled extends Error {}

async function openBrowser(): Promise<Browser> {
    try {
        return await chromium.launch({ timeout: 20_000 });
    } catch (error) {
        if (error instanceof Error && error.message.includes("Executable doesn't exist")) {
            throw new BrowserNotInstalled('Set up the PDF browser before exporting.');
        }
        throw error;
    }
}

export async function exportPdf(options: ExportOptions): Promise<{ pdf: Buffer; warnings: string[] }> {
    const signal = AbortSignal.any([AbortSignal.timeout(60_000), ...(options.signal ? [options.signal] : [])]);
    signal.throwIfAborted();
    const markdown = typeof options.source === 'string';
    options.report?.(markdown ? 'Preparing Markdown' : 'Preparing notebook cells');
    const { html, images, diagrams, warnings } = renderMarkdown(options.source);
    const failedRequests = new Set<number>();
    const dimensions = printArea(options.paper);
    const nonce = randomBytes(18).toString('base64');
    const title = options.title.replace(/[&<>]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[character]!);
    const diagramScript = diagrams.length ? `<script nonce="${nonce}" src="/mermaid.js" defer></script>` : '';
    const documentHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title>
<link rel="stylesheet" href="/katex/katex.min.css"><style>${printStyles(options.paper)}</style>${diagramScript}
</head><body><main>${html}</main></body></html>`;
    options.report?.('Starting Chromium');
    const browser = await openBrowser();
    const stopBrowser = () => { void browser.close().catch(() => undefined); };
    signal.addEventListener('abort', stopBrowser, { once: true });
    try {
        signal.throwIfAborted();
        const page = await browser.newPage({
            viewport: { width: dimensions.portraitWidth, height: dimensions.portraitHeight },
            serviceWorkers: 'block'
        });
        await page.emulateMedia({ media: 'print' });
        await page.route('**/*', async route => {
            const url = new URL(route.request().url());
            if (url.origin !== documentOrigin) return route.abort();
            if (url.pathname === '/') {
                return route.fulfill({
                    body: documentHtml,
                    contentType: 'text/html; charset=utf-8',
                    headers: {
                        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'`
                    }
                });
            }
            if (url.pathname === '/mermaid.js' && diagrams.length) {
                return route.fulfill({ path: join(__dirname, 'mermaid.min.js'), contentType: 'application/javascript' });
            }
            if (url.pathname === '/katex/katex.min.css') {
                return route.fulfill({ path: join(katexDist, 'katex.min.css'), contentType: 'text/css' });
            }
            const font = /^\/katex\/fonts\/(KaTeX_[\w-]+\.woff2)$/.exec(url.pathname);
            if (font) {
                return route.fulfill({ body: await readFile(join(katexDist, 'fonts', font[1])), contentType: 'font/woff2' });
            }
            const image = /^\/image\/(\d+)$/.exec(url.pathname);
            const reference = image && images[Number(image[1])];
            if (reference) {
                try {
                    const asset = await loadImage(reference, markdown && options.remoteImages, options.readLocalImage);
                    return route.fulfill({ ...asset, headers: { 'x-content-type-options': 'nosniff' } });
                } catch (error) {
                    failedRequests.add(Number(image[1]));
                    const name = reference.startsWith('data:') ? 'embedded image' : reference.slice(0, 100);
                    warnings.push(`Could not load ${name}: ${error instanceof Error ? error.message : String(error)}`);
                    return route.abort();
                }
            }
            return route.abort();
        });

        options.report?.('Loading images and fonts');
        await page.goto(documentOrigin, { waitUntil: 'load', timeout: 30_000 });
        if (diagrams.length) {
            options.report?.('Rendering diagrams');
            warnings.push(...await page.evaluate(async diagrams => {
                interface Mermaid {
                    initialize(settings: object): void;
                    render(id: string, source: string): Promise<{ svg: string }>;
                }

                const mermaid = (window as Window & { mermaid?: Mermaid }).mermaid;
                mermaid?.initialize({ startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true });
                const warnings: string[] = [];
                for (const diagram of document.querySelectorAll<HTMLElement>('.diagram')) {
                    const index = Number(diagram.dataset.diagram);
                    const source = diagrams[index];
                    if (source === undefined) continue;
                    try {
                        if (!mermaid) throw new Error('Mermaid could not be loaded');
                        const { svg } = await mermaid.render(`topdf-diagram-${index}`, source);
                        diagram.innerHTML = svg;
                    } catch (error) {
                        const fallback = document.createElement('pre');
                        fallback.textContent = source;
                        diagram.replaceWith(fallback);
                        warnings.push(`Mermaid diagram ${index + 1} could not be rendered: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
                    }
                }
                return warnings;
            }, diagrams));
        }
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        const failedImages = await page.evaluate(() => Array.from(document.images)
            .filter(image => image.src && !image.naturalWidth)
            .map(image => Number(new URL(image.src).pathname.split('/').pop())));
        for (const index of new Set(failedImages)) {
            const reference = images[index];
            if (reference && !failedRequests.has(index)) {
                warnings.push(`Could not decode image: ${reference.startsWith('data:') ? 'embedded image' : reference.slice(0, 100)}`);
            }
        }
        options.report?.('Fitting content to pages');
        warnings.push(...await page.evaluate(fitPageContent, dimensions));
        options.report?.('Printing PDF');
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true });
        signal.throwIfAborted();
        return { pdf, warnings };
    } catch (error) {
        if (signal.reason instanceof DOMException && signal.reason.name === 'TimeoutError') {
            throw new Error('PDF rendering exceeded 60 seconds. Check the last export stage in the log.');
        }
        signal.throwIfAborted();
        throw error;
    } finally {
        signal.removeEventListener('abort', stopBrowser);
        await browser.close().catch(() => undefined);
    }
}
