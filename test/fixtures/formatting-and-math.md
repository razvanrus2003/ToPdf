# Formatting and math

[Jump to the equations](#equations) or open the [CommonMark website](https://commonmark.org/).

> A blockquote with **bold text**, *emphasis*, ~~strikethrough~~, and `inline code`.

1. Review the export.
   - [x] Open the Markdown file.
   - [ ] Check the PDF page margins.
2. Confirm that superscripts like cm<sup>2</sup> and subscripts like H<sub>2</sub>O are readable.

| Material | Length (cm) | Notes |
| :--- | ---: | :--- |
| Birch | 24 | A long table cell that should wrap when the column runs out of space. |
| Cork | 8 | Measurements are approximate.[^method] |

## Equations

Inline math should render here as $a^2 + b^2 = c^2$ and here as \(e^{i\pi}+1=0\). The two prices $5 and $10 should stay as currency.

$$
\int_0^1 x^2\,dx = \left[\frac{x^3}{3}\right]_0^1 = \frac{1}{3}
$$

## Code and multilingual text

```javascript
const message = "This code line is intentionally long so you can check that the exported PDF wraps it inside the printable area even when it contains a long identifier like intentionallyLongIdentifierWithoutWhitespaceAtTheEnd.";
console.log(message);
```

- Romanian — Încercare de export cu diacritice românești.
- Arabic — مرحبًا، هذا مثال لاختبار تصدير ملف ماركداون.
- Japanese — Markdown の PDF 出力を確認します。

[^method]: Measurements were rounded to the nearest centimetre.
