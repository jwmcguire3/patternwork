# Ellis occurrence-scope comparison — V89

**Clarifying the source rule did not improve the prose in this pair.** The original wording produced the stronger and more complete article. The clarification is retained because it accurately describes occurrence identity; it is not adopted as a demonstrated literary remedy. The report-quality goal remains open.

| Article | Words | Independent source assessment |
|---|---:|---|
| [Control: Room to Speak, Room to Keep the Peace](../.report-dev/ellis-occurrence-scope-pair-v89-20261207/calls/01/manuscript.md) | 1,412 | Strong fidelity and richness; no consequential omission found |
| [Corrected scope: Room for Your Words](../.report-dev/ellis-occurrence-scope-pair-v89-20261207/calls/02/manuscript.md) | 1,493 | Strong assertion fidelity; meaningful practical-wait omission |
| [Target](../.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md) | 1,831 | Craft reference; some psychological claims exceed the source |

## What changed and what the test establishes

The candidate changes one phrase in the complete source record: “Only explicit comparisons establish sameness or distinctness” becomes “Only explicit comparisons establish whether recalled situations refer to the same occurrence or distinct occurrences.” The live builder reproduced all 52 answers, 15 situations and their relationships unchanged apart from that phrase.

Both fresh calls used Codex CLI Sol 6.1, xhigh, low output verbosity, no API cost cap and 40 minutes per call. Commission, schema, tools, complete evidence, private profile and global/agent context were fixed. Neither writer saw the target, prior articles, feedback or examples. Native traces independently establish the one-phrase contrast, two fresh threads, one inference and completed message per call, no tools or retries, and exact output binding. Both calls completed between 07:11:56 and 07:18:50 UTC on 7 December. These are first-author diagnostics, not complete approved pipeline deliveries.

One pair cannot estimate reliability or prove that the wording has no effect. The result does not justify advancing it as a prose intervention. V67's already-scoped wording and unsuccessful readable-input experiment remain relevant counterevidence; this result does not reopen that family.

## Prose, development and insight

The anonymous reader ranked **target narrowly above control, control narrowly above candidate**. No article won clearly across every dimension. The target led fluency, memorable synthesis and emotional arc. The control handled repetition best and preserved a more differentiated emotional reality. Its richness was competitive with the target's, through a different strength: distinctions rather than a single strongly unified interpretation.

The control's “Having time available does not always mean that rest becomes accessible” connects experiences without laboring over the conclusion. Its distinction between explaining a mistake for relief and explaining during repair for closeness adds understanding. Its ending, however, gathers capacities into an inventory and has less emotional force than the target's final distinction between protection and freedom of expression.

The candidate has worthwhile gains: “There is difficulty on both sides of ‘no’: not feeling free to say it, and not wanting to receive it.” It also gives its ending warmth by returning to enjoyable personal pace. Those strengths do not overcome repeated local commentary such as “These answers distinguish” and “its presence alone does not tell you whether you have regained room.” The wording change did not stop the writer from explaining the status or significance of an observation after the observation was already clear.

The target is not free of repetition. Its protector bargains and later recaps repeat some conclusions. Its memorable language and connected relationships are transferable craft; unsupported certainty is not. The control's nuanced treatment of discomfort, information, space and recovery should survive any further improvement.

## Fidelity and meaningful richness

The independent full-source reader found no consequential invention or reversal in either article. Both preserve intended relief versus actual effects, wanting speech versus access to words, practical information alongside relational worry, clarification alongside continued need for space, asking for help versus receiving it, and concern about another person's burden as an expectation.

The control includes all 15 experiences. In particular, it says the person left a practical decision alone until more information arrived even though not-knowing itself remained difficult. Its conclusion—“Discomfort does not always make you act”—is a warranted, useful capacity.

The candidate omits that separate practical-wait experience (answers 15–16). Wanting information during a relational delay and leaving a known-reason delay alone do not convey the same conjunction of capable waiting and unresolved discomfort. This is a meaningful loss of understanding, not an inventory or wording objection. The candidate retains many other capacities and is not generally unfaithful.

The control's completeness also contrasts with V88's control, which omitted this experience under the same report request. That variation is evidence against attributing every local gain or omission to an intervention.

## Testing corrections and retained evidence

Static review rejected the first preparation before model calls: its test binding had become stale, the output parent was not created, cached dependencies were omitted from the new binding list, and late cleanup errors could suppress the aggregate attempt receipt. All were corrected and independently checked before launch. The failed preparation remains preserved. Fourteen focused tests passed; 199 preparation bindings included all 152 inherited V88 dependencies.

Terminal review found one further diagnostic defect. The request comparator changed a nested field in its in-memory candidate copy after the actual request had been saved. The receipt therefore labeled the prompt-reverted copy's hash as the candidate projection hash. The original saved requests, traces and articles are intact. Root reproduced the mutation, and independent review rechecked the untouched requests and accepted the execution with an explicit hash correction. No report was rerun or edited.

Use candidate projection hash `9a34db68608bff1600236c6180544c16fa76eeaaeda303a10adced309963417b`, not the emitted `626a828b3900cc04b883be615eefa7413336c7b8a66dc9a1b28dc65030e43b7d`. Preserve the original receipt. Future request comparisons must work on detached copies and test input immutability; the frozen V89 runner records what actually executed.

Evidence: `.codex-temp/v89-scope-terminal.json` (`cb6f069fbba29ebc26f20a38718a726898a5ab31d3a9a30ec902a6780a8b9292`), `.codex-temp/v89-runtime-review-terminal.json`, `.codex-temp/v89-blind-craft.md`, `.codex-temp/v89-source-fidelity.md`, and the original call files linked above. Anonymous mapping was frozen before generation: A candidate, B control, C target.

## Next decision

Stop the occurrence-scope prose hypothesis on this evidence. Keep the accurate source clarification committed in `151914b`. A bounded strategy consultation recommends one low-versus-medium output-verbosity screen using the same corrected source, commission, xhigh effort and context. Low verbosity is a remaining shared setting, not an established cause. The strong low-verbosity control is substantial counterevidence: medium may simply add explanatory gloss. Advance only for clear whole-article gains in naturalness, cumulative development and emotional force without consequential source loss; another equivocal result closes that setting test rather than triggering higher verbosity or another draw.
