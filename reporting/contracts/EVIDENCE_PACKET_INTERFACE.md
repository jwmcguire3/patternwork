# v7 report boundary and derivation contract

## Current authorship route

MAP, IFS, PV, ATT and SYNTHESIS use source-authored composition. The normal route is manuscript → private source annotation → independent source-aware review. The active policy is `source_authorship_all_lenses`; formulation, presentation and composition-admission stages are not inputs to this route.

The author receives the report-specific projection of the complete answered source: exact questions, selected text, basis, contextual conditions and explicit response/comparison/sequence links. The projection contains no prewritten formulation, presentation plan, proof commentary or unanswered-item inventory. Mapping uses its available Mapping record; later reports use their complete current record. Missingness and the complete canonical source remain available to the annotator and reviewer. Synthesis additionally receives the exact accepted IFS, PV and ATT manuscripts described below.

Each author receives its own report commission. IFS has dedicated annotation and review prompts; the other reports receive the shared section and their own lens from the common annotation/review prompts. Manuscript repair uses the dedicated source-repair commission. Historical formulation, narrator and presentation prompt resources remain in the source package but are not composed into current source-authored requests.

The public article is a portrait of the person's behaviors, motives, relationships and capacities through its report lens. Questions, answers, source occurrences and evidential reasoning remain private working material, not a public narrative of events or the assessment. Concrete behavioral detail and warranted interpretation remain essential. Scope follows the meaning of a claim and its supported conditions, not grammatical tense: present-tense portrait writing does not itself claim habitual frequency or recurrence across distinct events. The author, annotation, review and repair roles preserve this separation without removing genuine uncertainty or inventing motives, chronology or global traits.

The author returns a Markdown article in the single `manuscript` field. Annotation registers source-supported claims, actual manuscript names, relationships, applicable Exile warrants and exact passage links. Annotation cannot rewrite the manuscript. The canonical draft retains its exact manuscript string; the renderer applies layout and the application's standard nonclinical footer.

A `source_annotation` envelope binds the actual author and annotation attempts, manuscript digest, source/rules, authored graph, reference-compilation receipt and deterministic anchors. The compiler derives reference closure and incidence; it does not approve an interpretation. The annotation schema reuses the graph portion of the formulation schema without meaning units or plans. A graph reference or matching identifier is not semantic proof.

## Source and runtime responsibilities

The canonical `patternwork-router-evidence-v1` envelope is retained. PWQE 5.1 supplies the current questionnaire and routing source. The adapter validates the current packet against the actual source and schema before preparing report input. New observations do not require a structural-summary hit. An old saved assessment is not implicitly compatible with a changed source release.

Authenticated application storage supplies the immutable packet. Provider projections retain the relevant answered observations, authored text, basis, scope, episode/step relationships, comparisons and actual conditions. They exclude respondent identity fields, private notes and authentication data under the pinned provider-data policy.

The report manifest binds the reporting resources separately from the router source. A content hash detects drift; it does not authenticate a browser packet, establish respondent identity or grant production approval. Local fixture and diagnostic paths must not become production routes for arbitrary packet, accepted-layer or review-receipt injection.

Runtime performs structural validation, binding, review acceptance, canonicalization and release separately. A structurally valid manuscript or annotation can still contain an unsupported interpretation, a material omission or poor prose. The source-aware reviewer evaluates the complete source and continuous article, including unmapped assertions and uncited source material.

## Claims, names and relationships

The schema represents interpretations, not classifications of people. Arrays of psychological findings have no count or theoretical-balance quota. Empty name and relationship arrays are legitimate. A portrait may omit unknown fields; it does not need a fear, benefit, cost, body signature, biography or Exile link for every part. Self is expressed as a capacity or interpretation, not a part-role enum.

Names may be creatively generated for source-supported interpretations. This questionnaire release does not collect user-authored part names. Names must not be represented as the respondent's own wording or as separately observed psychological objects. Supporting a later user rename requires its own stored presentation decision.

Claims may depend on other claims only through an acyclic graph retaining the relevant source leaves and counterevidence. Settled claims cannot depend on open or unassessed premises. The reference compiler normalizes declared reference sets and derives closure and incidence; it does not select premises, alter assertions or guess missing references. Unknown references, duplicate definitions, cycles, lost counterevidence and source/privacy defects remain errors.

A sequence reference must identify a supplied sequential relationship. Its existence alone does not establish a psychological handoff or job change. Recurrence requires distinct recalled occurrences, not multiple questions about the same experience. Supported themes, relationships and within-person comparisons remain possible without claiming independent recurrence of one entity.

Relationships link named endpoints through a warranted relationship claim. Merely naming two parts does not establish a relationship. An open relationship hypothesis remains an open claim rather than an asserted graph edge. Exile interpretations require the substantive warrants in the active IFS annotation/review contract, not shared evidence or matching identifiers alone.

## Synthesis

Synthesis uses the current underlying answers and the exact accepted IFS, PV and ATT layers from trusted application storage. Original answers are the primary factual authority; accepted layers are interpretations of that shared source, not independent observations. Layer identity includes report type and local entity ID. Bindings cover the exact draft and annotation, snapshot, evidence and reporting release.

The author receives accepted layer manuscripts with minimal origin labels. Private annotation/review inputs retain the layer artifacts needed to check names, relationships, conflicts and provenance. A new source-supported synthesis interpretation is allowed; the author need not reproduce each layer's order or blind spots. Same-event integration, across-context comparison and between-lens differences remain distinct.

Name or identity conflicts require semantic resolution, not string-based merging. An inherited interpretation that is invalid against the original source requires upstream correction; acceptance of an earlier layer is not permission to amplify its error.

## Review and repair

The current policy allows two semantic repair passes after the initial review, with at most one format correction for each stage/pass. The normal successful report uses three model calls. The pinned policy and runtime enforce call limits; a failed or incomplete provider response cannot count as a finished short report. No source evidence may be added during repair.

The reviewer assesses source fidelity, richness and prose. A blocking objection must locate a consequential problem and explain how it changes the reader's understanding. Creative names, warranted interpretations and comparisons, and purposeful recaps remain allowed. Lexical matches and citation incidence are inspection cues, not vetoes. A precision note does not itself block delivery or require an automatic repair loop.

A manuscript revision uses the complete source, previous manuscript and source-bound repair brief. Review advice is criticism, not additional evidence. Repair recomposes affected passages and necessary transitions while preserving unaffected wording, development, emotional stakes, detail and insight. It can restore genuinely missing substance. Corrected uncertainty belongs in accurate reader-facing meaning, not a public explanation of the review process.

A changed manuscript receives fresh annotation and review. An annotation-only repair retains the manuscript and receives fresh review. Unchanged rejected output cannot acquire approval through bookkeeping correction. Review-format correction preserves the criticism and failed judgments; it cannot turn a source-invalid judgment into acceptance.

Review receipts bind the exact current artifact and source. Changes invalidate their applicability; saved validation is not an oracle for future reports. Invalid input or exhausted repair limits return a failure rather than silently delivering an unaccepted report. Separately declared development corrections retain their historical baseline and are not fresh unaided reports.

## Qualification limits

Source integrity, local tests, provider execution, source fidelity, prose quality and PDF delivery are separate claims. Provider schemas expose the supported structural constraints; full local validation remains authoritative after wire projection. Local checks alone establish neither live-provider qualification nor improved prose. Production activation still requires its separate authorized qualification and release process.
