# V107: bounded operational recovery for Ellis

## Scope and reason

The authorized report suite was interrupted by Codex's selected-model capacity error during V105 G3 Attachment annotation 06. The guard stopped before an internal retry completed. The original run, its failed status, all six Attachment attempts and its unapproved repaired draft remain immutable. Synthesis made no call.

The current production source pipeline has no stage-resume contract. This episode therefore starts **one new, fresh Attachment generation**, then one fresh Synthesis only if Attachment is accepted. It does not replay old responses, seed the earlier manuscript, claim an uninterrupted continuation, or introduce checkpoint architecture. The new Attachment candidate is used regardless of whether its prose is better than the earlier draft. This is recovery from an operational failure, not selection among favorable samples.

No MAP, IFS or State generation is repeated. The exact accepted current IFS and State artifacts/reviews from G3 remain valid prerequisites and must be independently revalidated before Synthesis combines them with accepted recovery Attachment. They interpret the same source answers, not independent corroborating evidence.

## Immutable basis

- Source HEAD: `100b71277bb9baef6693bbbb2ff7e16abd5ca4f3`.
- Reporting manifest: `4e0a66d8f8693db8d03efdf2a908ba7deaf0397fd404b3cef7749754e793d74b`.
- G3 preparation: `.codex-temp/v105-report-suite-prepared-g3.json`, SHA256 `f821f036a1ac59ceef0fdb637b599ef44ebbd66687918ad33ee1e55fe4f12563`.
- G3 terminal receipt: `.report-dev/ellis-report-suite-v105-20261207-g3/run-receipt.json`, SHA256 `1235baf21c1650c3a738524c8f73b265bf4d28c6fdd47e79ea3edeaf88f79bfe`.
- Recovery decision: `.codex-temp/v105-capacity-recovery-alternative.md`, SHA256 `c70ff3cd0a7e2e1437106729d613016b69f3b697a00c495dbf567746b76549a8`.
- Pre-freeze budget correction: `.codex-temp/v107-budget-faithfulness.md`, SHA256 `02e9e1c42a7e9cee2ecde668e584dc583fa949a3a3d5f0d1b5f23876d582451b`. This supersedes the earlier advisory's cross-candidate leftover cap, before any recovery preparation or model call.

Use the same original assessment, question/source packages, real generator, validators, native CLI, qualified empty working directory and instructions. No target, old Attachment prose/review, human assessment or replacement response enters generation. ATT's first input must equal the current ordinary source record. First-request equivalence permits only the declared new invocation identity.

Codex CLI settings remain `gpt-6.1-sol`, xhigh reasoning, low verbosity, 40 minutes per call, no API monetary cap and the ordinary application output ceiling. Wait at least the observed 327-second capacity backoff before the first new call. Elapsed waiting is not evidence that capacity has cleared. No availability probe or alternative model is authorized by this protocol.

## Budgets and failure behavior

The original failed ATT run used six native attempts and one semantic repair. Those counts remain permanently recorded. They concern a different candidate and do not reduce the actual production policy for a fresh generation. The recovery permits **one fresh ATT run with its normal ceiling of 18 reachable calls and two semantic repairs**, the ordinary one-format-correction-per-stage/pass rule and shared generator ceiling of 32. No policy limit is increased. Record original and recovery totals separately and together: at most 24 ATT attempts and three semantic repairs across the two declared episodes. Do not conceal or reset the original episode's counts.

Synthesis has used no slots. It retains at most 18 reachable fresh calls and two semantic repairs, and cannot start unless all three exact current layers are accepted. No manually promoted or unapproved layer is allowed.

Any native capacity error, retry/reconnect, extra inference, tool use, missing completion, privacy failure, changed binding, receipt failure or other operational integrity failure permanently stops this episode and later dispatch. No third capacity attempt, failed-stage retry, reroll, rescue or hidden model substitution. Ordinary semantic/format exhaustion also leaves ATT unaccepted and Synthesis blocked.

## Execution and verification

Root owns the shared native profile, execution and delivery. Use a new exclusive output root `.report-dev/ellis-report-suite-v107-recovery-20261207` and separate preparation/acceptance receipts; never restart G3 or overwrite an interrupted preparation/run. Freeze the complete new harness, protocol, dependencies, current source population and selected historical inputs before independent review. Source and HEAD remain unchanged throughout live execution.

Retain the existing full raw native request comparison, preserving unknown fields and validating every allowed identity/time substitution. Require fresh thread/turn/context identities relative to G3 and within recovery, one clean completed inference, exact complete output binding and privacy checks. Read only selected native request/lifecycle metadata; never credential contents or private reasoning/response payloads. Preserve failures as failures.

Canonical PDFs use the existing qualified isolated environment. Record a PDF-only failure separately from model/application results and do not repeatedly retry a failed delivery environment. Verify actual text and every rendered page before claiming usable delivery. Independently assess final source fidelity and craft; application acceptance does not establish target-quality prose.

An independent implementation/preparation assessment must cover normal per-generation limits, truthful cumulative accounting, one-recovery stopping behavior, exact layer provenance, no historical Attachment input, source population and native/delivery evidence before root publishes exact-hash acceptance. After execution, qualify actual outcomes separately. The final comparison must distinguish unchanged-source output variation from any future product correction.

## Deferred work

The V106 repair-authority diagnostic remains unexecuted and blocked under its existing terminal gate; V107 does not retroactively satisfy that gate. Prospective annotation-role and recurrence-terminology corrections remain separate and will not alter this recovery midstream. No push or deployment is included.
