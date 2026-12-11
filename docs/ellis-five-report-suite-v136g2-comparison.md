# Ellis V136G2: person-focused reports

The change of subject worked. All five fresh first drafts describe Ellis's behaviors, motives, competing concerns and capacities directly, without making the questionnaire or recalled episodes the subject of the article. Most of the substantive richness survived. Repeated explanations and a tendency to organize the middle as a survey remain; this run does not establish target-level craft across all five reports.

Four reports were accepted, stored and delivered as PDFs. Synthesis has an unaided first draft, but its annotation request was rejected before generation because Codex CLI could not accept quoted strings in a schema enumeration. It was never reviewed or delivered. Its `final-manuscript.md` filename does not mean that it passed.

## What was tested

The committed correction (`0c1a68f`) replaced event- and answer-led commissions with person-focused writing across author, annotation, review and repair stages. The article uses the answers as private evidence. Present tense is not automatically treated as a habitual or universal claim. Existing fidelity distinctions, ordinary interpretation, names and useful recaps remain allowed.

The native suite used Codex CLI Sol 6.1, xhigh, low verbosity, 40 minutes per call and no API monetary cap. It received no target, previous report, outside critique or manual prose adjustment. Mapping used 27 answers; the later reports used 52. Synthesis used the newly accepted layers from this suite. There were 21 attempted calls: 20 completed and one failed. No replacement report draw or native retry occurred. Normal manuscript repair and annotation format correction are counted separately below.

Root assessments of all first drafts were fixed before final/review readings. A fresh source-aware reader also fixed first judgments before finals and final judgments before ordinary reviews. The complete target, previous five finals and exact source questions/answers were read. The target was written with the same model family; its unsupported Critic and withdrawal motives are not requirements for the new reports.

## Results by report

| Report | First / final words | Ordinary changes | Assessment |
|---|---:|---|---|
| [Mapping](../.report-dev/ellis-report-suite-v136g2-20261211/reports/MAP/final-manuscript.md) | 768 / 768 | None; 3 calls | Clear, specific portrait within its smaller evidence set. Mainly a functional survey; ending recaps rather than deepens. |
| [IFS](../.report-dev/ellis-report-suite-v136g2-20261211/reports/IFS/final-manuscript.md) | 1,311 / 1,364 | One manuscript repair; 6 calls | Plain Speaker/Peacekeeper relationship gives real development. Richness survives; context enumeration becomes heavier. One sentence still discusses the act of interpreting. |
| [State](../.report-dev/ellis-report-suite-v136g2-20261211/reports/PV/final-manuscript.md) | 1,097 / 1,097 | None; 3 calls | Keeps wanted versus available speech, action versus recovery and actual ease distinct. The most consistently instructional prose. |
| [Attachment](../.report-dev/ellis-report-suite-v136g2-20261211/reports/ATT/final-manuscript.md) | 1,089 / 1,054 | One manuscript repair and one annotation correction; 7 calls | Strong opening around exposure of need and an earned return to connection with space. Adjacent-topic survey in the middle remains. |
| [Synthesis draft](../.report-dev/ellis-report-suite-v136g2-20261211/reports/SYNTHESIS/first-manuscript.md) | 1,460 / same draft | Author completed; annotation request failed | Meaningful integration of praise/care obligations, both directions of refusal, and different requirements for responding. Unreviewed and undelivered. |

These lengths are descriptive, not quality scores. In particular, Mapping should not be penalized for absent Deepening material.

## What improved and what remains

The previous IFS opened, “You describe a moment when you wanted to speak plainly and wanted to keep the peace.” The new version opens, “You can want to speak plainly and want to keep the peace with equal seriousness.” The change continues throughout; it is more than substituting verb tense.

Specific insight remains. “Praise can bring a future standard into the present” compresses a supported meaning naturally. Attachment's “What feels like a significant act of reaching from inside may look much smaller from outside” develops the consequences of hinting without repeating source-management qualifications. Synthesis connects praise as an obligation for oneself with visible wanting as a possible obligation for another, while retaining their different meanings.

The target more consistently develops its emotional problem through interacting concerns and costs. The new reports still often state an experience, explain a distinction, then explain why the distinction matters. This is visible in first drafts, so review alone did not create it. IFS retains “That consequence deserves attention without inventing a helpful purpose for the harshness,” which belongs to an assessor's task rather than the person's portrait.

The independent reader judged IFS's internal agreement and Synthesis's “one response need not accomplish everything” ending more positively than root did. Both found substantial thought and an uneven remaining literary gap. This disagreement in degree is retained; neither delivery nor agreement on genre proves complete equivalence to the target.

After reading the current IFS, the user confirmed that it is better but still hard to follow in places: some sentences feel worded backwards, and the part names are too generic. This sharpens the next criteria. Easy reading requires clear subjects and direct verbs, not merely fewer words or fewer caveats. Names should help the reader recognize the particular concern or strategy in this portrait, not just a broad category such as keeping peace or reducing pressure. The target's own generic names do not override that newer preference.

## Review and repair

Attachment's original repair paragraph said explanation was “not only” about bearability but “also” about closeness. That transferred the mistake-related bearability aim into a separate repair whose stated aim was closeness. The ordinary repair removed that consequential blend while retaining the useful relationship. Other localized changes distinguished receiving a reply from obtaining practical information and an attempt at relief from an effect.

Both assessors disputed the blocking strength of two objections: IFS's original non-exhaustive examples of felt restriction, and Attachment's interpretation that concern about burdening a helper includes care for them. The revisions improved some precision, but added an unwieldy IFS enumeration and removed a plausible charitable interpretation. Ordinary interpretation should not have to prove a unique underlying motive.

The IFS reviewer also requested registering Pressure-Reducer as a grounded functional name. The regenerated annotation still called the single-part identity unassessed and omitted it from the registry. The final reviewer accepted the report anyway. Approval therefore did not demonstrate that this annotation finding was corrected. The manuscript itself retained the name and its supported relief-oriented functions.

## Technical failures and testing gaps

Synthesis failed on the wire representation of an inherited identifier such as `["IFS","N01"]`. The original local schema and identity rule remain meaningful. The compatibility test had supplied layer claims without any name-registry entries, so it never exercised this newly added schema branch. A valid fix must preserve exact identity and local validation; a green generic schema-shape test is insufficient evidence of provider compatibility.

The failed invocation has a lifecycle-qualified actual request and all three fresh identities. It belongs in failed-request history. The normal collector required an inference-completed event before archiving the request, leaving 20 qualified rows and one unqualified attempt. Additive reconciliation subsequently preserved that original basis and accounted for the failed request. Independent terminal verification confirmed all 21 attempts, the four deliveries and Synthesis's failed status; root closure is `be7f1446660dba21765bc5890842900e6ba9406345deba5026412c5528774137`. Terminal bookkeeping and restored context are recorded in `RECOVERY_STATUS.md` and the bound terminal artifacts.

Attachment's extra annotation correction was triggered by 25 internal identifiers in private scope descriptions. The reader validator was checking fields that the renderer never prints; its existing test also mislabeled private claim text as reader prose. This is unnecessary bookkeeping, not a prose defect.

All 11 delivered PDF pages were visually inspected. There is no clipping, overlap, stranded heading or notice-only page. State and Attachment have sparse last pages; Attachment's last page contains just its final paragraph and notice. The static PDF subtitle still mentions a completed assessment, separately from the now person-focused manuscripts.

## Evidence and limits

Source at execution: `60c4253a52c0066851eec26fc30da052ee29946d889c4ceab920b48e8e2d1b36`; HEAD `607df885af649464bfdd857450c261396b6045a9`. Original process 44327 joined with exit 1, tool chunk `e6ced7`. Original terminal basis: `.codex-temp/v136g2-terminal-basis.json`, SHA `121f5235e062c5782289951feff0bbfbe61ce72295a564c3475a6c15d637d9e1`.

Root first/final and PDF judgments are in `.codex-temp/v136g2-quality/root-*.json`. Independent return: `.codex-temp/v136g2-quality/independent-return.json`, SHA `975142cd6be6d1fb4e1aae974634ea0d54a920721bb4a9ff6a4207a54ad27f4c`; root rechecked 46 cited pins. This is one person and one suite, with only four delivered reports. Later source fixes do not retroactively certify the failed Synthesis or change these historical prose findings.
