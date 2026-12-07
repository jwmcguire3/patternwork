import type { JsonObject, ReportType } from '../../question-engine/types.ts';
import type { Pwrp71SourcePackage } from './pwrp71-source.ts';
import { formulationAuthoringSchema } from './pwrp71-formulation-compiler.ts';
import { stageSystem } from './pwrp71-formulation-integration.ts';
import { IFS_MANUSCRIPT_SCHEMA } from './pwrp71-source-annotation.ts';

/** Preparation and dispatch validate the same current entry-stage contract. */
export function initialReportStage(source: Pwrp71SourcePackage, reportType: ReportType): {system: string; schema: JsonObject} {
  return reportType === 'IFS'
    ? {system: source.prompts.ifsAuthor, schema: structuredClone(IFS_MANUSCRIPT_SCHEMA)}
    : {system: stageSystem(source, reportType, 'formulation'), schema: formulationAuthoringSchema(source.schemas.reportFormulation as JsonObject) as JsonObject};
}
