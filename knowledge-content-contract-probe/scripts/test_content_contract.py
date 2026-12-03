#!/usr/bin/env python3
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from scripts.content_contract import canonical_types, validate_payload
from scripts.content_pack_compiler import load_authoring_directory, project_legacy_rich_blocks, validate
from scripts.build_wave3_graph import build_relationships_for_item
from scripts.verify_workqueue import validate_graph_relationships

EXPECTED = (
    "SUMMARY", "DEFINITION", "INTUITION", "FORMULA", "SYMBOLS", "UNITS",
    "ASSUMPTIONS", "REPRESENTATION", "DERIVATION", "EXAMPLE", "MISCONCEPTION",
    "LIMIT", "EXPERIMENT", "APPLICATION", "HISTORY", "FRONTIER", "RELATED",
    "REVIEW_PROMPT", "FIGURE",
)


class StructuredBlockContractTest(unittest.TestCase):
    def test_registry_is_exact_round_one_vocabulary(self) -> None:
        self.assertEqual(EXPECTED, canonical_types())

    def test_formula_payload_requires_bare_latex(self) -> None:
        issues = validate_payload("FORMULA", {"latex": "$$F=ma$$"})
        self.assertTrue(any("bare LaTeX" in issue for issue in issues), issues)

    def test_symbols_with_unit_require_dimension(self) -> None:
        issues = validate_payload("SYMBOLS", {"items": [{"symbol": "v", "meaning": "速度", "unit": "m/s"}]})
        self.assertTrue(any("dimension" in issue for issue in issues), issues)

    def test_units_require_quantity_unit_dimension(self) -> None:
        issues = validate_payload("UNITS", {"items": [{"quantity": "速度", "unit": "m/s", "dimension": "L T^-1"}]})
        self.assertEqual([], issues)

    def test_review_prompt_shape(self) -> None:
        self.assertEqual([], validate_payload("REVIEW_PROMPT", {"prompt": "什么是速度？", "answer": "位置随时间的变化率。"}))

    def test_valid_figure_payload_is_accepted(self) -> None:
        payload = {
            "svg": '<svg viewBox="0 0 10 10"><path d="M1 1 L9 9" stroke="currentColor"/></svg>',
            "title": "示意图",
            "caption": "x-y 坐标系；线段表示示意路径。",
            "alt_text": "一条从左上到右下的线段。",
            "aspect_ratio": 1.0,
        }
        self.assertEqual([], validate_payload("FIGURE", payload))

    def test_figure_requires_viewbox(self) -> None:
        payload = self.figure_payload().replace(' viewBox="0 0 10 10"', "")
        issues = validate_payload("FIGURE", {**self.figure(), "svg": payload})
        self.assertTrue(any("viewBox" in issue for issue in issues), issues)

    def test_figure_rejects_script(self) -> None:
        issues = validate_payload("FIGURE", {**self.figure(), "svg": self.figure_payload().replace("</svg>", "<script>alert(1)</script></svg>")})
        self.assertTrue(any("script" in issue.lower() for issue in issues), issues)

    def test_figure_rejects_inline_event_handlers(self) -> None:
        issues = validate_payload("FIGURE", {**self.figure(), "svg": self.figure_payload().replace("<svg ", '<svg onload="alert(1)" ')})
        self.assertTrue(any("event" in issue.lower() for issue in issues), issues)

    def test_figure_rejects_external_resources(self) -> None:
        issues = validate_payload("FIGURE", {**self.figure(), "svg": self.figure_payload().replace("</svg>", '<image href="https://example.test/a.svg"/></svg>')})
        self.assertTrue(any("external" in issue.lower() for issue in issues), issues)

    @staticmethod
    def figure_payload() -> str:
        return '<svg viewBox="0 0 10 10"><path d="M1 1 L9 9" stroke="currentColor"/></svg>'

    @classmethod
    def figure(cls) -> dict[str, object]:
        return {
            "svg": cls.figure_payload(), "title": "示意图", "caption": "x-y 坐标系；线段表示示意路径。",
            "alt_text": "一条从左上到右下的线段。",
        }

    def test_unknown_authoring_block_is_rejected(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            payloads = {
                "manifest.json": {"schema_version": 1, "pack_id": "test", "discipline_id": "physics", "version": "1", "title": "test"},
                "disciplines.json": [{"id": "physics", "name": "Physics"}],
                "collections.json": [{"id": "root", "discipline_id": "physics", "type": "root", "title": "Root"}],
                "concepts.json": [{"id": "a", "discipline_id": "physics", "title": "A"}],
                "placements.json": [{"id": "p", "concept_id": "a", "collection_id": "root", "is_primary": True}],
                "relationships.json": [], "aliases.json": [], "citations.json": [], "external_concept_ids.json": [],
                "blocks.json": [{"id": "b", "concept_id": "a", "type": "PARAGRAPH", "sequence_order": 0, "payload_json": json.dumps({"text": "legacy"})}],
            }
            for name, value in payloads.items():
                (root / name).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")
            errors, _ = validate(load_authoring_directory(root))
            self.assertTrue(any("unknown type PARAGRAPH" in error for error in errors), errors)

    def test_recursive_concept_files_compile_structured_fields(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "concepts" / "mechanics").mkdir(parents=True)
            (root / "manifest.json").write_text(json.dumps({
                "schema_version": 1, "pack_id": "test", "discipline_id": "physics",
                "version": "1", "title": "test", "import_mode": "replace",
            }), encoding="utf-8")
            (root / "disciplines.json").write_text(json.dumps([{"id": "physics", "name": "Physics"}]), encoding="utf-8")
            (root / "collections.json").write_text(json.dumps([{"id": "root", "discipline_id": "physics", "type": "root", "title": "Root"}]), encoding="utf-8")
            (root / "placements.json").write_text(json.dumps([{"id": "p-a", "concept_id": "a", "collection_id": "root", "is_primary": True}]), encoding="utf-8")
            (root / "relationships.json").write_text("[]", encoding="utf-8")
            (root / "blocks.json").write_text("[]", encoding="utf-8")
            for name in ("aliases.json", "citations.json", "external_concept_ids.json"):
                (root / name).write_text("[]", encoding="utf-8")
            concept = {
                "id": "a", "discipline_id": "physics", "title": "Concept A", "summary": "Summary",
                "difficulty": 5, "difficulty_tier": "undergraduate", "content_tier": "core",
                "primary_formula": "F=ma", "formulas": [{"latex": "F=ma", "title": "Formula", "explanation": "Force changes motion."}],
                "citations": [{"title": "Reference", "source": "Fixture", "url": "https://example.test/a"}],
                "aliases": ["Concept A alias"],
                "review_prompt": {"prompt": "What is A?", "answer": "A concept."},
                "text_blocks": [{"type": "DEFINITION", "title": "Definition", "text": "A definition."}],
            }
            (root / "concepts" / "mechanics" / "a.json").write_text(json.dumps(concept), encoding="utf-8")

            pack = load_authoring_directory(root)
            self.assertEqual(["a"], [item["id"] for item in pack["concepts"]])
            self.assertEqual("undergraduate", pack["concepts"][0]["difficulty_tier"])
            self.assertEqual({"FORMULA", "DEFINITION", "REVIEW_PROMPT"}, {item["type"] for item in pack["blocks"]})
            self.assertEqual("Concept A alias", pack["aliases"][0]["alias"])
            self.assertEqual("https://example.test/a", pack["citations"][0]["url"])

    def test_overlay_rejects_owned_taxonomy_and_graph_arrays(self) -> None:
        pack = {
            "manifest": {"schema_version": 1, "pack_id": "overlay", "discipline_id": "physics", "version": "1", "title": "Overlay", "import_mode": "overlay"},
            "disciplines": [{"id": "physics", "name": "Physics"}],
            "collections": [{"id": "root", "discipline_id": "physics", "type": "root", "title": "Root"}],
            "concepts": [], "placements": [], "relationships": [], "blocks": [], "aliases": [], "citations": [], "external_concept_ids": [],
        }
        errors, _ = validate(pack)
        self.assertTrue(any("overlay" in error and "collections" in error for error in errors), errors)

    def test_identity_redirects_compile_as_explicit_compatibility_metadata(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "manifest.json").write_text(json.dumps({
                "schema_version": 2, "minimum_app_schema_version": 2,
                "pack_id": "test", "discipline_id": "physics", "version": "2", "title": "test",
            }), encoding="utf-8")
            for filename, value in {
                "disciplines.json": [{"id": "physics", "name": "Physics"}],
                "collections.json": [{"id": "root", "discipline_id": "physics", "type": "root", "title": "Root"}],
                "concepts.json": [
                    {"id": "canonical", "discipline_id": "physics", "title": "Canonical"},
                    {"id": "historic", "discipline_id": "physics", "title": "Historic"},
                ],
                "placements.json": [
                    {"id": "p-canonical", "concept_id": "canonical", "collection_id": "root", "is_primary": True},
                    {"id": "p-historic", "concept_id": "historic", "collection_id": "root"},
                ],
                "relationships.json": [], "blocks.json": [], "aliases.json": [], "citations.json": [],
                "external_concept_ids.json": [],
                "identity_redirects.json": [{
                    "old_concept_id": "historic", "canonical_concept_id": "canonical",
                    "reason": "duplicate template identity", "effective_version": "wave6-2026-11-29",
                }],
            }.items():
                (root / filename).write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")

            pack = load_authoring_directory(root)
            errors, _ = validate(pack)

            self.assertEqual([], errors)
            self.assertEqual("historic", pack["identity_redirects"][0]["old_concept_id"])
            self.assertEqual("canonical", pack["identity_redirects"][0]["canonical_concept_id"])

    def test_identity_redirect_rejects_missing_targets_and_overlay_ownership(self) -> None:
        pack = {
            "manifest": {"schema_version": 2, "minimum_app_schema_version": 2,
                         "pack_id": "overlay", "discipline_id": "physics", "version": "2",
                         "title": "Overlay", "import_mode": "overlay"},
            "disciplines": [{"id": "physics", "name": "Physics"}],
            "collections": [],
            "concepts": [{"id": "historic", "discipline_id": "physics", "title": "Historic"}],
            "placements": [], "relationships": [], "blocks": [], "aliases": [], "citations": [],
            "external_concept_ids": [],
            "identity_redirects": [{
                "old_concept_id": "historic", "canonical_concept_id": "missing",
                "reason": "fixture", "effective_version": "2",
            }],
        }

        errors, _ = validate(pack)

        self.assertTrue(any("identity redirect" in error and "missing" in error for error in errors), errors)
        self.assertTrue(any("overlay" in error and "identity_redirects" in error for error in errors), errors)

    def test_asset_index_points_to_compiled_pack(self) -> None:
        from scripts.content_pack_compiler import write_asset_index

        pack = {"manifest": {"pack_id": "physics-core", "version": "1", "content_hash": "abc", "import_mode": "replace"}}
        with tempfile.TemporaryDirectory() as temp:
            out = Path(temp) / "packs" / "physics-core.pack.json"
            index_path = write_asset_index(out, pack)
            index = json.loads(index_path.read_text(encoding="utf-8"))
            self.assertEqual("packs/physics-core.pack.json", index["packs"][0]["asset_path"])

    def test_legacy_rich_authoring_is_projected_to_canonical_blocks_without_mutating_source(self) -> None:
        source = {
            "manifest": {"schema_version": 1, "pack_id": "physics-core", "discipline_id": "physics", "version": "1", "title": "Physics", "import_mode": "replace"},
            "concepts": [{"id": "test_concept", "discipline_id": "physics", "title": "测试概念", "summary": "测试概念", "difficulty": 5}],
            "blocks": [{
                "id": "test_concept/legacy-source",
                "concept_id": "test_concept",
                "type": "INTUITION",
                "sequence_order": 0,
                "schema_version": 1,
                "payload_json": json.dumps({
                    "text": "<div>【一句话速记】这是核心摘要。</div><div>【核心定义】这是定义。</div><div>【数学推导要点】由 F=ma 得到。</div>",
                    "format": "legacy_rich",
                    "title": "Legacy source text",
                }, ensure_ascii=False),
            }],
        }

        compiled = project_legacy_rich_blocks(source)

        self.assertEqual("legacy_rich", json.loads(source["blocks"][0]["payload_json"])["format"])
        self.assertEqual(
            ["SUMMARY", "DEFINITION", "DERIVATION", "REVIEW_PROMPT"],
            [block["type"] for block in compiled["blocks"]],
        )
        payloads = [json.loads(block["payload_json"]) for block in compiled["blocks"]]
        self.assertTrue(all(payload.get("format") != "legacy_rich" for payload in payloads))
        self.assertTrue(all("<div" not in json.dumps(payload, ensure_ascii=False).lower() for payload in payloads))
        self.assertEqual("这是核心摘要。", payloads[0]["text"])
        self.assertEqual("这是核心摘要。", payloads[-1]["answer"])

    def test_legacy_rich_projection_preserves_math_as_markdown_and_strips_supported_html(self) -> None:
        source = {
            "concepts": [{"id": "wave", "title": "波动", "summary": "波动", "primary_formula": None}],
            "blocks": [{
                "id": "wave/legacy-source", "concept_id": "wave", "type": "INTUITION", "sequence_order": 0,
                "payload_json": json.dumps({"text": "<p>波动满足 $v=\\lambda f$。</p>", "format": "legacy_rich"}, ensure_ascii=False),
            }],
        }

        compiled = project_legacy_rich_blocks(source)
        payload = json.loads(compiled["blocks"][0]["payload_json"])

        self.assertEqual("INTUITION", compiled["blocks"][0]["type"])
        self.assertEqual("markdown", payload["format"])
        self.assertEqual("波动满足 $v=\\lambda f$。", payload["text"])

    def test_wave3_relationship_batch_accepts_two_allowed_edges_per_orphan(self) -> None:
        items = [
            {"concept_id": "a", "relationships": [
                graph_relation("a", "b", "ANALOGOUS", True),
                graph_relation("a", "c", "CONTRASTS_WITH", True),
            ]},
            {"concept_id": "b", "relationships": [
                graph_relation("b", "d", "DERIVES_FROM", False),
                graph_relation("e", "b", "PREREQUISITE", False),
            ]},
        ]

        self.assertEqual([], validate_graph_relationships(items, {"a", "b", "c", "d", "e"}))

    def test_wave3_relationship_batch_rejects_bad_edges_and_prerequisite_cycles(self) -> None:
        items = [
            {"concept_id": "a", "relationships": [
                graph_relation("a", "b", "PREREQUISITE", False),
                graph_relation("a", "missing", "RELATED", False),
            ]},
            {"concept_id": "b", "relationships": [
                graph_relation("b", "a", "PREREQUISITE", False),
            ]},
        ]

        errors = validate_graph_relationships(items, {"a", "b", "c"})

        self.assertTrue(any("2–4" in error for error in errors), errors)
        self.assertTrue(any("unknown type" in error for error in errors), errors)
        self.assertTrue(any("unknown concept" in error for error in errors), errors)
        self.assertTrue(any("prerequisite cycle" in error for error in errors), errors)

    def test_wave3_relationship_builder_uses_explicit_derivation_context_before_similarity_fallback(self) -> None:
        concepts = {
            "kinetic_energy_theorem": {
                "id": "kinetic_energy_theorem", "title": "动能定理", "summary": "动能定理",
                "blocks": [{"payload": {"text": "【数学推导要点】动能定理可由动量定理和功的定义推导得到。", "format": "legacy_rich"}}],
            },
            "momentum_theorem": {"id": "momentum_theorem", "title": "动量定理", "summary": "动量定理", "blocks": []},
            "work_definition": {"id": "work_definition", "title": "功的定义", "summary": "功的定义", "blocks": []},
        }
        item = {"concept_id": "kinetic_energy_theorem", "title": "动能定理"}

        relationships = build_relationships_for_item(
            item,
            concepts,
            ["momentum_theorem", "work_definition"],
        )

        self.assertEqual(2, len(relationships))
        self.assertEqual(
            {"momentum_theorem", "work_definition"},
            {relation["target_concept_id"] for relation in relationships},
        )
        self.assertTrue(all(relation["relation_type"] == "DERIVES_FROM" for relation in relationships))

    def test_wave3_similarity_fallback_is_low_confidence_and_uses_ranked_candidates(self) -> None:
        concepts = {
            "topic_a": {"id": "topic_a", "title": "光学主题甲", "summary": "光学主题甲", "blocks": []},
            "topic_b": {"id": "topic_b", "title": "光学主题乙", "summary": "光学主题乙", "blocks": []},
            "topic_c": {"id": "topic_c", "title": "光学主题丙", "summary": "光学主题丙", "blocks": []},
            "unrelated": {"id": "unrelated", "title": "统计主题丁", "summary": "统计主题丁", "blocks": []},
        }

        relationships = build_relationships_for_item(
            {"concept_id": "topic_a", "title": "光学主题甲"},
            concepts,
            ["topic_b", "topic_c", "unrelated"],
            candidate_scores={"topic_b": 0.08, "topic_c": 0.31, "unrelated": 0.01},
        )

        self.assertEqual({"topic_b", "topic_c"}, {relation["target_concept_id"] for relation in relationships})
        self.assertTrue(all(relation["relation_type"] == "ANALOGOUS" for relation in relationships))
        self.assertTrue(all(0.5 <= relation["confidence"] < 0.78 for relation in relationships))
        self.assertTrue(all("候选类比" in relation["description"] for relation in relationships))


def graph_relation(source: str, target: str, relation_type: str, bidirectional: bool) -> dict[str, object]:
    return {
        "source_concept_id": source,
        "target_concept_id": target,
        "relation_type": relation_type,
        "weight": 1.0,
        "confidence": 0.9,
        "bidirectional": bidirectional,
        "description": "fixture relationship",
    }


if __name__ == "__main__":
    unittest.main()
