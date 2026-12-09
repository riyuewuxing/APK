#!/usr/bin/env python3
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from scripts.content_lint import bare_formula_issues, has_plain_markup, lint_directory, v2_quality_gate
from scripts.export_legacy_physics_authoring import plain_display_text


class ContentLintContractTest(unittest.TestCase):
    def test_plain_inline_math_is_rejected(self) -> None:
        self.assertIn("contains math delimiter in plain text", has_plain_markup("质量为 $m$ 的质点"))

    def test_plain_raw_latex_command_is_rejected(self) -> None:
        self.assertIn("contains raw LaTeX command in plain text", has_plain_markup(r"位置写成 \mathbf{r}"))

    def test_formula_with_outer_delimiters_is_rejected(self) -> None:
        self.assertIn("formula must be bare LaTeX without outer delimiters", bare_formula_issues(r"$$F=ma$$"))

    def test_bare_formula_with_inequalities_is_allowed(self) -> None:
        self.assertEqual([], bare_formula_issues(r"r < R,\quad l_pole > l_barn"))

    def test_legacy_rich_block_may_contain_mixed_math(self) -> None:
        with self.pack(blocks=[self.block("particle/legacy-intuition", "INTUITION", {"text": r"位置可写作 $\mathbf{r}(t)$", "format": "legacy_rich"})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertEqual([], errors)

    def test_replacement_character_is_rejected_even_in_legacy_bridge(self) -> None:
        with self.pack(blocks=[self.block("particle/legacy-intuition", "INTUITION", {"text": "损坏字符：\ufffd", "format": "legacy_rich"})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("U+FFFD" in issue for issue in errors), errors)

    def test_review_prompt_plain_answer_rejects_math_markup(self) -> None:
        with self.pack(blocks=[self.block("particle/review", "REVIEW_PROMPT", {"prompt": "什么是质点？", "answer": r"位置是 $\mathbf{r}$"})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("answer" in issue and "math delimiter" in issue for issue in errors), errors)

    def test_review_prompt_prompt_rejects_raw_latex(self) -> None:
        with self.pack(blocks=[self.block("particle/review", "REVIEW_PROMPT", {"prompt": r"What is \mathbf{x}?", "answer": "A position."})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("prompt" in issue and "raw LaTeX" in issue for issue in errors), errors)

    def test_symbol_unit_requires_dimension(self) -> None:
        with self.pack(blocks=[self.block("particle/symbols", "SYMBOLS", {"items": [{"symbol": "m", "meaning": "质量", "unit": "kg"}]})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("dimension" in issue for issue in errors), errors)

    def test_symbol_meaning_and_unit_quantity_are_plain_text(self) -> None:
        blocks = [
            self.block("particle/symbols", "SYMBOLS", {"items": [{"symbol": "m", "meaning": r"mass \mathbf{x}", "unit": "kg", "dimension": "M"}]}),
            self.block("particle/units", "UNITS", {"items": [{"quantity": "mass <b>", "unit": "kg", "dimension": "M"}]}),
        ]
        with self.pack(blocks=blocks) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("symbols].items" in issue and "raw LaTeX" in issue for issue in errors), errors)
            self.assertTrue(any("units].items" in issue and "HTML" in issue for issue in errors), errors)

    def test_symbols_reject_merged_entries(self) -> None:
        with self.pack(blocks=[self.block("particle/symbols", "SYMBOLS", {"items": [{"symbol": "x、L", "meaning": "Position and length"}]})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("one symbol per item" in issue for issue in errors), errors)

    def test_formula_explanation_and_block_title_are_linted(self) -> None:
        blocks = [
            self.block("particle/formula", "FORMULA", {"latex": "F=ma", "explanation": r"Use \Delta x."}),
            self.block("particle/definition", "DEFINITION", {"text": "A particle.", "format": "plain", "title": "<b>Definition</b>"}),
        ]
        with self.pack(blocks=blocks) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("explanation" in issue and "raw LaTeX" in issue for issue in errors), errors)
            self.assertTrue(any("title" in issue and "HTML" in issue for issue in errors), errors)

    def test_control_characters_in_any_payload_field_are_rejected(self) -> None:
        with self.pack(blocks=[self.block("particle/definition", "DEFINITION", {"text": "A\tparticle", "format": "plain"})]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("control character" in issue for issue in errors), errors)

    def test_safe_figure_block_passes_content_lint(self) -> None:
        payload = {
            "svg": '<svg viewBox="0 0 10 10"><path d="M1 1 L9 9" stroke="currentColor"/></svg>',
            "title": "示意图", "caption": "x-y 坐标系；线段表示示意路径。", "alt_text": "一条对角线。",
        }
        with self.pack(blocks=[self.block("particle/figure-0", "FIGURE", payload)]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertEqual([], errors)

    def test_unsafe_figure_block_is_rejected_by_content_lint(self) -> None:
        payload = {
            "svg": '<svg viewBox="0 0 10 10"><image href="https://example.test/x.svg"/></svg>',
            "title": "示意图", "caption": "x-y 坐标系。", "alt_text": "一幅示意图。",
        }
        with self.pack(blocks=[self.block("particle/figure-0", "FIGURE", payload)]) as source:
            errors, _ = lint_directory(source, strict=False)
            self.assertTrue(any("external" in issue.lower() for issue in errors), errors)

    def test_graph_check_reports_prerequisite_cycle_and_duplicate_titles(self) -> None:
        concepts = [self.concept(), {**self.concept(), "id": "particle_2", "title": "质点"}]
        relationships = [
            {"id": "r1", "source_concept_id": "particle", "target_concept_id": "particle_2", "type": "PREREQUISITE"},
            {"id": "r2", "source_concept_id": "particle_2", "target_concept_id": "particle", "type": "PREREQUISITE"},
        ]
        with self.pack(concepts=concepts, placements=[], citations=[], relationships=relationships) as source:
            errors, warnings = lint_directory(source, strict=False, check_graph_cycles=True)
            self.assertTrue(any("prerequisite cycle" in issue for issue in errors), errors)
            self.assertTrue(any("duplicate title" in issue for issue in warnings), warnings)

    def test_unplaced_concept_is_warning_and_strict_failure(self) -> None:
        with self.pack(concepts=[self.concept()], placements=[], citations=[self.citation()]) as source:
            errors, warnings = lint_directory(source, strict=False)
            self.assertEqual([], errors)
            self.assertTrue(any("has no placement" in issue for issue in warnings), warnings)
            strict_errors, _ = lint_directory(source, strict=True)
            self.assertTrue(any("strict:" in issue and "has no placement" in issue for issue in strict_errors))

    def test_overlay_concept_does_not_require_placement(self) -> None:
        with self.pack(concepts=[self.concept()], placements=[], citations=[self.citation()], import_mode="overlay") as source:
            errors, warnings = lint_directory(source, strict=True)
            self.assertEqual([], errors)
            self.assertFalse(any("placement" in issue for issue in warnings), warnings)

    def test_long_summary_warns_and_strict_mode_fails(self) -> None:
        with self.pack(concepts=[self.concept(summary="摘要" * 170)], placements=[self.placement()], citations=[self.citation()]) as source:
            errors, warnings = lint_directory(source, strict=False)
            self.assertEqual([], errors)
            self.assertTrue(any("scan-friendly" in issue for issue in warnings), warnings)
            strict_errors, _ = lint_directory(source, strict=True)
            self.assertTrue(any("strict:" in issue and "scan-friendly" in issue for issue in strict_errors))

    def test_v2_quality_gate_rejects_summary_duplication_boilerplate_and_weak_derivation(self) -> None:
        blocks = [
            self.block("particle/def", "DEFINITION", {"text": "质点是没有内部几何尺寸的理想力学模型。", "format": "plain"}),
            self.block("particle/int", "INTUITION", {"text": "物理图像是：质点是没有内部几何尺寸的理想力学模型。", "format": "plain"}),
            self.block("particle/der", "DERIVATION", {"text": "由定义可知成立。", "format": "plain"}),
            self.block("particle/sym", "SYMBOLS", {"items": [{"symbol": "m", "meaning": "质量", "unit": "依场归一化", "dimension": "M"}]}),
            self.block("particle/uni", "UNITS", {"items": [{"quantity": "质量", "symbol": "m", "unit": "kg", "dimension": "M"}]}),
        ]
        with self.pack(
            concepts=[self.concept(summary="质点是没有内部几何尺寸的理想力学模型。")],
            placements=[self.placement()],
            blocks=blocks,
            citations=[self.citation()],
        ) as source:
            errors, _ = v2_quality_gate(source, concept_scope={"particle"})
            self.assertTrue(any("18 branches" in e for e in errors), errors)
            self.assertTrue(any("SUMMARY and DEFINITION" in e for e in errors), errors)
            self.assertTrue(any("boilerplate" in e for e in errors), errors)
            self.assertTrue(any("DERIVATION" in e for e in errors), errors)
            self.assertTrue(any("duplicate UNITS" in e for e in errors), errors)

    def test_legacy_display_title_normalizes_math_without_dropping_meaning(self) -> None:
        self.assertEqual("Γ 空间", plain_display_text(r"$\Gamma$ 空间"))
        self.assertEqual("√2 因子的物理意义", plain_display_text(r"\sqrt{2} 因子的物理意义"))

    @staticmethod
    def concept(summary: str = "质点模型") -> dict[str, object]:
        return {"id":"particle","discipline_id":"physics","title":"质点","summary":summary,"difficulty":1,"progression_level":"intro","sequence_order":0,"primary_formula":None}

    @staticmethod
    def placement() -> dict[str, object]:
        return {"id":"placement-particle","concept_id":"particle","collection_id":"physics/mechanics","sequence_order":0,"is_primary":True}

    @staticmethod
    def citation() -> dict[str, object]:
        return {"id":"citation-particle","concept_id":"particle","url":"https://example.test/particle","title":"Fixture citation"}

    @staticmethod
    def block(block_id: str, block_type: str, payload: dict[str, object]) -> dict[str, object]:
        return {"id":block_id,"concept_id":"particle","type":block_type,"sequence_order":0,"schema_version":1,"payload_json":json.dumps(payload,ensure_ascii=False)}

    class pack:
        def __init__(self, *, concepts=None, placements=None, blocks=None, citations=None, relationships=None, import_mode="replace") -> None:
            self.concepts = concepts if concepts is not None else []
            self.placements = placements if placements is not None else []
            self.blocks = blocks if blocks is not None else []
            self.citations = citations if citations is not None else []
            self.relationships = relationships if relationships is not None else []
            self.import_mode = import_mode
            self._temp = None
        def __enter__(self) -> Path:
            self._temp = tempfile.TemporaryDirectory(); source = Path(self._temp.name)
            (source / "manifest.json").write_text(json.dumps({"import_mode": self.import_mode}), encoding="utf-8")
            for name, value in (("concepts.json",self.concepts),("placements.json",self.placements),("blocks.json",self.blocks),("citations.json",self.citations),("relationships.json",self.relationships),("aliases.json",[])):
                (source / name).write_text(json.dumps(value,ensure_ascii=False),encoding="utf-8")
            return source
        def __exit__(self, exc_type, exc, tb) -> None:
            assert self._temp is not None; self._temp.cleanup()


if __name__ == "__main__":
    unittest.main()
