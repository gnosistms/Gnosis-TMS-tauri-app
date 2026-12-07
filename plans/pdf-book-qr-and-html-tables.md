# Native PDF export of QR footnotes and HTML tables

1. Exercise the native exporter with the local Vietnamese chapters 13–26 and the bundled Typst compiler. Identify which PDF generation step produces the parent-group error.
2. Preserve the structure of supported custom HTML tables through PDF preparation and render bordered, wrapping Typst table cells. Keep the omit option and the print policies for other formats intact.
3. Add regression coverage and verify the resulting A5 book, including chapter 25, images and footnotes.

## Verification

The saved Vietnamese Volume 2 layout reproduced the reported Typst 0.15.1 parent-group error with floating illustrations. The same export succeeded on its automatic retry with in-flow illustrations and newly measured QR footnote rows. The A5 PDF had 323 pages, 181 tagged notes and 112 QR codes. The verification used the museum’s archived copy of the chapter 18 painting because its configured print-image URL timed out.

On printed page 288 (PDF page 294), the table’s 30 extracted cell values matched the source HTML in order. Its structure tree contained five rows, six header cells and 24 data cells. The rendered page showed the cell borders and Vietnamese text wrapping within them.

## Review fixes

1. Preserve a table caption and render its decoded text and cell values literally. Share footnote placement between export and font review.
2. Measure long tokens at the available column width and in the actual cell font. Repeat headers only when repeating them cannot duplicate a note.
3. Compile a multi-page regression fixture and check borders, note numbering, literal markup and captions in the rendered PDF.

A four-page A5 regression PDF kept all 55 instances of a 13-digit ISBN within the first column, preserved the neighboring cell and escaped markup, and printed the caption. The header note appeared once and the next note was numbered 2.
