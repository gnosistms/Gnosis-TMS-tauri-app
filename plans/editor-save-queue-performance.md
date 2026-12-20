# Editor save performance in long sessions

1. Skip full queue snapshots when no subscriber needs one. Check for active saves directly during close and restart, and keep chapter-specific waits working.
2. Keep every queued or running write. Release completed handlers, promises and obsolete coalescing keys, and bound recent diagnostics across successful, failed, superseded and cancelled writes. Leave saved revision history and the repository write queue unchanged.
3. Exercise thousands of edits, counting copies independently of machine speed. Verify pending saves, superseded writes, errors, subscriptions and idle waits. Run the frontend suite, browser checks for markers and Fluency edits, the production build and the unused-code audit. Repeat the WebKit measurement with simulated saves.

## Implementation and measurement

The queue keeps every pending write and the 32 most recently finished operations for diagnostics. After the final callback, it releases the write payload, callbacks and invalidation keys. It removes the coalescing key only if the write still owns it. Callers keep their own promises. The queue builds snapshots on explicit request and for subscribers. Idle waits signal completion without copying history, and chapter filters can check active writes without copying their payloads. Saved revisions remain on disk under the existing history system.

The regression tests check for copies of unrelated pending and completed writes, keep two writes pending during 4,000 completions, and supersede a running edit with 50 rapid requests. A browser check holds an image save open while another repository finishes 1,000 writes and verifies that completing the save preserves scroll position.

In local WebKit with 50 rows and a 35-chapter fixture, the median time from input to the next frame after 4,000 simulated writes was 16 ms for Mark reviewed and 22 ms for applying a Fluency change. Each measurement used seven clicks. The browser held each mock save until after the frame. These timings cover UI response only.
