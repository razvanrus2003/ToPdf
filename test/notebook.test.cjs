const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdtemp, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const test = require('node:test');
const { renderMarkdown } = require('../out/markdown');
const { snapshotNotebook, snapshotNotebookFile } = require('../out/notebook');
const { exportPdf } = require('../out/pdf');

test('exports a notebook snapshot with unsaved edits and existing outputs in cell order', async t => {
    const png = await readFile(join(__dirname, 'fixtures', 'tall-image.png'));
    const item = (mime, data) => ({ mime, data: Buffer.from(data) });
    let code = 'print("Unsaved input <tag>")';
    const outputs = [
        { items: [item('application/vnd.code.notebook.stdout', '\x1b[31mCurrent stdout\x1b[0m')] },
        { items: [item('text/plain', 'Duplicate representation'), item('text/html',
            '<table><tr><th>Table heading</th></tr><tr><td>Current result</td></tr></table><script>hiddenScript()</script>')] },
        { items: [item('image/png', png), item('text/plain', 'Duplicate plot representation'),
            item('application/vnd.jupyter.widget-view+json', '{"model_id":"static-alternative"}')] },
        { items: [item('application/vnd.code.notebook.error', '{"stack":"Current traceback"}')] },
        { items: [item('application/vnd.jupyter.widget-view+json', '{"model_id":"<slider>"}')] }
    ];
    const snapshot = snapshotNotebook({ getCells: () => [
        { kind: 1, index: 0, document: { getText: () => '# Latest notebook\n\n![Attached figure](attachment:figure%20one.svg)' },
            metadata: { attachments: { 'figure one.svg': { 'image/svg+xml': '<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" /></svg>' } } } },
        { kind: 2, index: 1, document: { getText: () => code }, outputs },
        { kind: 1, index: 2, document: { getText: () => 'Final cell' }, metadata: {} }
    ] });
    code = 'Changed after snapshot';
    outputs.length = 0;
    const rendered = renderMarkdown(snapshot);
    assert.deepEqual(rendered.images.map(image => image.split(';')[0]), ['data:image/svg+xml', 'data:image/png']);
    assert.doesNotMatch(rendered.html, /<script|<slider>|static-alternative|hiddenScript|Duplicate representation|Changed after snapshot/);

    const { pdf, warnings } = await exportPdf({
        source: snapshot, title: 'Notebook test', paper: 'A4', remoteImages: false,
        async readLocalImage() { throw new Error('All images should be embedded'); }
    });
    const directory = await mkdtemp(join(tmpdir(), 'topdf-notebook-test-'));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const path = join(directory, 'notebook.pdf');
    await writeFile(path, pdf);
    const contents = execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' });
    let previous = -1;
    for (const fragment of ['Latest notebook', 'Unsaved input <tag>', 'Current stdout', 'Table heading',
        'Current result', 'Current traceback', 'Could not render content for', '{"model_id":"<slider>"}', 'Final cell']) {
        const index = contents.indexOf(fragment);
        assert.ok(index > previous, `Expected "${fragment}" after offset ${previous}`);
        previous = index;
    }
    const images = execFileSync('pdfimages', ['-list', path], { encoding: 'utf8' });
    assert.match(images, /\bimage\b/);
    assert.equal(warnings.length, 1, JSON.stringify(warnings));
    assert.match(warnings[0], /Cell 2.*widget-view/);
});

test('exports a saved notebook without a kernel or remote requests', async t => {
    const fetch = t.mock.method(globalThis, 'fetch', async () => {
        throw new Error('Unexpected request during offline export');
    });
    const path = join(__dirname, 'fixtures', 'notebook-errors-and-widgets.ipynb');
    const notebook = JSON.parse(await readFile(path, 'utf8'));
    notebook.cells[0].source.push('\n\n![Remote image](https://example.invalid/plot.png)');
    const source = snapshotNotebookFile(JSON.stringify(notebook));
    const { pdf, warnings } = await exportPdf({
        source, title: 'Saved notebook', paper: 'A4', remoteImages: true,
        async readLocalImage() { throw new Error('Unexpected local image'); }
    });
    const contents = execFileSync('pdftotext', ['-layout', '-', '-'], { input: pdf, encoding: 'utf8' });
    assert.match(contents.replace(/\s+/g, ' '), /Output edge cases.*Traceback \(most recent call last\).*IndexError: list index out of range.*Could not render content for 'application\/vnd\.jupyter\.widget-view\+json'.*This cell should still appear/);
    assert.ok(contents.includes('{"model_id":"example-slider","version_major":2,"version_minor":0}'));
    assert.equal(source.cells[1][1].source, 'Sensor B returned an incomplete reading.\n');
    assert.equal(fetch.mock.callCount(), 0);
    assert.ok(warnings.some(warning => warning.includes('Remote images are disabled')));
    assert.ok(warnings.some(warning => /Cell 4.*widget-view/.test(warning)));
});
