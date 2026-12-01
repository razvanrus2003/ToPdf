const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { renderMarkdown } = require('../out/markdown');
const { exportPdf } = require('../out/pdf');
const { loadImage } = require('../out/images');

const fixture = join(__dirname, 'fixtures', 'tall-image.png');

const defaults = {
    title: 'Export test',
    paper: 'A4',
    remoteImages: false,
    async readLocalImage(name) {
        if (name === 'tall-image.png') return readFile(fixture);
        throw new Error('Image file was not found');
    }
};

async function render(t, source, options = {}) {
    const directory = await mkdtemp(join(tmpdir(), 'topdf-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const path = join(directory, 'export.pdf');
    const { pdf, warnings } = await exportPdf({ ...defaults, ...options, source });
    await writeFile(path, pdf);
    const pages = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).split('\f').slice(0, -1);
    return { path, pages, warnings };
}

function table(columns, rows, value, heading = column => `Column${column + 1}`) {
    const header = Array.from({ length: columns }, (_, column) => heading(column));
    const body = Array.from({ length: rows }, (_, row) =>
        Array.from({ length: columns }, (_, column) => value(row, column)));
    return [header, header.map(() => '---'), ...body].map(row => `| ${row.join(' | ')} |`).join('\n');
}

test('renders Markdown features, preserves code, and strips active HTML', () => {
    const { html, images, diagrams, warnings } = renderMarkdown([
        '# Heading', '- [x] Done', '- [ ] Waiting',
        'Inline $x^2$ and \\(y^2\\), with `$literal$` and $5 and $10.',
        '$$\n\\frac{a}{b}\n$$', 'Link [example](https://example.com) and footnote[^n].',
        '[^n]: Footnote text.', '![Alt](tall-image.png)',
        '<script>alert(1)</script><img src="local.svg" onerror="alert(1)">',
        '```mermaid\ngraph TD\nA-->B\n```'
    ].join('\n\n'));
    assert.match(html, /☑ Done/);
    assert.match(html, /☐ Waiting/);
    assert.equal((html.match(/class="katex"/g) ?? []).length, 3);
    assert.match(html, /<code>\$literal\$<\/code>/);
    assert.match(html, /\$5 and \$10/);
    assert.match(html, /Footnote text/);
    assert.match(html, /<a href="https:\/\/example\.com">/);
    assert.doesNotMatch(html, /<script|onerror|alert\(/);
    assert.deepEqual(images, ['tall-image.png', 'local.svg']);
    assert.equal(diagrams.length, 1);
    assert.deepEqual(warnings, []);
});

test('decodes embedded images with binary escapes and SVG parameters', async () => {
    const png = await loadImage('data:image/png,%89PNG', false, defaults.readLocalImage);
    assert.deepEqual(png.body, Buffer.from([137, 80, 78, 71]));
    const svg = await loadImage('data:image/svg+xml;charset=utf-8,%3Csvg%3Eé%3C%2Fsvg%3E', false, defaults.readLocalImage);
    assert.equal(svg.body.toString(), '<svg>é</svg>');
});

test('cancels a render while waiting for an image and allows a retry', async () => {
    const cancellation = new AbortController();
    const stages = [];
    await assert.rejects(exportPdf({
        ...defaults,
        source: '![Waiting](image.png)',
        signal: cancellation.signal,
        report: stage => stages.push(stage),
        async readLocalImage() {
            cancellation.abort();
            return Buffer.alloc(0);
        }
    }), { name: 'AbortError' });
    assert.ok(stages.includes('Loading images and fonts'));
    const result = await exportPdf({ ...defaults, source: '# Retry' });
    assert.ok(result.pdf.length > 0);
});

test('keeps an oversized image and a tall table whole on separate pages', async t => {
    const body = 'Paragraph of ordinary body text. '.repeat(8);
    const tallTable = table(4, 70, (row, column) => `AT${String(row).padStart(3, '0')}C${column}`);
    const { path, pages, warnings } = await render(t, [
        '# Start of export', ...Array(12).fill(body),
        '![Large image](tall-image.png)', 'After the image.', tallTable, 'End of export.'
    ].join('\n\n'));
    assert.ok(pages.length >= 3);
    const tablePage = pages.findIndex(page => page.includes('AT000C0'));
    assert.ok(tablePage > 0);
    assert.match(pages[tablePage], /AT069C3/);
    assert.equal((pages[tablePage].match(/AT\d{3}C\d/g) ?? []).length, 280);
    assert.ok(pages.join(' ').includes('End of export.'));
    const images = execFileSync('pdfimages', ['-list', path], { encoding: 'utf8' }).split('\n').slice(2).filter(Boolean);
    assert.equal(images.length, 1);
    const [imagePage, , , width, height, , , , , , , , xPpi, yPpi] = images[0].trim().split(/\s+/).map(Number);
    assert.ok(imagePage > 1 && imagePage < tablePage + 1, images[0]);
    assert.ok(width / xPpi <= 178 / 25.4, images[0]);
    assert.ok(height / yPpi <= 265 / 25.4, images[0]);
    assert.ok(warnings.some(warning => warning.startsWith('A table was resized')));
});

test('keeps every column of a wide table on a single portrait page on A4 and Letter', async t => {
    const wide = table(28, 4, (row, column) => 'ABCD'[row] + column.toString(36), column => 'H' + column.toString(36));
    const body = 'Paragraph of ordinary body text. '.repeat(8);
    const source = ['# Before table', ...Array(16).fill(body), wide, 'After the table.'].join('\n\n');
    for (const paper of ['A4', 'Letter']) {
        const { path, pages } = await render(t, source, { paper });
        assert.ok(pages.length > 1);
        const tablePage = pages.find(page => page.includes('D0'));
        assert.ok(tablePage);
        for (let column = 0; column < 28; column++) {
            assert.match(tablePage.replace(/\s/g, ''), new RegExp('D' + column.toString(36)));
        }
        const details = execFileSync('pdfinfo', ['-f', '1', '-l', String(pages.length), path], { encoding: 'utf8' });
        const sizes = [...details.matchAll(/^Page\s+\d+ size:\s+([\d.]+) x ([\d.]+) pts/gm)];
        assert.equal(sizes.length, pages.length);
        for (const [, width, height] of sizes) {
            assert.ok(Number(width) < Number(height), `${paper} page has size ${width} × ${height} pt`);
        }
    }
});

test('renders a diagram and reports broken assets while preserving their fallbacks', async t => {
    const { pages, warnings } = await render(t, [
        '```mermaid\ngraph TD\n A[Diagram start] --> B[Diagram end]\n```',
        'Broken image ![Image description](missing.png)',
        '$$\\unknowncommand{x}$$',
        'العربية 日本語'
    ].join('\n\n'));
    assert.ok(pages.join(' ').includes('Diagram start'));
    assert.ok(pages.join(' ').includes('Image description'));
    assert.ok(pages.join(' ').includes('unknowncommand'));
    assert.equal(warnings.length, 2, JSON.stringify(warnings));
});
