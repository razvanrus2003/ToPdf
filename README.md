# Markdown to PDF

Open a Markdown document in desktop VS Code and select **Export Markdown to PDF** in the editor toolbar. You can also run **ToPdf: Export Markdown to PDF** from the Command Palette. The export includes unsaved edits and suggests a PDF next to the Markdown file.

The first Markdown export offers to install Chromium Headless Shell. You can also run **ToPdf: Set Up PDF Browser**. On Linux, Chromium needs the system libraries listed in its installer log if startup fails.

## Export a Jupyter notebook

Right-click an `.ipynb` in Explorer and choose **Export Notebook to PDF**. In the Command Palette, search for **ToPdf** and choose **ToPdf: Export Notebook to PDF**. It uses the active notebook or prompts you to choose a file.

Run **ToPdf: Set Up PDF Browser** once if Chromium Headless Shell is missing. After that, notebook exports work offline and require no kernel, Python, or Jupyter extension. The PDF uses local and embedded images and reports skipped remote images.

The PDF captures all cells in order, including unsaved edits and outputs when the notebook is open in the editor. It includes formatted Markdown, code, text output, tracebacks, static plots, and HTML tables. Interactive outputs use a static representation when available. If a widget has no static representation, the PDF shows its MIME type and saved JSON, and the export log reports a warning.

## Content and layout

- CommonMark and GitHub Flavored Markdown features include tables, task lists, links, and fenced code. The exporter also handles footnotes, KaTeX math, Mermaid diagrams, inline HTML, and local, embedded, and remote images. Unsupported math and Mermaid expressions are shown as source text.
- Text flows across as many pages as needed. Images, diagrams, and tables move to a fresh page when they need extra space. The exporter resizes an oversized element to fit the printable area. All pages use portrait orientation. Large tables can produce very small type. The export reports fitted text below 10 pt and missing or invalid assets.
- Change **Markdown to PDF: Paper Size** to use Letter or A4. Turn off **Markdown to PDF: Load Remote Images** to use only local or embedded images in Markdown exports.

## Try the test files

Open any of these in VS Code and select **Export Markdown to PDF**.

- [Complex field report](test/fixtures/complex-report.md) combines nested content, a Mermaid flowchart, equations, two sizes of the same image, and a wide table.
- [Oversized content](test/fixtures/oversized-content.md) checks image scaling and keeping a 70-row table whole.
- [Wide table](test/fixtures/wide-table.md) checks that wide tables fit on portrait Letter paper.
- [Formatting and math](test/fixtures/formatting-and-math.md) checks links, footnotes, equations, long code lines, and multilingual text.
- [Diagrams and warnings](test/fixtures/diagrams-and-warnings.md) checks rendering and fallbacks for a missing image and unsupported math.

Run **ToPdf: Export Notebook to PDF** on these `.ipynb` fixtures. Their outputs are saved in the files, so they can be exported immediately.

- [Notebook survey](test/fixtures/notebook-survey.ipynb) includes Markdown, an equation, code, saved text output, an HTML table, and an unexecuted cell. Edit a cell without saving to check that the PDF includes your changes.
- [Notebook plots](test/fixtures/notebook-plots.ipynb) includes an embedded Markdown attachment and a saved SVG plot.
- [Notebook errors and widgets](test/fixtures/notebook-errors-and-widgets.ipynb) includes standard error, a traceback, and a widget output whose saved JSON appears in the PDF.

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
