# Shared paragraph pagination correction

The V115-G4 IFS and Attachment PDFs left single lines of a paragraph at the top of a page. The renderer now keeps at least two lines on each side of a paragraph break. A short paragraph moves together; a long paragraph can still span pages, reserving one line on the preceding page when its last line would otherwise stand alone. Headings, list markers, quotes and the closing separator keep their associated text. Font, size, wording and article order are unchanged.

The change uses PDFKit's measured line height and page boundaries. Temporary page margins apply only during the affected paragraph and are restored afterward. It does not shrink text or move entire long paragraphs. The implementation assumes the current single-font paragraph calls; future changes to columns or continued inline text should revisit this calculation.

## Verification

The final focused suite passes 14/14. The identical tests against the preceding renderer produce six expected failures: short paragraphs, longer paragraph boundaries, a multi-page tail, quotes, headings and a three-line notice following a separator. The fixed 841-token paragraph changes from 40/44/1 lines to 40/43/2 across three pages, preserving all tokens in order and their style. Application typechecking and whitespace checks pass.

The first candidate tests were inadequate: they searched for favorable geometry and passed against both old and new code. They were replaced with assertions across fixed boundaries and a fixed old-failing multi-page input. Scratch setup errors and a later test syntax error are retained in `.codex-temp/v116-pdf-implementation.md` and their original logs. The final evidence is `v116-pdf-root-03.log`, `v116-pdf-old-root-03.log` and `v116-pdf-typecheck-root-03.log`; earlier passes are not treated as regression proof.

All four accepted V115-G4 articles were rendered again through canonical validation, using the unchanged report source package and article artifacts. Every source word remains in order; the only comparison normalization joins the observed extraction splits `Y ou`, `Y our` and `Y et`. Raw extracted text is retained.

| Report | Words preserved | Pages before/after | Visual result |
| --- | ---: | ---: | --- |
| Mapping | 1,009 | 2 / 2 | Complete, unchanged layout quality |
| IFS | 1,510 | 3 / 3 | Isolated continuation lines corrected |
| State | 1,129 | 3 / 3 | Complete; sparse final page retained |
| Attachment | 1,487 | 3 / 3 | Isolated continuation corrected |

Root inspected all 11 pages. No clipping, overlap, new blank page, stranded heading or separator was observed. Outputs and receipts are in `.report-dev/pdf-layout-v116-20261208`; the separate root visual record is `.codex-temp/v116-pdf-root-visual.json`. Original PDFs remain unchanged. Synthesis was not rendered because the original run produced no accepted Synthesis artifact.

Independent review accepted the frozen correction without a required change. It verified the installed PDFKit timing and margin restoration, exact old/new assertions, all original input bindings and ordered text, viewed the six affected IFS/Attachment pages, and established that the other five page images are byte-identical to those previously reviewed. Root consumed the complete review and accepts this PDF-only change. The review is `.codex-temp/v116-pdf-independent-review.md` (SHA256 `1feb6b8ff3a797a8f88eea8f43af87d3055ae19dae921d28a3410ae32fb5b71a`).

This is a shared layout correction, not evidence of improved prose or all-five delivery. Synthesis delivery and remaining prose/review problems stay open.
