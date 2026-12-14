import assert from "node:assert/strict";
import test from "node:test";
import { markdownToPlainText, renderMarkdownPdf } from "../../lib/server/pdf/renderer.ts";

interface TextRun {text:string;font:string;size:number;x:number;baselineFromTop:number;color:readonly number[]}
/** Bounded inspection of this renderer's uncompressed PDFKit output, not a general PDF reader.
 * Read the flat page tree, core-font resource names, and emitted RGB/Tm/Tf/hex-TJ operators.
 * ASCII fixture tokens need no font encoding interpretation beyond their emitted hexadecimal bytes.
 */
function inspectPdf(bytes:Buffer):TextRun[][] {
 const source=bytes.toString("latin1");
 const objects=new Map(Array.from(source.matchAll(/^(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj/gmu),match=>[Number(match[1]),match[2]]));
 const pageTree=[...objects.values()].find(body=>/\/Type \/Pages\b/u.test(body));assert.ok(pageTree);
 const kids=pageTree.match(/\/Kids \[([^\]]*)\]/u);assert.ok(kids);
 const pages=Array.from(kids[1].matchAll(/(\d+) 0 R/gu),match=>objects.get(Number(match[1]))!);
 return pages.map(page=>{
  assert.match(page,/\/Type \/Page\b/u);
  const content=page.match(/\/Contents (\d+) 0 R/u),resources=page.match(/\/Resources (\d+) 0 R/u);assert.ok(content);assert.ok(resources);
  const resourceBody=objects.get(Number(resources[1]))!;
  const fonts=new Map(Array.from(resourceBody.matchAll(/\/(F\d+) (\d+) 0 R/gu),match=>{
   const font=objects.get(Number(match[2]))!.match(/\/BaseFont \/([A-Za-z-]+)/u);assert.ok(font);return [match[1],font[1]];
  }));
  const contentBody=objects.get(Number(content[1]))!;assert.doesNotMatch(contentBody,/\/Filter\b/u);
  const stream=contentBody.match(/stream\r?\n([\s\S]*?)\r?\nendstream/u);assert.ok(stream);
  let color:readonly number[]=[0,0,0];const graphicsStack:(readonly number[])[]=[];const runs:TextRun[]=[];
  const lines=stream[1].split(/\r?\n/u);
  for(let index=0;index<lines.length;index++){
   const line=lines[index].trim();
   if(line==="q")graphicsStack.push(color);
   else if(line==="Q"){const restored=graphicsStack.pop();assert.ok(restored);color=restored;}
   else if(/^[\d.]+ [\d.]+ [\d.]+ scn$/u.test(line))color=line.split(" ").slice(0,3).map(Number);
   else if(line==="BT"){
    const block:string[]=[];while(++index<lines.length&&lines[index].trim()!=="ET")block.push(lines[index]);
    assert.ok(index<lines.length,"a text object must have its emitted ET terminator");
    const text=block.join("\n"),position=text.match(/^1 0 0 1 (-?[\d.]+) (-?[\d.]+) Tm$/mu),font=text.match(/^\/(F\d+) ([\d.]+) Tf$/mu);
    assert.ok(position);assert.ok(font);
    const glyphs=text.match(/\[([^\]]*)\] TJ/u);assert.ok(glyphs);
    const decoded=Array.from(glyphs[1].matchAll(/<([a-f\d]+)>/giu),match=>Buffer.from(match[1],"hex").toString("ascii")).join("");
    runs.push({text:decoded,font:fonts.get(font[1])!,size:Number(font[2]),x:Number(position[1]),baselineFromTop:792-Number(position[2]),color:[...color]});
   }
  }
  assert.equal(graphicsStack.length,0);return runs;
 });
}
function rulePageIndexes(bytes:Buffer):number[]{
 const source=bytes.toString("latin1");
 const objects=new Map(Array.from(source.matchAll(/^(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj/gmu),match=>[Number(match[1]),match[2]]));
 const tree=[...objects.values()].find(body=>/\/Type \/Pages\b/u.test(body));assert.ok(tree);
 const kids=tree.match(/\/Kids \[([^\]]*)\]/u);assert.ok(kids);
 return Array.from(kids[1].matchAll(/(\d+) 0 R/gu),match=>objects.get(Number(match[1]))!)
  .flatMap((page,index)=>{
   const contentId=page.match(/\/Contents (\d+) 0 R/u);assert.ok(contentId);
   const content=objects.get(Number(contentId[1]));assert.ok(content);
   return /^58 [\d.]+ m\n554 [\d.]+ l\nS$/mu.test(content)?[index]:[];
  });
}
const tokenList=Array.from({length:1800},(_,index)=>`token${String(index).padStart(4,"0")}`);
const longParagraph=tokenList.join(" ");
function isBody(run:TextRun){return /token\d{4}/u.test(run.text);}
function assertColor(actual:readonly number[],hex:string){
 const expected=Array.from(Buffer.from(hex,"hex"),value=>value/255);assert.equal(actual.length,3);
 actual.forEach((value,index)=>assert.ok(Math.abs(value-expected[index])<0.000001,`RGB ${actual.join(",")} must match ${hex}`));
}

test("one paragraph retains all tokens, font, size and color while it continues across actual PDF pages",async()=>{
 const rendered=await renderMarkdownPdf(longParagraph,"Pagination continuity");const pages=inspectPdf(rendered.bytes);
 assert.ok(pages.length>=3,"fixture must force automatic continuation within one text call");assert.equal(pages.length,rendered.layout.pageCount);
 const body=pages.flat().filter(isBody);
 assert.deepEqual(body.flatMap(run=>run.text.match(/token\d{4}/gu)??[]),tokenList,"every source token must occur once and in order");
 for(const [index,page]of pages.entries()){
  const bodyLines=page.filter(isBody);assert.ok(bodyLines.length,`page ${index+1} must contain paragraph text`);
  for(const run of bodyLines){assert.equal(run.font,"Helvetica");assert.equal(run.size,10.5,`continued paragraph on page ${index+1} must retain body size`);assertColor(run.color,"263442");assert.equal(run.x,58);assert.ok(run.baselineFromTop>=58&&run.baselineFromTop<=738);}
 }
});

test("deferred headers and footers occupy reserved margins without changing pagination or body geometry",async()=>{
 const rendered=await renderMarkdownPdf(longParagraph,"Pagination margins");const pages=inspectPdf(rendered.bytes);
 assert.equal(pages.length,rendered.layout.pageCount);assert.ok(rendered.layout.minimumRemainingPoints>=0);
 for(const [index,page]of pages.entries()){
  const headers=page.filter(run=>run.text==="PATTERNWORK"),footers=page.filter(run=>run.text===`${index+1} / ${pages.length}`);
  assert.equal(headers.length,1);assert.equal(footers.length,1);
  assert.equal(headers[0].size,8);assert.equal(footers[0].size,8);assert.ok(headers[0].baselineFromTop<58);
  assert.ok(footers[0].baselineFromTop>=760&&footers[0].baselineFromTop<792,"footer must be below the 738pt body region");
  assert.ok(footers[0].x>500&&footers[0].x<554,"footer stays right aligned within the side margin");
  const body=page.filter(isBody);assert.ok(body.length,"decoration must not append blank footer-only pages");
  assert.ok(Math.min(...body.map(run=>run.baselineFromTop))-headers[0].baselineFromTop>=20);
  assert.ok(footers[0].baselineFromTop-Math.max(...body.map(run=>run.baselineFromTop))>18,"last body baseline must clear footer text");
 }
 const title=pages[0].find(run=>run.text==="Pagination margins");assert.ok(title);assert.ok(title.baselineFromTop>=58,"title starts in the reserved body area");
});

test("a long quote preserves its italic body style through automatic page breaks",async()=>{
 const rendered=await renderMarkdownPdf(`> ${longParagraph}`,"Quote continuity");const pages=inspectPdf(rendered.bytes);assert.ok(pages.length>=3);
 assert.deepEqual(pages.flat().filter(isBody).flatMap(run=>run.text.match(/token\d{4}/gu)??[]),tokenList);
 for(const run of pages.flat().filter(isBody)){assert.equal(run.font,"Helvetica-Oblique");assert.equal(run.size,10.5);assertColor(run.color,"526273");}
});

test("a paragraph ending at PDFKit's fractional bottom cursor remains inside the checked content boundary",async()=>{
 const fragileParagraph=Array(505).fill("ordinary").join(" ");
 const rendered=await renderMarkdownPdf(fragileParagraph,"Fractional bottom cursor");
 const pages=inspectPdf(rendered.bytes);
 const body=pages.flat().filter(run=>run.text.includes("ordinary"));
 assert.ok(pages.length>=2,"fixture must continue across a real PDF page break");
 assert.equal(body.map(run=>run.text).join(" ").split(/\s+/u).filter(word=>word==="ordinary").length,505,"all paragraph words must remain in the PDF");
 assert.equal(pages.length,rendered.layout.pageCount);
 assert.ok(rendered.layout.minimumRemainingPoints>=0,"the tracked body cursor must stay within the configured boundary");
 for(const run of body){assert.equal(run.font,"Helvetica");assert.equal(run.size,10.5);assertColor(run.color,"263442");assert.ok(run.baselineFromTop>=58&&run.baselineFromTop<=738);}
});

test("a boundary heading stays with the opening lines of its following paragraph",async()=>{
 const filler=Array.from({length:38},(_,index)=>`Prefill line ${index+1}.`).join("\n");
 const rendered=await renderMarkdownPdf(`${filler}\n## A heading at the boundary\n\n${longParagraph}`,"Heading continuity");
 const pages=inspectPdf(rendered.bytes);
 const headingPage=pages.findIndex(page=>page.some(run=>run.text==="A heading at the boundary"));
 const openingPage=pages.findIndex(page=>page.some(run=>run.text.includes("token0000")));
 assert.ok(headingPage>=0);assert.equal(headingPage,openingPage,"a heading must share its page with its following paragraph");
 const openingLines=pages[headingPage].filter(isBody);assert.ok(openingLines.length>=2,"keep at least the first two lines of a long paragraph with its heading");
 assert.ok(pages.length>openingPage+1,"a long paragraph must still be able to continue onto later pages");
 assert.deepEqual(pages.flat().filter(isBody).flatMap(run=>run.text.match(/token\d{4}/gu)??[]),tokenList);
 assert.equal(pages.length,rendered.layout.pageCount);
 for(const [index,page]of pages.entries()){
  assert.ok(page.some(run=>run.size>8),"keeping a heading must not append an otherwise blank page");
  assert.equal(page.filter(run=>run.text===`${index+1} / ${pages.length}`).length,1);
 }
});

test("a short paragraph avoids a one-line page tail without shifting a large block wholesale",async()=>{
 const paragraph=Array.from({length:24},(_,index)=>`short${String(index).padStart(4,"0")}`).join(" ");
 let sawNearBottom=false;
 let sawMovedTogether=false;
 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const filler=Array.from({length:fillerCount},(_,index)=>`Boundary filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n${paragraph}`,"Short widow boundary");
  const pages=inspectPdf(rendered.bytes);
  const fragments=pages.map(page=>page.filter(run=>/short\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  const paragraphRuns=fragments.flat();
  assert.equal(paragraphRuns.length,3,"fixture is exactly three wrapped lines");
  assert.ok(fragments.every(fragment=>fragment.length>=2),`no one-line fragment at filler count ${fillerCount}`);
  assert.deepEqual(paragraphRuns.flatMap(run=>run.text.match(/short\d{4}/gu)??[]),Array.from({length:24},(_,index)=>`short${String(index).padStart(4,"0")}`));
  const lastFiller=pages.flat().filter(run=>run.text.includes("Boundary filler")).at(-1);
  if(lastFiller && lastFiller.baselineFromTop>=690) sawNearBottom=true;
  if(fragments.length===1&&pages.findIndex(page=>page.some(run=>/short\d{4}/u.test(run.text)))>0) sawMovedTogether=true;
  assert.ok(pages.every(page=>page.some(run=>run.text==="PATTERNWORK")&&page.some(run=>run.text.includes(" / "))),"no blank page is introduced");
 }
 assert.ok(sawNearBottom&&sawMovedTogether,"fixed fixtures include a near-bottom short paragraph moved together");
});

test("a longer paragraph reserves only one line so it continues as two lines on the next page",async()=>{
 const paragraph=Array.from({length:32},(_,index)=>`long${String(index).padStart(4,"0")}`).join(" ");
 let sawNearBottom=false;
 let sawBoundaryBreak=false;
 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const filler=Array.from({length:fillerCount},(_,index)=>`Reserve filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n${paragraph}`,"Long widow boundary");
  const pages=inspectPdf(rendered.bytes);
  const fragments=pages.map(page=>page.filter(run=>/long\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  const paragraphRuns=fragments.flat();
  assert.equal(paragraphRuns.length,4,"fixture is exactly four wrapped lines");
  assert.ok(fragments.every(fragment=>fragment.length>=2),`preserve two lines per boundary at filler count ${fillerCount}`);
  assert.deepEqual(paragraphRuns.flatMap(run=>run.text.match(/long\d{4}/gu)??[]),Array.from({length:32},(_,index)=>`long${String(index).padStart(4,"0")}`));
  const lastFiller=pages.flat().filter(run=>run.text.includes("Reserve filler")).at(-1);
  if(lastFiller && lastFiller.baselineFromTop>=685) sawNearBottom=true;
  if(fragments.length===2) sawBoundaryBreak=true;
 }
 assert.ok(sawNearBottom&&sawBoundaryBreak,"fixed fixtures exercise a tight continuation boundary");
});

test("a fixed multi-page paragraph never leaves a one-line final page",async()=>{
 const tokens=Array.from({length:861},(_,index)=>`tail${String(index).padStart(5,"0")}`);
 const rendered=await renderMarkdownPdf(tokens.join(" "),"Old multi-page widow scan");
 const pages=inspectPdf(rendered.bytes);
 const bodyPages=pages.map(page=>page.filter(run=>/tail\d{5}/u.test(run.text)));
 assert.equal(rendered.layout.pageCount,3);
 assert.equal(bodyPages.length,3);
 assert.deepEqual(bodyPages.map(page=>page.length),[42,43,2],"reserve a line on page two so the final page receives a second line");
 assert.ok(bodyPages.every(page=>page.length>=2));
 assert.deepEqual(bodyPages.flatMap(page=>page.flatMap(run=>run.text.match(/tail\d{5}/gu)??[])),tokens);
 for(const page of bodyPages)for(const run of page){assert.equal(run.font,"Helvetica");assert.equal(run.size,10.5);assertColor(run.color,"263442");assert.equal(run.x,58);}
 for(const [index,page]of pages.entries()){
  assert.ok(page.some(run=>run.text==="PATTERNWORK"));
  assert.ok(page.some(run=>run.text===`${index+1} / ${pages.length}`));
 }
});

test("widow protection preserves quote style and list marker indentation",async()=>{
 const paragraph=Array.from({length:24},(_,index)=>`styled${String(index).padStart(4,"0")}`).join(" ");
 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const quoteFiller=Array.from({length:fillerCount},(_,index)=>`Quote filler ${index+1}.`).join("\n");
  const quote=await renderMarkdownPdf(`${quoteFiller}\n> ${paragraph}`,"Quote widow boundary");
  const pages=inspectPdf(quote.bytes);
  const fragments=pages.map(page=>page.filter(run=>/styled\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  const quoteRuns=fragments.flat();
  assert.ok(quoteRuns.length>=2);
  assert.ok(fragments.every(fragment=>fragment.length>=2),`quote retains two lines per page at filler count ${fillerCount}`);
  assert.deepEqual(quoteRuns.flatMap(run=>run.text.match(/styled\d{4}/gu)??[]),Array.from({length:24},(_,index)=>`styled${String(index).padStart(4,"0")}`));
  for(const run of quoteRuns){assert.equal(run.font,"Helvetica-Oblique");assertColor(run.color,"526273");assert.equal(run.x,76);}
 }

 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const listFiller=Array.from({length:fillerCount},(_,index)=>`List filler ${index+1}.`).join("\n");
  const list=await renderMarkdownPdf(`${listFiller}\n- ${paragraph}`,"List widow boundary");
  const pages=inspectPdf(list.bytes);
  const fragments=pages.map(page=>page.filter(run=>/styled\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  const listRuns=fragments.flat();
  const markerPages=pages.flatMap((page,index)=>page.some(run=>run.text==="-")?[index]:[]);
  assert.ok(listRuns.length>=2);
  assert.ok(fragments.every(fragment=>fragment.length>=2),`list item retains two body lines per page at filler count ${fillerCount}`);
  assert.equal(markerPages.length,1);
  assert.equal(markerPages[0],pages.findIndex(page=>page.some(run=>/styled\d{4}/u.test(run.text))),"list marker stays with the item start");
  assert.deepEqual(listRuns.flatMap(run=>run.text.match(/styled\d{4}/gu)??[]),Array.from({length:24},(_,index)=>`styled${String(index).padStart(4,"0")}`));
  for(const run of listRuns){assert.equal(run.font,"Helvetica");assertColor(run.color,"263442");assert.equal(run.x,88,"list continuation retains the existing 30-point text indent");}
  const marker=pages.flat().find(run=>run.text==="-");
  assert.ok(marker);assert.equal(marker.x,66,"list marker keeps its existing x position");
 }
});

test("a heading stays with the opening lines when its short paragraph needs a page break",async()=>{
 const paragraph=Array.from({length:24},(_,index)=>`heading${String(index).padStart(4,"0")}`).join(" ");
 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const filler=Array.from({length:fillerCount},(_,index)=>`Heading filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n## Boundary heading\n\n${paragraph}`,"Heading widow boundary");
  const pages=inspectPdf(rendered.bytes);
  const headingPage=pages.findIndex(page=>page.some(run=>run.text==="Boundary heading"));
  const fragments=pages.map(page=>page.filter(run=>/heading\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  assert.ok(headingPage>=0);
  assert.equal(pages.findIndex(page=>page.some(run=>run.text.includes("heading0000"))),headingPage);
  assert.ok(fragments.every(fragment=>fragment.length>=2),`heading paragraph keeps two lines per page at filler count ${fillerCount}`);
  assert.ok(pages[headingPage].filter(run=>/heading\d{4}/u.test(run.text)).length>=2,"heading remains with at least two opening lines");
  assert.ok(pages.every(page=>page.some(run=>run.size>8)),"heading pagination does not add a sparse page");
 }
});

test("Markdown thematic breaks render as rules without literal marker text",async()=>{
 const markdown="Opening words.\n\n---\n\nMiddle words.\n\n* * *\n\nLater words.\n\n___\n\nClosing words.\n\n--- ordinary text remains";
 const rendered=await renderMarkdownPdf(markdown,"Thematic breaks");
 const runs=inspectPdf(rendered.bytes).flat();
 for(const words of ["Opening words.","Middle words.","Later words.","Closing words.","--- ordinary text remains"])
  assert.ok(runs.some(run=>run.text===words),`preserve ${words}`);
 assert.ok(!runs.some(run=>/^(?:---|\* \* \*|___)$/u.test(run.text)),"separators are graphic marks, not reader text");
 assert.equal(markdownToPlainText(markdown),"Opening words.\nMiddle words.\nLater words.\nClosing words.\n--- ordinary text remains");
 const strokes=rendered.bytes.toString("latin1").match(/^58 [\d.]+ m\n554 [\d.]+ l\nS$/gmu)??[];
 assert.equal(strokes.length,3,"each thematic break must produce a visible horizontal rule");
});

test("a thematic rule stays with its short three-line notice at page boundaries",async()=>{
 const notice=Array.from({length:24},(_,index)=>`notice${String(index).padStart(4,"0")}`).join(" ");
 for(let fillerCount=34;fillerCount<=44;fillerCount++){
  const filler=Array.from({length:fillerCount},(_,index)=>`Rule filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n\n---\n\n*${notice}*`,"Short notice rule boundary");
  const pages=inspectPdf(rendered.bytes);
  const fragments=pages.map(page=>page.filter(run=>/notice\d{4}/u.test(run.text))).filter(fragment=>fragment.length);
  const noticeRuns=fragments.flat();
  assert.equal(noticeRuns.length,3,"fixture is exactly three wrapped notice lines");
  assert.equal(fragments.length,1,`notice stays together at filler count ${fillerCount}`);
  const noticePage=pages.findIndex(page=>page.some(run=>/notice\d{4}/u.test(run.text)));
  assert.deepEqual(rulePageIndexes(rendered.bytes),[noticePage],"rule stays with the notice's opening and final lines");
  assert.deepEqual(noticeRuns.flatMap(run=>run.text.match(/notice\d{4}/gu)??[]),Array.from({length:24},(_,index)=>`notice${String(index).padStart(4,"0")}`));
  assert.ok(pages.every(page=>page.some(run=>run.size>8)),"no page contains only its header and footer");
  assert.ok(noticeRuns.every(run=>run.font==="Helvetica"&&run.size===10.5),"notice keeps its body style");
 }
});

test("leading, repeated and trailing blank lines never create empty report pages",async()=>{
 const compact=await renderMarkdownPdf("First paragraph.\n\nLast paragraph.","Blank-line spacing");
 const padded=await renderMarkdownPdf(`${"\n".repeat(500)}First paragraph.\n${"\n".repeat(500)}Last paragraph.${"\n".repeat(500)}`,"Blank-line spacing");
 assert.equal(padded.layout.pageCount,compact.layout.pageCount);
 assert.deepEqual(inspectPdf(padded.bytes),inspectPdf(compact.bytes),"blank padding must not change visible text or geometry");
});

test("a short closing section moves together when that leaves two balanced pages",async()=>{
 const ending=["## A clear ending", ...Array.from({length:6},(_,i)=>`Conclusion paragraph ${i+1}.`),"---","*Working interpretation for self-reflection.*"];
 const body=(length:number)=>Array.from({length},(_,i)=>`Lead sentence ${i+1}.`).join("\n");
 for(const [count,expected] of [[8,1],[34,2],[36,2],[38,2],[40,2]]){
  const rendered=await renderMarkdownPdf([body(count),...ending].join("\n\n"),"Closing section");
  const pages=inspectPdf(rendered.bytes);
  assert.equal(pages.length,expected);
  const last=pages.at(-1)!;
  assert.equal(last.filter(run=>run.text==="A clear ending").length,1);
  assert.equal(last.filter(run=>run.text.startsWith("Conclusion paragraph ")).length,6);
  assert.equal(last.filter(run=>run.text==="Working interpretation for self-reflection.").length,1);
  assert.deepEqual(rulePageIndexes(rendered.bytes),[expected-1]);
  assert.equal(pages.flat().filter(run=>run.text.startsWith("Lead sentence ")).length,count);
 }
});

test("a long closing section can start beside preceding text without an early page break",async()=>{
 const lead=Array.from({length:12},(_,i)=>`Lead ${i+1}.`).join("\n");
 const ending=Array.from({length:32},(_,i)=>`End paragraph ${i+1}.`).join("\n\n");
 const pdf=await renderMarkdownPdf(`${lead}\n\n## Closing heading\n\n${ending}\n\n---\n\n*Working interpretation for self-reflection.*`,"Long closing section");
 const pages=inspectPdf(pdf.bytes);
 assert.equal(pages.length,2);
 assert.ok(pages[0].some(run=>run.text==="Closing heading"));
 assert.ok(pages[0].some(run=>run.text==="End paragraph 1."));
 assert.equal(pages.flat().filter(run=>run.text.startsWith("End paragraph ")).length,32);
 assert.deepEqual(rulePageIndexes(pdf.bytes),[1]);
});

test("a terminal notice shares a page with the complete closing paragraph",async()=>{
 const closing="The useful distinction is between creating a buffer and getting usable room back. You know something of both: space you can enjoy, pauses that leave matters unresolved, and support you can appreciate without yet feeling comfortable. Keeping those differences visible gives a more accurate picture than treating every pause as avoidance—or every break as recovery.";
 const notice="A working interpretation for self-reflection, not a diagnosis or a physiological measurement.";
 const words=(text:string)=>(text.match(/[A-Za-z]+/gu)??[]).join(" ");
 for(const fillerCount of [1,34,35,36,37,38,39,40,41,42,43,44]){
  const filler=Array.from({length:fillerCount},(_,index)=>`Closing filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n\n${closing}\n\n---\n\n*${notice}*`,"Terminal notice boundary");
  const pages=inspectPdf(rendered.bytes);
  const closingPage=pages.findIndex(page=>page.some(run=>run.text.startsWith("The useful distinction")));
  const noticePage=pages.findIndex(page=>page.some(run=>run.text.startsWith("A working interpretation")));
  assert.ok(closingPage>=0&&noticePage>=0);
  assert.equal(noticePage,closingPage,`closing paragraph and notice stay together at filler count ${fillerCount}`);
  assert.deepEqual(rulePageIndexes(rendered.bytes),[closingPage]);
  const body=pages[closingPage].filter(run=>run.size===10.5);
  assert.ok(words(body.map(run=>run.text).join(" ")).includes(words(`${closing} ${notice}`)),"all closing words remain in order on the same page");
  for(const run of body){assert.equal(run.font,"Helvetica");assert.equal(run.x,58);assertColor(run.color,"263442");}
  if(fillerCount===1)assert.equal(pages.length,1,"a closing group that fits must not be moved unnecessarily");
 }
});

test("an oversized terminal paragraph keeps flowing before its closing notice",async()=>{
 const tokens=Array.from({length:841},(_,index)=>`closing${String(index).padStart(5,"0")}`);
 const rendered=await renderMarkdownPdf(`${tokens.join(" ")}\n\n---\n\n*Working interpretation for self-reflection.*`,"Oversized closing group");
 const pages=inspectPdf(rendered.bytes);
 const bodyPages=pages.map(page=>page.filter(run=>/closing\d{5}/u.test(run.text)));
 assert.ok(bodyPages.length>=3);
 assert.ok(bodyPages.every(page=>page.length>=2),"an oversized group must not add an empty or one-line body page");
 assert.deepEqual(bodyPages.flatMap(page=>page.flatMap(run=>run.text.match(/closing\d{5}/gu)??[])),tokens);
 for(const run of bodyPages.flat()){assert.equal(run.font,"Helvetica");assert.equal(run.size,10.5);assert.equal(run.x,58);assertColor(run.color,"263442");}
 assert.deepEqual(rulePageIndexes(rendered.bytes),[pages.length-1]);
 assert.ok(pages.at(-1)!.some(run=>run.text==="Working interpretation for self-reflection."));
});

test("a terminal heading stays with its short closing paragraph and notice",async()=>{
 const closing="The useful distinction is between creating a buffer and getting usable room back. You know something of both: space you can enjoy, pauses that leave matters unresolved, and support you can appreciate without yet feeling comfortable. Keeping those differences visible gives a more accurate picture than treating every pause as avoidance—or every break as recovery.";
 for(let count=30;count<=44;count++){
  const filler=Array.from({length:count},(_,index)=>`Heading filler ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n\n## Closing heading\n\n${closing}\n\n---\n\n*Working interpretation for self-reflection.*`,"Terminal heading boundary");
  const pages=inspectPdf(rendered.bytes);
  const heading=pages.findIndex(page=>page.some(run=>run.text==="Closing heading"));
  const paragraph=pages.findIndex(page=>page.some(run=>run.text.startsWith("The useful distinction")));
  const notice=pages.findIndex(page=>page.some(run=>run.text==="Working interpretation for self-reflection."));
  assert.equal(heading,paragraph,`heading stays with closing group at filler count ${count}`);
  assert.equal(paragraph,notice);
  assert.deepEqual(rulePageIndexes(rendered.bytes),[heading]);
 }
});

test("a terminal heading keeps opening lines when the complete closing group is too tall",async()=>{
 for(const count of [280,300,320,340,360,841]){
  const tokens=Array.from({length:count},(_,index)=>`closing${String(index).padStart(5,"0")}`);
  const rendered=await renderMarkdownPdf(`## Closing heading\n\n${tokens.join(" ")}\n\n---\n\n*Working interpretation for self-reflection.*`,"Tall headed closing group");
  const pages=inspectPdf(rendered.bytes);
  const heading=pages.findIndex(page=>page.some(run=>run.text==="Closing heading"));
  assert.ok(pages[heading].filter(run=>/closing\d{5}/u.test(run.text)).length>=2,`heading stays with opening lines for ${count} tokens`);
  assert.deepEqual(pages.flatMap(page=>page.flatMap(run=>run.text.match(/closing\d{5}/gu)??[])),tokens);
  assert.ok(pages.every(page=>page.some(run=>/closing\d{5}/u.test(run.text))),"no heading-only, notice-only or decoration-only page in these fixtures");
 }
});

test("a product-frame separator stays on the page with its following notice",async()=>{
 for(let lineCount=34;lineCount<=44;lineCount++){
  const filler=Array.from({length:lineCount},(_,index)=>`Body line ${index+1}.`).join("\n");
  const rendered=await renderMarkdownPdf(`${filler}\n\n---\n\n*Working interpretation for self-reflection.*`,"Frame boundary");
  const pages=inspectPdf(rendered.bytes);
  const source=rendered.bytes.toString("latin1");
  const objects=new Map(Array.from(source.matchAll(/^(\d+) 0 obj\r?\n([\s\S]*?)\r?\nendobj/gmu),match=>[Number(match[1]),match[2]]));
  const tree=[...objects.values()].find(body=>/\/Type \/Pages\b/u.test(body))!;
  const kids=Array.from(tree.match(/\/Kids \[([^\]]*)\]/u)![1].matchAll(/(\d+) 0 R/gu),match=>Number(match[1]));
  const rulePages=kids.flatMap((id,index)=>{
   const contentId=objects.get(id)!.match(/\/Contents (\d+) 0 R/u)![1];
   return /^58 [\d.]+ m\n554 [\d.]+ l\nS$/mu.test(objects.get(Number(contentId))!)?[index]:[];
  });
  const noticePage=pages.findIndex(page=>page.some(run=>run.text==="Working interpretation for self-reflection."));
  assert.deepEqual(rulePages,[noticePage],`separator must not be stranded at line count ${lineCount}`);
 }
});
