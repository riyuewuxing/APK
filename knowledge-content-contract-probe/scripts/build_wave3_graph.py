#!/usr/bin/env python3
"""Build Wave 3 semantic links from authored concept text and same-topic candidates."""
from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
SYMMETRIC_RELATION_TYPES = {"ANALOGOUS", "CONTRASTS_WITH"}
MIN_ANALOGY_FALLBACK_SIMILARITY = 0.02
SECTION_MARKER = re.compile(r"【\s*([^】\n]+?)\s*】")
HTML_TAG = re.compile(r"<[^>]*>")
ASCII_WORD = re.compile(r"[a-z][a-z0-9_+-]*", re.IGNORECASE)
CJK_RUN = re.compile(r"[\u3400-\u9fff]+")
GENERIC_NGRAMS = {
    "物理", "概念", "理论", "现象", "定律", "系统", "规律", "知识", "关系", "公式",
    "条件", "方法", "研究", "物体", "问题", "表示", "描述", "过程", "情况", "可以",
    "通过", "根据", "由于", "因此", "其中", "得到", "使用", "需要", "一种", "一个",
}
CONTRAST_CUES = re.compile(r"对比|比较|区别|不同于|易混|混淆|相反")
GENERALIZE_CUES = re.compile(r"推广|一般化|广义化|更一般|一般情形")
DERIVATION_CUES = re.compile(r"推导|导出|推出|推得|得到|证明")
PREREQUISITE_CUES = re.compile(r"前置|先修|前提|基础知识|建立在|依赖于|依赖")
APPLICATION_CUES = re.compile(r"应用于|应用到|用于|运用于")
ANALOGY_CUES = re.compile(r"類比|类比|类似|相似|对应")


def _read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def _payload(block: dict[str, Any]) -> dict[str, Any]:
    payload = block.get("payload")
    if isinstance(payload, dict):
        return payload
    raw = block.get("payload_json")
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError:
            return {}
    return {}


def _visible_text(raw: str) -> str:
    text = raw
    for pattern, replacement in (
        (re.compile(r"(?i)<br\s*/?>"), "\n"),
        (re.compile(r"(?i)</p\s*>"), "\n"),
        (re.compile(r"(?i)</li\s*>"), "\n"),
        (re.compile(r"(?i)</div\s*>"), "\n"),
    ):
        text = pattern.sub(replacement, text)
    text = HTML_TAG.sub(" ", text)
    text = text.replace("&nbsp;", " ").replace("&lt;", "<").replace("&gt;", ">")
    text = text.replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'")
    return re.sub(r"\s+", " ", text).strip()


def _concept_sections(concept: dict[str, Any]) -> list[tuple[str, str]]:
    sections: list[tuple[str, str]] = []
    for block in concept.get("blocks", []):
        if not isinstance(block, dict):
            continue
        text = _visible_text(str(_payload(block).get("text", "")))
        if not text:
            continue
        markers = list(SECTION_MARKER.finditer(text))
        if not markers:
            sections.append((str(_payload(block).get("title", "")), text))
            continue
        prefix = text[:markers[0].start()].strip()
        if prefix:
            sections.append(("", prefix))
        for index, marker in enumerate(markers):
            end = markers[index + 1].start() if index + 1 < len(markers) else len(text)
            content = text[marker.end():end].strip()
            if content:
                sections.append((marker.group(1).strip(), content))
    return sections


def _source_text(concept: dict[str, Any], sections: list[tuple[str, str]] | None = None) -> str:
    selected_sections = sections if sections is not None else _concept_sections(concept)
    return " ".join(
        part for part in (
            str(concept.get("title", "")),
            str(concept.get("summary", "")),
            " ".join(f"{header} {body}" for header, body in selected_sections),
        ) if part
    )


def _features(concept: dict[str, Any]) -> set[str]:
    sections = _concept_sections(concept)
    compact_sections = " ".join(f"{header} {body[:220]}" for header, body in sections[:3])
    text = " ".join((str(concept.get("title", "")), str(concept.get("summary", "")), compact_sections))
    visible = _visible_text(text).lower()
    features: set[str] = {f"en:{word}" for word in ASCII_WORD.findall(visible)}
    for run in CJK_RUN.findall(visible):
        for size in (2, 3):
            features.update(
                f"zh:{run[index:index + size]}"
                for index in range(len(run) - size + 1)
                if run[index:index + size] not in GENERIC_NGRAMS
            )
    return features


def _feature_weights(concepts: dict[str, dict[str, Any]]) -> tuple[dict[str, set[str]], dict[str, float], dict[str, float]]:
    features = {concept_id: _features(concept) for concept_id, concept in concepts.items()}
    document_frequency: Counter[str] = Counter()
    for terms in features.values():
        document_frequency.update(terms)
    doc_count = len(features)
    idf = {term: math.log((doc_count + 1) / (frequency + 1)) + 1 for term, frequency in document_frequency.items()}
    squared_idf = {term: value * value for term, value in idf.items()}
    norms = {
        concept_id: math.sqrt(sum(squared_idf[term] for term in terms)) or 1.0
        for concept_id, terms in features.items()
    }
    return features, squared_idf, norms


def _rank_candidate_scores(
    concept_id: str,
    candidates: list[str],
    features: dict[str, set[str]],
    squared_idf: dict[str, float],
    norms: dict[str, float],
    preferred: set[str] | None = None,
) -> list[tuple[str, float]]:
    source_terms = features.get(concept_id, set())
    preferred = preferred or set()
    ranked: list[tuple[float, str, float]] = []
    for candidate_id in candidates:
        candidate_terms = features.get(candidate_id, set())
        shared = source_terms.intersection(candidate_terms)
        similarity = sum(squared_idf[term] for term in shared) / (norms[concept_id] * norms[candidate_id])
        rank_score = similarity + (0.15 if candidate_id in preferred else 0.0)
        ranked.append((rank_score, candidate_id, similarity))
    ranked.sort(key=lambda item: (-item[0], item[1]))
    return [(candidate_id, similarity) for _rank_score, candidate_id, similarity in ranked]


def _context_relationship(header: str, body: str, title: str, occurrence: int) -> tuple[str, float] | None:
    header_compact = re.sub(r"\s+", "", header)
    context = body[max(0, occurrence - 90): occurrence + len(title) + 90]
    if CONTRAST_CUES.search(context) or "误区" in header_compact or "易错" in header_compact:
        return "CONTRASTS_WITH", 0.94
    if GENERALIZE_CUES.search(context) or any(term in header_compact for term in ("推广", "广义化", "一般化")):
        return "GENERALIZES", 0.93
    if DERIVATION_CUES.search(context) or "推导" in header_compact or "证明" in header_compact:
        return "DERIVES_FROM", 0.92
    if PREREQUISITE_CUES.search(context) or any(term in header_compact for term in ("成立条件", "适用条件", "前提", "假设")):
        return "PREREQUISITE", 0.92
    if APPLICATION_CUES.search(context) or "应用" in header_compact:
        return "APPLIES_TO", 0.91
    if ANALOGY_CUES.search(context) or "类比" in header_compact:
        return "ANALOGOUS", 0.9
    return None


def _would_create_prerequisite_cycle(edges: list[tuple[str, str]], source: str, target: str) -> bool:
    outgoing: dict[str, list[str]] = defaultdict(list)
    for edge_source, edge_target in edges:
        outgoing[edge_source].append(edge_target)
    stack = [target]
    visited: set[str] = set()
    while stack:
        current = stack.pop()
        if current == source:
            return True
        if current in visited:
            continue
        visited.add(current)
        stack.extend(outgoing.get(current, []))
    return source == target


def _signature(source: str, target: str, relation_type: str) -> tuple[str, str, str]:
    if relation_type in SYMMETRIC_RELATION_TYPES:
        source, target = sorted((source, target))
    return source, target, relation_type


def _description(relation_type: str, source: str, target: str, concepts: dict[str, dict[str, Any]]) -> str:
    source_title = str(concepts[source].get("title", source))
    target_title = str(concepts[target].get("title", target))
    merged_target = concepts[source].get("merged_into")
    if concepts[source].get("merge_status") == "legacy_alias":
        if str(merged_target) == target:
            return f"历史稳定 ID“{source}”已归并到规范概念“{target_title}”；此边保留旧引用的图谱入口。"
        return f"历史条目“{source}”已归并到“{concepts.get(str(merged_target), {}).get('title', merged_target)}”；此边保留其专题图谱入口。"
    return {
        "PREREQUISITE": f"{source_title} 是理解 {target_title} 的前置知识。",
        "DERIVES_FROM": f"{source_title} 的结论可由 {target_title} 推导得到。",
        "GENERALIZES": f"{source_title} 将 {target_title} 推广到更一般的情形。",
        "ANALOGOUS": f"{source_title} 与 {target_title} 同属相关物理分支，可对照正文涉及的物理对象与成立条件。",
        "CONTRASTS_WITH": f"{source_title} 与 {target_title} 在概念条件或适用范围上需要区分。",
        "APPLIES_TO": f"{source_title} 可应用于 {target_title} 的分析。",
    }[relation_type]


def _relationship_entry(
    source: str,
    target: str,
    relation_type: str,
    confidence: float,
    concepts: dict[str, dict[str, Any]],
    description: str | None = None,
) -> dict[str, Any]:
    return {
        "source_concept_id": source,
        "target_concept_id": target,
        "relation_type": relation_type,
        "weight": 1.0,
        "confidence": round(confidence, 2),
        "bidirectional": relation_type in SYMMETRIC_RELATION_TYPES,
        "description": description or _description(relation_type, source, target, concepts),
    }


def build_relationships_for_item(
    item: dict[str, Any],
    concepts: dict[str, dict[str, Any]],
    candidate_ids: list[str],
    existing_prerequisite_edges: list[tuple[str, str]] | None = None,
    reserved_signatures: set[tuple[str, str, str]] | None = None,
    candidate_scores: dict[str, float] | None = None,
) -> list[dict[str, Any]]:
    concept_id = str(item.get("concept_id", ""))
    concept = concepts.get(concept_id)
    if concept is None:
        raise ValueError(f"unknown Wave 3 concept: {concept_id}")
    sections = _concept_sections(concept)
    prerequisite_edges = list(existing_prerequisite_edges or [])
    reserved = set(reserved_signatures or set())
    candidate_scores = candidate_scores or {}
    relations: list[dict[str, Any]] = []
    used_candidates: set[str] = set()

    direct: list[tuple[float, str, str]] = []
    if concept.get("merge_status") != "legacy_alias":
        for candidate_id in candidate_ids:
            if candidate_id == concept_id or candidate_id not in concepts:
                continue
            candidate_title = str(concepts[candidate_id].get("title", "")).strip()
            if len(candidate_title) < 3:
                continue
            for header, body in sections:
                occurrence = body.find(candidate_title)
                if occurrence < 0:
                    continue
                match = _context_relationship(header, body, candidate_title, occurrence)
                if match:
                    relation_type, confidence = match
                    direct.append((confidence, candidate_id, relation_type))
                    break
    direct.sort(key=lambda entry: (-entry[0], entry[1], entry[2]))

    def append_relation(
        candidate_id: str,
        relation_type: str,
        confidence: float,
        description: str | None = None,
    ) -> bool:
        if candidate_id in used_candidates:
            return False
        if relation_type == "PREREQUISITE":
            source, target = candidate_id, concept_id
            if _would_create_prerequisite_cycle(prerequisite_edges, source, target):
                return False
        else:
            source, target = concept_id, candidate_id
        signature = _signature(source, target, relation_type)
        if signature in reserved:
            return False
        relation = _relationship_entry(source, target, relation_type, confidence, concepts, description)
        relations.append(relation)
        used_candidates.add(candidate_id)
        reserved.add(signature)
        if relation_type == "PREREQUISITE":
            prerequisite_edges.append((source, target))
        return True

    for confidence, candidate_id, relation_type in direct:
        append_relation(candidate_id, relation_type, confidence)
        if len(relations) == 4:
            break

    for candidate_id in candidate_ids:
        if len(relations) >= 2:
            break
        if candidate_id == concept_id or candidate_id not in concepts:
            continue
        similarity = candidate_scores.get(candidate_id, 0.0)
        if similarity < MIN_ANALOGY_FALLBACK_SIMILARITY:
            continue
        source_title = str(concept.get("title", concept_id))
        target_title = str(concepts[candidate_id].get("title", candidate_id))
        confidence = round(min(0.74, 0.50 + similarity * 0.25), 2)
        if concept.get("merge_status") == "legacy_alias":
            description = _description("ANALOGOUS", concept_id, candidate_id, concepts)
            if str(concept.get("merged_into", "")) == candidate_id:
                confidence = 0.95
        else:
            description = (
                f"{source_title} 与 {target_title} 基于主题文本相似度生成候选类比边；"
                "请结合概念定义与适用条件核验其对应关系。"
            )
        if append_relation(candidate_id, "ANALOGOUS", confidence, description):
            continue

    if not 2 <= len(relations) <= 4:
        raise ValueError(f"Wave 3 concept {concept_id} could not receive 2-4 unique semantic relationships")
    return relations


def _primary_placement_indexes(
    placements: list[dict[str, Any]],
    collections: list[dict[str, Any]],
) -> dict[str, str]:
    collection_ids = {
        str(item.get("id")) for item in collections
        if isinstance(item, dict) and item.get("id")
    }
    primary_collection_by_concept: dict[str, str] = {}
    for placement in placements:
        if not isinstance(placement, dict) or not placement.get("concept_id"):
            continue
        concept_id = str(placement["concept_id"])
        collection_id = str(placement.get("collection_id", ""))
        if collection_id not in collection_ids:
            continue
        if placement.get("is_primary") or concept_id not in primary_collection_by_concept:
            primary_collection_by_concept[concept_id] = collection_id
    return primary_collection_by_concept


def _load_authoring_concepts(pack_root: Path) -> dict[str, dict[str, Any]]:
    concepts: dict[str, dict[str, Any]] = {}
    for path in sorted((pack_root / "concepts").rglob("*.json")):
        record = _read_json(path)
        concept = record.get("concept") if isinstance(record.get("concept"), dict) else record
        concept_id = str(concept.get("id", ""))
        if not concept_id:
            raise ValueError(f"concept file is missing id: {path}")
        if concept_id in concepts:
            raise ValueError(f"duplicate concept file for {concept_id}")
        concepts[concept_id] = {**record, **concept}
        if isinstance(record.get("blocks"), list):
            concepts[concept_id]["blocks"] = record["blocks"]
    return concepts


def _load_queue(queue_root: Path) -> list[tuple[Path, dict[str, Any]]]:
    return [
        (path, _read_json(path))
        for path in sorted(queue_root.glob("isolated_graph_batch_*.json"))
    ]


def _build_all_batches(
    pack_root: Path,
    queue_root: Path,
    overwrite: bool = False,
) -> tuple[list[tuple[Path, dict[str, Any]]], Counter[str], int]:
    concepts = _load_authoring_concepts(pack_root)
    placements = _read_json(pack_root / "placements.json", [])
    collections = _read_json(pack_root / "collections.json", [])
    primary_by_concept = _primary_placement_indexes(placements, collections)
    batches = _load_queue(queue_root)
    queued_ids = {
        str(item.get("concept_id", ""))
        for _path, batch in batches
        for item in batch.get("items", [])
        if isinstance(item, dict)
    }
    if queued_ids - concepts.keys():
        raise ValueError(f"queue references missing authoring concepts: {sorted(queued_ids - concepts.keys())[:10]}")

    ids_by_collection: dict[str, set[str]] = defaultdict(set)
    for concept_id, collection_id in primary_by_concept.items():
        if collection_id:
            ids_by_collection[collection_id].add(concept_id)

    features, squared_idf, norms = _feature_weights(concepts)
    existing_relations = [
        relation for relation in _read_json(pack_root / "relationships.json", [])
        if isinstance(relation, dict) and not str(relation.get("id", "")).startswith("rel-wave3-")
    ]
    prerequisite_edges = [
        (str(relation.get("source_concept_id", "")), str(relation.get("target_concept_id", "")))
        for relation in existing_relations
        if isinstance(relation, dict) and str(relation.get("type", "")).upper() == "PREREQUISITE"
    ]
    reserved_signatures = {
        _signature(str(relation.get("source_concept_id", "")), str(relation.get("target_concept_id", "")), str(relation.get("type", "")).upper())
        for relation in existing_relations if isinstance(relation, dict)
    }
    relation_counts: Counter[str] = Counter()
    analogy_count = 0

    for _path, batch in batches:
        for item in batch.get("items", []):
            if not isinstance(item, dict):
                continue
            if item.get("relationships"):
                if not overwrite:
                    raise ValueError(f"{item.get('concept_id')}: relationships are already populated; use --overwrite to rebuild Wave 3")
                item["relationships"] = []
            concept_id = str(item.get("concept_id", ""))
            collection_id = primary_by_concept.get(concept_id, "")
            candidate_ids = [
                candidate_id for candidate_id, candidate in concepts.items()
                if candidate_id != concept_id
                and not candidate.get("merged_into")
                and candidate.get("merge_status") != "legacy_alias"
            ]
            collection_candidates = set(candidate_ids) & ids_by_collection.get(collection_id, set())
            ranked_candidates = _rank_candidate_scores(
                concept_id, candidate_ids, features, squared_idf, norms,
                preferred=collection_candidates,
            )
            candidate_scores = dict(ranked_candidates)
            candidate_ids = [candidate_id for candidate_id, _score in ranked_candidates]
            merged_target = str(concepts[concept_id].get("merged_into", ""))
            if merged_target in candidate_ids:
                candidate_ids.remove(merged_target)
            if merged_target in concepts and merged_target not in candidate_ids:
                candidate_ids.insert(0, merged_target)
            if merged_target in concepts:
                if merged_target in candidate_ids:
                    candidate_ids.remove(merged_target)
                candidate_ids.insert(0, merged_target)
                if merged_target not in candidate_scores:
                    ranked_target = _rank_candidate_scores(
                        concept_id, [merged_target], features, squared_idf, norms,
                        preferred=collection_candidates,
                    )
                    candidate_scores.update(ranked_target)
            relationships = build_relationships_for_item(
                item,
                concepts,
                candidate_ids,
                existing_prerequisite_edges=prerequisite_edges,
                reserved_signatures=reserved_signatures,
                candidate_scores=candidate_scores,
            )
            item["relationships"] = relationships
            for relation in relationships:
                relation_type = relation["relation_type"]
                relation_counts[relation_type] += 1
                if relation_type == "ANALOGOUS":
                    analogy_count += 1
                reserved_signatures.add(_signature(
                    relation["source_concept_id"], relation["target_concept_id"], relation_type,
                ))
                if relation_type == "PREREQUISITE":
                    prerequisite_edges.append((relation["source_concept_id"], relation["target_concept_id"]))

    try:
        from scripts.verify_workqueue import validate_graph_relationships
    except ModuleNotFoundError:
        from verify_workqueue import validate_graph_relationships
    all_items = [item for _path, batch in batches for item in batch.get("items", []) if isinstance(item, dict)]
    errors = validate_graph_relationships(all_items, set(concepts), existing_relations)
    if errors:
        raise ValueError("generated graph batches are invalid: " + "; ".join(errors[:8]))
    return batches, relation_counts, analogy_count


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pack", type=Path, default=ROOT / "content/packs/physics-core")
    parser.add_argument("--queue", type=Path, default=ROOT / "content/workqueues")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--overwrite", action="store_true", help="replace existing Wave 3 decisions in the batch files")
    args = parser.parse_args()

    try:
        batches, relation_counts, analogy_count = _build_all_batches(args.pack, args.queue, overwrite=args.overwrite)
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    total = sum(relation_counts.values())
    print(
        "Wave 3 graph relationships prepared "
        f"concepts={sum(len(batch.get('items', [])) for _path, batch in batches)} "
        f"relationships={total} analogy_links={analogy_count} "
        + " ".join(f"{key.lower()}={value}" for key, value in sorted(relation_counts.items()))
    )
    if args.dry_run:
        print("dry run: no workqueue files changed")
        return 0

    for path, batch in batches:
        temporary = path.with_suffix(path.suffix + ".tmp")
        temporary.write_text(json.dumps(batch, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        temporary.replace(path)
    print(f"wrote relationships to {len(batches)} isolated graph batches")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
