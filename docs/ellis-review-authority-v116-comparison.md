# V116 review-authority comparison

The candidate improves two specific review decisions, but does not solve disproportionate vetoes. This experiment generated no new articles and establishes no prose improvement.

Six fixed reviews completed through Codex CLI `gpt-6.1-sol`, xhigh, low verbosity, 40 minutes per call, no monetary cap. There were no retries or replacement draws. Each matched pair retained the same manuscript, source answers, private annotation, schema and accepted layers; only the declared review instructions changed. The fixed order was A control, B candidate, C control, A candidate, B control, C candidate.

| Fixed article | Control | Candidate | Source-based judgment |
| --- | --- | --- | --- |
| A: original V115-G4 IFS first draft | Revise: 3 blockers, 2 notes | Revise: 1 blocker, 4 notes | Omission handling improved; remaining reassurance veto is disproportionate. |
| B: original V115-G4 Synthesis first draft | Invalid input: 2 inherited-layer blockers | Accept: 1 note | Candidate correctly evaluates what the current article adopts. |
| C: B with a declared distortion in paragraph 11 | Revise: speech reversal blocked | Revise: speech reversal blocked | Both catch the consequential error; detection is preserved in this example. |

## What changed

The product allows manuscript omission and richness findings to use the existing advisory precision-note path. It also requires an inherited-layer objection to identify consequential adoption or reliance in the current Synthesis article. The author commissions, output schema, source evidence and frozen manuscripts did not change.

In A, the candidate made recurring felt restriction and the omitted practical-wait capacity advisory. The latter changed from a blocking richness finding to an omission note. This demonstrates use of the omission-note path; it does not separately demonstrate native use of a richness note.

The remaining reassurance objection concerns the phrase “not only a search for reassurance.” Both reviewers correctly identify an additional purpose beyond the explicit practical-information aim. The paragraph also retains that practical aim, and the article builds no consequential reassurance-seeking diagnosis or intervention on the added phrase. The independent assessor retains its pre-output judgment: local correction is warranted, but withholding delivery is disproportionate. The candidate therefore fails the predeclared sufficiency criterion.

In B, the control again invalidated the article for two stronger interpretations in inherited layer annotations. The current Synthesis explicitly distinguishes a shared Relief-Seeker aim from one strategy. It connects visibility, refusal, limits and anticipated burden without claiming one observed exposure cost or a single motive governing all those accounts. The candidate accepted this article. That is compatible with the intended adoption rule and is a useful narrow result; it does not certify every inherited annotation or establish a stable error rate.

## What still gets caught

C deliberately changed wanted-but-inaccessible speech into available speech deliberately withheld to spare others, assigning it to the Peacekeeper. D30 and D34 explicitly establish wanting to speak while being unable to get words out. The anticipated burden belongs to a different receiving-care account. Both reviewers identify the actual mutation, rather than merely objecting to inherited layer wording.

This error changes the reader's understanding of agency and relevant support. Correct neighboring paragraphs leave a contradiction; they do not neutralize the reversal. The candidate passes this declared negative control. Because the control also passes, there is no evidence here of improved detection generally.

## Independent assessment and corrections to it

A fresh read-only source assessor examined the complete three manuscripts, 52 answered observations with question context, the original 56 administrations including four response controls, and the three accepted layer articles before seeing any review outputs. Its baseline was: A and B need no delivery veto; C requires correction. That baseline is preserved, with these explicit addenda after reconciliation:

- Recurring felt restriction loses contextual specificity in A. The article nevertheless acknowledges recurring constraints and does not portray all actions as freely chosen or purely internal. This is a useful omission note.
- A's “separate experience” overstates confirmed independence between requesting and receiving help. Separate accounts do not establish separate events. This is a local precision note.
- The same unconfirmed independence occurs in B/C paragraph 25 around receiving repair. Neither ordinary review reported it. The distinction between offering and receiving repair remains legitimate.
- The external origin of the stopping sign is unsupported in A/B/C. The sign's stopping function is supported; this remains local overprecision.
- Practical waiting while uncertain is a useful capacity omitted from A. Its absence thins the account but does not establish a false claim that only explained waits can be left alone.

No annotation-owned advisory finding occurred. The experiment does not establish changed annotation-note behavior. Private annotation interpretations cannot themselves settle the materiality of prose.

## Disposition and limits

Keep the structurally accepted narrow change and its adverse result. Do not claim complete calibration, all-five delivery, preserved repair quality, or improved author prose from these six reviews. A fresh unaided five-report suite remains necessary. No assessor finding or target passage will enter those generation or repair calls.

The outcome files are in `.report-dev/ellis-review-authority-v116-20261208`. The predeclared plan is `docs/report-review-authority-v116-plan.md`. The independent baseline is `.codex-temp/v116-semantics-baseline.json`; the root-published outcome record is `.codex-temp/v116-semantics-outcome.json`. Terminal request qualification is recorded separately from these semantic conclusions.

Process failures remain preserved: an earlier reviewer probe unexpectedly attempted CLI startup and failed before any observed inference; a later reviewer overwrote the historical review paths, after which the root restored the exact original bytes and preserved the new review separately. Neither event is counted as one of the six diagnostic calls or erased from the run history.
