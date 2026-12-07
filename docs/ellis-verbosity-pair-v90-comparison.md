# Ellis output-verbosity comparison — V90

**Medium verbosity did not produce the clear improvement required to change the pipeline.** It narrowly improved integration and the ending in this pair, while the target remained richer in interpretive connections and rhetorical vitality. Both generated articles preserved the consequential source material. The verbosity experiment is closed on this evidence; no high-verbosity fallback or extra draw follows.

| Article | Words | Independent source assessment |
|---|---:|---|
| [Low: Room for Your Voice](../.report-dev/ellis-verbosity-pair-v90-20261207/calls/01/manuscript.md) | 1,647 | Faithful and meaningfully rich; no consequential omission |
| [Medium: A Peace That Leaves Room for Your Voice](../.report-dev/ellis-verbosity-pair-v90-20261207/calls/02/manuscript.md) | 1,667 | Faithful and meaningfully rich; one small, nonblocking loss of uncertainty |
| [Target](../.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md) | 1,831 | Craft reference; some interpretations exceed the source |

## What actually ran

Two fresh Codex CLI Sol 6.1 xhigh author calls, without API cost limits, completed between 07:46:41 and 07:53:11 UTC on 7 December 2026. Each had a 40-minute deadline, one inference and one completed message. Neither used tools, retried, received an earlier draft, or underwent editing or repair.

Both received the complete current source: 52 answers in 15 situations, including the accurate occurrence-scope clarification retained from V89. Commission, manuscript schema, account/profile, native executable, global/agent instructions, tools and all other model-visible fields were fixed. Independent inspection of the untouched native requests verified that the only substantive difference was `text.verbosity`: low versus medium. Nonidentity transport metadata, including nested turn metadata and field presence, was also equal. No target or example entered either author request.

These are first-author diagnostics, not approved full-pipeline reports. The [prospective protocol](ellis-verbosity-pair-v90.md) required a clear whole-article gain in naturalness, development and emotional force with consequential meaning preserved. A narrow preference or extra length was explicitly insufficient.

## Prose, emotional development and insight

The anonymous craft reader found **no clear whole-article winner**. Medium narrowly beat low for integration and emotional landing. The target offered clearly richer interpretive experience and livelier language. This is a tradeoff, not demonstrated target parity.

Medium connects waiting to readiness and repair: “An explanation can matter without settling everything.” Its ending develops a different meaning of peace: “Peace could become something that leaves you present in the relationship.” Those are useful gains over low's more separate observations and final gathering of capacities.

Both still interrupt the account with explanatory commentary. Low says “These responses should not all be given one motive” and “That contrast matters.” Medium says “Those details distinguish an effort to get relief from evidence that relief actually arrived” and “Your answers do not establish that it reliably gives you the rest or room you need.” The substantive distinctions matter; repeatedly announcing their evidential status makes the writing less immediate.

The target's “Praise can become a promise the protectors now feel responsible for keeping” creates a memorable connection through ordinary experience. Its partial-disclosure dilemma and preparation/criticism relationship also make it feel more interpretively alive. Not every target claim is supported, and its own protector-versus-cost explanations repeat. The lesson is not to copy unsupported motives or mistake confidence for fidelity.

## Richness and fidelity

The separate source reader read all source answers and both complete articles. Neither article invents or reverses a consequential fact, or loses a consequential experience. Both distinguish intended relief from observed effect, speech difficulty from chosen silence, practical information from relational meaning, clarification from readiness for closeness, and asking for help from receiving it. Both retain capable practical waiting despite discomfort, the explicitly separate known-reason interpersonal wait, and enjoyment at one's own pace.

Medium omits that restlessness with unfinished work arose **without knowing why**. It does not assert that the unfinished tasks caused the restlessness; this is a small loss of unresolved quality rather than a blocking misrepresentation. No material overall fidelity advantage was found.

## Variation and test integrity

The independently verified complete model-visible conditions for V90 low match the accepted V89 candidate after qualified identity/time normalization. V89's 1,493-word candidate omitted practical waiting; V90's 1,647-word low article retained it. This is evidence of meaningful variation under unchanged conditions. It is not another generation, a selected winner, or a changed V90 success criterion. It limits causal conclusions from the narrow low/medium difference.

Four focused checks passed, including unchanged comparison inputs and rejection of unrelated source, schema, context and setting changes. The V89 in-memory comparison mutation was not repeated. All 224 preparation bindings, 17 run files, six selected trace files and three anonymous copies were independently verified before and after review. Saved projection hashes match the run receipt. Raw response and private reasoning payloads were not opened, and credential contents were not read or copied.

The terminal record is `.codex-temp/v90-verbosity-terminal.json`, SHA256 `d8acb27db59c21d5694d44dc0992d1a4bdd31d4e66ff8a534f1d1476167f3186`. Independent reports are `.codex-temp/v90-runtime-review-terminal.json`, `.codex-temp/v90-blind-craft.md` and `.codex-temp/v90-source-fidelity.md`. The frozen anonymous mapping was A target, B low, C medium.

## Decision

Keep the pipeline's existing verbosity setting. Close this setting family on the present evidence. One sample per arm cannot establish that verbosity never matters; it does establish that this screen did not meet its predeclared advancement threshold. No pipeline prose improvement or reliable target parity is claimed.

The remaining quality goal is active. The user has been offered the untouched medium article beside the target for optional preference calibration. That feedback is not an approval gate. Before another intervention, reconcile the current complete-source successes with the specific remaining craft gap and the accumulated stopped experiments; do not repeat an old operation under a new name.
