# V86: Codex context preload investigation

Date: 16 November 2026. Read-only investigation of the report runner; no report generation or production change.

The user's context-preload hypothesis exposed a real measurement gap. The built-in Codex prompt renderer includes ancillary agent instructions under the relevant V85 configuration overrides. Those instructions were not included in our saved report-stage prompt files. We have **not** established the complete historical model request or whether the additional context causes the prose problem.

## What was inspected

The pinned Codex 0.163.0 binary is the same binary recorded in V85: SHA-256 `2692c8c7bb2cf8b0aefe638741fc90236f4b824c59578ce84994f9de58200993`. The historical launcher starts a new `exec`, not `resume` or `fork`. It supplies a stage-specific instruction file, a developer containment wrapper, the article input and an output schema. It suppresses environment/permissions context, project documents, web search, apps, plugins, multi-agent, shell, memories, goals, skill search and workspace dependencies. It ignores user config and requests an ephemeral session.

These flags describe intended configuration. Fresh session, no tools and a saved input file do not prove a bare model context. The shared launcher also retains non-API parent environment variables; this alone is not evidence of inherited conversation history.

Codex's built-in `debug prompt-input` renders a model-visible input list without a model completion. Its purpose is documented in the [official CLI reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli). The diagnostic used the historical instruction-file path, exact developer wrapper, exact article input, model/effort and applicable configuration/feature overrides, in the same working directory.

There are material differences: `debug prompt-input` does not accept the historical `exec --ignore-user-config`, output-schema or ephemeral options. The normal-home diagnostic may therefore load user configuration. The empty-home contrasts also change home-based configuration, skills and available local state. They are diagnostic contrasts, not historical request replays. The renderer returns an input list; it does not expose separate request instructions, tool definitions, response schema or server-side additions. In particular, the stage's `system.md` is not in that returned input list.

## Observations

All three successful renders preserved the supplied article input byte-for-byte as the final message text. Counts below are JavaScript string lengths of other input text, including the intentional developer wrapper; they are not tokens, exclusive contamination counts or a measure of causal effect.

| Built-in diagnostic | Other input text | Global AGENTS | Skills catalog | Agent role/mode and collaboration mode |
|---|---:|---|---|---|
| Existing Codex home | 13,625 characters | Present | User and bundled skills | Present |
| New empty Codex home | 6,071 characters | Absent | Bundled skills | Present |
| New home, skill instructions/bundled skills disabled | 3,996 characters | Absent | Absent | Present |

The existing-home output includes the global delegation and retry-ledger rules, a catalog containing orchestration and other unrelated skills, and agent coordination instructions. It does not show the long conversation's report-design history. The global rules match the contents of `C:/Users/jwmcg/.codex/AGENTS.md`; moving to an empty home removed them in this diagnostic.

Disabling `skill_search` did not suppress the skill catalog. The documented `skills.include_instructions=false` and `skills.bundled.enabled=false` controls, applied together in the last diagnostic, removed that catalog. The official [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference) distinguishes automatic skill instructions from other skill settings. We have not isolated the individual effect of each of those two controls.

Agent role/mode and collaboration-mode instructions remain even in the reduced diagnostic. We have not established a supported way to remove them or whether an actual `exec` invocation adds exactly the same text. No safety settings or machine-wide instructions were changed.

## What this changes about the earlier evidence

“Clean handoff” established separation of report data and private planning in the supplied handoff. It did not establish isolation from Codex's own ancillary instructions. Future claims of a bare writing context need direct verification of that separate layer.

The old controlled pairs still describe what happened under their recorded launch configurations. A common, unmeasured context layer could help explain why changing the report-facing prompt repeatedly had limited effects. That is a hypothesis, not a demonstrated causal explanation. Extra operational text may have little effect on prose; only a writing comparison can answer that.

V62 already removed the structured output/attribution/formulation-request package and used a neutral manuscript wrapper, without meeting its prose-gain criterion. It was a bundled change, not a schema-only experiment, and did not isolate ancillary context. The present finding is not a reason to rerun that same intervention under a new name.

Nothing in this investigation establishes that the target had a cleaner context. Its original generation conditions remain unknown. Nor does the investigation show earlier conversation leaking through prompt caching, or establish the same issue for the OpenRouter Luna runs.

## Recommended next boundary

Before another prose redesign, qualify a reduced-context CLI configuration using supported controls and inspect the resulting context. Keep any unavoidable runtime instructions explicit. Keep the report commission, evidence, model, effort, output format and review criteria fixed for a bounded current-versus-reduced-context writing comparison. Assess naturalness and repetition separately from consequential loss of richness or insight. If a verified context reduction produces no meaningful prose gain, that weakens this explanation; do not turn the negative result into another collection of synonymous writing directions.

This investigation did not implement that runner change or launch that comparison. It did establish that an empty home alone is insufficient and that the skills catalog has a distinct control. It did not qualify a completely bare or authenticated replacement execution environment.

## Execution limits and retained evidence

The first built-in render failed on local profile/temp access before producing output. The normal-access retry succeeded; both are preserved. The two empty-home renders succeeded without that retry. No report-model inference was requested.

A separate exact-command capture through a local HTTP receiver was rejected by automatic approval review before execution because of the proposed handling of sensitive report input. No receiver started, no request was sent to it and there is no captured wire request. The proposed script is guarded against execution. We continued with the built-in renderer and retain its limitations instead of treating the blocked method as evidence.

Relevant files:

- `.codex-temp/inspect-context-v86.mjs`: built-in renderer driver.
- `.report-dev/context-preload-v86-20261116/{existing-home,existing-home-access,empty-home,empty-home-no-skills}/`: launch records, results, stdout and stderr.
- `.codex-temp/v86-context-result.json`: observations and selected evidence hashes.
- `.report-dev/ellis-deletion-screen-v85-20261115/calls/01/launch.json`: historical command being investigated.
- `.codex-temp/run-reference-pair-v73.ts`: shared command and environment preparation.
- `.codex-temp/manuscript-first-v62-result.json`: earlier manuscript-package comparison.

The production pipeline and historical run archives remain unchanged. The writing-quality goal remains unmet.
