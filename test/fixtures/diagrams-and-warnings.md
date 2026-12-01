# Diagrams and export warnings

The flowchart should render in the PDF. The missing image and unsupported math below should produce two export warnings, with their fallback content still visible.

```mermaid
flowchart LR
    A[Diagram start] --> B{Fits on the page?}
    B -->|Yes| C[Keep current size]
    B -->|No| D[Resize content]
    C --> E[Diagram end]
    D --> E
```

Broken image ![Image description](missing.png)

$$
\unknowncommand{x}
$$

End of warning sample.
