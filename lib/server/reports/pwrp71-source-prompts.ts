import type { ReportType } from "../../question-engine/types.ts";
import type { Pwrp71SourcePackage } from "./pwrp71-source.ts";

type SourcePromptStage = "manuscript" | "manuscript_repair" | "annotation" | "source_review";

const authorKeys = {
  MAP: "mapping", IFS: "ifsAuthor", PV: "state", ATT: "attachment", SYNTHESIS: "synthesis",
} as const;

function section(text: string, heading: string): string {
  const matches = [...text.matchAll(/^## ([A-Z_]+)\s*$/gmu)];
  const selected = matches.filter(match => match[1] === heading);
  if (selected.length !== 1) throw new Error(`Source prompt requires one ${heading} section.`);
  const start = selected[0].index! + selected[0][0].length;
  const end = matches.find(match => match.index! > selected[0].index!)?.index ?? text.length;
  const content = text.slice(start, end).trim();
  if (!content) throw new Error(`Source prompt section ${heading} is empty.`);
  return content;
}

/** Each stage receives its own brief and only the current report lens. */
export function sourceStagePrompt(source: Pwrp71SourcePackage, reportType: ReportType, stage: SourcePromptStage): string {
  if (stage === "manuscript_repair") return source.prompts.sourceRepair;
  if (stage === "manuscript") return `${source.prompts[authorKeys[reportType]]}\n${source.prompts.voiceCompanion}`;
  if (reportType === "IFS") return stage === "annotation" ? source.prompts.ifsAnnotation : source.prompts.ifsSourceReviewer;
  const prompt = stage === "annotation" ? source.prompts.sourceAnnotation : source.prompts.sourceReviewer;
  return `${section(prompt, "SHARED")}\n\n${reportType} LENS\n\n${section(prompt, reportType)}`;
}
