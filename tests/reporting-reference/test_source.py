"""Offline reference source/composition regression; no provider or customer data."""
import json
import copy
import hashlib
from pathlib import Path
import shutil
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'reporting' / 'implementation'))
from patternwork_reports import ReportContract, ReportValidationError  # noqa: E402


class ReferenceSourceTests(unittest.TestCase):
    def uncertainty_fixture(self, kind):
        contract, packet, draft = self.recurrence_fixture(
            'C01', ['EP0009'], construct='description')
        premise = draft['claims'][0]
        premise.update(kind=kind, text='The outcome of the response is not established.',
                       remaining_uncertainty=['The outcome remains unknown.'])
        comparison = copy.deepcopy(premise)
        comparison.update(id='C2', kind='supported_interpretation',
                          text='A response and its established outcome are different.',
                          depends_on_claim_ids=['C1'], remaining_uncertainty=[])
        draft['claims'].append(comparison)
        text = premise['text'] + ' ' + comparison['text']
        draft['sections'][0].update(text=text, claim_ids=['C1', 'C2'])
        draft['manuscript'] = '# A comparison\n\n' + text
        return contract, packet, draft

    def test_both_open_kinds_can_remain_premises_without_promotion_or_edge_deletion(self):
        for kind in ['open_question', 'not_assessed']:
            with self.subTest(kind=kind):
                contract, packet, draft = self.uncertainty_fixture(kind)
                before = copy.deepcopy(draft)
                contract.validate_draft(draft, packet)
                self.assertEqual(draft, before)

    def test_open_dependencies_still_require_references_cycles_and_leaf_closure(self):
        for mutation, error in [
            ('reference', 'Dangling claim dependency'),
            ('cycle', 'Cyclic claim dependencies'),
            ('evidence', 'retain premise leaf evidence'),
            ('counterevidence', 'retain premise counterevidence'),
        ]:
            with self.subTest(mutation=mutation):
                contract, packet, draft = self.uncertainty_fixture('not_assessed')
                premise, comparison = draft['claims']
                if mutation == 'reference':
                    comparison['depends_on_claim_ids'] = ['missing']
                elif mutation == 'cycle':
                    premise['depends_on_claim_ids'] = ['C2']
                elif mutation == 'evidence':
                    self.assertGreater(len(comparison['evidence_ids']), 1)
                    comparison['evidence_ids'] = comparison['evidence_ids'][:-1]
                else:
                    premise['counterevidence_ids'] = premise['evidence_ids'][:1]
                with self.assertRaisesRegex(ReportValidationError, error):
                    contract.validate_draft(draft, packet)

    def recurrence_fixture(self, candidate, occurrence_ids, *,
                           construct='distinct_event_recurrence', level='occurrence'):
        contract = ReportContract()
        packet = json.loads((ROOT / 'qualification' / 'pwrp71' / 'coverage_candidates' /
                             f'{candidate}_packet.json').read_text(encoding='utf-8'))
        # Use complete, unmodified router fixtures and the real packet validator.
        # Several answers from one event must not become several independent events.
        observations = [o for o in packet['observations'] if o['occurrence_id'] in occurrence_ids]
        claim = {
            'id': 'C1', 'text': 'A response recurs across distinct recalled events.',
            'kind': 'supported_interpretation', 'constructs': [construct],
            'scope': {'level': level, 'occurrence_ids': occurrence_ids,
                      'person_ids': sorted({o['person_id'] for o in observations if o['person_id']}),
                      'description': 'The cited recalled events.'},
            'evidence_ids': [o['id'] for o in observations], 'counterevidence_ids': [],
            'sequence_edge_ids': [], 'depends_on_claim_ids': [],
            'support_basis': ['model_formulation'], 'rationale': 'Compare the cited responses.',
            'remaining_uncertainty': [],
        }
        draft = {
            'report_release': contract.policy['release'], 'release_id': packet['release_id'],
            'snapshot_id': packet['snapshot_id'], 'evidence_sha256': packet['content_sha256'],
            'report_type': 'MAP', 'title': 'Recalled events', 'title_claim_ids': [],
            'content_status': 'complete', 'sections': [
                {'id': 'S1', 'heading': 'A comparison', 'text': claim['text'], 'claim_ids': ['C1']}],
            'claims': [claim], 'name_registry': [], 'relationships': [], 'reflection_questions': [],
            'manuscript': '# Recalled events\n\n' + claim['text'],
            'source_annotation_sha256': '0' * 64,
        }
        return contract, packet, draft

    def test_distinct_event_recurrence_rejects_one_event_with_many_answers(self):
        contract, packet, draft = self.recurrence_fixture('C01', ['EP0009'])
        self.assertGreater(len(draft['claims'][0]['evidence_ids']), 1)
        with self.assertRaisesRegex(ReportValidationError, 'manufactured from one occurrence'):
            contract.validate_draft(draft, packet)

    def test_distinct_event_recurrence_requires_confirmed_distinctness(self):
        for level in ['occurrence', 'across_sampled_contexts']:
            with self.subTest(level=level):
                contract, packet, draft = self.recurrence_fixture(
                    'C12', ['EP0008', 'EP0016'], level=level)
                with self.assertRaisesRegex(ReportValidationError, 'lacks confirmed distinctness'):
                    contract.validate_draft(draft, packet)

    def test_confirmed_distinct_actual_events_are_admitted(self):
        contract, packet, draft = self.recurrence_fixture('C07', ['EP0002', 'EP0015'])
        contract.validate_draft(draft, packet)

    def test_recurring_scope_keeps_its_independent_event_guards(self):
        for candidate, ids, error in [
            ('C01', ['EP0009'], 'manufactured from one occurrence'),
            ('C12', ['EP0008', 'EP0016'], 'lacks confirmed distinctness'),
            ('C07', ['EP0002', 'EP0015'], None),
        ]:
            with self.subTest(candidate=candidate):
                contract, packet, draft = self.recurrence_fixture(
                    candidate, ids, construct='description', level='recurring_within_context')
                if error:
                    with self.assertRaisesRegex(ReportValidationError, error):
                        contract.validate_draft(draft, packet)
                else:
                    contract.validate_draft(draft, packet)

    def test_retired_recurrence_construct_has_no_alias(self):
        contract, packet, draft = self.recurrence_fixture('C07', ['EP0002', 'EP0015'], construct='recurrence')
        with self.assertRaisesRegex(ReportValidationError, 'Report schema'):
            contract.validate_draft(draft, packet)
        self.assertEqual(draft['claims'][0]['constructs'], ['recurrence'])

    def test_default_contract_uses_integrated_pinned_router(self):
        contract = ReportContract()
        self.assertEqual(contract.router_root, ROOT / 'specs' / 'patternwork' /
                         'question-engine-v5.1' / 'assessment_runtime')
        self.assertEqual(contract.source.binding['source_sha256'],
                         contract.policy['compatible_router_source_sha256'])
        self.assertTrue(all('\\' not in member for member in contract.source.hashes))

    def test_explicit_standalone_router_is_still_source_validated(self):
        router = ROOT / 'specs' / 'patternwork' / 'question-engine-v5.1' / 'assessment_runtime'
        contract = ReportContract(ROOT / 'reporting', router_root=router)
        self.assertEqual(contract.router_root, router)

    def test_path_portability_never_hides_changed_source_bytes(self):
        router = ROOT / 'specs' / 'patternwork' / 'question-engine-v5.1' / 'assessment_runtime'
        with tempfile.TemporaryDirectory() as directory:
            copied = Path(directory) / 'router'
            shutil.copytree(router, copied, ignore=shutil.ignore_patterns('__pycache__'))
            bank = copied / 'assessment' / 'question_bank.json'
            bank.write_bytes(bank.read_bytes() + b'\n')
            with self.assertRaisesRegex(ReportValidationError, 'Router changed'):
                ReportContract(ROOT / 'reporting', router_root=copied)

    def test_every_direct_layer_includes_constructs_in_effective_prompt(self):
        contract = ReportContract()
        packet = json.loads((ROOT / 'qualification' / 'pwrp71' / 'coverage_candidates' /
                             'C01_packet.json').read_text(encoding='utf-8'))
        guide = (ROOT / 'reporting' / 'contracts' / 'CONSTRUCT_GUIDE.md').read_text(encoding='utf-8')
        for report_type in ['MAP', 'IFS', 'PV', 'ATT']:
            with self.subTest(report_type=report_type):
                prepared = contract.prepare_request(packet, report_type)
                self.assertIn(guide, prepared['system'])
                self.assertEqual(prepared['binding']['prompt_sha256'],
                                 hashlib.sha256(prepared['system'].encode()).hexdigest())


if __name__ == '__main__':
    unittest.main()
