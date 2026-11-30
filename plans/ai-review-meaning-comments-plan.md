# AI Review comments for changes in meaning

- Add a fourth choice to the batch AI Review dialog. Offer spelling and grammar edits, clarity comments, meaning comments, then direct meaning corrections.
- Use the existing meaning-review inputs for the new choice, including source sections, glossary, QA guidance, history, and neighboring context. Ask the AI for a numbered list in the target language with the affected wording, how it differs from the source, and a suggested correction. Reuse the comment response format for single rows and batches.
- Save one AI Review comment on each affected row with the Please check flag. Keep main text, footnotes, captions, and review status as they are on rows with no findings. Distinguish meaning comments from clarity comments in storage. Use the reviewed source and target content to avoid duplicating a comment on reruns, and recheck stale batch results before saving.
- Verify mode selection, source-aware requests, comment parsing and persistence, and the review flow for batches and single rows.
