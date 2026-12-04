# Chapter footnote numbering in project exports

1. Keep each chapter’s footnote sequence when composing native export documents. Use unique Markdown link targets for repeated numbers and preserve the per-chapter numbering already used in EPUB.
2. Restart Typst’s footnote counter at chapter boundaries. Identify QR layout entries by their position in the document so the printed number can repeat across chapters.
3. Serialize clipboard and WordPress footnotes by book item. Use linked footnote lists in project posts so each chapter has its own sequence.
4. Verify multi-chapter output, reference targets, and the standalone chapter export paths.

## Verification

- 542 native tests and 3,587 frontend tests passed. The dev-launcher workflow tests passed with loopback access.
- The Typst QR test checked chapter numbering and link placement at all eight paper sizes. The rendered A5 PDF shows note numbers 1 and 2 in chapter two, with distinct forward and return links and the expected QR destinations.
- EPUB, Markdown, clipboard, and WordPress tests checked repeated numbers across chapters and their reference targets. The production build and focused lint and formatting checks passed.
