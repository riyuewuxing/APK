#!/usr/bin/env python3
"""Split the canonical Physics corpus and curated Gold records into per-concept authoring files."""
from __future__ import annotations

import argparse
import html
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

try:
    from scripts.export_legacy_physics_authoring import bare_formula, map_relation_type, plain_display_text
except ModuleNotFoundError:
    from export_legacy_physics_authoring import bare_formula, map_relation_type, plain_display_text

ROOT = Path(__file__).resolve().parents[1]
TAXONOMY = ROOT / "app/src/main/java/com/physicsmap/app/domain/model/Taxonomy.kt"
BRANCHES = {
    "mechanics": ("力学", "undergraduate", "core"),
    "thermodynamics": ("热学", "undergraduate", "core"),
    "electromagnetism": ("电磁学", "undergraduate", "core"),
    "optics": ("光学", "undergraduate", "core"),
    "atomic_physics": ("原子物理学", "undergraduate", "core"),
    "theoretical_mechanics": ("理论力学 / 分析力学", "advanced", "extended"),
    "electrodynamics": ("电动力学", "advanced", "extended"),
    "statistical_physics": ("热力学与统计物理", "advanced", "extended"),
    "quantum_mechanics": ("量子力学", "advanced", "extended"),
    "solid_state": ("固体物理学", "advanced", "extended"),
    "advanced_quantum": ("高等量子力学", "frontier", "frontier"),
    "group_theory": ("物理学中的群论", "frontier", "frontier"),
    "quantum_field_theory": ("量子场论", "frontier", "frontier"),
    "gauge_field_theory": ("规范场论", "frontier", "frontier"),
    "relativity_cosmology": ("广义相对论与宇宙学", "frontier", "frontier"),
    "particle_physics": ("粒子物理学", "frontier", "frontier"),
}
BRANCH_ALIASES = {"cosmology": "relativity_cosmology"}
DIFFICULTY_VALUE = {"intro": 2, "undergraduate": 5, "advanced": 7, "frontier": 9}
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\t]")
HTML_TAG = re.compile(r"<[^>]*>")
WHITESPACE = re.compile(r"\s+")


def read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def dump(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def balanced_end(source: str, opening: int) -> int:
    depth = 0
    quoted = False
    escaped = False
    for index in range(opening, len(source)):
        char = source[index]
        if quoted:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                quoted = False
            continue
        if char == '"':
            quoted = True
        elif char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
            if depth == 0:
                return index + 1
    raise ValueError("unbalanced Kotlin call while reading PhysicsTaxonomy")


def calls(source: str, name: str) -> list[str]:
    result = []
    for match in re.finditer(rf"\b{re.escape(name)}\s*\(", source):
        opening = source.find("(", match.start())
        result.append(source[match.start():balanced_end(source, opening)])
    return result


def string_field(source: str, name: str) -> str:
    match = re.search(rf"\b{re.escape(name)}\s*=\s*\"([^\"]*)\"", source)
    return match.group(1) if match else ""


def concept_ids(source: str) -> list[str]:
    result: list[str] = []
    for match in re.finditer(r"\bconceptIds\s*=\s*listOf\s*\(", source):
        opening = source.find("(", match.start())
        body = source[opening + 1:balanced_end(source, opening) - 1]
        result.extend(re.findall(r'"([A-Za-z0-9_./:-]+)"', body))
    return result


def parse_taxonomy(path: Path) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    source = path.read_text(encoding="utf-8")
    collections: list[dict[str, Any]] = []
    placements: list[dict[str, Any]] = []
    branch_by_concept: dict[str, str] = {}
    primary_assigned: set[str] = set()
    branch_calls = [item for item in calls(source, "Branch") if string_field(item, "id")]
    if len(branch_calls) != len(BRANCHES):
        raise ValueError(f"expected {len(BRANCHES)} taxonomy branches, found {len(branch_calls)}")
    placement_order = 0
    for branch_index, branch_call in enumerate(branch_calls):
        original_id = string_field(branch_call, "id")
        branch_id = BRANCH_ALIASES.get(original_id, original_id)
        if branch_id not in BRANCHES:
            raise ValueError(f"unrecognized taxonomy branch id: {original_id}")
        branch_name = string_field(branch_call, "name") or BRANCHES[branch_id][0]
        branch_name = plain_display_text(branch_name)
        branch_collection = f"physics/branch/{branch_id}"
        collections.append({
            "id": branch_collection, "discipline_id": "physics", "parent_id": None,
            "type": "branch", "title": branch_name,
            "description": clean_plain(string_field(branch_call, "description")),
            "sequence_order": branch_index, "accent_key": "physics",
        })
        topics_match = re.search(r"\btopics\s*=\s*listOf\s*\(", branch_call)
        if not topics_match:
            raise ValueError(f"branch has no topics list: {branch_id}")
        topics_opening = branch_call.find("(", topics_match.start())
        topics_body = branch_call[topics_opening + 1:balanced_end(branch_call, topics_opening) - 1]
        for topic_index, topic_call in enumerate(calls(topics_body, "Topic")):
            topic_id = string_field(topic_call, "id")
            topic_name = plain_display_text(string_field(topic_call, "name"))
            if not topic_id or not topic_name:
                continue
            topic_collection = f"physics/topic/{branch_id}/{topic_id}"
            topic_subchapter_match = re.search(r"\bsubChapters\s*=\s*listOf\s*\(", topic_call)
            subchapters = []
            if topic_subchapter_match:
                opening = topic_call.find("(", topic_subchapter_match.start())
                sub_body = topic_call[opening + 1:balanced_end(topic_call, opening) - 1]
                subchapters = calls(sub_body, "SubChapter")
            if subchapters:
                collections.append({
                    "id": topic_collection, "discipline_id": "physics", "parent_id": branch_collection,
                    "type": "topic", "title": topic_name, "sequence_order": topic_index, "accent_key": "physics",
                })
                for sub_index, sub_call in enumerate(subchapters):
                    title = plain_display_text(string_field(sub_call, "name"))
                    collection_id = f"physics/subchapter/{branch_id}/{topic_id}/{sub_index}"
                    collections.append({
                        "id": collection_id, "discipline_id": "physics", "parent_id": topic_collection,
                        "type": "subchapter", "title": title, "sequence_order": sub_index, "accent_key": "physics",
                    })
                    for concept_index, concept_id in enumerate(concept_ids(sub_call)):
                        if concept_id not in branch_by_concept:
                            branch_by_concept[concept_id] = branch_id
                        placements.append({
                            "id": f"placement-taxonomy-{placement_order}-{concept_id}",
                            "concept_id": concept_id, "collection_id": collection_id,
                            "sequence_order": concept_index, "is_primary": concept_id not in primary_assigned,
                        })
                        primary_assigned.add(concept_id)
                        placement_order += 1
            else:
                collections.append({
                    "id": topic_collection, "discipline_id": "physics", "parent_id": branch_collection,
                    "type": "topic", "title": topic_name, "sequence_order": topic_index, "accent_key": "physics",
                })
                for concept_index, concept_id in enumerate(concept_ids(topic_call)):
                    if concept_id not in branch_by_concept:
                        branch_by_concept[concept_id] = branch_id
                    placements.append({
                        "id": f"placement-taxonomy-{placement_order}-{concept_id}",
                        "concept_id": concept_id, "collection_id": topic_collection,
                        "sequence_order": concept_index, "is_primary": concept_id not in primary_assigned,
                    })
                    primary_assigned.add(concept_id)
                    placement_order += 1
    return collections, placements, branch_by_concept


def clean_plain(value: str) -> str:
    text = html.unescape(value or "")
    text = HTML_TAG.sub(" ", text)
    text = CONTROL.sub(" ", text)
    return WHITESPACE.sub(" ", text).strip()


def block(block_id: str, block_type: str, order: int, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": block_id, "type": block_type, "sequence_order": order, "schema_version": 1,
        "payload": payload,
    }


def source_citation(concept_id: str) -> dict[str, str]:
    return {
        "title": "Legacy physics authoring source",
        "source": "app/src/main/assets/physics_concepts.json",
        "note": f"Migration provenance for {concept_id}; external reference review remains open.",
    }


def build_concept_record(source: dict[str, Any], gold: dict[str, Any], branch_id: str, order: int) -> dict[str, Any]:
    concept_id = str(source["id"])
    difficulty_tier = BRANCHES[branch_id][1]
    content_tier = BRANCHES[branch_id][2]
    title = clean_plain(plain_display_text(str(source.get("title") or concept_id))) or concept_id
    formula = bare_formula(source.get("formula_latex"))
    curated = gold.get("curated", {}).get(concept_id, {})
    if curated:
        title = title
    record: dict[str, Any] = {
        "id": concept_id,
        "discipline_id": "physics",
        "title": title,
        "summary": str(curated.get("summary") or title),
        "difficulty": DIFFICULTY_VALUE[difficulty_tier],
        "difficulty_tier": difficulty_tier,
        "content_tier": content_tier,
        "progression_level": str(source.get("progression_level") or difficulty_tier),
        "sequence_order": int(source.get("sequence_order", order)),
        "primary_formula": curated.get("primary_formula", formula),
        "formulas": [],
        "blocks": [],
        "aliases": [],
        "citations": [],
    }
    primary = record["primary_formula"]
    if isinstance(primary, str) and primary.strip():
        record["formulas"] = [{"latex": primary, "title": "核心公式"}]

    if curated:
        record["aliases"] = list(curated.get("aliases", []))
        citation = gold.get("citation", {})
        record["citations"] = [{
            "title": citation.get("title", "Curated Gold source"),
            "source": citation.get("source", ""),
            "url": citation.get("url"),
            "note": "Curated Gold content source.",
        }]
        order_in_concept = 0
        for entry in curated.get("text_blocks", []):
            if not isinstance(entry, dict):
                continue
            text = clean_plain(str(entry.get("text", "")))
            if not text:
                continue
            record["blocks"].append(block(
                f"{concept_id}/{str(entry.get('type', 'text')).lower()}-{order_in_concept}",
                str(entry.get("type", "INTUITION")).upper(), order_in_concept,
                {"text": text, "format": "plain", "title": clean_plain(str(entry.get("title", "")))},
            ))
            order_in_concept += 1
        if record["formulas"]:
            record["blocks"].append(block(
                f"{concept_id}/formula", "FORMULA", order_in_concept,
                {"latex": primary, "title": "核心公式"},
            ))
            order_in_concept += 1
        if curated.get("symbols"):
            record["symbols"] = curated["symbols"]
        if curated.get("units"):
            record["units"] = curated["units"]
        if isinstance(curated.get("review_prompt"), dict):
            record["review_prompt"] = curated["review_prompt"]
    else:
        record["citations"] = [source_citation(concept_id)]
        raw_body = str(source.get("description_html") or source.get("intuitive_explanation") or "").strip()
        if raw_body:
            raw_body = CONTROL.sub(" ", raw_body)
            record["blocks"].append(block(
                f"{concept_id}/legacy-source", "INTUITION", 0,
                {"text": raw_body, "format": "legacy_rich", "title": "Legacy source text"},
            ))
        if record["formulas"]:
            record["blocks"].append(block(
                f"{concept_id}/formula", "FORMULA", len(record["blocks"]),
                {"latex": primary, "title": "核心公式"},
            ))
    return record


def map_relation(relation: dict[str, Any], index: int, owned_ids: set[str]) -> dict[str, Any] | None:
    source = str(relation.get("source_concept_id") or "")
    target = str(relation.get("target_concept_id") or "")
    if source not in owned_ids or target not in owned_ids or source == target:
        return None
    relation_type, _ = map_relation_type(str(relation.get("relation_type", "RELATED")))
    return {
        "id": str(relation.get("id") or f"legacy-rel-{index}"),
        "source_concept_id": source, "target_concept_id": target, "type": relation_type,
        "weight": 1.0, "bidirectional": False,
        "description": clean_plain(str(relation.get("description", ""))), "confidence": 1.0,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=ROOT / "app/src/main/assets/physics_concepts.json")
    parser.add_argument("--gold", type=Path, default=ROOT / "content/physics-core/gold_set.json")
    parser.add_argument("--taxonomy", type=Path, default=TAXONOMY)
    parser.add_argument("--out", type=Path, default=ROOT / "content/packs/physics-core")
    args = parser.parse_args()

    existing_concepts = list((args.out / "concepts").rglob("*.json")) if (args.out / "concepts").is_dir() else []
    if existing_concepts:
        raise SystemExit(f"refusing to overwrite existing per-concept authoring files under {args.out / 'concepts'}")

    source = read_json(args.source, {})
    gold = read_json(args.gold, {})
    concepts = [item for item in source.get("concepts", []) if isinstance(item, dict) and item.get("id")]
    by_id = {str(item["id"]): item for item in concepts}
    if len(by_id) != len(concepts):
        raise SystemExit("source concept IDs are not unique")
    collections, placements, taxonomy_branch = parse_taxonomy(args.taxonomy)
    missing_taxonomy_ids = sorted(set(taxonomy_branch) - by_id.keys())
    if missing_taxonomy_ids:
        raise SystemExit(f"taxonomy references missing concepts: {missing_taxonomy_ids[:12]}")
    unknown_gold_ids = sorted(set(gold.get("curated", {})) - by_id.keys())
    if unknown_gold_ids:
        raise SystemExit(f"Gold references missing concepts: {unknown_gold_ids[:12]}")

    root_unassigned = "physics/collection/unassigned"
    assigned = {item["concept_id"] for item in placements}
    unassigned = [concept_id for concept_id in by_id if concept_id not in assigned]
    if unassigned:
        collections.append({
            "id": root_unassigned, "discipline_id": "physics", "parent_id": None,
            "type": "unassigned", "title": "待归类知识", "description": "Wave 2 待归类迁移队列。",
            "sequence_order": 100000, "accent_key": "physics",
        })
        for index, concept_id in enumerate(unassigned):
            placements.append({
                "id": f"placement-unassigned-{index}-{concept_id}", "concept_id": concept_id,
                "collection_id": root_unassigned, "sequence_order": index, "is_primary": True,
            })

    dump(args.out / "manifest.json", {
        "schema_version": 1, "pack_id": "physics-core", "discipline_id": "physics",
        "version": "0.1.0-migrated", "title": "物理知识库", "locale": "zh-CN",
        "minimum_app_schema_version": 1, "import_mode": "replace",
    })
    dump(args.out / "disciplines.json", [{
        "id": "physics", "name": "物理学", "description": "物理学全分支概念目录。",
        "difficulty_level": 5, "accent_key": "physics", "sequence_order": 0,
    }])
    dump(args.out / "collections.json", collections)
    dump(args.out / "placements.json", placements)
    owned_ids = set(by_id)
    relations = [mapped for index, relation in enumerate(source.get("relationships", [])) if isinstance(relation, dict) and (mapped := map_relation(relation, index, owned_ids))]
    dump(args.out / "relationships.json", relations)
    branch_by_concept = dict(taxonomy_branch)
    for concept_id in unassigned:
        branch_by_concept[concept_id] = "unassigned"
    counters: Counter[str] = Counter()
    for index, concept in enumerate(concepts):
        concept_id = str(concept["id"])
        branch_id = branch_by_concept[concept_id]
        record = build_concept_record(concept, gold, branch_id if branch_id != "unassigned" else "mechanics", index)
        if branch_id == "unassigned":
            # Preserve the initial unresolved state until Wave 2 decisions are applied.
            record["difficulty_tier"] = "undergraduate"
            record["content_tier"] = "core"
            record["difficulty"] = DIFFICULTY_VALUE["undergraduate"]
        dump(args.out / "concepts" / branch_id / f"{concept_id}.json", record)
        counters[branch_id] += 1
    print(f"physics-pack-migration concepts={len(concepts)} taxonomy_assigned={len(assigned)} unassigned={len(unassigned)} relationships={len(relations)} collections={len(collections)}")
    for branch_id, count in sorted(counters.items()):
        print(f"{branch_id}={count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
