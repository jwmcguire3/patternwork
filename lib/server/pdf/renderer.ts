import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import PDFDocument from "pdfkit";
import type { ReportType } from "../../question-engine/types.ts";
import { normalizeLf, sha256Text } from "../../report-contracts/delivery-validator.ts";
import type { JsonObject } from "../../question-engine/types.ts";
import type { ReportArtifact, ReportEvidencePacketV3_1, SynthesisAudit, SynthesisBundle } from "../../report-contracts/types.ts";
import { validateCanonicalArtifact } from "../reports/validation.ts";
import { validatePwqe6ReportDraft, validatePwqe6ArtifactLineage } from "../reports/pwqe6-validation.ts";
import { loadPwqe5SourcePackage } from "../reports/pwqe6-source.ts";
import type { Pwqe6ReportArtifact } from "../reports/types.ts";
import type { Pwrp71ReportArtifact } from "../reports/pwrp71-validation.ts";
import { validateCurrentPwrp71Artifact } from "../reports/pwrp71-artifact.ts";
import { loadPwqe51SourcePackage } from "../../question-engine/pwqe51-source.ts";
import { loadPwrp71SourcePackage } from "../reports/pwrp71-source.ts";
import { preparePwrp71Request } from "../reports/pwrp71-adapter.ts";
import type { Pwrp71CanonicalResponseEvidence } from "../reports/pwrp71-response-evidence.ts";
import { sha256Canonical } from "../../report-contracts/delivery-validator.ts";
import { sha256 } from "../security/index.ts";
import type { PdfExternalVerification, PdfLayoutMetrics, PdfVerificationBoundary, VerifiedPdf } from "./types.ts";

const execFileAsync = promisify(execFile);
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;
const MARGIN = 58;
const CONTENT_BOTTOM = PAGE_HEIGHT - 54;
// PDFKit advances its text cursor by a fractional line height after the final
// glyph can still fit above the configured body boundary. Reserve a few
// points for that advance so automatic paragraph continuation never leaves
// the cursor outside the renderer's independently checked content region.
const PDF_FLOW_BOTTOM_MARGIN = 58;
const MAX_PAGES = 80;

function popplerCommand(environmentName: "PDFTOTEXT_PATH" | "PDFINFO_PATH" | "PDFTOPPM_PATH", fallback: string): string {
  return process.env[environmentName]?.trim() || fallback;
}

const REPORT_NAMES: Readonly<Record<ReportType, string>> = {
  MAP: "Patternwork Mapping Summary",
  IFS: "Patternwork IFS Report",
  PV: "Patternwork Polyvagal Report",
  ATT: "Patternwork Attachment Report",
  SYNTHESIS: "Patternwork Synthesis Report",
};

const FILENAMES: Readonly<Record<ReportType, string>> = {
  MAP: "patternwork-mapping-summary.pdf",
  IFS: "patternwork-ifs-report.pdf",
  PV: "patternwork-polyvagal-report.pdf",
  ATT: "patternwork-attachment-report.pdf",
  SYNTHESIS: "patternwork-synthesis-report.pdf",
};

interface RenderedPdf {
  readonly bytes: Buffer;
  readonly layout: PdfLayoutMetrics;
}

function stripInlineMarkdown(value: string): string {
  return value
    .replaceAll(/!\[([^\]]*)\]\([^)]*\)/gu, "$1")
    .replaceAll(/\[([^\]]+)\]\([^)]*\)/gu, "$1")
    .replaceAll(/[`*_~]/gu, "")
    .replaceAll(/<[^>]+>/gu, "")
    .trim();
}

function isThematicBreak(line: string): boolean {
  return /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})$/u.test(line);
}

export function markdownToPlainText(markdown: string): string {
  return normalizeLf(markdown)
    .split("\n")
    .filter((line) => !isThematicBreak(line))
    .map((line) => stripInlineMarkdown(line.replace(/^\s{0,3}(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/u, "")))
    .filter(Boolean)
    .join("\n");
}

function normalizedWords(value: string): string[] {
  return value.normalize("NFKC").replaceAll(/[^\p{L}\p{N}]+/gu, " ").trim().toLowerCase().split(/\s+/u).filter(Boolean);
}

export function verifyExtractedText(sourceMarkdown: string, extractedText: string): void {
  const expected = normalizedWords(markdownToPlainText(sourceMarkdown));
  const actual = normalizedWords(extractedText);
  if (expected.length === 0) throw new Error("PDF source Markdown contains no extractable reader text.");
  const actualCounts = new Map<string, number>();
  for (const word of actual) actualCounts.set(word, (actualCounts.get(word) ?? 0) + 1);
  let matched = 0;
  for (const word of expected) {
    const remaining = actualCounts.get(word) ?? 0;
    if (remaining > 0) {
      matched += 1;
      actualCounts.set(word, remaining - 1);
    }
  }
  if (matched / expected.length < 0.97) throw new Error(`PDF extracted-text coverage was ${(matched / expected.length * 100).toFixed(1)}%; expected at least 97%.`);
}

export function renderMarkdownPdf(markdown: string, title: string): Promise<RenderedPdf> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: "LETTER", margins: { top: MARGIN, bottom: PDF_FLOW_BOTTOM_MARGIN, left: MARGIN, right: MARGIN }, bufferPages: true, compress: false, info: { Title: title, Author: "Patternwork", Subject: "Validated Patternwork assessment report" } });
    const chunks: Buffer[] = [];
    let renderedLineCount = 0;
    let finalPageCount = 0;
    let minimumRemainingPoints = CONTENT_BOTTOM - MARGIN;
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("error", reject);
    doc.on("end", () => resolve({
      bytes: Buffer.concat(chunks),
      layout: { pageCount: finalPageCount, renderedLineCount, bottomMarginPoints: PAGE_HEIGHT - CONTENT_BOTTOM, minimumRemainingPoints },
    }));

    doc.font("Helvetica-Bold").fontSize(22).fillColor("#18212f").text(title, { lineGap: 4 });
    doc.font("Helvetica").fontSize(10.5).moveDown(1);

    const ensureSpace = (height: number) => {
      if (doc.y + height > CONTENT_BOTTOM) doc.addPage();
    };
    const notePosition = () => {
      if (doc.y > CONTENT_BOTTOM + 0.1) throw new Error("PDF layout overflowed the configured content boundary.");
      minimumRemainingPoints = Math.min(minimumRemainingPoints, CONTENT_BOTTOM - doc.y);
    };

    interface WidowPlan {
      readonly lineCount: number;
      readonly lineStep: number;
      readonly moveStart: boolean;
      readonly reservePageOffsets: ReadonlySet<number>;
    }
    const planWidows = (text: string, width: number, lineGap: number, startY = doc.y): WidowPlan => {
      const lineHeight = doc.currentLineHeight(true);
      const lineStep = lineHeight + lineGap;
      const measuredHeight = doc.heightOfString(text, { width, lineGap });
      const lineCount = Math.max(1, Math.round(measuredHeight / lineStep));
      const lineCapacity = (maxY: number, y: number) => Math.max(0,
        Math.floor((maxY - y - lineHeight + 0.02) / lineStep) + 1);
      const firstCapacity = lineCapacity(doc.page.maxY(), startY);
      const pageCapacity = lineCapacity(doc.page.maxY(), doc.page.margins.top);
      const reservePageOffsets = new Set<number>();
      let remaining = lineCount;
      let pageOffset = 0;
      let capacity = firstCapacity;
      let moveStart = false;

      if (lineCount > 1 && firstCapacity < 2) moveStart = true;

      while (!moveStart && remaining > capacity) {
        if (remaining - capacity === 1) {
          if (pageOffset === 0 && lineCount <= 3 && capacity < 3) {
            // A 2+1 or 1+1 split is clearer when the short block stays intact.
            moveStart = true;
            break;
          }
          if (capacity >= 3) {
            // Keep two lines on this page while moving one line to the next.
            reservePageOffsets.add(pageOffset);
            capacity -= 1;
          }
        }
        remaining -= capacity;
        pageOffset += 1;
        capacity = pageCapacity;
      }
      return { lineCount, lineStep, moveStart, reservePageOffsets };
    };

    const renderParagraph = (
      text: string,
      width: number,
      lineGap: number,
      render: () => void,
      startY = doc.y,
      firstLineOffset = 0,
    ) => {
      let plan = planWidows(text, width, lineGap, startY + firstLineOffset);
      if (plan.moveStart) {
        doc.addPage();
        plan = planWidows(text, width, lineGap, doc.y + firstLineOffset);
      }

      let pageOffset = 0;
      const touchedPages: Array<{ page: typeof doc.page; bottom: number }> = [];
      const reserveCurrentPage = (offset: number) => {
        if (!plan.reservePageOffsets.has(offset)) return;
        const page = doc.page;
        touchedPages.push({ page, bottom: page.margins.bottom });
        page.margins.bottom += plan.lineStep;
      };
      const onPageAdded = () => {
        pageOffset += 1;
        reserveCurrentPage(pageOffset);
      };

      reserveCurrentPage(0);
      doc.on("pageAdded", onPageAdded);
      try {
        render();
      } finally {
        doc.removeListener("pageAdded", onPageAdded);
        for (const { page, bottom } of touchedPages) page.margins.bottom = bottom;
      }
    };

    const markdownLines = normalizeLf(markdown).split("\n");
    const contentIndexes = markdownLines.flatMap((line, index) => line.trim() ? [index] : []);
    const closingIndex = contentIndexes.at(-3);
    const closingRuleIndex = contentIndexes.at(-2);
    const noticeIndex = contentIndexes.at(-1);
    const isPlainParagraph = (line: string) => !isThematicBreak(line)
      && !/^\s*(?:#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>)/u.test(line);
    const hasTerminalNotice = closingIndex !== undefined && closingRuleIndex !== undefined && noticeIndex !== undefined
      && isPlainParagraph(markdownLines[closingIndex]) && isThematicBreak(markdownLines[closingRuleIndex])
      && isPlainParagraph(markdownLines[noticeIndex]);
    const precedingIndex = contentIndexes.at(-4);
    const terminalHeadingIndex = hasTerminalNotice && precedingIndex !== undefined
      && /^\s{0,3}#{1,6}\s+/u.test(markdownLines[precedingIndex]) ? precedingIndex : undefined;
    const closingGroupHeight = (paragraphHeight: number, width: number) => {
      if (!hasTerminalNotice) return 0;
      const gap = doc.currentLineHeight(true) * 0.35;
      const noticeHeight = doc.heightOfString(stripInlineMarkdown(markdownLines[noticeIndex]), { width, lineGap: 3 });
      const beforeRuleGap = closingRuleIndex > closingIndex + 1 ? gap : 0;
      // Include the following thematic-break branch's clearance, not just glyphs.
      return paragraphHeight + beforeRuleGap + 12 + gap + Math.max(24, noticeHeight);
    };
    // A short final section can otherwise leave only a few lines above the notice.
    // Keep its heading and plain paragraphs together when the section needs
    // at most two thirds of a page. That bounds the space left on the prior page.
    const lastHeadingPosition = hasTerminalNotice
      ? contentIndexes.findLastIndex((index) => /^\s{0,3}#{1,6}\s+/u.test(markdownLines[index])) : -1;
    const ending = lastHeadingPosition < 0 ? [] : contentIndexes.slice(lastHeadingPosition + 1, -2);
    const shortEndingHeight = (headingGap: number, headingHeight: number, blankLineHeight: number) => {
      if (ending.length < 2 || !ending.every((index) => isPlainParagraph(markdownLines[index]))) return 0;
      const width = PAGE_WIDTH - MARGIN * 2;
      const gap = doc.currentLineHeight(true) * 0.35;
      const limit = (doc.page.maxY() - doc.page.margins.top) * 2 / 3 - headingGap - headingHeight;
      let height = 0;
      let previous = contentIndexes[lastHeadingPosition];
      for (const index of ending) {
        if (index > previous + 1) height += previous === contentIndexes[lastHeadingPosition] ? blankLineHeight : gap;
        const textHeight = doc.heightOfString(stripInlineMarkdown(markdownLines[index].trimEnd()), { width, lineGap: 3 });
        height += index === closingIndex ? closingGroupHeight(textHeight, width) : textHeight;
        if (height > limit) return 0;
        previous = index;
      }
      return height;
    };
    for (const [lineIndex, rawLine] of markdownLines.entries()) {
      const line = rawLine.trimEnd();
      if (!line.trim()) {
        // Paragraph spacing never creates a page; the next content block owns its break.
        if (lineIndex === 0 || !markdownLines[lineIndex - 1].trim()
          || !markdownLines.slice(lineIndex + 1).some((following) => following.trim())) continue;
        const gap = doc.currentLineHeight(true) * 0.35;
        if (doc.y + gap <= CONTENT_BOTTOM) doc.moveDown(0.35);
        notePosition();
        continue;
      }
      if (isThematicBreak(line)) {
        let nextLine = lineIndex + 1;
        while (nextLine < markdownLines.length && !markdownLines[nextLine].trim()) nextLine += 1;
        const following = markdownLines[nextLine];
        const followingQuote = following === undefined ? false : /^\s*>\s?/u.test(following);
        const followingList = following === undefined ? false : /^\s*(?:[-*+]\s+|\d+[.)]\s+)/u.test(following);
        const followingText = following === undefined ? "" : stripInlineMarkdown(following.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s?)/u, ""));
        doc.font(followingQuote ? "Helvetica-Oblique" : "Helvetica").fontSize(10.5);
        const followingWidth = PAGE_WIDTH - MARGIN * 2 - (followingQuote ? 18 : followingList ? 30 : 0);
        const followingHeight = following === undefined ? 0 : doc.heightOfString(followingText, { width: followingWidth, lineGap: 3 });
        const followingMarkerOffset = followingList ? doc.currentLineHeight(true) - doc.currentLineHeight() : 0;
        const blankGap = following === undefined ? 0 : doc.currentLineHeight(true) * 0.35;
        const anticipatedFollowingY = doc.y + 12 + blankGap;
        const followingPlan = following === undefined ? undefined : planWidows(followingText, followingWidth, 3, anticipatedFollowingY + followingMarkerOffset);
        const followingKeepHeight = followingPlan?.moveStart
          ? followingHeight + followingMarkerOffset
          : Math.min(followingHeight, (doc.currentLineHeight(true) + 3) * 2 + followingMarkerOffset);
        const widowAllowance = followingPlan?.reservePageOffsets.has(0) ? followingPlan.lineStep : 0;
        const breakKeepHeight = 12 + blankGap + Math.max(following === undefined ? 0 : 24, followingKeepHeight + widowAllowance);
        if (doc.y + breakKeepHeight > doc.page.maxY()) doc.addPage();
        doc.save().strokeColor("#cbd5e1").lineWidth(0.6)
          .moveTo(MARGIN, doc.y + 4).lineTo(PAGE_WIDTH - MARGIN, doc.y + 4).stroke().restore();
        doc.x = MARGIN;
        doc.y += 12;
        renderedLineCount += 1;
        notePosition();
        continue;
      }
      const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+)$/u);
      const bullet = line.match(/^\s*[-*+]\s+(.+)$/u);
      const numbered = line.match(/^\s*(\d+)[.)]\s+(.+)$/u);
      const quote = line.match(/^\s*>\s?(.*)$/u);
      const text = stripInlineMarkdown(heading?.[2] ?? bullet?.[1] ?? numbered?.[2] ?? quote?.[1] ?? line);
      if (!text) continue;
      if (heading) {
        const level = heading[1].length;
        const fontSize = level === 1 ? 18 : level === 2 ? 14 : 11.5;
        const headingGap = doc.currentLineHeight(true) * (level === 1 ? 0.9 : 0.6);
        doc.font("Helvetica-Bold").fontSize(fontSize);
        const headingHeight = doc.heightOfString(text, { width: PAGE_WIDTH - MARGIN - doc.x, lineGap: 3 });
        const blankLineHeight = doc.currentLineHeight(true) * 0.35;
        let nextLine = lineIndex + 1;
        while (nextLine < markdownLines.length && !markdownLines[nextLine].trim()) nextLine += 1;
        let followingHeight = 0;
        if (nextLine < markdownLines.length && !/^\s{0,3}#{1,6}\s+/u.test(markdownLines[nextLine])) {
          const following = markdownLines[nextLine];
          const nextQuote = /^\s*>\s?/u.test(following);
          const nextList = /^\s*(?:[-*+]\s+|\d+[.)]\s+)/u.test(following);
          const followingText = stripInlineMarkdown(following.replace(/^\s*(?:[-*+]\s+|\d+[.)]\s+|>\s?)/u, ""));
          doc.font(nextQuote ? "Helvetica-Oblique" : "Helvetica").fontSize(10.5);
          const followingWidth = PAGE_WIDTH - MARGIN * 2 - (nextQuote ? 18 : nextList ? 30 : 0);
          const bodyHeight = doc.heightOfString(followingText, { width: followingWidth, lineGap: 3 });
          // Keep two opening lines rather than the whole paragraph, including the existing paragraph/list start guards.
          const openingHeight = Math.min(bodyHeight, (doc.currentLineHeight(true) + 3) * 2);
          const markerOffset = nextList ? doc.currentLineHeight(true) - doc.currentLineHeight() : 0;
          const precedingBlankHeight = blankLineHeight * (nextLine - lineIndex - 1);
          const anticipatedBodyY = doc.y + headingGap + headingHeight + precedingBlankHeight;
          const followingPlan = planWidows(followingText, followingWidth, 3, anticipatedBodyY + markerOffset);
          const widowAllowance = followingPlan.reservePageOffsets.has(0) ? followingPlan.lineStep : 0;
          const keptBodyHeight = followingPlan.moveStart ? bodyHeight + markerOffset : openingHeight + markerOffset;
          followingHeight = precedingBlankHeight + Math.max(nextList ? 30 : 24, keptBodyHeight + widowAllowance);
          if (lineIndex === contentIndexes[lastHeadingPosition]) {
            followingHeight = Math.max(followingHeight, shortEndingHeight(headingGap, headingHeight, blankLineHeight));
          }
          if (lineIndex === terminalHeadingIndex) {
            const closingHeight = closingGroupHeight(bodyHeight, followingWidth);
            if (headingGap + headingHeight + precedingBlankHeight + closingHeight <= doc.page.maxY() - doc.page.margins.top) {
              followingHeight = precedingBlankHeight + closingHeight;
            }
          }
        }
        const headingKeepHeight = Math.min(headingGap + headingHeight + followingHeight, CONTENT_BOTTOM - MARGIN);
        if (doc.y + headingKeepHeight > doc.page.maxY()) doc.addPage();
        doc.y += headingGap;
        doc.font("Helvetica-Bold").fontSize(fontSize).fillColor("#24364b").text(text, { lineGap: 3 });
      } else if (bullet || numbered) {
        ensureSpace(30);
        const marker = bullet ? "-" : `${numbered![1]}.`;
        const bodyY = doc.y;
        doc.font("Helvetica-Bold").fontSize(10.5);
        const markerOffset = doc.currentLineHeight(true) - doc.currentLineHeight();
        doc.font("Helvetica").fontSize(10.5).fillColor("#263442");
        renderParagraph(text, PAGE_WIDTH - MARGIN * 2 - 30, 3, () => {
          doc.font("Helvetica-Bold").fontSize(10.5).fillColor("#315f66").text(marker, MARGIN + 8, doc.y, { width: 18, continued: false });
          doc.font("Helvetica").fontSize(10.5).fillColor("#263442").text(text, MARGIN + 30, doc.y - doc.currentLineHeight(), { width: PAGE_WIDTH - MARGIN * 2 - 30, lineGap: 3 });
        }, bodyY, markerOffset);
      } else {
        ensureSpace(24);
        const width = PAGE_WIDTH - MARGIN * 2 - (quote ? 18 : 0);
        doc.font(quote ? "Helvetica-Oblique" : "Helvetica").fontSize(10.5).fillColor(quote ? "#526273" : "#263442");
        if (hasTerminalNotice && lineIndex === closingIndex && terminalHeadingIndex === undefined) {
          // Keep a short closing paragraph with its final rule and notice, so
          // the notice cannot acquire a page of its own. An immediately preceding
          // heading owns this preflight instead. Oversized groups retain normal flow.
          const paragraphHeight = doc.heightOfString(text, { width, lineGap: 3 });
          const keepHeight = closingGroupHeight(paragraphHeight, width);
          if (keepHeight <= doc.page.maxY() - doc.page.margins.top && doc.y + keepHeight > doc.page.maxY()) doc.addPage();
        }
        renderParagraph(text, width, 3, () => {
          doc.font(quote ? "Helvetica-Oblique" : "Helvetica").fontSize(10.5).fillColor(quote ? "#526273" : "#263442").text(text, quote ? MARGIN + 18 : MARGIN, doc.y, { width, lineGap: 3, align: "left" });
        });
      }
      renderedLineCount += 1;
      notePosition();
    }

    const range = doc.bufferedPageRange();
    finalPageCount = range.count;
    if (range.count > MAX_PAGES) return reject(new Error(`PDF exceeded the ${MAX_PAGES}-page safety limit.`));
    for (let index = range.start; index < range.start + range.count; index += 1) {
      doc.switchToPage(index);
      // Decorate buffered pages only after wrapping has finished: text() changes PDFKit's live font and cursor state.
      doc.save().font("Helvetica").fontSize(8).fillColor("#64748b").text("PATTERNWORK", MARGIN, 28, { characterSpacing: 1.5, lineBreak: false }).restore();
      doc.save().font("Helvetica").fontSize(8).fillColor("#718096");
      const footer = `${index + 1} / ${range.count}`;
      // Omitting width bypasses wrapping; an explicit width would paginate below the body margin even with lineBreak:false.
      doc.text(footer, PAGE_WIDTH - MARGIN - doc.widthOfString(footer), PAGE_HEIGHT - 32, { lineBreak: false });
      doc.restore();
    }
    doc.end();
  });
}

export class PopplerPdfVerificationBoundary implements PdfVerificationBoundary {
  async verify(pdf: Buffer): Promise<PdfExternalVerification> {
    const directory = await mkdtemp(path.join(tmpdir(), "patternwork-pdf-"));
    const pdfPath = path.join(directory, "report.pdf");
    const textPath = path.join(directory, "report.txt");
    const pngPrefix = path.join(directory, "page");
    try {
      await writeFile(pdfPath, pdf);
      // Some Windows Poppler distributions omit pdftotext. An explicitly
      // configured Python+pypdf installation can extract the actual PDF text;
      // page count and raster verification still use the Poppler tools below.
      const python = process.env.PDF_PYTHON_PATH?.trim();
      if (python) {
        await execFileAsync(python, ["-c", "from pypdf import PdfReader; import pathlib,sys; pathlib.Path(sys.argv[2]).write_text('\\n'.join(page.extract_text() or '' for page in PdfReader(sys.argv[1]).pages), encoding='utf-8')", pdfPath, textPath], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      } else {
        await execFileAsync(popplerCommand("PDFTOTEXT_PATH", "pdftotext"), ["-layout", pdfPath, textPath], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      }
      const { stdout } = await execFileAsync(popplerCommand("PDFINFO_PATH", "pdfinfo"), [pdfPath], { windowsHide: true });
      const pageMatch = stdout.match(/^Pages:\s+(\d+)\s*$/mu);
      if (!pageMatch) throw new Error("pdfinfo did not report a page count.");
      await execFileAsync(popplerCommand("PDFTOPPM_PATH", "pdftoppm"), ["-png", "-r", "110", pdfPath, pngPrefix], { windowsHide: true, maxBuffer: 8 * 1024 * 1024 });
      const names = (await readdir(directory)).filter((name) => /^page-\d+\.png$/u.test(name)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
      return { extractedText: await readFile(textPath, "utf8"), pageCount: Number(pageMatch[1]), pngPages: await Promise.all(names.map((name) => readFile(path.join(directory, name)))) };
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
}

export interface RenderCanonicalPdfInput {
  readonly reportType: ReportType;
  readonly artifact: ReportArtifact | SynthesisAudit | Pwqe6ReportArtifact | Pwrp71ReportArtifact;
  readonly packets?: readonly ReportEvidencePacketV3_1[];
  readonly routerPacket?: JsonObject;
  readonly canonicalResponseEvidence?: Pwrp71CanonicalResponseEvidence;
  readonly acceptedLayers?: Readonly<Record<string, JsonObject>>;
  readonly bundle?: SynthesisBundle;
  readonly snapshotId?: string;
  readonly contractVersion?: "v3.1" | "v6" | "v7.1";
  readonly workspaceRoot?: string;
  readonly verification?: PdfVerificationBoundary;
}

export async function renderAndVerifyCanonicalPdf(input: RenderCanonicalPdfInput): Promise<VerifiedPdf> {
  if (input.contractVersion === "v7.1") {
    const packet = input.routerPacket;
    const artifact = input.artifact;
    if (!packet || !input.snapshotId || artifact.artifact_type !== "pwrp71_report") throw new Error("PWRP 7.1 PDF rendering requires a validated packet, snapshot, and PWRP 7.1 artifact.");
    const [questionSource, reportSource] = await Promise.all([
      loadPwqe51SourcePackage(input.workspaceRoot),
      loadPwrp71SourcePackage(input.workspaceRoot),
    ]);
    const prepared = preparePwrp71Request({ packet, reportType: input.reportType, questionSource, reportSource, acceptedLayers: input.acceptedLayers, canonicalResponseEvidence: input.canonicalResponseEvidence });
    const validation = validateCurrentPwrp71Artifact({ value: artifact, reportType: input.reportType, snapshotId: input.snapshotId, packet, source: reportSource, acceptedLayers: input.acceptedLayers });
    const reconstructed = validation.ok ? validation.value : undefined;
    const artifactDigest = (artifact.digests as JsonObject).artifact_sha256;
    const artifactWithoutDigests = Object.fromEntries(Object.entries(artifact).filter(([key]) => key !== "digests"));
    if (!prepared.ok || !validation.ok || !reconstructed
      || reconstructed.report_id !== artifact.report_id
      || reconstructed.source_manifest_sha256 !== artifact.source_manifest_sha256
      || reconstructed.report_markdown !== artifact.report_markdown
      || reconstructed.digests.artifact_sha256 !== artifactDigest
      || artifactDigest !== sha256Canonical(artifactWithoutDigests)
    ) {
      // The current artifact validator reconstructs the canonical release artifact.
      // Packet adapter validation is also required here so a source-valid report
      // cannot be rendered from a modified observation envelope.
      if (!prepared.ok) throw new Error(`PWRP 7.1 packet is not renderable: ${JSON.stringify(prepared.issues)}`);
      const issues = !validation.ok ? validation.issues
        : [{ code: "artifact_digest", path: "$.digests", message: "Artifact digest or reconstructed fields do not match." }];
      throw new Error(`PWRP 7.1 artifact is not validator-clean: ${JSON.stringify(issues)}`);
    }
  } else if (input.contractVersion === "v6") {
    const packet = input.routerPacket;
    if (!packet || !input.snapshotId || input.artifact.artifact_type !== "pwqe6_report") throw new Error("PWQE6 PDF rendering requires a validated packet, snapshot, and PWQE6 artifact.");
    const source = await loadPwqe5SourcePackage(input.workspaceRoot);
    const validation = validatePwqe6ReportDraft({ value: input.artifact.draft, reportType: input.reportType, snapshotId: input.snapshotId, packet, source, qualificationManifestSha256: input.artifact.qualification_manifest_sha256 });
    const lineageIssues = validatePwqe6ArtifactLineage(input.artifact, packet, input.snapshotId);
    if (!validation.ok || lineageIssues.length || validation.value.digests.artifact_sha256 !== input.artifact.digests.artifact_sha256) {
      throw new Error(`PWQE6 artifact is not validator-clean: ${JSON.stringify(validation.ok ? lineageIssues : validation.issues)}`);
    }
  } else {
    const validation = await validateCanonicalArtifact(input.reportType, input.artifact as ReportArtifact | SynthesisAudit, (input.packets ?? []) as ReportEvidencePacketV3_1[], input.workspaceRoot, input.bundle);
    if (!validation.ok) throw new Error(`Canonical artifact is not validator-clean: ${JSON.stringify(validation.issues)}`);
  }
  const markdown = input.artifact.artifact_type === "synthesis_audit" ? input.artifact.reader_markdown : input.artifact.report_markdown;
  const rendered = await renderMarkdownPdf(markdown, REPORT_NAMES[input.reportType]);
  const checked = await (input.verification ?? new PopplerPdfVerificationBoundary()).verify(rendered.bytes);
  if (checked.pageCount !== rendered.layout.pageCount || checked.pageCount < 1 || checked.pageCount > MAX_PAGES) throw new Error("PDF page-count verification failed.");
  if (checked.pngPages.length !== checked.pageCount || checked.pngPages.some((png) => png.byteLength < 100 || png.subarray(1, 4).toString("ascii") !== "PNG")) throw new Error("PDF rendered-PNG verification failed.");
  verifyExtractedText(markdown, checked.extractedText);
  return {
    reportType: input.reportType,
    filename: FILENAMES[input.reportType],
    bytes: rendered.bytes,
    sha256: sha256(rendered.bytes),
    sourceMarkdownSha256: sha256Text(normalizeLf(markdown)),
    extractedText: checked.extractedText,
    pageCount: checked.pageCount,
    pngPageCount: checked.pngPages.length,
    layout: rendered.layout,
  };
}
