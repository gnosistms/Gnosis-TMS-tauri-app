# Projects search progress and performance

1. Measure the screenshot query against a consistent copy of the local SQLite
   index. Compare timings and ranked results after optimizing the lookups.
2. Return document IDs directly from the word and character-fragment indexes.
   Upgrade existing indexes during a refresh and preserve the current search
   ranking, case handling, row cap, and replacement selection rules.
3. Show progress in the Projects search card during indexing, lookup, ranking,
   and replacement preview. Use counts from the worker when available and keep
   progress updates scoped to the active request.
4. Exercise existing-index upgrades, query results, overlapping requests, and
   the visible progress states with native, frontend, and browser tests.

## Measurements

The native calibration test searched for “Bản thể” five times on each of two
copies of the same Gnosis VN index (131,826 indexed passages in 33 projects).
The median query time fell from 7,593 ms to 277 ms. All five pairs of complete
serialized responses had identical SHA-256 digests, including rankings,
excerpts, and the 500-row cap. The two-character query “đá” also matched its
original response. These timings cover the SQLite query and Rust ranking.

Building the three covering indexes on the copy took about one minute. The
app builds them once in the index refresh transaction. Replacement previews
also reuse each resolved project checkout within the request. Each file still
goes through the existing lock, lifecycle, and conflict checks.

All 34 native search tests, 3,599 frontend tests, 26 workflow tests, and 27
Projects browser tests passed. The browser test checks indeterminate and
measured progress, input focus, and late events from a completed search.
