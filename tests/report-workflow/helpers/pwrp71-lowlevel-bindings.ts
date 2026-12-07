import { createHash } from "node:crypto";

// Synthetic shape bindings for isolated graph/reference validation. These do not
// represent a formulation, presentation, or writer admission accepted by a pipeline.
export const syntheticCompiledBindings = Object.freeze({
  formulation_sha256: createHash("sha256").update("lowlevel-fixture:formulation").digest("hex"),
  presentation_sha256: createHash("sha256").update("lowlevel-fixture:presentation").digest("hex"),
  writer_admission_sha256: createHash("sha256").update("lowlevel-fixture:writer-admission").digest("hex"),
});
