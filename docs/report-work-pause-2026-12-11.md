# Report work pause — 11 December 2026

Paused at the user's explicit request. `RECOVERY_STATUS.md` is the canonical current-state ledger; this document is a readable handoff. Do not restart work until the user resumes it.

## What the user wants

Improve all five report types while retaining richness and warranted insight. The latest IFS report was better, but some sentences were hard to follow or appeared to be worded backwards, and its part names were too generic. Reports should describe the person's behaviors, motives, competing wishes and capacities. The questionnaire answers are private evidence and need not be discussed or narrated as events in the article.

The target was written by Sol 6.1. Its stronger craft remains relevant, but its unsupported psychological claims are not required coverage, and its generic part names are not a mandatory cast. Creative names, grounded comparisons and purposeful recaps remain allowed.

Authorized run settings: real unaided Codex CLI `gpt-6.1-sol`, `xhigh`, low verbosity, 40 minutes per call, no API monetary cap. Ordinary pipeline repairs remain allowed; manual rewrites, target passages, prior drafts, suggested names and evaluation feedback must not enter the writer's input. Commit meaningful progress locally; do not push or deploy.

## Saved product progress

Product commit: `7bdb5ba96bac4acecf3969eda48a1541b72943fb`.

- All five active author commissions now ask for ordinary words, clear subjects and direct verbs, an easy-to-find main thought, and qualifications next to what they qualify. These replace vague natural-prose direction.
- IFS names must reflect how a part handles a particular concern for this person, beyond a generic job or desired result. No prescribed names or part count were added.
- The annotator's extra requirement to prove a single underlying part from shared aims was removed. Functional roles, source fidelity and Exile safeguards remain.
- Public identifier checks now examine the actual rendered article. Private evidence references no longer trigger an unnecessary annotation repair.
- Quoted or multiline finite schema choices use an escaped exact-membership pattern on the wire. Original local identifiers and validation remain unchanged. The regression fixture now includes inherited names, which the old fixture omitted.
- The PDF assessment subtitle was removed; the nonclinical footer remains. Page-boundary tests still exercise real page breaks.

Independent product review passed 66 checks, typechecking, finite-membership comparisons and inspection of all 11 historical PDF preview pages. Sparse State/Attachment final pages remain. These checks do **not** establish better generated prose or live compatibility of the new schema pattern.

Evidence:

- `docs/report-readability-and-boundary-fixes-v137.md`
- `.codex-temp/v137-root-product-acceptance.json` — `594291e63ac04d259007375bb059dc0b734ec134b9f9ed316788ef46be1181d6`
- `.codex-temp/v137-product-commit-binding.json` — `7978d0bdc3349968d67204a3e5de224b6d45a8c8663d733849bfac6b65af93c7`
- Source manifest: `abd25014f618558a21f4b006a58131a93685c803c9222e45f6e1bd8b1a8ecc3b`

The pause-notes commit advances HEAD after the product commit. Before any later preparation, bind the unchanged accepted product bytes to the actual current HEAD; do not reuse a stale HEAD assertion. `.codex-temp/v137-pause-commit-binding.json` records that transition after the notes commit.

## Exact unfinished work

No new native/model call or fresh Ellis report ran after the product changes.

The immediate next test was one synthetic Synthesis-schema compatibility call. It uses the complete current annotation schema and synthetic data containing the inherited ID `["IFS","N01"]`. Its purpose is to test the provider grammar that stopped the previous suite, not to measure prose.

Original prepared target:

- `.codex-temp/v137-schema-compat-work/prepared.json`
- SHA `13e789d8a478f54a4b8998ef9f9f7cf3549ebd19b4c08232f1369c89510aa7cb`
- Status: **REVISE, never admitted, never run**.
- Independent return: `.codex-temp/v137-schema-compat-work/independent-return.json`, SHA `cbf5435d6a7b56599fd10d0d57fc7fa30ce0c8546d49614e3e73ec7ada235e79`.

Blocking finding `V137-PROBE-REVIEW-001`: `collectTrace` parses the entire public log before retaining its valid entries. A valid inference start and completion followed by a truncated JSON line throws and loses the returned start count, public bindings and request archive. Preserve already observable evidence and explicit adverse/unqualified status without reading opaque payloads or treating malformed evidence as a pass. Fifteen other independent checks passed; independent full-envelope behavioral checks were not completed after this finding.

The implementer created new G2 copies but **has not implemented the parser correction or run G2 checks**:

- `.codex-temp/v137-schema-compat-g2-runner.ts`
- `.codex-temp/v137-schema-compat-g2.test.ts`
- `.codex-temp/v137-schema-compat-g2-work/origin.json`
- Pause receipt: `.codex-temp/v137-schema-compat-g2-work/pause-20261211.json`, SHA `84e2fb0c342265f87a7f85dd48232ee3ee0553ccd146f736c2dad43b83b4dcbc`.

The following IFS test has only a partial, unchecked helper: `.codex-temp/run-ifs-readability-v138.ts`. Its tests and implementation receipt do not exist. Keep this lane held until the blocking probe correction is settled. These helper/evidence files are ignored local workspace files, not committed product code.

## Resume in this order

1. Read the current ledger, this handoff, the implementer's pause receipt and the complete independent finding. Verify current HEAD/source and reconcile the stopped agents. Do not infer any native admission from an old acceptance file.
2. Finish only the bounded G2 trace-accounting correction. Preserve the original candidate, prepared inputs and adverse evidence. Run affected offline cases with native/child launches denied, including the truncated-log counterexample and opaque-read negatives. Do not broaden into another execution architecture.
3. Freeze the corrected helper and prepare a **new** context/input generation. The prior context has been restored, so its prepared launch is no longer current. Update the G2 commit pin and root HEAD assertion to the verified pause-commit binding. Reuse valid checks by exact dependency identity.
4. Obtain complete independent prepared revalidation. The existing fresh episode `/root/v137_probe_prepared_acceptance` may recheck this bounded correction if its context remains adequate and no new design contract is adopted. It must also complete the previously unrun envelope checks. If unavailable, use a fresh eligible reviewer. The implementer cannot accept its own design.
5. Root may then admit **one** synthetic native call, join that exact process, retain every actual/failed/unqualified attempt, restore the context and independently close the result/history. No retry, replay or replacement draw follows a failed call. Grammar success establishes only compatibility.
6. After successful compatibility closure, finish and independently qualify the one-report IFS helper. Run the actual current pipeline with the exact 52-answer source, ordinary repairs, stored validation and verified PDF. Root must judge the complete first draft before reading ordinary reviews/final output, then judge the final separately. Compare both to the target and V136 for readability, specific useful names, emotional development, richness and source fidelity. A one-report gain does not complete the all-five goal.

## Setup lessons and safe stopped state

- Create a new work directory before redirecting logs into it. The package uses CJS; avoid top-level `await` in these test entrypoints. Two initial offline startup failures and the late before-third diagnosis are preserved. The original corrected checker reached 17/17 passes; do not repeat it just to recreate success.
- Actual context construction, preparation and run must use the same approved normal-host execution mode. Separate managed commands supplied different `TEMP`/`TMP` directories and caused preparation1 to fail. Normal-host preparation2 succeeded. Do not overwrite those variables to manufacture equality.
- Run the context scripts directly in PowerShell 7. Calling `powershell.exe` selects Windows PowerShell 5.1 and is incompatible with their `utf8NoBOM` use.
- Respect the existing retry-memory rule: before a third same-family setup failure, obtain the bounded fresh diagnosis and **wait for root disposition before retrying**. Successful setup and genuine counterexamples are different from report-quality evidence.
- Root cleanup completed once: tool `3cd0a9`, `.codex-temp/v137-probe-context-cleanup-result.json`, SHA `05cd8e2c435d0ba97deace483aeeb50e11d07db86c4e519e3747c1db870598f7`. Original permissions/inheritance restored exactly; temporary task instructions absent; working folder empty; observed native image absent at that edge. Root independently confirmed no trace, admission, spend or run receipt. No check/native session remains active. Do not rerun this cleanup or its old stage script.

The previous all-five suite remains four delivered reports plus failed Synthesis annotation. Its closure is `be7f1446`; `.codex-temp/v137-native-history.json` (`fcf83273`) still records **179 actual requests: 173 completed, six failed**. No new request belongs in history yet. Old collectors, closers and admissions are spent.

Comparison inputs: `docs/ellis-five-report-suite-v136g2-comparison.md`; `.report-dev/ellis-report-suite-v136g2-20261211/reports/IFS/first-manuscript.md` and `final-manuscript.md`; exact source at that suite's `inputs/IFS-source.json`; complete target `.report-dev/prompt-evaluation-20261019/voice-bible/Ellis_IFS_Report_New.md`. Existing root judgments are under `.codex-temp/v136g2-quality/`. Preserve their first/final distinction and the limits of prior independent agreement.
