# PDF rendering of Hebrew quotations

1. Locate the affected HNHH passage and reproduce the missing Hebrew glyphs with the bundled Typst renderer and the app's cached print fonts.
2. Explicitly select the curated Hebrew face for Hebrew text in the common PDF preamble. Use the existing script detection so unrelated documents keep their typography and font requirements.
3. Compile a Vietnamese footnote containing the pointed passage before and after the fix. Check the embedded fonts and inspect the rendered Hebrew, including its vowel and cantillation marks. Run the native PDF regression suite.

The cached HNHH text contained the intended Hebrew characters. With Typst 0.15.1,
automatic fallback embedded Libertinus Serif and drew 33 missing glyphs in the
excerpt. The script-specific rule embedded Noto Serif Hebrew and drew all the
letters and marks without boxes. The native footnote regression failed before
the fix and passed afterward. All 128 PDF tests and 86 export UI tests passed.
