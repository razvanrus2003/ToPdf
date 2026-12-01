# Markdown to PDF

Open a Markdown document in desktop VS Code and select **Export to PDF** in the editor toolbar. You can also run **Markdown: Export to PDF** from the Command Palette. The export includes unsaved edits and suggests a PDF next to the Markdown file.

The first export offers to install Chromium Headless Shell. You can also run **Markdown: Set Up PDF Browser**. On Linux, Chromium needs the system libraries listed in its installer log if startup fails.

## Content and layout

- CommonMark and GitHub Flavored Markdown features include tables, task lists, links, and fenced code. The exporter also handles footnotes, KaTeX math, Mermaid diagrams, inline HTML, and local, embedded, and remote images. Unsupported math and Mermaid expressions are shown as source text.
- Text flows across as many pages as needed. Images, diagrams, and tables move to a fresh page when they need extra space. The exporter resizes an oversized element to fit the printable area. A wide top-level table can use a landscape page. Large tables can produce very small type. The export reports fitted text below 10 pt and missing or invalid assets.
- Change **Markdown to PDF: Paper Size** to use Letter or A4. Turn off **Markdown to PDF: Load Remote Images** for exports that use only local or embedded images.

## Try the test files

Open any of these in VS Code and select **Export to PDF**.

- [Complex field report](test/fixtures/complex-report.md) combines nested content, a Mermaid flowchart, equations, two sizes of the same image, and a wide table.
- [Oversized content](test/fixtures/oversized-content.md) checks image scaling and keeping a 70-row table whole.
- [Wide table](test/fixtures/wide-table.md) checks landscape layout with Letter paper.
- [Formatting and math](test/fixtures/formatting-and-math.md) checks links, footnotes, equations, long code lines, and multilingual text.
- [Diagrams and warnings](test/fixtures/diagrams-and-warnings.md) checks rendering and fallbacks for a missing image and unsupported math.

## Build from source

Use Node.js 22.15 or newer and desktop VS Code 1.101 or newer.

```sh
npm ci
npm run package
```

Install the generated `topdf-<version>.vsix` using **Extensions: Install from VSIX…** in VS Code.

The integration tests require Chromium Headless Shell and the Poppler tools `pdfinfo`, `pdfimages`, and `pdftotext`.

```sh
npm run browser:install
npm test
```
