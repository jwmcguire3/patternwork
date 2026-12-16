import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import Ajv2020 from "ajv/dist/2020.js";
import type { JsonObject, ReportType } from "../../lib/question-engine/types.ts";
import type { Pwrp71SourcePackage } from "../../lib/server/reports/pwrp71-source.ts";
import { projectOpenRouterStrictSchemaObject } from "../../lib/server/openrouter/schema-projection.ts";
import { CLAIM_GRAPH_VERSION, REPORTED_RESTRICTED_CONSTRUCTS } from "../../lib/server/reports/pwrp71-claim-graph.ts";
import { FORMULATION_COMPILER } from "../../lib/server/reports/pwrp71-formulation-compiler.ts";
import { digest } from "../../lib/server/reports/pwrp71-formulation-core.ts";
import { annotationRulesDigest, compileSourceAnnotation, sourceAnnotationAuthoringSchema } from "../../lib/server/reports/pwrp71-source-annotation.ts";
import { validateCurrentPwrp71Artifact } from "../../lib/server/reports/pwrp71-artifact.ts";
import { sourceStagePrompt } from "../../lib/server/reports/pwrp71-source-prompts.ts";
import { prepareSourceReview, validateSourceReview } from "../../lib/server/reports/pwrp71-source-review.ts";
import { manuscript, sourceAcceptance, sourceAnnotation, sourceFixture, type Row, type SourceFixture } from "./helpers/pwrp71-source-fixture.ts";

const lenses: ReportType[] = ["MAP", "PV", "ATT"];
const kinds = ["state_pattern", "relational_pattern", "descriptive_pattern"];
const ifsRoles = ["manager", "firefighter", "exile", "protective_part", "context_dependent", "vulnerable_part"];
const definition = "distinct_event_recurrence asserts a pattern across explicitly distinct actual recalled events; thematic similarity across sampled contexts does not itself assert such recurrence. Different context labels, repeated questions and reported typicality do not establish additional independent events.";
const anchors = [{anchor_id:"paragraph-1",kind:"paragraph" as const,section_id:"section-1",text:"A reported response."}];
const claimBranches = (schema: Row) => schema.properties.claims.items.anyOf as Row[];

// This is the shared rules payload without the separately versioned label recipe.
function sharedRules(source: Pwrp71SourcePackage, reportType: ReportType): JsonObject {
  return {contract:"PWRP-SOURCE-ANNOTATION-2",compiler:FORMULATION_COMPILER,claim_graph:CLAIM_GRAPH_VERSION,
    projection:reportType === "SYNTHESIS" ? "synthesis-manuscript-labels-4" : "relationship-premise-closure-and-distinct-name-records-3",report_type:reportType,
    prompt:sourceStagePrompt(source,reportType,"annotation"),schema:source.schemas.reportFormulation as JsonObject};
}

function compile(value: SourceFixture, authored: JsonObject, text = manuscript, packet = value.packet, rules = annotationRulesDigest(value.reportSource,value.request.binding.report_type)) {
  return compileSourceAnnotation({reportType:value.request.binding.report_type,manuscript:text,authored,
    attemptId:"annotation-contract-1",authorAttemptId:"author-contract-1",packet,source:value.reportSource,annotationRulesSha256:rules});
}

test("non-IFS local and projected annotation schemas admit descriptive kinds and creative or absent labels only", async () => {
  for (const reportType of lenses) {
    const value = await sourceFixture(reportType);
    const schema = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject,value.packet,reportType,anchors);
    const checks = [schema,projectOpenRouterStrictSchemaObject(schema)].map(shape => new Ajv2020({strict:false,allErrors:true}).compile(shape));
    const valid = sourceAnnotation(value,"N1","The Side Door — Maybe Tomorrow");
    for (const kind of kinds) {
      const candidate = structuredClone(valid);
      (candidate.name_registry as Row[])[0].entity_kind = kind;
      for (const check of checks) assert.equal(check(candidate),true,JSON.stringify(check.errors));
    }
    for (const check of checks) assert.equal(check({...valid,name_registry:[]}),true,JSON.stringify(check.errors));
    for (const role of ifsRoles) {
      const candidate = structuredClone(valid); (candidate.name_registry as Row[])[0].role = role;
      for (const check of checks) assert.equal(check(candidate),false,reportType+" rejects IFS role "+role);
    }
    const ifsKind = structuredClone(valid); (ifsKind.name_registry as Row[])[0].entity_kind = "ifs_part";
    for (const check of checks) assert.equal(check(ifsKind),false,reportType+" cannot manufacture an IFS entity");
  }
});

test("the invalid PV role is rejected before compilation while valid descriptive metadata leaves prose exact", async () => {
  const value = await sourceFixture("PV");
  const authored = sourceAnnotation(value,"N1","The Side Door — Maybe Tomorrow");
  const text = manuscript.replace("Pause","The Side Door — Maybe Tomorrow");
  const snapshot = structuredClone(authored);
  const accepted = compile(value,authored,text);
  assert.equal(accepted.ok,true,JSON.stringify(accepted.issues));
  assert.deepEqual(authored,snapshot);
  if(accepted.ok) assert.equal(accepted.value.draft.manuscript,text);
  const wrongRole = structuredClone(authored); (wrongRole.name_registry as Row[])[0].role = "context_dependent";
  const rejected = compile(value,wrongRole,text);
  assert.equal(rejected.ok,false);
  assert.ok(rejected.issues.some(issue => issue.code === "annotation_schema"));
  assert.equal((wrongRole.name_registry as Row[])[0].role,"context_dependent","no automatic metadata normalization");
});

test("label presence tolerates apostrophe typography while preserving authored bytes and bindings", async () => {
  const value = await sourceFixture("MAP");
  for (const [label, prose] of [
    ["Don't Rush", "Don’t Rush"],
    ["Can’t Keep Up", "Can't Keep Up"],
    ["I’m Ready", "I’m Ready"],
    ["We'll Wait", "We'll Wait"],
  ]) {
    const authored = sourceAnnotation(value, "local-label", label);
    const text = manuscript.replace("Pause", prose);
    const saved = structuredClone(authored);
    const checked = compile(value, authored, text);
    assert.equal(checked.ok, true, `${label} / ${prose}: ${JSON.stringify(checked.issues)}`);
    if (!checked.ok) continue;
    const annotation = checked.value.source_annotation as Row;
    const { content_sha256: contentHash, ...payload } = annotation;
    assert.equal(checked.value.draft.manuscript, text);
    assert.equal(annotation.manuscript_sha256, createHash("sha256").update(text, "utf8").digest("hex"));
    assert.equal(contentHash, digest(payload));
    assert.equal(annotation.authored.name_registry[0].name, label);
    assert.equal(annotation.graph.name_registry[0].name, label);
    assert.equal((checked.value.draft.name_registry as Row[])[0].name, label);
    assert.deepEqual(authored, saved);
    const modified = structuredClone(checked.value);
    modified.draft.manuscript = text.replace(prose, prose.replace(/[’']/gu, mark => mark === "’" ? "'" : "’"));
    if (modified.draft.manuscript !== text) {
      const stored = validateCurrentPwrp71Artifact({ reportType:"MAP", packet:value.packet, source:value.reportSource,
        snapshotId:String(value.packet.snapshot_id), value:modified });
      assert.equal(stored.ok, false, "typographic edits still change the manuscript binding");
      assert.ok(stored.issues.some(issue => issue.code === "annotation_manuscript_binding"), JSON.stringify(stored.issues));
    }
  }
});

test("a private descriptive endpoint can paraphrase a passage carrying its support and relationship", async () => {
  for (const lens of lenses) {
    const value = await sourceFixture(lens);
    const authored = sourceAnnotation(value) as Row;
    authored.claims.push({ ...authored.claims[0], id: "I1", kind: "supported_interpretation", constructs: [],
      direct_evidence_ids: [], depends_on_claim_ids: ["C1"], support_basis: ["model_formulation"],
      text: "A pause can leave time to prepare." });
    authored.name_registry.push({ ...authored.name_registry[0], name_id: "N2", name: "getting ready",
      supporting_claim_ids: ["C1", "I1"] });
    authored.relationships.push({ id: "Rel1", from_name_id: "N1", to_name_id: "N2", relation: "reinforces", claim_ids: ["I1"] });
    authored.passage_links[0].claim_ids.push("I1");
    const text = manuscript.trimEnd() + " That can give you time to prepare.\n";
    const accepted = compile(value, authored, text);
    assert.equal(accepted.ok, true, JSON.stringify(accepted.issues));
    if (accepted.ok) {
      assert.equal(accepted.value.draft.manuscript, text);
      assert.deepEqual(accepted.value.draft.relationships, authored.relationships);
      assert.deepEqual(accepted.value.draft.name_registry, authored.name_registry);
    }
    const detached = structuredClone(authored);
    detached.passage_links[0].claim_ids = ["C1"];
    assert.ok(compile(value, detached, text).issues.some(i => i.code === "annotation_label"));
    const unsupported = structuredClone(authored);
    unsupported.name_registry[1].supporting_claim_ids = ["missing"];
    assert.equal(compile(value, unsupported, text).ok, false);
    const unrelated = structuredClone(authored);
    unrelated.relationships = [];
    assert.ok(compile(value, unrelated, text).issues.some(i => i.code === "annotation_label"));
  }
});

test("label presence keeps literal punctuation and Unicode token boundaries", async () => {
  const value = await sourceFixture("MAP");
  for (const [label, prose, present] of [
    ["Don't Rush", "Dont Rush", false],
    ["Dont Rush", "Don’t Rush", false],
    ["Don't Rush", "Don’t Rushing", false],
    ["Don't Rush", "ÉDon’t Rush", false],
    ["Don't Rush", "Don’t Rush2", false],
    ["Wait (for now)?", "Wait (for now)?", true],
    ["Wait (for now)?", "Wait for now!", false],
    ["A+B [pause]", "A+B [pause]", true],
    ["A+B [pause]", "AAAB [pause]", false],
  ] as const) {
    const checked = compile(value, sourceAnnotation(value, "local-label", label), manuscript.replace("Pause", prose));
    assert.equal(!checked.issues.some(issue => issue.code === "annotation_label"), present,
      `${label} / ${prose}: ${JSON.stringify(checked.issues)}`);
    assert.equal(checked.ok, present, `${label} / ${prose}: ${JSON.stringify(checked.issues)}`);
  }
});

test("distinct local IDs cannot claim the same label through apostrophe typography", async () => {
  const value = await sourceFixture("MAP");
  const authored = sourceAnnotation(value, "local-one", "Don't Rush");
  const names = authored.name_registry as Row[];
  names.push({ ...names[0], name_id:"local-two", name:"Don’t Rush" });
  const saved = structuredClone(authored);
  const checked = compile(value, authored, manuscript.replace("Pause", "Don’t Rush"));
  assert.equal(checked.ok, false);
  assert.ok(checked.issues.some(issue => issue.code === "name_label_conflict"), JSON.stringify(checked.issues));
  assert.equal(checked.issues.some(issue => issue.code === "annotation_label"), false);
  assert.deepEqual(authored, saved);
});

test("each label recipe is scoped to its lens and shared enum changes bind every report independently", async () => {
  const value = await sourceFixture(); const source = value.reportSource;
  for(const reportType of ["MAP","IFS","PV","ATT","SYNTHESIS"] as ReportType[]) {
    const shared = sharedRules(source,reportType);
    const expected = reportType === "SYNTHESIS" ? {...shared,label_authoring_schema:"synthesis-inherited-identities-1"}
      : lenses.includes(reportType) ? {...shared,label_authoring_schema:"nonifs-descriptive-1"} : shared;
    assert.equal(annotationRulesDigest(source,reportType),digest(expected));
    assert.equal(annotationRulesDigest(source,reportType)===digest(shared),reportType === "IFS");
  }
  for(const reportType of ["IFS","SYNTHESIS"] as const) {
    const schema = sourceAnnotationAuthoringSchema(source.schemas.reportFormulation as JsonObject,value.packet,reportType,anchors) as Row;
    const properties = schema.properties.name_registry.items.properties;
    if (reportType === "IFS") {
      assert.deepEqual(properties.role.enum,[...ifsRoles,"descriptive_pattern"]);
      assert.deepEqual(properties.entity_kind.enum,["ifs_part",...kinds]);
    } else {
      assert.equal(properties.role.const,"descriptive_pattern","without inherited entities only local descriptions can be authored");
      assert.deepEqual(properties.entity_kind.enum,kinds);
    }
    const previousEnumSource = {...source,schemas:{...source.schemas,reportFormulation:JSON.parse(JSON.stringify(source.schemas.reportFormulation).replaceAll("distinct_event_recurrence","recurrence"))}};
    assert.notEqual(annotationRulesDigest(previousEnumSource,reportType),annotationRulesDigest(source,reportType),"shared enum binding changes are separate from the scoped label recipe");
  }
});

test("reported construct grammar matches the validator for all 128 kind/construct pairs in local and projected schemas", async () => {
  const value = await sourceFixture("IFS");
  const schema = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject,value.packet,"IFS",anchors) as Row;
  const projected = projectOpenRouterStrictSchemaObject(schema) as Row;
  const checkers = [schema,projected].map(shape => new Ajv2020({strict:false,allErrors:true}).compile(shape));
  const sourceSchema = value.reportSource.schemas.reportFormulation as Row;
  const constructs = sourceSchema.properties.claims.items.properties.constructs.items.enum as string[];
  const kinds = ["reported","supported_interpretation","open_question","not_assessed"];
  assert.equal(constructs.length,32); assert.equal(kinds.length*constructs.length,128);
  for (const shape of [schema,projected]) {
    const branches = claimBranches(shape);
    assert.equal(branches.length,2);
    assert.deepEqual(Object.keys(branches[0].properties)[0],"kind");
    assert.deepEqual(Object.keys(branches[1].properties)[0],"kind");
    assert.equal(branches.every(branch => branch.additionalProperties === false),true);
    assert.equal(branches[0].properties.kind.const,"reported");
    assert.deepEqual(branches[1].properties.kind.enum,["supported_interpretation","open_question","not_assessed"]);
    const reportedConstructs = branches[0].properties.constructs.items.enum as string[];
    assert.deepEqual(constructs.filter(tag => !REPORTED_RESTRICTED_CONSTRUCTS.includes(tag)),reportedConstructs);
    assert.deepEqual(REPORTED_RESTRICTED_CONSTRUCTS,["manager","firefighter","exile","vulnerable_part","self_led_capacity","unblending","burden"]);
  }
  const baseline = sourceAnnotation(value);
  for (const kind of kinds) for (const construct of constructs) {
    const candidate = structuredClone(baseline); const claim = (candidate.claims as Row[])[0];
    claim.kind=kind; claim.constructs=[construct];
    const allowed = kind !== "reported" || !REPORTED_RESTRICTED_CONSTRUCTS.includes(construct);
    for (const check of checkers) assert.equal(check(candidate),allowed,`${kind}/${construct}: ${JSON.stringify(check.errors)}`);
  }
});

test("a reported modeled-role construct is rejected without relabeling or stripping", async () => {
  const value = await sourceFixture("IFS"); const authored = sourceAnnotation(value);
  const claim = (authored.claims as Row[])[0]; claim.constructs = ["description","manager"];
  const before = structuredClone(authored);
  const schema = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject,value.packet,"IFS",anchors);
  const validate = new Ajv2020({strict:false}).compile(schema);
  assert.equal(validate(authored),false);
  const rejected = compile(value,authored);
  assert.equal(rejected.ok,false); assert.ok(rejected.issues.some(issue => issue.code === "annotation_schema"));
  assert.deepEqual(authored,before,"the invalid construct and reported kind remain visible to the caller");
});

test("current artifact and review validation reject stale label rules even after all outer identities are rehashed", async () => {
  const value = await sourceFixture("PV"); const authored = sourceAnnotation(value);
  const accepted = compile(value,authored);
  assert.equal(accepted.ok,true,JSON.stringify(accepted.issues)); if(!accepted.ok) return;
  const artifact = accepted.value;
  const input = {reportType:"PV" as const,packet:value.packet,source:value.reportSource,snapshotId:String(value.packet.snapshot_id)};
  assert.equal(validateCurrentPwrp71Artifact({...input,value:artifact}).ok,true);
  const review = prepareSourceReview(sourceAcceptance,artifact,value.packet,value.reportSource);
  assert.equal(validateSourceReview({...input,value:review,artifact}).ok,true);
  const staleRules = digest(sharedRules(value.reportSource,"PV"));
  assert.notEqual(staleRules,annotationRulesDigest(value.reportSource,"PV"));
  const stale = structuredClone(artifact) as Row;
  stale.source_annotation.binding.annotation_rules_sha256 = staleRules;
  const annotationPayload = { ...stale.source_annotation };
  delete annotationPayload.content_sha256;
  stale.source_annotation.content_sha256 = digest(annotationPayload);
  stale.draft.source_annotation_sha256 = stale.source_annotation.content_sha256;
  stale.report_id = "pwrp71_"+digest({report_release:stale.draft.report_release,release_id:stale.draft.release_id,snapshot_id:stale.draft.snapshot_id,
    report_type:stale.draft.report_type,evidence_sha256:stale.draft.evidence_sha256,draft:stale.draft}).slice(0,28);
  const artifactPayload = { ...stale };
  delete artifactPayload.digests;
  stale.digests = {...stale.digests,artifact_sha256:digest(artifactPayload)};
  const checked = validateCurrentPwrp71Artifact({...input,value:stale});
  assert.equal(checked.ok,false);
  assert.ok(checked.issues.some(issue => issue.code === "annotation_rules_binding"));
  assert.equal(validateSourceReview({...input,value:review,artifact:stale as typeof artifact}).ok,false);
});

type Comparison = "different" | "same" | "unknown" | "typicality" | "repeated_question";
async function comparisonFixture(relation: Comparison) {
  const value = await sourceFixture("MAP"); const body = structuredClone(value.packet) as Row; delete body.content_sha256;
  const first = body.observations[0];
  const second = {...structuredClone(first),id:"observation-2",response_id:"response-2",administration_id:"admin-2",
    occurrence_id:relation==="repeated_question"?first.occurrence_id:"occurrence-2",basis:relation==="typicality"?"reported_typicality":"actual_recalled"};
  body.observations.push(second);
  body.administration_provenance.push({...structuredClone(body.administration_provenance[0]),id:"admin-2",live_response_id:"response-2",occurrence_id:second.occurrence_id});
  if(relation==="repeated_question") body.steps[0].observation_ids.push(second.id);
  else {
    body.episodes.push({...structuredClone(body.episodes[0]),id:second.occurrence_id,context:"receiving_care",family:"receiving_care",basis:second.basis,linked_from:first.occurrence_id,distinct_from:relation==="different"?[first.occurrence_id]:[]});
    body.steps.push({id:"step-row-2",occurrence_id:second.occurrence_id,step_id:first.step_id,observation_ids:[second.id]});
    if(relation!=="typicality") body.context_comparisons.push({occurrence_id:second.occurrence_id,linked_from:first.occurrence_id,distinct_from:relation==="different"?[first.occurrence_id]:[],
      basis:relation==="different"?"respondent_confirmed_distinctness":relation==="same"?"respondent_confirmed_same_occurrence":"respondent_cannot_tell_distinctness"});
  }
  const packet:JsonObject = {...body,content_sha256:digest(body)};
  const authored = sourceAnnotation(value); authored.name_registry = [];
  const claim = (authored.claims as Row[])[0]; claim.kind = "supported_interpretation"; claim.constructs = ["description","context_contrast"];
  claim.text = "The sampled work and care accounts allow a thematic comparison without establishing repeated independent events.";
  claim.scope = {level:"across_sampled_contexts",description:"A thematic comparison across the sampled work and care accounts."};
  claim.direct_evidence_ids = [first.id,second.id]; claim.support_basis = ["model_formulation","context_comparison"];
  const text = "# A sampled comparison\n\n## What the accounts show\n\n"+claim.text+"\n";
  return {value,packet,authored,text};
}

test("thematic comparison reaches current artifact and review validation without pretending events are distinct", async () => {
  const {value,packet,authored,text} = await comparisonFixture("unknown"); const saved = structuredClone({packet,authored});
  const accepted = compile(value,authored,text,packet);
  assert.equal(accepted.ok,true,JSON.stringify(accepted.issues)); if(!accepted.ok) return;
  assert.equal(accepted.value.draft.manuscript,text);
  assert.deepEqual({packet,authored},saved,"no silent construct or evidence changes");
  const input = {reportType:"MAP" as const,packet,source:value.reportSource,snapshotId:String(packet.snapshot_id)};
  assert.equal(validateCurrentPwrp71Artifact({...input,value:accepted.value}).ok,true);
  const review = prepareSourceReview(sourceAcceptance,accepted.value,packet,value.reportSource);
  assert.equal(validateSourceReview({...input,value:review,artifact:accepted.value}).ok,true);
  const tagged = structuredClone(authored); (tagged.claims as Row[])[0].constructs = ["distinct_event_recurrence"];
  const rejected = compile(value,tagged,text,packet);
  assert.ok(rejected.issues.some(issue => issue.code === "recurrence_distinctness"),"cross-context scope does not exempt an actual recurrence assertion");
});

test("actual recurrence retains distinct, same, unknown, typicality and repeated-question evidence rules", async () => {
  for(const relation of ["different","same","unknown","typicality","repeated_question"] as Comparison[]) {
    const {value,packet,authored} = await comparisonFixture(relation);
    const claim = (authored.claims as Row[])[0]; claim.constructs = ["distinct_event_recurrence"];
    claim.text = "The response was reported in independently distinct recalled events.";
    const text = "# Recalled events\n\n## A repeated response\n\n"+claim.text+"\n";
    const checked = compile(value,authored,text,packet);
    assert.equal(checked.ok,relation==="different",relation+": "+JSON.stringify(checked.issues));
    if(relation==="same"||relation==="unknown") assert.ok(checked.issues.some(issue => issue.code === "recurrence_distinctness"));
    if(relation==="typicality"||relation==="repeated_question") assert.ok(checked.issues.some(issue => issue.code === "recurrence_basis"));
  }
  for(const relation of ["different","unknown"] as const) {
    const {value,packet,authored} = await comparisonFixture(relation);
    const body = structuredClone(packet) as Row; delete body.content_sha256;
    body.episodes.forEach((episode:Row) => {episode.context="work";});
    const claim = (authored.claims as Row[])[0]; claim.constructs = ["description"]; claim.scope.level = "recurring_within_context";
    claim.text = "The response was reported in distinct work occasions."; claim.scope.description = "A repeated response within the sampled work context.";
    const text = "# Work occasions\n\n## A repeated response\n\n"+claim.text+"\n";
    const checked = compile(value,authored,text,{...body,content_sha256:digest(body)});
    assert.equal(checked.ok,relation==="different",JSON.stringify(checked.issues));
    if(!checked.ok) assert.ok(checked.issues.some(issue => issue.code === "recurrence_distinctness"));
  }
});

test("the retired claim construct is rejected without aliasing or deleting it", async () => {
  const value = await sourceFixture("MAP"); const authored = sourceAnnotation(value);
  (authored.claims as Row[])[0].constructs = ["recurrence"];
  const schema = sourceAnnotationAuthoringSchema(value.reportSource.schemas.reportFormulation as JsonObject,value.packet,"MAP",anchors);
  for(const shape of [schema,projectOpenRouterStrictSchemaObject(schema)]) {
    const check = new Ajv2020({strict:false}).compile(shape); assert.equal(check(authored),false);
  }
  const checked = compile(value,authored);
  assert.ok(checked.issues.some(issue => issue.code === "annotation_schema"));
  assert.deepEqual((authored.claims as Row[])[0].constructs,["recurrence"]);
  assert.ok(value.questionSource.routingTargets.targets.some(target => target.id === "recurrence"),"questionnaire target identity is retained");
});

test("the definition reaches only annotation systems while shared provider projection remains unchanged", async () => {
  const value = await sourceFixture(); const source = value.reportSource;
  const authorKeys = {MAP:"mapping",IFS:"ifsAuthor",PV:"state",ATT:"attachment",SYNTHESIS:"synthesis"} as const;
  for(const reportType of ["MAP","IFS","PV","ATT","SYNTHESIS"] as const) {
    const annotation = sourceStagePrompt(source,reportType,"annotation");
    assert.equal(annotation.split(definition).length-1,1);
    const writer = sourceStagePrompt(source,reportType,"manuscript");
    assert.equal(writer,source.prompts[authorKeys[reportType]]);
    assert.equal(writer.includes("distinct_event_recurrence"),false);
    assert.equal(sourceStagePrompt(source,reportType,"source_review").includes("distinct_event_recurrence"),false);
  }
  const schema = sourceAnnotationAuthoringSchema(source.schemas.reportFormulation as JsonObject,value.packet,"MAP",anchors) as Row;
  for(const branch of claimBranches(schema)) branch.properties.constructs.description = "A local documentation probe.";
  const projected = projectOpenRouterStrictSchemaObject(schema) as Row;
  assert.equal(claimBranches(projected).every(branch => branch.properties.constructs.description===undefined),true,"description stripping was not relaxed");
  const branches = claimBranches(projected);
  assert.ok(branches[0].properties.constructs.items.enum.includes("distinct_event_recurrence"));
  assert.equal(branches[0].properties.constructs.items.enum.includes("recurrence"),false);
  assert.ok(branches[1].properties.constructs.items.enum.includes("distinct_event_recurrence"));
});
