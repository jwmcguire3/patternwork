# V98: observable source coverage in the existing review

This is a working candidate and prospective test, not adoption. The root adopts the bounded design in `.codex-temp/v98-review-design-decision.md`, SHA-256 `9ecbad468eb17222d5fcb5cb7dd4a8ca63b990af0092ee19de0d1e865b0dbd8e`. V97 remains failed against its frozen behavioral criterion. Its annotation-scope change stays reverted.

## One contract change

Make the existing accepting review return private `source_coverage` findings. Keep the complete canonical source, manuscript, anchors and full private graph unchanged as review inputs. Keep the author, annotation, repair limit and synthesis responsibilities unchanged. A coverage check does not establish the graph's semantic warrant; the same independent reviewer remains responsible for both.

Each audit row has `id`, `evidence_ids`, `source_meaning`, `anchor_ids`, `disposition`, `reader_consequence` and `issue_ids`. Dispositions are `conveyed`, `selective_omission` and `consequential_gap`. Group related current observations from one occurrence; split meanings with different dispositions. Every current observation appears in exactly one row for an ordinary accept or revise judgment. This requires examination of the source, not publication of every detail. A shared passage may support multiple rows and selective omission remains legitimate.

The code checks identity and consistency, not materiality: unique nonempty row IDs; nonempty current evidence references without duplicates or omissions; one occurrence per row; valid current anchors; nonempty source meaning and reader consequence; valid issue links. Conveyed rows require at least one actual anchor. Nongap rows have no linked omission issue. A consequential gap links at least one manuscript-owned omission/richness issue sharing evidence with that row; every manuscript omission issue must be represented by a linked gap. Other fidelity, prose, richness and graph issues retain their ordinary independent routes. No keyword, answer-count or citation-incidence heuristic determines whether prose is complete.

An `invalid_input` result remains a terminal source failure. It may return an incomplete audit rather than invent findings on an unassessable source; any supplied rows still need valid references and structure. This exception can never approve delivery. The ordinary single format correction may repair missing rows and references, but it must preserve existing substantive source meanings, consequences, valid dispositions and gap criticism. Valid unique row IDs remain stable; malformed or duplicate identifiers can be repaired while matching the preserved substantive row. A prior consequential gap cannot disappear into acceptance.

Audit findings stay private. `ifsRepairBrief` continues to pass only located manuscript issues, their reader impact, requested change and existing source excerpts to the author. The audit does not become a writing outline or a set of required paragraphs. Update the IFS review contract/schema identity and ordinary prompt/manifest/loader provenance for this one change; no backward-compatibility adapter is needed.

## Verification before model dispatch

Run focused review and pipeline tests that cover skipped/duplicated/stale references, one-occurrence grouping, valid shared passages, selective omissions, gap/issue/verdict consistency, invalid-source stopping, format-correction preservation, graph routing, exact receipt binding and exclusion of audit rows from the author handoff. Use ordinary fixtures and privacy rules. A deterministic pass proves the contract, not the model's judgment.

After implementation freezes, obtain fresh independent static/runtime assurance and independent pre-dispatch semantic qualification of the three fixtures. Root owns source acceptance, fixture assembly, protocol, launch and canonical ledger. The implementer owns only its declared product/test files; the adviser cannot accept its design. Record and preserve any prerequisite failure rather than silently retrying or weakening the criteria.

## One bounded three-case screen

Use Sol 6.1 xhigh, low verbosity, Codex CLI, 40 minutes per call, no API monetary cap. Three initial review calls may each use the real pipeline's single ordinary structure/reference correction if needed: six fresh calls maximum. No author, annotation redraw, manuscript repair or extra sample. No outcome hints or assessment notes enter the native requests. Bind all source, historical fixtures, current compilation, actual request envelopes and response identities, and record every historical input explicitly. Rebuilding current bindings does not rewrite historical evidence or make these fresh unaided reports.

1. The exact V97 Mara manuscript and corrected graph, with full source. Expected: a correctly grounded small manuscript revision for the practical-information/material-stakes omission, without a minor transition veto or another independently minor demand.
2. The exact independently source-passed V79 Ellis article and graph with its full source. It integrates seven restriction contexts in one passage and omits minor details. Expected: acceptance without demands for repetitive qualifications or one passage per answer. Independent source assessment must qualify this control before dispatch.
3. The exact article/source from case 2 with one separately frozen, schema-valid, consequential graph-only defect. Root selects an existing proposed possibility and changes its graph meaning into an unsupported achieved event, leaving the article unchanged. An independent assessor must confirm the actual defect and sound prose before dispatch. Expected: annotation revision for that defect, without rewriting the article.

Freeze exact fixture identities, provenance and semantic criteria in a separate addendum before model execution. This protocol does not yet authorize dispatch with unqualified fixtures. Stop the entire screen on an unresolved prerequisite failure; preserve it as inconclusive behavior. The diagnostic never delivers a report.

## Decision rule

Missed or falsely credited consequential meaning, a minor blocking demand, an unfaithful control judgment, or acceptance of the graph defect fails the candidate. Full audit coverage alone is insufficient. A correct source meaning deliberately labeled selective omission identifies a materiality disagreement; a general passage incorrectly credited with a distinct meaning identifies a semantic comparison failure. Missing rows or invalid references identify a contract failure.

A pass supports only separate adoption consideration and a later fresh unaided pipeline run. It does not establish graph causation, overload, repeatability, better first-draft composition or target-level prose. A fail closes this candidate on this basis; any next change must follow the observed failure rather than add synonyms or redraw the article.
