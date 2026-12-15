import type { JsonObject } from "../../question-engine/types.ts";

export { buildSourceAuthorRecord } from "./pwrp71-source-account.ts";

const actionCaptures = new Set(["first_action", "next_action", "later_action", "during_action", "self_response"]);
const authoredSteps = new Set(["first", "later", "selected", "next", "edge", "recovery", "during", "comparison", "self_response", "return"]);
const comparisonItems = new Set(["D56", "D57", "D58", "D77"]);
const sameStepReferents: Readonly<Record<string, string>> = {
  M03: "M02", M06: "M05", M12: "M11", M14: "M13", M27: "M26", D43: "M17", D92: "D91",
};

function rows<T>(value: unknown): T[] {
  return Array.isArray(value) ? value as T[] : [];
}

interface Observation {
  id: string;
  response_id: string;
  item_id: string;
  option_id: string;
  occurrence_id: string;
  step_id: string;
  text: string;
  basis: string;
  mode: string;
  person_id: string | null;
  signals: string[];
}

interface Episode {
  id: string;
  family: string;
  context: string;
  basis: string;
  person_id: string | null;
  role: string | null;
  topic: string | null;
  linked_from: string | null;
  distinct_from: string[];
  outside_window: boolean;
}

interface AuthoredQuestion {
  evidence_id: string;
  item_id: string;
  option_id: string;
  occurrence_id: string;
  step_id: string;
  context: string;
  episode_family: string;
  capture: string;
  prompt: string;
  option_text: string;
  is_response_control: boolean;
}

interface AimBinding {
  question_evidence_id: string;
  answer_kind: string;
  binding_status: string;
  response_observations: { evidence_id: string; option_text: string }[];
}

interface Comparison {
  occurrence_id: string;
  linked_from: string | null;
  distinct_from: string[];
  basis: string;
}

interface SequenceEdge {
  occurrence_id: string;
  from_step: string;
  to_step: string;
  meaning: string;
  relation: string;
  evidence_ids: string[];
  first_not_helping: boolean;
}

function aliases(ids: Iterable<string>, noun: string): Map<string, string> {
  return new Map([...new Set(ids)].map((id, index) => [id, `${noun} ${index + 1}`]));
}

function reference(index: Map<string, string>, id: string): string {
  const result = index.get(id);
  if (!result) throw new Error("The source answer record contains an unresolved source identity.");
  return result;
}

/** Project the current answered source, keeping each selected option and its full authored question. */
export function buildSourceAnswerRecord(packet: JsonObject, authoredQuestionContext: JsonObject): JsonObject {
  const observations = rows<Observation>(packet.observations);
  const questions = rows<AuthoredQuestion>(authoredQuestionContext.observations);
  const questionsByAnswer = new Map(questions.map(question => [question.evidence_id, question]));
  if (!observations.length || questions.length !== observations.length || questionsByAnswer.size !== questions.length
    || authoredQuestionContext.packet_content_sha256 !== packet.content_sha256) {
    throw new Error("The source answer record requires current authored question context for every selected answer.");
  }

  for (const answer of observations) {
    const question = questionsByAnswer.get(answer.id);
    if (!question?.prompt || question.option_text !== answer.text || question.option_id !== answer.option_id
      || question.item_id !== answer.item_id || question.occurrence_id !== answer.occurrence_id || question.step_id !== answer.step_id) {
      throw new Error("A source answer does not match its exact authored question and selected text.");
    }
  }

  const episodes = rows<Episode>(packet.episodes);
  const episodeById = new Map(episodes.map(episode => [episode.id, episode]));
  const scopes = rows<{ person_id: string; role: string }>(packet.referent_scopes);
  const controls = rows<{ occurrence_id: string; fact: string; value: boolean | null }>(packet.reported_context_controls)
    .filter(control => control.value !== null);
  const comparisons = rows<Comparison>(packet.context_comparisons);
  const sequences = rows<SequenceEdge>(packet.sequence_edges);
  const includedEpisodes = new Set([
    ...observations.map(answer => answer.occurrence_id),
    ...controls.map(control => control.occurrence_id),
    ...comparisons.flatMap(comparison => [comparison.occurrence_id, ...(comparison.linked_from ? [comparison.linked_from] : []), ...comparison.distinct_from]),
    ...sequences.map(edge => edge.occurrence_id),
  ]);
  for (const id of includedEpisodes) {
    const episode = episodeById.get(id);
    if (!episode) throw new Error("A source answer is missing its source situation.");
    if (episode.linked_from) includedEpisodes.add(episode.linked_from);
    for (const other of episode.distinct_from) includedEpisodes.add(other);
  }

  const situationIds = aliases(includedEpisodes, "situation");
  const answerIds = aliases(observations.map(answer => answer.id), "answer");
  const responseIds = aliases(observations.map(answer => answer.response_id), "response");
  const personIds = aliases(scopes.map(scope => scope.person_id), "person");
  const aimByAnswer = new Map(rows<AimBinding>(authoredQuestionContext.response_aim_bindings).map(aim => [aim.question_evidence_id, aim]));
  const resolutionRows = rows<{ resolution_ids: string[]; comparison_ids: string[] }>(packet.target_resolutions);

  const situations = [...includedEpisodes].map(id => {
    const episode = episodeById.get(id)!;
    const answers = observations.filter(answer => answer.occurrence_id === id);
    const sequence = sequences.filter(edge => edge.occurrence_id === id);
    const stepIds = aliases([...answers.map(answer => answer.step_id), ...sequence.flatMap(edge => [edge.from_step, edge.to_step])], "step");
    const step = (value: string): string => authoredSteps.has(value) ? value : reference(stepIds, value);
    const actions = answers.filter(answer => {
      const question = questionsByAnswer.get(answer.id)!;
      return actionCaptures.has(question.capture) && !question.is_response_control;
    });

    const projectedAnswers = answers.map(answer => {
      const question = questionsByAnswer.get(answer.id)!;
      const sameStep = answers.filter(other => other.step_id === answer.step_id && !questionsByAnswer.get(other.id)!.is_response_control);
      const sameStepActions = actions.filter(action => action.step_id === answer.step_id);
      const exact = (item: string) => sameStep.filter(other => other.item_id === item);
      const links: JsonObject = {};
      function bind(slot: string, candidates: Observation[], wholeSelection = false): void {
        const count = new Set(candidates.map(candidate => candidate.response_id)).size;
        links[slot] = {
          status: candidates.length === 0 ? "unbound" : candidates.length === 1 ? "resolved_single"
            : wholeSelection && count === 1 ? "resolved_selection" : "ambiguous",
          answers: candidates.map(candidate => ({ answer_id: reference(answerIds, candidate.id), answer: candidate.text })),
        };
      }

      const aim = aimByAnswer.get(answer.id);
      if (answer.item_id === "D02") {
        if (!aim || aim.response_observations.length !== sameStepActions.length
          || aim.response_observations.some((target, index) => sameStepActions[index].id !== target.evidence_id || sameStepActions[index].text !== target.option_text)) {
          throw new Error("A D02 answer does not match its current exact-step response binding.");
        }
        bind("response_label", sameStepActions);
        if ((links.response_label as JsonObject).status !== aim.binding_status) throw new Error("A D02 response binding has inconsistent source status.");
      } else if (answer.item_id === "D04" && exact("M02").length) {
        bind("response_label", exact("M02"), true);
      } else if (answer.item_id === "D07") {
        bind("response_label", actions.filter(action => action.step_id === "first"), true);
      } else if (question.prompt.includes("{response_label}")) {
        bind("response_label", sameStepActions, true);
      }

      const exactReferent = sameStepReferents[answer.item_id];
      if (exactReferent) bind(answer.item_id === "D43" ? "contact_response_label" : "authored_referent", exact(exactReferent), true);
      if (question.prompt.includes("{first_response_label}")) bind("first_response_label", actions.filter(action => action.step_id === "first"), true);
      if (question.prompt.includes("{next_response_label}")) bind("next_response_label", actions.filter(action => action.step_id === "next"), true);
      if (question.prompt.includes("{first_want}") || question.prompt.includes("{second_want}")) bind("competing_wants", exact("M26"));
      if (answer.item_id === "D19") {
        const exposure = sameStep.filter(other => ["D18", "D21"].includes(other.item_id)
          && !["D18.none", "D21.none", "D21.practical"].includes(other.option_id));
        bind("exposed_experience", exposure, true);
      }
      if (question.prompt.includes("{focus_situation}") && episode.linked_from) links.focus_situation = reference(situationIds, episode.linked_from);

      if (comparisonItems.has(answer.item_id)) {
        const pairs = resolutionRows.filter(target => target.resolution_ids.includes(answer.id) && target.comparison_ids.length === 2)
          .map(target => target.comparison_ids);
        const pair = pairs[0];
        if (pair && pairs.every(candidate => candidate[0] === pair[0] && candidate[1] === pair[1])) {
          links.comparison_situations = pair.map(other => reference(situationIds, other));
          if (question.prompt.includes("{comparison_response_label}")) {
            const firstActions = observations.filter(other => other.occurrence_id === pair[0] && actionCaptures.has(questionsByAnswer.get(other.id)!.capture));
            const secondActions = observations.filter(other => other.occurrence_id === pair[1] && actionCaptures.has(questionsByAnswer.get(other.id)!.capture));
            bind("comparison_response_label", secondActions.filter(other => firstActions.some(peer => peer.option_id === other.option_id)));
          }
          if (question.prompt.includes("{candidate_trigger_label}")) {
            // The live questionnaire displays the first previously selected,
            // non-action observation with a signal from either compared situation.
            const beforeQuestion = observations.slice(0, observations.findIndex(other => other.response_id === answer.response_id));
            const trigger = beforeQuestion.find(other => pair.includes(other.occurrence_id)
              && other.signals?.length && !actionCaptures.has(questionsByAnswer.get(other.id)!.capture));
            bind("candidate_trigger_label", trigger ? [trigger] : []);
          }
        } else {
          const status = pair ? "ambiguous" : "unbound";
          links.comparison_situations = { status };
          if (question.prompt.includes("{candidate_trigger_label}")) links.candidate_trigger_label = { status, answers: [] };
        }
      }

      return {
        answer_id: reference(answerIds, answer.id),
        response_id: reference(responseIds, answer.response_id),
        question: question.prompt,
        answer: answer.text,
        question_context: question.context,
        question_situation_kind: question.episode_family,
        step: step(answer.step_id),
        kind: question.capture,
        basis: answer.basis,
        selection_mode: answer.mode,
        ...(question.is_response_control ? { response_control: true } : {}),
        ...(aim ? { aim_kind: aim.answer_kind } : {}),
        ...(answer.person_id ? { person: reference(personIds, answer.person_id) } : {}),
        ...(Object.keys(links).length ? { bindings: links } : {}),
      };
    });

    const contextControls = controls.filter(control => control.occurrence_id === id).map(({ fact, value }) => ({ fact, value }));
    return {
      situation: reference(situationIds, id), context: episode.context, kind: episode.family, basis: episode.basis,
      ...(episode.person_id ? { person: reference(personIds, episode.person_id) } : {}),
      ...(episode.role ? { role: episode.role } : {}),
      ...(episode.topic ? { topic: episode.topic } : {}),
      ...(episode.outside_window ? { outside_window: true } : {}),
      ...(episode.linked_from ? { linked_to: reference(situationIds, episode.linked_from) } : {}),
      ...(episode.distinct_from.length ? { distinct_from: episode.distinct_from.map(other => reference(situationIds, other)) } : {}),
      answers: projectedAnswers,
      ...(sequence.length ? { sequence: sequence.map(edge => ({
        from_step: step(edge.from_step), to_step: step(edge.to_step), meaning: edge.meaning, relation: edge.relation,
        answers: edge.evidence_ids.map(evidenceId => reference(answerIds, evidenceId)), first_not_helping: edge.first_not_helping,
      })) } : {}),
      ...(contextControls.length ? { reported_context_controls: contextControls } : {}),
    };
  });

  return {
    basis: "These are selected questionnaire answers with their exact authored questions. Situation labels group source material. Only explicit comparisons establish whether recalled situations refer to the same occurrence or distinct occurrences, and list order does not establish chronology. Selections sharing a response label came from one question administration. Braced text is an authored placeholder. A stated aim describes what was sought, and a remembered expectation describes what was expected at the time.",
    situations,
    ...(scopes.length ? { referent_scopes: scopes.map(scope => ({ person: reference(personIds, scope.person_id), role: scope.role })) } : {}),
    ...(comparisons.length ? { context_comparisons: comparisons.map(comparison => ({
      situation: reference(situationIds, comparison.occurrence_id),
      ...(comparison.linked_from ? { linked_to: reference(situationIds, comparison.linked_from) } : {}),
      distinct_from: comparison.distinct_from.map(other => reference(situationIds, other)),
      basis: comparison.basis,
    })) } : {}),
  };
}
