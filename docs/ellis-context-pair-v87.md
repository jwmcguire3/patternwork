# Ellis V87: current versus reduced ancillary context

Prospective protocol, 16 November 2026. User-authorized Codex CLI Sol 6.1 xhigh comparison, no API monetary limits. This is a first-author comparison using the real current author request; it is not a full pipeline run or a production change.

## Question and exact contrast

Does removing the automatically included skills instruction catalog improve natural prose while preserving substantive richness and warranted insight?

Use the same signed-in Codex home, binary, environment, source, commission, developer wrapper, response schema, working directory, model, reasoning effort and ordinary request settings. The sole treatment setting is `skills.include_instructions=false`. The control uses the unchanged current settings. Both retain the same global AGENTS instructions, collaboration and agent-role instructions, and tool definitions. “Reduced” does not mean bare. No supported same-home global-AGENTS switch was established; changing home would change authentication/local state and had already changed other context in V86. This smaller contrast prioritizes keeping everything else fixed.

The complete first-author request is the frozen G9 request at `.report-dev/ellis-source-pipeline-v65-20261114-g9-repair-directions/calls/01/`. Verify that its system text matches the live source-authorship 3 commission and that its input contains the exact complete source record, 52 answers across 15 situations. Both arms receive that request without a prior article, presentation plan, other-case example, target article or editorial additions. Source-input SHA-256: `8cb7f1875f0eb9499ec067653ad309bccbf16f92ef83b01d6055cc7583558caf`; system-file SHA-256: `e7ec386d0819968fa8a2c500622d4ffc3ac253195784b6313355bab5a18bd5d9`.

## Context verification

One harmless native preflight has completed through the existing ChatGPT login and pinned CLI. Its built-in local rollout trace records the actual `response.create` input, model, effort and response schema. It confirmed the stage's base instructions, developer wrapper, skills catalog, global AGENTS and agent instructions, plus tool definitions. It made no endpoint change or credential copy. Trace files are in a newly access-restricted temporary directory. No credential/header fields were observed in its recorded payloads. This supported native method is separate from the V86 local-receiver method, which was rejected before execution and remains guarded.

A non-generating same-home renderer comparison of the actual author input removes exactly one skills instruction block: 7,785 characters, SHA-256 `af3604224f771f7eb2dfbf05264f26c34418aba8ea5f25fe5139ee48f9b60e1f`. All other rendered instruction text, roles and content kinds match. See `context-verification/result.json` under the V87 run root.

The first renderer comparator incorrectly required fresh message IDs and creation timestamps to match. It failed before authoring. The original comparator and both unchanged outputs are retained. The corrected comparison excludes only validated message IDs and message-metadata turn IDs/creation times; it removes the matching `host_skills.instructions` content-kind entry together with the skills text. No text, role, ordering, slot-count or other context difference is normalized away. The saved evidence was reassessed without rerunning either renderer.

For both author calls, capture the native local request trace. Preserve the original trace privately and save a request projection excluding top-level client telemetry and prompt-cache identifiers. Validate the expected request fields and reject unknown fields. Compare the full remaining requests, including source, system text, response schema, reasoning settings, tool definitions and other context. Permit only the specified skills-block removal and its matching content-kind entry, plus the narrow fresh-ID/time exclusions above. Retain IDs and timestamps in the original trace. The base-instructions text may equal the supplied file exactly or differ only by terminal whitespace trimming, but it must be exactly identical between arms. Do not accept changed words or internal whitespace.

If actual request evidence shows another substantive difference, record the outputs but mark the pair invalid for the intended causal comparison. Renderer success alone is insufficient. No uncontrolled context should be silently ignored to obtain a passing comparison.

## Calls and stopping rule

Exactly two fresh writer calls, current then reduced, through Codex CLI `gpt-6.1-sol`, `xhigh`, existing ChatGPT authentication, no API keys or dollar caps, and a 40-minute per-call deadline. The earlier harmless transport preflight is separately counted as one setup inference, not an author sample.

Keep each first output untouched. No editing, repair, replacement samples, retries or adaptive prompt changes. A failed or poor first output remains evidence. The second arm may still run after an ordinary output failure, but any unresolved input/runtime-integrity failure stops dependent execution. Existing call directories must not be restarted. Require fresh threads, one completed inference per arm, no tool use, no replay/reconnection, exact output binding and the existing manuscript/privacy checks. Preserve raw outputs and failures.

The wrapper does not retry. The pinned CLI can reconnect automatically; prevention has not been established. Any such recovery invalidates the observation and stops further dispatch. Two permitted writer-process invocations alone do not prove two inference attempts: count and validate the actual native trace before treating either output as an accepted sample.

Freeze the protocol, request material, runner and verification basis before author calls. Independent preflight review checks the experiment and harness; independent terminal review checks the actual evidence afterward.

## Comparison and decision rule

Compare both complete untouched manuscripts and the complete target at `.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md`. Give a fresh craft reader anonymous articles without condition labels or the preload hypothesis. Ask for comparative judgments and concrete passages on naturalness, rhythm, repetitive explanation/commentary, emotional development, ending, richness and insight. The target is a craft reference, not a factual gold standard; it was written by the same model, and its original prompt is unknown.

Separately check both new articles against all 52 answers and 15 situations. Preserve consequential emotional stakes, concrete experiences, part functions and relationships, capacities, warranted interpretations, conditions, uncertainty and useful possibilities. Preserve aims versus outcomes and distinct episodes. Creative names, grounded comparisons and purposeful recaps are allowed. A fidelity concern must identify a consequential change in reader understanding; no fixed word count, paragraph count, inventory completion or visible proof requirement is imposed.

A promising result requires a clear gain in naturalness or composition, without a consequential loss of richness, insight or fidelity. Brevity alone, local polish, extra names or unsupported psychology is insufficient. Report mixed results plainly, including where either version or the target is stronger. One sample per arm cannot establish repeatability, universal causation or production readiness. A valid negative result weakens the skills-preload explanation specifically; it does not rule out effects from the runtime/global context shared by both arms. An invalid context comparison cannot establish either direction.

This task ends with the two reports and their evidence-backed comparison. No production change, automatic extra editor, full-pipeline follow-up, commit, push or deployment is part of this controlled pair.
