# Process-check failure and bounded correction

## What happened

V119 stopped after Attachment's third native response. The native process exited successfully and its request, single completed turn, public response and output schema were verified. The postflight process check then failed before the provider returned success to the application. Synthesis never started. The original run remains failed: 11 fresh native attempts and completed native turns, 10 successful provider boundaries, plus one separately recorded historical IFS author replay.

The decisive branch is `assertNoNativeProcess()` in `.codex-temp/run-repair-authority-v110.ts`: a process named like the pinned executable had no readable `ExecutablePath`. The check did not retain that row's PID, creation identity or path-query error. Later successful checks do not identify the missing row or establish that it was harmless. An exiting process, an inaccessible unrelated image and a competing pinned image remain possible explanations.

At `.codex-temp/run-report-suite-v119.ts:846`, `verifyRunningInputs()` completed before the explicit census call failed. Task-context verification and the successful provider return follow that call and were not reached. A saved review saying `accept` is therefore not application acceptance.

## Diagnosis disposition

The fresh, read-only `v119_census_diagnosis` found a diagnostic gap and proposed bounded identity resolution. Root verified the exact source branch and call order. Apply structured acquisition evidence and one identity-bound resolution attempt to future checks. Preserve all original V119 bytes and failed status.

The future check will preserve the existing rule: any observed pinned full executable path fails as active; any unresolved same-name process fails as unavailable. A same-name row may be excluded only when an authoritative full path belongs to that same process identity and is a different image. A later clean snapshot cannot erase a positive pinned-image observation.

Do not add an exited-process exception in this correction. PID equality, unbound disappearance, an absent creation identity, access denial or a lookup error cannot establish a harmless process. Retained-handle recovery is deferred unless actual evidence demonstrates that it is needed. This keeps the change smaller and avoids inventing an explanation for the historical failure.

## Implementation and test boundary

Add a reusable test-harness process check with timestamp, phase, pinned path, selected rows and structured acquisition/resolution errors. Retain only process metadata needed for this check, not command lines or credentials. Resolve ambiguous rows at most once, with a fixed timeout. Persist the diagnostic receipt before returning or throwing. Do not change frozen historical runners.

Focused offline tests must drive the actual check through injected acquisition/resolution: clean and unrelated rows pass; pinned images fail, including case differences; unknown, malformed, timed-out or identity-mismatched observations fail; an identity-bound different full image passes; pinned observations remain failures even if another observation is clean. Deny real process and model execution in those tests. Test a completed native output followed by failed postflight separately: preserve the output and failed boundary, return no successful provider result, and prevent subsequent dispatch. A live read-only census can then validate the Windows acquisition shape without making a model call.

Independent qualification of the original V119 terminal, exact history extension and a separate recovery contract are still required before reusing the saved Attachment output. This correction does not authorize a rerun, erase uncertainty about the old snapshot or prove the historical process check was a false alarm.

## Current limits

At publication this is an adopted correction design, not an implemented or tested fix. There has been one observed census failure and no census retry. The diagnosis does not reset that history. Report composition, repair preservation, review calibration and completion of Synthesis remain separate work.

## Prospective Windows qualification

After the focused offline tests pass and the implementation stops changing, root will make one bounded, zero-model qualification with these declared observations:

| Case | Expected result | What it establishes |
| --- | --- | --- |
| Default acquisition against the real pinned Codex CLI full path | PASS, otherwise stop and retain evidence | Current complete Windows census can establish the selected image is absent. |
| Default acquisition against the currently executing Node full path | FAIL with `NATIVE_PROCESS_ACTIVE`, including this worker's PID | A real, positively observed pinned image is rejected. This expected failure does not qualify that process as absent. |
| Actual current Node row with only its path deliberately masked, against a verified nonexistent alternative `node.exe` path; use the real Windows resolver | PASS with one exact-identity resolution to the actual different Node path | The real resolver can bind the same live process identity across queries. Acquisition masking is explicitly artificial, not a naturally occurring missing-path failure. |

Each case retains its structured receipt. The third case records the original safe process row and the exact masking operation; it introduces no model call, process launch/kill, prior-PID whitelist or exited-process exception. Any unexpected result ends this qualification with failure and no automatic repeat. None of these observations identifies V119's missing row or repairs its original failed status. Future real runner calls use the default acquisition/resolver without the qualification injection.
