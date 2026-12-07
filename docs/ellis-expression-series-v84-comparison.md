# Ellis V84: local copyediting series

Completed 15 November 2026. **Neither condition qualified.** Both model edits preserved the added insight and source meanings, but neither clearly improved naturalness and rhythm over both earlier passages. The series stopped at its declared boundary after two calls. No editor was added to the real pipeline.

## What ran

The previous V83 developmental revision added two useful implications to the source-passed G9 help passage: a hint can reveal difficulty without making the needed help clear, and welcome help can coexist with the strength of a wish remaining private. Its prose became more explanatory and less natural. This series tested whether a separate, narrowly scoped copyedit could retain that development while improving expression.

Both fresh calls used Codex CLI configured for Sol 6.1 xhigh through the ChatGPT subscription, no API monetary cap, and a 40-minute timeout. Both received the identical V83 passage, short copyedit brief and replacement-only response schema. One also received the complete article and source; the other received only the marked passage. Neither received the target, edited control, earlier G9 article, review findings or a replacement example. There were no model tools, rescue edits, retries or feedback between calls.

The raw replacement was inserted into the otherwise unchanged article. Passage-only output needed two recorded line breaks before the next heading; its prose was not changed. A source reader assessed fidelity separately from an anonymous craft reader's comparison of the whole articles. These were local research edits to a previously assisted passage, not fresh unaided reports.

## Results

| Condition | Naturalness / rhythm versus developed V83 | Naturalness / rhythm versus earlier G9 | Source and added insight | Decision |
|---|---|---|---|---|
| Complete article and source | Narrow win / narrow win | Narrow loss / narrow loss | Preserved | Failed; no repeat |
| Passage only | Narrow win / narrow win | Tie / narrow loss | Preserved | Failed; no repeat |

The reader preferred both candidates to G9 for development and found their insight broadly comparable to V83. That is useful, but it is distinct from a prose win. Neither earned the repeat needed to qualify a condition. `full-2` and `passage-2` were therefore unrun; the four-call maximum was a ceiling, not a quota.

The full-context version removed “remaining exposure” and smoothed a few sentences. It retained abstract formulations such as “anticipated burden” and “fuller disclosure,” then explained the difference between receiving help and revealing a wish again. Its entry into asking for help was clear, but the recap slowed the exit.

The passage-only version opened the receiving paragraph more directly and cut the last restatement. It still repeated what the hint left unclear and retained the same explanatory sequence. These nonconsecutive sentences show the repetition around the second implication:

> Someone can know enough to offer help without seeing the full strength of the wish behind it.

> Receiving help does not necessarily remove the exposure involved in revealing that wish.

> Accepting assistance and revealing the size of a wish are not the same step.

The first sentence carries useful understanding. The following explanations largely secure that same distinction again. Removing the surrounding context did not produce a qualifying rewrite in this sample.

The source assessment accepted both outputs. Hinting to avoid facing a no, the difficulty of knowing one cannot manage alone, consent to help, appreciation alongside discomfort, an unspecified wish, and expected responsibility beyond the other person's capacity all survived. Neither output invented an actual refusal, helper response, burden, chronology or causal link between the separate accounts. Minor precision concerns about “acknowledge” versus “know,” and the less explicit receiving transition in the passage-only version, were recorded without treating them as consequential failures.

The V83 span contained 214 whitespace-delimited words; the two outputs contained 191 and 190. Both retained three paragraphs. These counts describe the edits; they do not establish prose quality.

## What this establishes—and what it does not

This fixed copyediting operation produced modest smoothing while preserving insight. It did not sufficiently change the habit of explaining and then restating a distinction. The observed passage-only result gives no basis to claim that removing surrounding context solves that habit.

There was one sample per condition and one anonymous craft reader. The conditions changed the context package, so any difference cannot isolate the effects of source detail, surrounding prose, input size or sampling. The comparison does not estimate reliability, establish the user's preference, or prove that every separate rewrite would fail. It does not test whole-report target parity or challenge the user's evidence that the same model wrote the target.

No condition qualifies for the proposed automatic-diagnosis transfer test. The production author, reviewer and repair route remain unchanged. A further test would need a separately justified operation and decision rule; this result does not justify adding synonymous instructions or repeating the same failed samples.

## Testing correction retained

The one root-edited control initially failed the requirement to clearly beat both baselines: it clearly improved on V83 but had only a narrow edge over G9, with mixed joins. Before any model output, a disclosed, independently reviewed amendment admitted that same unmodified control only as evidence that the richer meaning could survive more natural expression. It was not declared an excellent reference and was never shown to the writer.

The amended written model-output criterion explicitly required a clear naturalness/rhythm gain over **both** baselines; the earlier sample paragraph had named only V83. That prospective tightening, the original failed control gate, and both versions of the plan remain preserved. No criterion was relaxed after seeing model outputs.

## Evidence and verification

- Frozen amended protocol: [test plan](ellis-expression-series-v84.md); original protocol: [original plan](../.codex-temp/v84-original-test-plan.md).
- [Complete result and limits](../.codex-temp/v84-result.json), [full-context result](../.codex-temp/v84-full-1-result.json), [passage-only result](../.codex-temp/v84-passage-1-result.json), and [original control result](../.codex-temp/v84-control-result.json).
- Untouched assembled articles: [full context](../.report-dev/ellis-expression-series-v84-20261115/full-1/calls/01/manuscript.md) and [passage only](../.report-dev/ellis-expression-series-v84-20261115/passage-1/calls/01/manuscript.md). Their only changed section is the help passage.

Seventeen focused runner/native tests and targeted strict typechecking passed before execution. The second preparation reused that evidence on identical dependencies. Independent execution checks verified 139 frozen bindings and 18 run files per sample, one fresh completed turn each, exact event-to-output lineage, and unchanged text outside the span. These checks establish execution fidelity, not literary success or server-side model identity.

Full-context article SHA-256: `2db760e3365e35f93cf209b92edf0d99ba2908bd2b94034de15e39a363c178a1`. Passage-only article SHA-256: `9aba52b2ecf020c329d0659df360235630658163e9d1f9bbffca3fc442a9d544`. Both native processes exited successfully; neither remains active. No production activation, commit, push or full-pipeline run occurred in this series.
