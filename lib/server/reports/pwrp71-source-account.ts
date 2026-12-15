import type { JsonObject } from "../../question-engine/types.ts";

/**
 * Only the first writer gets this reading of the selected words. Use the
 * question bank's stable item/option identities, never inferred intent or
 * text matching. The raw record remains authoritative for corrections.
 */
type Reading = (clause: string, option: string, original: string) => string;
const asSelected: Reading = (_clause, _option, original) => original;
const begin = (lead: string): Reading => clause => `${lead} ${clause}`;
const unless = (exception: string, lead: string): Reading =>
  (clause, option, original) => option === exception ? original : `${lead} ${clause}`;

// A lead supplies only context from the matching question. Each selection
// stays intact apart from the initial capital where it continues a sentence.
const readings: Readonly<Record<string, Reading>> = {
  M01: begin("The last time I had time to myself with nothing urgent to do,"),
  M02: begin("Before someone looked at something I had done,"),
  M03: unless("M03.no_aim", "I was trying to"),
  M04: begin("When I noticed a mistake I had made,"),
  M05: begin("Once I knew about the mistake,"),
  M06: begin("After responding to myself that way,"),
  M07: begin("When someone appreciated something I had done,"),
  M08: begin("When someone asked me for something while I was already stretched,"),
  M09: unless("M09.unknown", "At the time, I expected that if I couldn't meet the request,"),
  M10: (clause, option) => {
    if (option === "M10.late" || option === "M10.observable.late") return `As demands built up that day, ${clause}`;
    return option.startsWith("M10.observable.")
      ? `On a demanding day, the first sign of strain in what I was doing was that ${clause}`
      : `My first sign of strain on a demanding day was that ${clause}`;
  },
  M11: begin("When the demands felt like too much, first"),
  M12: begin("Right after that first response,"),
  M13: (clause, option) => option === "M13.nothing"
    ? `Later that day, when it came to getting some room back, ${clause}`
    : `Later that day, to try to get some room back, ${clause}`,
  M14: begin("After that later attempt,"),
  M15: begin("While I waited for practical information I needed to make a decision,"),
  M16: asSelected,
  M17: begin("When someone close took longer than usual to answer a message that mattered to me, first"),
  M18: (clause, option, original) => ["M18.busy", "M18.upset", "M18.matter"].includes(option)
    ? `During the wait, I thought ${clause}` : original,
  M19: unless("M19.no_reply", "When they replied, at first"),
  M20: begin("The last time I needed someone's help,"),
  M21: (_clause, _option, original) => `${original} That mattered most in how I handled asking.`,
  M22: begin("When someone gave me help I had agreed to receive,"),
  M23: (clause, option) => `I had hurt or inconvenienced someone. ${option === "M23.none" ? "As for making it right," : "As a first step toward making it right,"} ${clause}`,
  M24: begin("When someone tried to put something right with me,"),
  M25: (_clause, _option, original) => `One evening I had planned to stop. I still had things unfinished. ${original}`,
  M26: unless("M26.sequential", "At the same time,"),
  M27: begin("In that moment,"),
  M28: begin("On another occasion of that kind that felt easier to handle,"),
  M29: begin("Before I responded that time,"),
  M30: begin("After that easier moment,"),
  D02: unless("D02.none", "I was trying to change"),
  D03: unless("D03.none", "What concerned me most at the time was"),
  D04: (_clause, option, original) => {
    if (option === "D04.continued" || option === "D04.choice") return original;
    return option === "D04.tired" ? `${original} That was when I stopped.` : `${original} That let me stop.`;
  },
  D05: asSelected,
  D06: asSelected,
  D12: asSelected,
  D15: unless("D15.none", "In being hard on myself after the mistake, I was trying to"),
  D16: begin("The circumstance that mattered most was that"),
  D17: unless("D17.none", "I wanted something I didn't ask for —"),
  D18: unless("D18.none", "I found it hard to let someone else see"),
  D19: unless("D19.none", "At the time I expected that if they could see more of that,"),
  D20: unless("D20.none", "What was hardest to acknowledge to myself was that"),
  D21: unless("D21.none", "The hardest part of needing or asking for help was"),
  D22: unless("D22.none", "The conclusion I drew about myself after the mistake was that"),
  D24: begin("When an ordinary reminder brought a loss to mind, at first"),
  D25: unless("D25.unclear", "What I wanted most when I was reminded of the loss was"),
  D26: begin("When I learned a plan or opportunity I cared about hadn't worked out,"),
  D27: begin("After the other person knew what I needed,"),
  D28: begin("Inside,"),
  D30: begin("When it came to speaking,"),
  D31: unless("D31.none", "Before or as I acted, I felt the urge to"),
  D33: asSelected,
  D34: begin("When I became quieter or less responsive,"),
  D39: begin("When someone's effort to help made things harder for me, what they were doing was"),
  D42: begin("When someone close couldn't respond and I knew why,"),
  D43: (_clause, option, original) => option === "D43.automatic" ? original : `In doing that, ${original}`,
  D44: (clause, option) => {
    if (option === "D44.reliable") return `Before that wait, contact with them in similar circumstances was ${clause}`;
    if (option === "D44.variable") return `As for contact with them in similar situations before that wait, ${clause}`;
    return `In similar circumstances with them before that wait, ${clause}`;
  },
  D45: begin("After someone close reassured me about our relationship,"),
  D47: begin("When I wanted someone close to understand something personal about me,"),
  D48: begin("What most shaped how much I shared was"),
  D49: unless("D49.unclear", "In trying to put things right or holding back, what mattered most to me was"),
  D50: (_clause, option, original) => ["D50.none", "D50.warm"].includes(option) ? original : `${original} That helped me take in their attempt to put things right.`,
  D51: begin("After the attempt to put things right,"),
  D60: unless("D60.no_rest", "When I tried to rest that evening,"),
  D61: begin("When a disagreement got tense, at first"),
  D62: begin("The last time I wanted time to myself while someone close wanted contact,"),
  D63: begin("When an expense made money tighter, at first"),
  D64: asSelected,
  D72: begin("I recently kept something to myself —"),
  D73: begin("What most shaped keeping it to myself was that"),
  D74: begin("Even without showing it,"),
  D76: asSelected,
  D80: (clause, option, original) => ["D80.little", "D80.unclear"].includes(option) ? original : `Even then, what I could most readily do was ${clause}`,
  D81: asSelected,
  D85: asSelected,
  D86: begin("After my later attempt to get some room back,"),
  D87: begin("While I had company later that day,"),
  D88: unless("D88.not_alone", "When I was on my own again,"),
  D89: unless("D89.none", "During the wait I expected myself"),
  D90: unless("D90.undecided", "During the wait I expected that"),
  D91: begin("In response to the help I actually asked for,"),
  D92: begin("After that response,"),
  D97: begin("When I recently tried something unfamiliar,"),
  D98: asSelected,
};

const openings = new Set(["M01", "M02", "M04", "M07", "M08", "M10", "M15", "M17", "M20", "M22", "M23",
  "M24", "M25", "M26", "M28", "D24", "D26", "D39", "D42", "D45", "D47", "D61", "D62", "D63", "D72", "D97"]);
const boundItems: Readonly<Record<string, string>> = {
  M03: "authored_referent", M06: "authored_referent", M12: "authored_referent", M14: "authored_referent",
  M27: "authored_referent", D02: "response_label", D04: "response_label", D05: "response_label",
  D06: "response_label", D12: "competing_wants", D19: "exposed_experience", D43: "contact_response_label",
  D92: "authored_referent",
};

type Fact = { answer: JsonObject; item: string; text: string; parent?: string };

function readSituation(group: JsonObject, questions: Map<string, JsonObject>): JsonObject {
  const { answers, ...context } = group;
  if (!Array.isArray(answers) || !answers.length || group.basis !== "actual_recalled" || group.sequence
    || group.reported_context_controls || group.outside_window) return group;
  const facts = new Map<string, Fact>();
  const items = new Set<string>();
  for (const answer of answers as JsonObject[]) {
    const id = String(answer.answer_id);
    const q = questions.get(id);
    if (!q || answer.response_control || answer.selection_mode !== "single" || q.is_response_control
      || q.prompt !== answer.question || q.option_text !== answer.answer || q.capture !== answer.kind
      || (answer.person && answer.person !== group.person)) return group;
    const item = String(q.item_id);
    const read = readings[item];
    const basis = ["M09", "D19", "D90"].includes(item) ? "remembered_expectation"
      : ["D05", "D44"].includes(item) ? "reported_typicality" : "actual_recalled";
    if (!Object.hasOwn(readings, item) || items.has(item) || answer.basis !== basis || !String(q.option_id).startsWith(item + ".")
      || (q.variant !== "base" && !(item === "M10" && q.variant === "M10.observable"))) return group;
    if ((item === "D42" || item === "M28") && !group.linked_to) return group;
    items.add(item);
    const slot = boundItems[item];
    const links = answer.bindings as JsonObject | undefined;
    let parent: string | undefined;
    if (slot) {
      const link = links?.[slot] as JsonObject | undefined;
      if (link?.status !== "resolved_single" || !Array.isArray(link.answers) || link.answers.length !== 1
        || Object.keys(links!).length !== 1) return group;
      parent = String((link.answers[0] as JsonObject).answer_id);
    } else if (links && !(item === "M28" && group.linked_to && links.focus_situation === group.linked_to)) return group;
    const original = String(answer.answer);
    const clause = original.startsWith("I ") ? original : original[0].toLowerCase() + original.slice(1);
    facts.set(id, { item, answer, parent, text: read(clause, String(q.option_id), original) });
  }
  if (Array.from(items).filter(item => openings.has(item)).length !== 1) return group;

  // Keep a purpose beside the precise act it belongs to, even if the question
  // about it came many selections later. Never guess an unresolved attachment.
  const ordered: Fact[] = [];
  for (const fact of facts.values()) {
    if (fact.parent) continue;
    ordered.push(fact);
    const children = [...facts.values()].filter(child => child.parent === fact.answer.answer_id);
    children.sort((a, b) => Number(b.item === "D02" || b.item === "D43") - Number(a.item === "D02" || a.item === "D43"));
    ordered.push(...children);
  }
  if (ordered.length !== answers.length || !openings.has(ordered[0].item)) return group;
  return { ...context, account: ordered.map(fact => fact.text).join(" ") };
}

export function buildSourceAuthorRecord(record: JsonObject, authoredQuestionContext: JsonObject): JsonObject {
  if (!Array.isArray(record.situations) || !Array.isArray(authoredQuestionContext.observations)) return record;
  const questions = new Map((authoredQuestionContext.observations as JsonObject[]).map((q, i) => [`answer ${i + 1}`, q]));
  const groups = record.situations as JsonObject[];
  // A cross-situation comparison can refer to selections in another group.
  // Keep their shared reference space intact.
  if (groups.some(s => !Array.isArray(s.answers) || (s.answers as JsonObject[]).some(answer => (answer.bindings as JsonObject)?.comparison_situations))) return record;
  const situations = groups.map(group => readSituation(group, questions));
  if (situations.every((group, index) => group === groups[index])) return record;
  const basis = "Each first-person account combines the person's selections with the circumstances in their questions. Related details are grouped together. Only explicit timing and comparisons establish a sequence or distinct occasions. A shared role alone does not identify the same person. An aim is what the person sought, an expectation what they anticipated.";
  return { ...record, basis: situations.some(s => s.answers) ? `${basis} ${record.basis}` : basis, situations };
}
