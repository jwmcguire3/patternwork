# Ellis V76: preserving the reviewer's repair direction

Status: implementation and integration checks pass; the one native repair-stage screen completed. It preserved all requested corrections and reduced repetition compared with the historical repair, but the target still has better natural prose and one inherited source ambiguity remains. This is not a new unaided full report.

## Defect and exact change

The real V74 reviewer supplied a required `requested_change` for each manuscript issue. The runtime dropped it from the writer's repair brief. In particular, the coverage issue said that one clearly scoped passage could suffice; the writer received the seven affected passages and the problem description, but not that direction. The resulting repair repeated the restriction throughout the article.

The existing projection now forwards each manuscript issue's exact validated `requested_change`. The existing reviewer handoff paragraph now describes this as the smallest sufficient revision direction, with replacement wording left to the author. No extra stage, phrase filter, writer instruction, source change, schema change or additional repair allowance is introduced. Private annotation stays outside the repair request.

The information loss is established. Its effect on composition is still a hypothesis. Seventeen focused tests, the project typecheck and source binding check pass. Independent offline replay through the actual generator reproduced all six stages and verified that the repair request differs only by the three missing directions; the initial author request and all other non-review requests are unchanged. The current reporting source pin is `45f89dc47170ee8f395f378a18af61dcf430042bd590d8ac3ee4a1755ee8624c`. Integration receipt: `.codex-temp/v76-integration-result.json`.

## Fixed screen and decision rule

Run exactly one fresh repair through Codex CLI Sol 6.1 xhigh, ChatGPT subscription, no API cost cap and the existing 40-minute call deadline. Use the untouched V74 first manuscript, complete source and native review. Relative to the actual archived repair request, add only the three missing `requested_change` fields. Keep the author system, source, manuscript schema and all other input identical. Do not add the external finding about reply attribution, edit the output, request another repair or replace a failed sample.

Compare the complete result with the untouched first draft, actual V74 repaired article and target. Judge prose, development, ending, richness and insight in one anonymous reading. Independently check the full source and the three actual review requests: all seven applications of the restriction must remain identifiable, both other requested corrections must land, and unaffected substantive meanings must survive. One shared passage is permitted, not mandatory. A list of applications is not by itself evidence of good prose.

This is a directional comparison with a historical repair, not a fresh matched control. It can show whether the corrected handoff produces a promising repair in this case. It cannot isolate its causal effect from sampling variation, prove repeatability, or establish final source adequacy: the native review missed a separate event-attribution ambiguity. All remaining findings must be reported, whether or not they were included in the repair request.

Improved prose with preserved meaning supports continuing to a real pipeline check. Continued repetition, missing applications, loss of insight or weaker unaffected passages shows that restoring the instruction is insufficient for the prose goal. Retain the runtime fix because it restores required information; do not label a failed literary screen a success or change the author commission within this experiment.

## Actual result

| Point | Finding |
|---|---|
| Execution | One fresh Codex CLI Sol 6.1 xhigh repair completed in about 93 seconds, with no tools, reconnects, retries or output editing. Independent terminal verification matched all 378 input bindings and the exact native output. |
| Test adequacy | Supports a directional improvement over the historical repair. It does not distinguish the restored field's effect from sampling variation and is not a new full-pipeline result. |
| Prose | The same anonymous craft reader ranked the target first for natural prose, then the untouched first draft, corrected repair and historical repair. The corrected repair replaced distributed repetition with one upfront list, which still interrupted the article and included a defensive qualification. |
| Richness and insight | Full-source assessment confirmed all three native requested corrections landed, all seven restriction contexts remained identifiable, and no consequential regressions or loss of unaffected insight occurred. Only five paragraphs changed from the first draft. The target still develops more distinct parts interacting. |
| Remaining fidelity | The existing reply transition still naturally attaches the aftermath to the known-delay episode, although the source assigns it to the original unpredictable wait. This was not included in the native repair request. The diagnostic article remains source-REVISE on that issue. |
| Decision | Keep the restored required-field handoff. It fixes verified information loss and this repair is promising, but it does not solve initial composition or establish target parity. Investigate the remaining boundary on its own evidence before another author change. |

The same reader's overall development preference was first draft narrowly ahead of corrected repair, then target, then historical repair. That is not a reason to declare the corrected repair better than the target: natural prose still favors the target, and some preferred emotional force in the first draft depended on unsupported claims correctly removed during repair. Do not reinstate those claims to recover their rhetorical effect.

The pre-dispatch test setup also needed correction: its file-binding pattern omitted four dependency package manifests. Independent review caught this before any native call. The pattern and regression check were fixed, the original rejected preparation was retained, and the corrected preparation passed a full recheck. This is a testing correction, not a literary failure.

Untouched article: `.report-dev/ellis-repair-screen-v76-20261114/calls/01/manuscript.md`, SHA-256 `32750008762ad0a286e409c914a204112764fe4be0554e5412726652b732e662`. Detailed result: `.codex-temp/v76-result.json`. Terminal receipt: `3857e071929befe28686993d75e4464ebcea4fb30857cfa22d5e43bff502823f`.
