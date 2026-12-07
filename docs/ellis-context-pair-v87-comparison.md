# Ellis: current versus reduced context

16 November 2026. **The verified removal of the skills catalog did not produce a clear prose improvement, and the reduced-context article lost meaningful distinctions.** This pair does not justify adopting the setting as a prose fix.

The result is more encouraging for the current article than a blanket “both still lose to the target” verdict would suggest. The anonymous craft reader narrowly preferred the current article as a complete piece. The target retained more memorable language and a fuller account of how different protectors interact. Those are different advantages; this is neither proof of target parity nor a failure on every dimension.

## Exact articles and conditions

| Article | Untouched manuscript | Words | Independent source assessment |
|---|---|---:|---|
| Current context | [Room for your words](../.report-dev/ellis-context-pair-v87-20261116-guarded/continuation/current/manuscript.md) | 1,343 | Pass, with nonblocking nuances |
| Reduced context | [Room to Speak, Room to Pause](../.report-dev/ellis-context-pair-v87-20261116-guarded/calls/02/manuscript.md) | 1,415 | Revise: two substantive omissions and one outcome overstatement |
| Target | [The Distance Between Having Something to Say and Being Able to Say It](../.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md) | 1,831 | Craft reference; not a factual gold standard |

Both new articles used Codex CLI `gpt-6.1-sol`, `xhigh`, the existing ChatGPT login, no API monetary limit, and a 40-minute call deadline. They received the exact same current author commission, complete 52-answer/15-situation source, response schema, workspace and remaining settings. Neither received a previous article, target, meaning notes, presentation plan, editorial feedback or repair.

The reduced arm set `skills.include_instructions=false`. Native request traces verified removal of exactly one 7,785-character skills block and its content-kind marker. All remaining request content matched after the previously specified exclusions for validated request identifiers and timestamps. Global AGENTS, agent-role/collaboration instructions, tool definitions and the low-verbosity setting remained shared. This was a catalog-removal test, not a completely bare-context test. It compared first-author outputs, not complete annotation/review/repair runs.

## Prose and composition

Current has the cleaner opening and a coherent progression: constrained expression, inaccessible speech, exposed need, mixed wishes for connection and distance, then room for one's own pace. It still sounds like an explanation of a case in places. “That should not be recast as the Peacekeeper choosing silence” addresses a possible analytical mistake rather than speaking directly about the person's experience. “Trying to make the feeling easier to bear” also recurs across several episodes.

Reduced sometimes improves a local sentence. Its introduction, “The Plain Speaker wants to say what you mean,” is simpler than current's “wants your meaning to have a direct route into the conversation.” But the explanatory defenses remain conspicuous:

> That expectation was not a report that an argument actually happened.

> Those responses had different reported aims and effects; explanation’s purpose does not tell us what the harshness was trying to do.

The underlying distinctions matter. These sentences demonstrate that removing the catalog did not stop the writer from explaining its own evidential caution. Reduced also restates the opening conflict several times before advancing it. It is 72 words longer than current while preserving fewer distinctive experiences.

The target more often expresses an implication through a memorable image or compact relationship: praise becomes “a promise the protectors now feel responsible for keeping,” and “ordinary imperfection has less room to remain ordinary.” It also repeats itself: the Preparer's readiness bargain is explained more than once, and later summaries revisit familiar functions. Its advantage is not simply that it contains fewer explanations.

The anonymous reader gave current a narrow overall edge for its complete sequence and experiential precision. This is one independent reader's judgment, not a measured user preference or demonstrated repeatability. It should be retained alongside the target's stronger language and broader system portrait, not rewritten into an unanimous target-first ranking.

## Emotional arc and ending

Current's ending makes room for the person even when they cannot explain themselves fluently. Its return to unavailable speech adds something to the earlier discussion rather than merely listing the parts again. The late mistake paragraph does interrupt the movement toward that close.

Reduced has a strong closing cadence: “an answer prepared, a need neatly contained, or a reply available on demand.” Its concrete suggestion, “I need time before I can answer,” gives a pause a communicative purpose. The middle is less orderly: the section on different kinds of silence also carries delayed replies and received repair.

The target develops a broader movement from managing exposure through self-criticism and relief to wanting help openly. Its final distinction between protection from expression's risks and freedom to express oneself has thematic force. Current and reduced give more space to chosen pace and readiness. These are meaningful differences in emphasis, not a simple good-ending/bad-ending split.

## Richness, insight and fidelity

Current passed the separate assessment against the complete source. It preserves the separate practical wait, including being able to leave a decision alone while finding uncertainty itself hard. It also preserves the contrast between enjoying an activity at one's own pace and turning to absorption on a restless evening with unfinished tasks. In its help section, it develops a useful possibility: showing how much you want can be separate from asking another person to take responsibility for all of it.

Reduced adds concrete possibilities for asking for time or making a small request. It more explicitly places the lack of felt freedom in the overload episode where speech was inaccessible. Those are genuine strengths. However, the source review found three material problems:

1. **The practical wait is omitted.** Answers 15–16 and 32 concern waiting for facts while uncertainty itself is difficult. Knowing why someone cannot reply, from the separate known-delay episode, is not an equivalent capacity or experience.
2. **The restless evening is omitted.** Answers 24 and 42 provide the contrast that makes enjoyed self-paced leisure more informative. Without it, the report loses the distinction between absorption and having room to rest.
3. **“Information had arrived” overstates the reply outcome.** Answer 33 supplies the aim of getting practical information. Answer 19 establishes that a reply arrived and willingness to answer did not return; it does not establish that the sought information was supplied.

These concerns change what the reader understands. They do not demand preserved wording, an inventory of every answer or a paragraph for every item. No corrections were applied to either test article.

Current has two nonblocking nuances. “Some indication from outside you” infers the origin of the sign that stopped rehearsal, which answer 45 leaves unspecified. The recurring lack of felt freedom is stated with non-exhaustive examples; reduced connects it to overload more explicitly. Neither outweighed current's preserved substantive distinctions.

The target remains richer in relationships among multiple protectors: preparation anticipates mistakes that criticism makes painful afterward, while relief contends with the pressure criticism adds. Current and reduced mostly organize their material around the Plain Speaker and Peacekeeper. Conversely, the target gives less space to specific aftereffects of overload and to the practical aim that coexists with relational worry. Some target psychological claims exceed the source. Its transferable craft does not require importing those claims.

## What this test establishes

The intended request contrast was verified, and the reduced version did not meet the criterion of a clear prose/composition gain without loss of richness, insight or fidelity. Both versions still generate analytical commentary despite receiving the source directly. The skills catalog is therefore not a demonstrated explanation or remedy for the recurring prose habit on this evidence.

One sample per arm cannot establish that removing the catalog generally worsens prose. It also cannot rule out effects from the global, agent and tool context shared by both arms. The target's original generation conditions remain unknown; its demonstrated same-model quality remains relevant.

No production setting, prompt, source rule or report stage was changed. The useful result is a valid negative screen of this particular context reduction, with current's strengths and reduced's regressions preserved.

## Testing corrections and provenance

The original current invocation was excluded because a connection reset triggered automatic resampling with partial generated reasoning appended. The normal event stream did not expose the retry; the native trace did. The reduced arm was not launched in that attempt, and the original article was never read to choose a replacement.

One bounded fresh pair was authorized under the continuing task. Its current arm completed cleanly, but the checker falsely required `access_programs`, an optional provider field observed in the harmless preflight. Independent review confirmed the checker correction. The saved current response was retained and revalidated; only the still-missing reduced arm then ran. The field was absent in both actual requests. Its presence and value remained part of exact equality, not a newly ignored difference.

Independent terminal review verified both admitted responses, one clean inference per arm, exact output binding, privacy/structure checks and actual request equality. All 24 focused tests and strict TypeScript checking passed. Three author processes produced four author inference starts in total, including the excluded retry; one harmless setup inference was separate. No quality-based resampling, article editing or repair occurred.

The native terminal record is `.codex-temp/v87-context-terminal.json`, SHA-256 `e70032dec27a1e8862b546ab113490c5d88fdc7b716bbe5136f6e2db15253983`. It binds 163 preparation inputs, 26 run files, six private trace files and six retained original-failure files. The final result is `.codex-temp/v87-result.json`. The anonymous comparison used the preassigned A/current, B/reduced, C/target mapping; the craft reader received neither that map nor the context hypothesis. Source assessment was separate and read all 52 answers. All assessed article hashes matched at entry and exit.
