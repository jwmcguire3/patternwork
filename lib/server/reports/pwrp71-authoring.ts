import type { JsonObject, ReportType } from '../../question-engine/types.ts';
import type { Pwrp71SourcePackage } from './pwrp71-source.ts';
import { SOURCE_MANUSCRIPT_SCHEMA } from './pwrp71-source-annotation.ts';
import { sourceStagePrompt } from './pwrp71-source-prompts.ts';

/** Preparation and dispatch validate the same current entry-stage contract. */
export function initialReportStage(source: Pwrp71SourcePackage, reportType: ReportType): {system: string; schema: JsonObject} {
  return {system: sourceStagePrompt(source, reportType, 'manuscript'), schema: structuredClone(SOURCE_MANUSCRIPT_SCHEMA)};
}
