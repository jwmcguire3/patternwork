# Ellis report comparison, V139

14 December 2026 · Live product `51afb17` · Source manifest `4265d46b`

**All five reports passed the application and PDF checks. The prose still falls short of the target.** The strongest improvements are the first and last paragraphs of Attachment and the central insight in Synthesis. The writer still interrupts personal observations to explain what they do or do not establish. None of the five reviewers requested a prose revision.

## What changed

After [V138](ellis-five-report-suite-v138-comparison.md), the initial writing request for each report opened with a question specific to its subject. It asked the writer to follow what the reader might still wonder about. The IFS writer looked for a name in the part's tactic, the risk it watches for or what would let it stand down. Instructions for the separate repair step came out of the initial writing request. The reviewer could identify a pervasive readability problem as one finding by showing where it affects the reader. The source, delivery threshold and repair route stayed the same.

The annotation schema now represents the existing restriction on seven modeled constructs. That kept direct reports separate from inferred roles on the first live IFS attempt. All five PDFs used the new short-section pagination.

## What changed in the articles

The craft reference was the complete local `Ellis_IFS_Report_New.md`. Its strength is the way a concern introduced early changes as a second part gets involved. By the end the reader can feel the cost of the protection. The current reports often have equally useful insights but put them in separate paragraphs of explanation. Some of the target's motives for harshness or withdrawal go beyond Ellis's evidence, so I did not require those claims. The record for Mapping has 27 responses. The others have 52.

| Report | First → final words | Calls | Pages | First reading | Final reading |
| --- | ---: | ---: | ---: | --- | --- |
| IFS | 1,257 → 1,257 | 3 | 3 | Rest, practical waiting and the different purposes of explaining are back. “Don't Show How Much” expresses a personal worry. “Keep the Peace” and “Hard Voice” remain generic. | Unchanged. Seven names, little interaction among most of them. Strong last thought about making every wish easy for somebody else. |
| Mapping | 898 → 898 | 3 | 2 | Preparing an answer and putting one off make sense together once the reader understands the cost of each. The middle repeats the point about readiness for contact. | Unchanged. Appreciation and discomfort are stated, reversed and restated. Weaker than the target in pacing. |
| State | 1,062 → 1,075 | 6 | 3 | A good title and a useful distinction between recovering one's choices and becoming available to others. The opening combines capacities from different contexts. | Two paragraphs changed. Repair restored the sequence under overload and the purpose of rehearsal. The strong ending survived. Commentary in the body survived too. |
| Attachment | 1,028 → 1,028 | 3 | 3 | Opens with how easily someone can underestimate a partly expressed need. The middle talks around what it means for repair to help. | Unchanged. The ending earns its insight about deciding how close to come. Closest to the target for emotional development. V138 was more precise about the practical reason for rereading. |
| Synthesis | 1,277 → 1,277 | 4 | 3 | Praise can feel like accepting a future obligation. Showing how much you want help can feel like assigning an obligation to someone else. That connection is stronger than in V138. | Only private annotation changed. The ending restates earlier conclusions. The sharper thought is that a wish can be larger than the request you choose to make. |

### What a reader still has to work through

“And uncertainty being difficult does not mean you must always act on it” is followed by a much better sentence about being able to leave a practical decision pending. In IFS, “that indirectness has something at stake” gives a feeling to an abstraction. A direct account can preserve both sides of the problem in a few words.

> You may hint at how hard things are because you dread hearing no. Someone who cares about you might pick up on the hint and still have no idea how much help you need.

That illustration is an editorial judgment. It was never supplied to the writer. The reports no longer revolve around answers or narrated events. Their problem is often the second sentence, when a clear observation gives way to general commentary.

### Fidelity and review

The State review caught a materially misleading combination of different situations. Other findings remained notes. The IFS reviewer caught the unsupported suggestion that reassurance motivated rereading but missed the shift from a sign that helped end rehearsal to a sign that was necessary. Attachment's reviewer caught that naming practical information alongside rereading loses the reason for the action. IFS, State and Synthesis left the extent of the felt restriction on disagreeing or declining partly implicit. The reports still need to carry the meaning without repeatedly explaining the evidence.

## Reproducibility

Codex CLI Sol 6.1 xhigh, low verbosity, 40 minutes per call and no API monetary cap. There were 19 completed requests, each with one tool-free inference, no redrawn article, no replay and no transport retry. Native CLI tool descriptions matched the fixed baseline. The writer received the exact source record, and Synthesis also received the three freshly accepted layer manuscripts and their entity labels. Earlier reports, the target, user feedback and editorial illustrations stayed outside the writer inputs. The initial and final readings were saved separately. One fresh run per configuration cannot attribute a difference to a particular edit.

The live Synthesis annotator returned 154 name records, repeating the same seven rows 22 times. A format correction removed the repetitions and also changed private claim wording. The manuscript was unchanged. The subsequent code fix keeps every row in the authored receipt and projects each fully identical name record once. Recompiling the original failed annotation offline now yields the same graph as a single set, while a conflicting support reference still fails. This correction followed the live evaluation. The original four-call history remains intact.

The run finished with no child left active. The original test context was restored. All 14 pages were inspected with matching extracted text, legible separators and a closing section beside each notice. Poppler warned that Symbol and ArialUnicode display fonts were unavailable. No visible loss was found.

Local results are under `.report-dev/ellis-report-suite-v139-20261214/reports/{IFS,MAP,PV,ATT,SYNTHESIS}`. Each contains `first-manuscript.md`, `final-manuscript.md`, `report.md` and `report.pdf`. Private evidence is in `.codex-temp/v139-work`, `.codex-temp/v139-quality` and `.codex-temp/v139-terminal-results.json`.
