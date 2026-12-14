# Ellis IFS writing comparison, V140

14 December 2026

**The writer given a first-person factual account produced more recognizable part names and a more coherent story in this pair. It lost some useful detail and added a fact the source does not establish.** This is a promising result for naming. It is insufficient to change the live pipeline.

| | Current source record, A | First-person account, B |
| --- | --- | --- |
| Manuscript | [Room to Speak Without Losing the Peace](../.report-dev/ellis-account-v140-20261214/current.md) | [Room for Your Own Answer](../.report-dev/ellis-account-v140-20261214/account.md) |
| Length | 1,455 words | 1,313 words |
| Names | “Not Quite Right” describes the response to praise. “Ask Without Quite Asking” captures an indirect approach to requesting help. | “Don’t Make That the New Standard” conveys the future pressure in a compliment. “Don’t Let This Become an Argument” conveys the particular risk behind putting off an answer. |
| Development | Stronger on the different circumstances of resting and becoming absorbed. Several paragraphs explain a distinction immediately after stating it clearly. | The parts concerned with having an answer and avoiding an argument return when the person wants to speak and cannot. This gives the reader a reason to remember them. Some commentary remains. |
| Ending | Catalogs wishes after a list of ways the parts could change. | Distinguishes having a response of your own from becoming easier for others to deal with. The last line gains meaning from the earlier loss of speech. The questions leading into it slow the ending. |

The most useful gain is visible in the praise passage. A gives the reader a label for finding fault. B lets the reader hear the worry about what today's success might demand tomorrow. B also dramatizes a possible conflict among parts more effectively. The comparison target develops such conflicts across more of the article and gathers them in a more concentrated ending. Both attempts still spell out conclusions the reader has already reached.

## What the source check found

The original responses describe a sign that things were okay, which let the person stop rehearsing. B says the signal can come from the other person. That origin is unknown. A leaves the origin open. B also drops the unfinished tasks and the choice of an absorbing activity in place of planned rest. Those particulars help distinguish a difficulty stopping from the separate effort to recover after overload.

Both articles preserve the value of doing something at one's own pace, the wish to speak despite losing access to words, the difficulty of needing help and the wish for space after a helpful explanation. Both risk implying a search for reassurance when the stated reason for rereading was practical information. The concern about having upset the other person is real, but it does not establish a second motive for rereading.

An independent source reader favored B for integration and regarded the precision losses as small. My check against the actual questions and answers found the additional problems above. They are reasons to withhold adoption even though I preferred B for readability.

## How the comparison was kept separate from delivery

Earlier tests [V67](ellis-interview-input-v67-comparison.md) and [V130](ellis-author-transcript-v130-comparison.md) used readable questions and answers. This test used one fresh Sol call to turn the complete record into 15 first-person paragraphs of factual prose. It received no interpretation, article or target. Two readings against the original 52 responses found no substantive omission or change in the account. The seven contexts in which disagreement or refusal felt unavailable were retained. The program supplied the original group labels and explicit comparison between two different waits, with a reminder that list order does not establish chronology.

The writers used the same live IFS commission from [V139](ellis-five-report-suite-v139-comparison.md), output schema, wrapper and Codex CLI settings. The control matched the production author request apart from run identity. The other writer received the verified factual record in the same input field. Neither writer received an earlier article, the target, names to use or feedback. All three calls ran through Sol 6.1 xhigh, low verbosity, 40 minutes per call and no API monetary cap. Each completed once without tools or a retry. Neither manuscript went through review, repair or PDF delivery.

The assignment to A and B was randomized before the calls. My first comparison and the independent assessments preceded disclosure. The initial craft reader attributed the target's names and ending to B. I excluded that mistaken comparison. A fresh reader compared just the two files, correctly identified the passages and also preferred B.

This one pair changes the source's wording, length and presentation together. It cannot establish which feature mattered or whether the gain will recur. The factual rendering also repeats some stiff language. A new production step would require a repeatable gain and protection against omissions or added facts at both writing steps. The first-person version remains an experiment.

Private execution evidence is in `.codex-temp/v140-work` and `.codex-temp/v140-terminal-results.json`. The last fully reviewed five-report set remains [V139](ellis-five-report-suite-v139-comparison.md).
