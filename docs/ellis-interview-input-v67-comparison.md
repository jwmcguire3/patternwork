# Ellis: readable author input, V67

Status: the experiment did not meet the prose target. The first and repaired manuscripts completed, but a runner defect stopped the full pipeline before final review. No completed report or PDF was delivered by this run.

Decision: not adopted. V68 restores the simpler complete source-record input. The exact V67 implementation remains in the failed run's runtime snapshot, with its tests also retained under `.codex-temp/v68-retired-interview/`. Its contradictory relative craft judgments do not establish a benefit that justifies keeping the conversion.

## Change and reason

The IFS author receives the complete questionnaire as readable questions and selected answers, with the context needed to understand their relationships. The underlying source record and the canonical evidence supplied to annotation and review remain unchanged. The author commission, existing other-case excerpt, output schema, model and ordinary repair path also remain unchanged.

The change removes the generic stage-input introduction and the repeated machine classifications from the author's presentation. It does not summarize the answers, prepare interpretations, select a smaller evidence subset, or add a model stage. Questions, answers, shared administrations, meaningful sequence, comparisons, referents and uncertainties must survive the deterministic conversion. The same view is used for normal manuscript repair.

This tests whether the source interface encourages the author to adjudicate evidence instead of composing a portrait. Prior representation tests changed meaning notes, and the plain-Markdown test changed the output assignment. Neither tested a complete readable questionnaire as the author's case input. This remains a hypothesis: V64 achieved a stronger arc from classified JSON, and the model may recreate the same explanatory pattern from either presentation.

The V66 reference proposal is closed. Its single source repair passed the consequential fidelity standard but failed independent craft qualification. Neither the original nor the repaired complete Mara article qualified as a target-level example. They are not being installed or fed into this run.

## Test fixed before generation

First verify the conversion against complete Ellis and Mara source records and behavioral fixtures. It must preserve exact authored questions and selected text, relevant relationships, uncertainty and privacy. Confirm the actual generator sends the readable view only to the author while retaining the original annotation and review contracts. A test that still tries to parse the author's prompt as the old JSON input must be corrected, not treated as a product regression or bypassed.

The offline capture through the actual generator preserved Ellis's 52 answers across 15 situations and Mara's 49 answers across 16 situations. Their underlying source records are identical to the previous records, and the author commission is unchanged. Five new projection tests join 48 affected integration tests; all 53 pass. The one generator test that assumed JSON input now checks exact questions and answers and the removal of the old stage wrapper. An initial implementation also repeated the source classifications as sentences; that duplication was removed before freezing the candidate.

Independent review then found a real converter defect that the initial tests missed: a valid D78 return could carry the earlier D08 answer that the first response had not helped. The converter rejected that combination, while a synthetic test incorrectly set its flag to false. The correction accepts the actual packet and states the return's order without inventing a causal explanation. A regression now builds the packet through the questionnaire router instead of assuming the flag. The rejected preparation and reproduction remain archived; no model call used that version. Ellis and Mara's readable inputs are unchanged by this correction.

The same independent review also found that reconstructing sequence endpoints from all actions in a step could turn an ambiguous reference into an assertion about both actions. Sequence notes now use neutral temporal positions; the exact questions and their reference notes preserve the alternatives. A second actual-router regression covers this. The heading for a wait with an explanation is now neutral about whether the explanation was believed, and the introduction retains the source's rule that only explicit comparisons establish whether occasions are the same or different. Both rejected preparations remain unexecuted. The final version passed independent identity, source-preservation and first-dispatch checks before the live run.

Then run one fresh Ellis report through the actual generator with Codex CLI Sol 6.1 xhigh, subscription login, no API cost cap, and the normal unaided review/repair path. Preserve the first manuscript and final article unchanged. Check stored artifacts and actual PDF export separately from literary and source judgments.

Compare complete first and final articles against G3, the best G2 delivered article, and the complete target. Keep prose naturalness and rhythm, emotional progression and ending, richness and insight visible as separate judgments. A fresh source assessment must identify consequential reader-meaning errors rather than require verbatim wording, exhaustive inventories or proof commentary.

Success requires target-level composition in the first manuscript, retention through ordinary review and repair, and no consequential loss or invention. Continued observation–gloss–qualification–recap composition would disconfirm the proposed presentation remedy. Greater fluency obtained by dropping meaning would also fail. A strong first manuscript degraded by normal repair would locate a narrower problem for the next change. One sequential sample cannot establish general reliability or uniquely identify the cause.

## Reporting limits

Execution success, source fidelity, craft, and the resulting adoption decision will be reported separately. A successful model review is not evidence of target parity. A faulty test must be surfaced with the affected claim and surviving evidence identified. Historical source, prose and PDF failures remain in the V65 comparison record.

## Observed result

The author produced a 1,573-word first manuscript. Annotation completed without a correction, and the ordinary reviewer requested one manuscript repair covering four source issues. The resulting 1,556-word revision restored the felt restriction in overload and practical waiting, bounded claims about external pressure and praise, and narrowed what the own-paced enjoyment established. No human edited either manuscript.

Independent full-source assessment rejected the first manuscript for one consequential omission in the demanding-day account, then accepted the entire revision against all 52 answers. Its threshold did not classify all of the normal reviewer's four findings as independent delivery vetoes. This source acceptance is scoped to the exact repaired manuscript, not a completed pipeline artifact.

The first blind reader preferred the new first manuscript to both G2 and G3, while keeping the target ahead. A second fresh blind reader preferred G3 and G2 to both new manuscripts, and narrowly preferred the new first draft to its repair. Both found the target stronger in cumulative development, rhythm and ending. The repair's more restricted positive closing also reflects removal of claims the source did not support; that loss cannot simply be counted as lost warranted insight. These judgments do not establish a reliable prose gain from the readable input, and neither version meets the target. The favorable first ranking is not the overall result.

The fifth call, a new annotation of the repaired manuscript, encountered two native connection retries. Codex then returned a final response, emitted `turn.completed`, and exited with code 0. The test runner had latched its failure flag on an earlier `Reconnecting...` notice and rejected the completed native turn. The outer run therefore exited with code 1, before annotation validation and final review. The initial author and repair evidence remains usable; native annotation completion is not a substitute for the missing validation or final review. No final canonical report or PDF was generated, and the historical run remains failed.

Evidence: `.codex-temp/source-pipeline-v65-ellis-20261113-g4c-interview-terminal.json`, `.codex-temp/v67-g4c-first-craft-review.json`, `.codex-temp/v67-g4c-repaired-craft-review.json`, `.codex-temp/v67-g4c-source-review.json`, and `.report-dev/ellis-source-pipeline-v65-20261113-g4c-interview/`. The runner's transient-error classification must be corrected before the next native run. Its correction will not turn this archived failed run into a successful delivery.
