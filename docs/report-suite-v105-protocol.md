# V105: source-authored report suite

This work implements the user's request to correct the other reports, run them, and assess them. The accepted V104 IFS article is a historical example, not evidence that the other report types already work.

## Product change

All five reports use the same active sequence: manuscript, private source annotation, full-source review. MAP, PV and ATT each have a short author brief for their own purpose. IFS keeps its existing author, annotation and reviewer prompts. Common non-IFS annotation/review prompts supply only the shared instructions and the current lens. No formulation, presentation plan or admission stage precedes writing. All drafts bind the exact manuscript and annotation.

MAP reads Mapping answers. IFS, PV and ATT read Deepening answers. Synthesis reads original Deepening answers plus the exact accepted IFS, PV and ATT manuscripts and minimal origin/label descriptors. These layers interpret the same evidence; they are not independent corroboration. Private graphs stay outside the writer input. Synthesis annotation and review receive the private layer graphs as well as their manuscripts. Layer identity is the pair of report type and local entity ID; saved layer drafts are never renamed. Exact draft, annotation, evidence, snapshot and release bindings are checked. Materially wrong inherited meaning stops for upstream correction; source-derived errors need not falsely name a layer. Sparse layer references impose no per-lens citation quota.

Equal inherited labels may coexist in Synthesis when every colliding entity exactly matches its current accepted origin by canonical qualified ID, label, kind and role, and the origins are different layers. This narrowly replaces the earlier within-article uniqueness restriction: the source reviewer judges whether the prose actually confuses the meanings. Ordinary label uniqueness still applies to other reports, new entities, same-layer collisions and spoofed identities. A label alone never merges entities, establishes provenance or grants acceptance.

Each report retains one format correction per stage/pass and up to two semantic repairs. Manuscript repair requires fresh annotation and review. Annotation repair retains the manuscript. An editorial objection must identify a substantial, clearly explained consequence for what the reader understands. Grounded interpretation, creative names, comparisons and purposeful recaps remain allowed.

## Fresh run

Use the original Ellis assessment at `.report-dev/prompt-evaluation-20261019/inputs/ellis-assessment.json` through the real generator and validators. Run MAP, IFS, PV, ATT, then SYNTHESIS. A fresh IFS is necessary because the revised source bindings prevent silently reusing or resealing V104. Synthesis requires all three layers to be accepted. Independent completed reports remain available if another type fails; dependent Synthesis must not proceed with rejected layers.

Every live model call uses Codex CLI `gpt-6.1-sol`, xhigh reasoning, low verbosity, a 40-minute per-call timer and no API monetary cap. Keep the application output limit and existing bounded repair limits: at most 18 reachable fresh calls per report and the shared generator ceiling of 32. No OpenRouter call, response replay, target excerpt, prior candidate, human repair or outside reviewer feedback enters an ordinary live run. A failed run is retained; any correction and continuation must be declared separately, never relabelled as an uninterrupted success.

Reuse the qualified native transport's full request-envelope verification and selected public lifecycle evidence. Bind the actual model, stage request, schema, source and report type. Preserve all unrecognized transport fields in comparison. Never read credential contents or private reasoning/native response payloads. Use the existing corrected isolated PDF environment, including Git, and an async CJS-compatible entrypoint. New runner checks must be separate from immutable historical runners.

## Assessment and stopping rules

Check each completed report against its actual source and its lens purpose: consequential detail, emotional stakes, warranted connections, capacities, useful possibilities, distinctions between aims and outcomes and between separate experiences. Assess natural prose, unnecessary explanation, emotional progression and ending without treating length, citation counts or a phrase list as quality proof. Judge Synthesis for new supported relationships and differences, not mere concatenation or a mandatory theory quota.

Read the complete Ellis IFS target `.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md` as a craft benchmark. There is no established same-lens target or prior saved output for MAP, PV, ATT or Synthesis; report that limitation and do not demand IFS content from them. Compare the fresh prerequisite IFS to V104 as an additional observation, not a causal author-prompt experiment because those prompts are unchanged.

After implementation freeze, obtain fresh independent review of the source/identity/repair integration and runner evidence. Assess actual final manuscripts independently for source fidelity and craft; inspect canonical PDF text and pages if produced. Passing application review is not proof of good writing. Source hashes establish identity, not meaning. Local implementation progress may be committed; no push, production activation or deployment is included.

If an ordinary run fails, preserve its calls and located objections. Distinguish a material manuscript problem from annotation, schema, transport or assessment failure before proposing a fix. Record decision-relevant attempts and failure streaks in `RECOVERY_STATUS.md`; consult a fresh read-only diagnosis before a third same-family setup failure or no-progress cycle. Avoid rerolling an unchanged report for a more favorable sample.
