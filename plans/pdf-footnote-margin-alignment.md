# PDF footnote margin alignment

1. Reproduce the offset between a three-digit plain footnote and its QR neighbor.
2. Give native entries, individual QR notes, and shared QR rows the same number
   column. Size it for the export's decimal numbering and use it in font proofs.
3. Check the position of the numbers and prose in a rendered A5 example and run
   the native PDF regressions for wrapping, QR placement, and pagination.

The three-digit A5 sample had a 5.02 pt difference in the prose start between
plain and QR footnotes. The revised export aligns both their text and number
origins to within 0.01 pt. The native regression covers two- and three-digit
notes, a shared QR row, and the next chapter's shorter numbering.
