# Projects find and replace review fixes

1. Queue a fresh index pass after committed replacements when an older pass is running. Coordinate Projects and Glossary Research refreshes of the same local database.
2. Find case-sensitive matches in visible text. In Replace mode select literal matches before limiting the list to 500 rows, including when switching modes or languages.
3. Make the confirmation describe spaces that footnote storage trims. Reuse the existing warning style.
4. Resolve chapter paths once per project during preview and request a compact batch-save result while retaining conflict checks.
5. Test a 100-row replacement during an older refresh, verify the new term through search, and exercise the matching, whitespace, and concurrency cases.

## Verification

The Projects flow test holds a pre-save refresh open during a 100-row replacement. After the batch finishes, searching for the new term returns all 100 row IDs and the old term has zero literal matches. A separate Git/SQLite test verifies the same 100 row IDs after one incremental refresh of the changed chapter. Ordinary search also returns all 100 rows with exact excerpts.

On a snapshot of the Gnosis VN index containing 131,802 passages, warm native Replace searches for “Bản thể” took about 3.4 seconds with a full scan and 0.48 seconds using indexed candidates. The full serialized responses matched, including the 500 displayed rows. These timings cover the native query. The preview reads the selected chapters separately.

On the isolated PR branch, 1,187 Rust tests, 3,601 frontend tests, 26 workflow tests, and all 27 Projects browser tests passed on macOS. The frontend production build succeeded.
