# Heading style and text input reliability

1. Keep style-only changes such as H1 to P queued while additional text is being typed. Preserve the protection for style changes that move quote attribution into the body.
2. Trace Vietnamese composition through the heading field and verify the behavior with a focused editor regression test.
3. Inspect the Windows scroll failure and address its cause while preserving the scroll assertions. Run the focused tests, publish the fixes to PR #465, and merge after both browser jobs pass.

## Verification

- A delayed text save reproduced the H1 rollback. The regression keeps P selected and persisted while preserving the newer text draft.
- The heading composition test saved `của` in Chromium and WebKit. The editable field keeps its typed case and stays mounted while composing. The heading display keeps its existing typography.
- The Windows trace showed the error-reporting disclosure open during the first scroll. Platform fixtures now wait for bootstrap and use the existing disclosure dismissal before testing scroll position.
- The focused heading, SRT composition, and scroll tests passed in both engines. The production build and frontend and workflow suites passed.
