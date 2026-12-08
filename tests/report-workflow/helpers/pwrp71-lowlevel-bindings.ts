import { createHash } from "node:crypto";

// Synthetic shape bindings for isolated graph/reference validation. These do not
// represent an annotation or manuscript accepted by the full pipeline.
export const syntheticCompiledBindings = Object.freeze({
  manuscript: "# Isolated graph fixture\n\n## Observed\n\nA reported response.\n",
  source_annotation_sha256: createHash("sha256").update("lowlevel-fixture:annotation").digest("hex"),
});
