export type PaperSize = 'A4' | 'Letter';
export const paperSizes = { A4: [210, 297], Letter: [215.9, 279.4] } as const;
export const marginMm = 16;

export function printStyles(paper: PaperSize): string {
    return `
@page { size: ${paper} portrait; margin: ${marginMm}mm; }
@page wide { size: ${paper} landscape; margin: ${marginMm}mm; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { color: #17212b; font: 11pt/1.45 system-ui, sans-serif; print-color-adjust: exact; }
main { overflow-wrap: anywhere; }
p, ul, ol, blockquote, pre, dl, hr { margin: .55em 0; }
h1, h2, h3, h4, h5, h6 { line-height: 1.2; margin: .8em 0 .4em; break-after: avoid; }
h1 { font-size: 1.9em; }
h2 { font-size: 1.55em; }
h3 { font-size: 1.3em; }
ul, ol { padding-inline-start: 1.6em; }
blockquote { border-inline-start: 3px solid #b7c5d4; padding-inline-start: .8em; margin-inline: 0; }
pre { background: #f0f3f6; padding: .55em .75em; white-space: pre-wrap; overflow-wrap: anywhere; tab-size: 4; }
code { font: .9em ui-monospace, monospace; }
a { color: #075593; }
img { vertical-align: middle; object-fit: contain; }
tr { vertical-align: top; }
table { border-collapse: collapse; width: 100%; }
td, th { border: 1px solid #aebac7; padding: .3em .45em; overflow-wrap: anywhere; }
th { background: #eaf0f6; }
.figure, .diagram, .table-frame, .math-display { display: block; break-inside: avoid; margin: 6px 0; }
.figure { line-height: 1; }
.figure img { display: inline-block; }
.table-frame.landscape { page: wide; }
.table-content { display: inline-block; vertical-align: top; }
.table-frame { line-height: 0; }
.table-frame table { line-height: 1.45; }
.compact-borders td, .compact-borders th { border: 0; box-shadow: inset 0 0 0 0.5px #aebac7; }
.math-inline, .math-content { display: inline-block; max-width: none; }
.math-display > .katex-display { margin: 0; }
.math-display .katex-display { text-align: start; width: max-content; }
.math-display .katex-display > .katex { text-align: start; }
.math-display .katex, .math-inline .katex { white-space: nowrap; }
.diagram svg { display: block; }
.image-error { color: #6b3b13; }
`;
}

export interface PrintableArea {
    portraitWidth: number;
    portraitHeight: number;
}

export function printArea(paper: PaperSize): PrintableArea {
    const [width, height] = paperSizes[paper];
    const pxPerMm = 96 / 25.4;
    return {
        portraitWidth: Math.floor((width - 2 * marginMm) * pxPerMm),
        portraitHeight: Math.floor((height - 2 * marginMm) * pxPerMm)
    };
}

// Runs in Chromium after print styles, fonts, and images are ready.
export function fitPageContent({ portraitWidth, portraitHeight }: PrintableArea): string[] {
    const warnings: string[] = [];
    const main = document.querySelector<HTMLElement>('main')!;
    const blockAllowance = 16;
    const pxPerPoint = 96 / 72;
    const minimumText = 10 * pxPerPoint;

    function availableWidth(element: Element): number {
        let parent = element.parentElement!;
        while (!parent.clientWidth && parent !== main) parent = parent.parentElement!;
        const box = getComputedStyle(parent);
        return parent.clientWidth - parseFloat(box.paddingLeft) - parseFloat(box.paddingRight);
    }

    function fitRatio(width: number, height: number, maxWidth: number, maxHeight: number): number {
        return Math.min(1, maxWidth / width, maxHeight / height);
    }

    function boundedArea(element: Element) {
        const table = element.closest<HTMLTableElement>('table');
        // A table's own fit pass will account for all of its descendants together.
        return table
            ? { width: Math.min(availableWidth(table), portraitWidth), height: portraitHeight }
            : { width: availableWidth(element), height: portraitHeight };
    }

    for (const image of main.querySelectorAll<HTMLImageElement>('img')) {
        if (!image.naturalWidth || !image.naturalHeight) {
            const fallback = document.createElement('span');
            fallback.className = 'image-error';
            fallback.textContent = image.alt ? `[Image: ${image.alt}]` : '[Image unavailable]';
            if (!image.src) warnings.push('An image is missing its source.');
            image.replaceWith(fallback);
            continue;
        }
        const paragraph = image.closest('p');
        if (paragraph && !paragraph.textContent?.trim() && paragraph.querySelectorAll('img').length === 1) {
            paragraph.classList.add('figure');
        }

        const limits = boundedArea(image.closest('a') ?? image);
        const displayWidth = Number(image.getAttribute('width')) || Infinity;
        const displayHeight = Number(image.getAttribute('height')) || Infinity;
        const scale = fitRatio(image.naturalWidth, image.naturalHeight,
            Math.max(1, Math.min(limits.width, displayWidth)),
            Math.max(1, Math.min(limits.height - blockAllowance, displayHeight)));
        image.style.width = `${image.naturalWidth * scale}px`;
        image.style.height = `${image.naturalHeight * scale}px`;
    }

    for (const svg of main.querySelectorAll<SVGSVGElement>('.diagram > svg')) {
        const { width, height } = svg.viewBox.baseVal;
        if (!width || !height) continue;
        const limits = boundedArea(svg);
        const ratio = fitRatio(width, height, limits.width, limits.height - blockAllowance);
        svg.style.maxWidth = 'none';
        svg.style.width = `${width * ratio}px`;
        svg.style.height = `${height * ratio}px`;
    }

    for (const math of main.querySelectorAll<HTMLElement>('.math-inline, .math-display')) {
        const contents = math.firstElementChild as HTMLElement | null;
        if (!contents) continue;
        if (math.classList.contains('math-display')) {
            contents.classList.add('math-content');
        }
        const size = contents.getBoundingClientRect();
        const limits = boundedArea(math);
        const scale = fitRatio(size.width, size.height, limits.width, limits.height - blockAllowance);
        if (scale < 1) {
            math.style.zoom = String(scale);
            if (parseFloat(getComputedStyle(math).fontSize) * scale < minimumText) {
                warnings.push('An equation was resized below 10 pt.');
            }
        }
    }

    // Work inside out so a nested table is already measured as a single block.
    const tables = Array.from(main.querySelectorAll<HTMLTableElement>('table')).reverse();
    for (const table of tables) {
        const frame = document.createElement('div');
        frame.className = 'table-frame';
        table.replaceWith(frame);
        const content = document.createElement('div');
        content.className = 'table-content';
        content.append(table);
        frame.append(content);
        const innerWidth = availableWidth(frame);
        const measure = (width: number, height: number) => {
            content.style.width = `${Math.max(1, width)}px`;
            const rect = table.getBoundingClientRect();
            const actualWidth = Math.max(rect.width, table.scrollWidth);
            const actualHeight = Math.max(rect.height, table.scrollHeight);
            return {
                width: actualWidth,
                height: actualHeight,
                scale: fitRatio(actualWidth, actualHeight, width, height - blockAllowance)
            };
        };
        const portrait = measure(innerWidth, portraitHeight);
        let fit = portrait;
        if (frame.parentElement === main) {
            const landscape = measure(portraitHeight, portraitWidth);
            if (landscape.scale > portrait.scale + 0.015 ||
                (landscape.scale === 1 && portrait.scale === 1 && landscape.height < portrait.height * 0.75)) {
                frame.classList.add('landscape');
                fit = landscape;
            }
        }
        content.style.width = `${fit.width}px`;
        const heightLimit = (frame.classList.contains('landscape') ? portraitWidth : portraitHeight) - blockAllowance;
        const widthLimit = frame.classList.contains('landscape') ? portraitHeight : innerWidth;
        let scale = fit.scale;
        // Inline blocks are atomic in print. Measure again after zoom because
        // Chromium rounds borders and row heights at the new size.
        for (let attempt = 0; attempt < 12; attempt++) {
            content.style.zoom = String(scale);
            const size = content.getBoundingClientRect();
            const actualWidth = Math.max(size.width, table.getBoundingClientRect().width);
            const correction = fitRatio(actualWidth, size.height, widthLimit, heightLimit);
            if (correction >= 1) break;
            if (attempt === 5) content.classList.add('compact-borders');
            if (attempt === 11) throw new Error('A table could not be fitted onto a single page.');
            scale *= correction * 0.99;
        }
        if (scale < 1) {
            let smallestText = parseFloat(getComputedStyle(table).fontSize);
            for (const cell of table.querySelectorAll('td, th, code, .math-inline, .math-display')) {
                const style = getComputedStyle(cell);
                smallestText = Math.min(smallestText, parseFloat(style.fontSize) * parseFloat(style.zoom));
            }
            if (smallestText * scale < minimumText) {
                warnings.push(`A table was resized to ${(smallestText * scale / pxPerPoint).toFixed(1)} pt.`);
            }
        }
    }

    return warnings;
}
