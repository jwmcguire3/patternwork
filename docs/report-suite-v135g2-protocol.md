# V135 generation 2: consistent test-evidence handling

The authority, report scope, model/settings, limits, assessment criteria and failure rules in [the V135 protocol](report-suite-v135-protocol.md) remain in force. Its SHA-256 is `4da651b4ddaba706e754745d06849b60f4c2e006e7f9b941723bd4b6db450e0f`. This is the same single fresh five-report demonstration. Generation 1 made no model calls and received no native admission.

## Preserved rejection

Generation 1 reached zero-model preparation, then independent review reproduced `V135-PREFLIGHT-01`: the code freeze selected synthetic fixture payloads that the terminal closer would reject. Its successful unit tests did not cover that full relationship. All original source, tests, controls, preparation, outputs, failed checks and the rejecting review remain unchanged. Its temporary context was restored exactly before this correction.

The immutable rejection record is `.codex-temp/v135-rejected-preflight-disposition.json`, SHA-256 `2c51644f7d06f9de6b1ce5345da2b6d87ecd4bdff667c820e2dfa6e64e7be7b3`. The bounded DEEP decision is `.codex-temp/v135-fixture-evidence-decision.json`, SHA-256 `7604d0e25b0a048c1de41fa6b0eb5d62125e91774b619c8ad3746e7b51d0c01c`. It supplies design judgment, not independent acceptance.

## Correction

Use the existing lifecycle-aware `traceInventory` behavior consistently when selecting native test evidence, verifying preparation/runtime inputs and closing the run. Preserve the complete selected entry population, logs, source snapshots and outcomes. Freeze ordinary public files and lifecycle-selected request payloads by hash. Keep other trace payloads enumerated through their path, size and modification-time metadata only; do not read or hash their contents.

Verify the frozen public and lifecycle bindings **before** recomputing an inventory. A modified event file must fail its hash before it could authorize reading a previously opaque payload. Recompare the selected entries, public bindings, request paths and opaque metadata at each required verification boundary. Missing or added entries and changed public files or opaque metadata must fail.

The closer may hash these frozen, lifecycle-qualified test-evidence request files. That does not qualify them as actual model calls. They must never become attempt rows, identities, history companions or accepted native outputs. Actual calls retain their separate envelope, lifecycle, direct-close, freshness, output and status requirements. An arbitrary payload-path hash entry remains invalid.

For the three retained generation-1 fixtures, the expected inventory is nine public files and three opaque metadata entries. No directory or outcome is discarded. Same-size, restored-time substitution of opaque content remains intentionally unmeasured, as with the existing metadata-only privacy boundary.

## Bounded implementation and qualification

Use distinct `v135g2` source, test, helper, control, output and trace paths. Keep unchanged historical qualification references at their original paths and hashes. The G2 code target must also bind this protocol, its base protocol, the decision and the rejected-generation record. Do not overwrite a G1 source file or control to make an old preparation pass.

Change the evidence inventory, its consumers and focused tests; retain the current product prompts, source data, native execution rules and all-five route. Synthesis still waits for this suite's exact accepted IFS/State/Attachment layers. The current history remains the 129 actual requests in `.codex-temp/v134-native-history.json`; synthetic fixtures add none.

Before another actual preparation, run a denied-launch test through the shared selection, prepared verification and closure predicates. It must preserve all fixture evidence, permit only lifecycle-qualified request hashing and leave actual-request/history counts unchanged. Negative cases cover injected opaque hash entries, changed lifecycle authorization before any payload read, missing or changed public requests, added or removed entries, changed opaque metadata, malformed/escaping/wrong-kind/missing-target references, and attempted fixture promotion into actual history. Retain the exact temporary-instructions retirement tests and every other existing check.

After those checks, freeze the new target, stage the exact context, prepare the actual first requests and obtain a fresh complete independent review. This consequential evidence-handling change requires a new independent episode; neither its designer nor the implementation owner can accept it. Native execution requires a separate one-use admission afterward. Preserve the same failure-family memory across the generation change. Report execution, source fidelity, craft and PDF delivery remain separate outcomes.
