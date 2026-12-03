#!/usr/bin/env python3
"""Validate Wave 2 decision CSVs and the exported Wave 3 isolated-node queues."""
from __future__ import annotations

import argparse
import csv
import json
from collections import defaultdict
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
try:
    from scripts.migrate_physics_to_packs import BRANCHES, BRANCH_ALIASES
except ModuleNotFoundError:
    from migrate_physics_to_packs import BRANCHES, BRANCH_ALIASES

TIERS = {"intro", "undergraduate", "advanced", "frontier"}
CONTENT_TIERS = {"core", "extended", "frontier"}
ACTION = {"KEEP"}
WAVE3_RELATION_TYPES = {
    "PREREQUISITE", "DERIVES_FROM", "GENERALIZES", "ANALOGOUS", "CONTRASTS_WITH", "APPLIES_TO",
}
SYMMETRIC_WAVE3_RELATION_TYPES = {"ANALOGOUS", "CONTRASTS_WITH"}


def read_json(path: Path, default: Any = None) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def read_csv(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def source_ids(source_path: Path) -> set[str]:
    source = read_json(source_path, {})
    return {str(item.get("id")) for item in source.get("concepts", []) if isinstance(item, dict) and item.get("id")}


def _relationship_signature(source: str, target: str, relation_type: str) -> tuple[str, str, str]:
    if relation_type in SYMMETRIC_WAVE3_RELATION_TYPES:
        source, target = sorted((source, target))
    return source, target, relation_type


def _has_prerequisite_cycle(edges: list[tuple[str, str]]) -> bool:
    outgoing: dict[str, list[str]] = defaultdict(list)
    for source, target in edges:
        outgoing[source].append(target)
    state: dict[str, int] = {}

    def visit(concept_id: str) -> bool:
        state[concept_id] = 1
        for target in outgoing.get(concept_id, []):
            if state.get(target) == 1:
                return True
            if state.get(target, 0) == 0 and visit(target):
                return True
        state[concept_id] = 2
        return False

    return any(state.get(concept_id, 0) == 0 and visit(concept_id) for concept_id in outgoing)


def validate_graph_relationships(
    items: list[dict[str, Any]],
    known_ids: set[str],
    existing_relationships: list[dict[str, Any]] | None = None,
) -> list[str]:
    """Validate Wave 3 relationship entries and their combined prerequisite topology."""
    errors: list[str] = []
    seen: set[tuple[str, str, str]] = set()
    prerequisite_edges: list[tuple[str, str]] = []

    for relation in existing_relationships or []:
        if not isinstance(relation, dict):
            continue
        relation_type = str(relation.get("type", relation.get("relation_type", ""))).upper()
        if relation_type == "PREREQUISITE":
            source = str(relation.get("source_concept_id", ""))
            target = str(relation.get("target_concept_id", ""))
            if source and target:
                prerequisite_edges.append((source, target))

    for item in items:
        if not isinstance(item, dict):
            errors.append("Wave 3 item must be an object")
            continue
        concept_id = str(item.get("concept_id", ""))
        relations = item.get("relationships")
        label = f"Wave 3 concept {concept_id or '<blank>'}"
        if not isinstance(relations, list):
            errors.append(f"{label}: expected 2–4 relationships")
            continue
        if not 2 <= len(relations) <= 4:
            errors.append(f"{label}: expected 2–4 relationships")

        local_signatures: set[tuple[str, str, str]] = set()
        for index, relation in enumerate(relations, start=1):
            prefix = f"{label} relationship {index}"
            if not isinstance(relation, dict):
                errors.append(f"{prefix}: relationship must be an object")
                continue
            source = str(relation.get("source_concept_id", "")).strip()
            target = str(relation.get("target_concept_id", "")).strip()
            relation_type = str(relation.get("relation_type", "")).upper()
            if not source or not target:
                errors.append(f"{prefix}: source_concept_id and target_concept_id are required")
            elif source == target:
                errors.append(f"{prefix}: relationship cannot be a self-loop")
            elif concept_id not in (source, target):
                errors.append(f"{prefix}: relationship must be incident to {concept_id}")
            for endpoint in (source, target):
                if endpoint and endpoint not in known_ids:
                    errors.append(f"{prefix}: unknown concept {endpoint}")
            if relation_type not in WAVE3_RELATION_TYPES:
                errors.append(f"{prefix}: unknown type {relation_type or '<blank>'}")

            bidirectional = relation.get("bidirectional")
            expected_bidirectional = relation_type in SYMMETRIC_WAVE3_RELATION_TYPES
            if not isinstance(bidirectional, bool) or bidirectional != expected_bidirectional:
                errors.append(f"{prefix}: bidirectional must be {str(expected_bidirectional).lower()} for {relation_type}")
            weight = relation.get("weight")
            if not isinstance(weight, (int, float)) or isinstance(weight, bool) or weight < 0:
                errors.append(f"{prefix}: weight must be a number >= 0")
            confidence = relation.get("confidence")
            if not isinstance(confidence, (int, float)) or isinstance(confidence, bool) or not 0 <= confidence <= 1:
                errors.append(f"{prefix}: confidence must be a number in 0..1")
            if not isinstance(relation.get("description"), str) or not relation["description"].strip():
                errors.append(f"{prefix}: description must be non-blank")

            if source and target and relation_type in WAVE3_RELATION_TYPES and source != target:
                signature = _relationship_signature(source, target, relation_type)
                if signature in local_signatures or signature in seen:
                    errors.append(f"{prefix}: duplicate relationship {source} -> {target} ({relation_type})")
                local_signatures.add(signature)
                seen.add(signature)
                if relation_type == "PREREQUISITE":
                    prerequisite_edges.append((source, target))

    if _has_prerequisite_cycle(prerequisite_edges):
        errors.append("Wave 3 relationships contain a prerequisite cycle")
    return errors


def validate_csv(path: Path, legal_collections: set[str], known_ids: set[str]) -> list[str]:
    errors: list[str] = []
    try:
        rows = read_csv(path)
    except (OSError, csv.Error) as exc:
        return [f"{path}: cannot read CSV: {exc}"]
    if not rows:
        return [f"{path}: CSV contains no data rows"]
    seen: set[str] = set()
    is_dedup = path.name == "dedup_candidates.csv"
    for line, row in enumerate(rows, start=2):
        prefix = f"{path}:{line}"
        concept_id = row.get("concept_id", "").strip()
        if not concept_id:
            errors.append(f"{prefix}: concept_id is blank")
        elif concept_id in seen:
            errors.append(f"{prefix}: duplicate concept_id {concept_id}")
        seen.add(concept_id)
        if concept_id and concept_id not in known_ids:
            errors.append(f"{prefix}: unknown concept_id {concept_id}")
        action = row.get("action", "").strip()
        if action not in ACTION and not action.startswith("MERGE_INTO:"):
            errors.append(f"{prefix}: action must be KEEP or MERGE_INTO:<concept_id>")
        elif action.startswith("MERGE_INTO:"):
            target = action.partition(":")[2].strip()
            if not target or target == concept_id or target not in known_ids:
                errors.append(f"{prefix}: invalid merge target {target!r}")
            if row.get("merge_into", "").strip() not in ("", target):
                errors.append(f"{prefix}: merge_into conflicts with action")
        if is_dedup:
            if not row.get("group_id", "").strip(): errors.append(f"{prefix}: group_id is blank")
            if not row.get("normalized_title", "").strip(): errors.append(f"{prefix}: normalized_title is blank")
            continue
        collection_id = row.get("collection_id", "").strip()
        if collection_id not in legal_collections:
            errors.append(f"{prefix}: illegal collection_id {collection_id!r}")
        branch_id = collection_id.removeprefix("physics/branch/") if collection_id.startswith("physics/branch/") else ""
        branch_id = BRANCH_ALIASES.get(branch_id, branch_id)
        if branch_id not in BRANCHES:
            errors.append(f"{prefix}: collection_id must select one of the 16 Physics branch roots")
        if row.get("difficulty_tier", "") not in TIERS:
            errors.append(f"{prefix}: invalid difficulty_tier {row.get('difficulty_tier')!r}")
        if row.get("content_tier", "") not in CONTENT_TIERS:
            errors.append(f"{prefix}: invalid content_tier {row.get('content_tier')!r}")
        elif branch_id in BRANCHES:
            expected_difficulty = BRANCHES[branch_id][1]
            expected_content = BRANCHES[branch_id][2]
            if row.get("difficulty_tier") != expected_difficulty:
                errors.append(f"{prefix}: difficulty_tier for {branch_id} must be {expected_difficulty}")
            if row.get("content_tier") != expected_content:
                errors.append(f"{prefix}: content_tier for {branch_id} must be {expected_content}")
        if not row.get("classification_reason", "").strip():
            errors.append(f"{prefix}: classification_reason is blank")
        if not row.get("decision_reason", "").strip():
            errors.append(f"{prefix}: decision_reason is blank")
    return errors


def validate_directory(queue_root: Path, source_path: Path = ROOT / "app/src/main/assets/physics_concepts.json", pack_root: Path = ROOT / "content/packs/physics-core") -> tuple[list[str], dict[str, int | float]]:
    errors: list[str] = []
    known_ids = source_ids(source_path)
    enum_path = queue_root / "collections_enum.txt"
    try:
        legal_collections = {line.split("\t", 1)[0] for line in enum_path.read_text(encoding="utf-8").splitlines() if line.strip()}
    except OSError as exc:
        return [f"{enum_path}: cannot read collection enum: {exc}"], {}

    unassigned_files = sorted(queue_root.glob("unassigned_queue_batch_*.csv"))
    dedup_file = queue_root / "dedup_candidates.csv"
    if len(unassigned_files) != 30:
        errors.append(f"expected 30 unassigned batches, found {len(unassigned_files)}")
    unassigned_rows: list[dict[str, str]] = []
    for path in unassigned_files:
        errors.extend(validate_csv(path, legal_collections, known_ids))
        try: unassigned_rows.extend(read_csv(path))
        except OSError: pass
    if len(unassigned_rows) != 1480:
        errors.append(f"expected 1,480 unassigned decisions, found {len(unassigned_rows)}")
    all_unassigned_ids = [row.get("concept_id", "") for row in unassigned_rows]
    if len(set(all_unassigned_ids)) != len(all_unassigned_ids):
        errors.append("unassigned queue contains duplicate concept IDs across batches")

    if not dedup_file.exists():
        errors.append(f"missing {dedup_file}")
        dedup_rows = []
    else:
        errors.extend(validate_csv(dedup_file, legal_collections, known_ids))
        dedup_rows = read_csv(dedup_file)
    dedup_groups = {row.get("group_id", "") for row in dedup_rows}
    if len(dedup_groups) != 74:
        errors.append(f"expected 74 duplicate-title groups, found {len(dedup_groups)}")
    if len(dedup_rows) != 160:
        errors.append(f"expected 160 duplicate-title decisions, found {len(dedup_rows)}")
    rows_by_group: dict[str, list[dict[str, str]]] = {}
    for row in dedup_rows:
        rows_by_group.setdefault(row.get("group_id", ""), []).append(row)
    for group_id, group_rows in sorted(rows_by_group.items()):
        if len(group_rows) < 2:
            errors.append(f"duplicate group {group_id}: expected at least two candidate rows")
        keep_rows = [row for row in group_rows if row.get("action") == "KEEP"]
        if len(keep_rows) != 1:
            errors.append(f"duplicate group {group_id}: expected exactly one KEEP canonical row, found {len(keep_rows)}")
            continue
        primary_id = keep_rows[0].get("concept_id")
        normalized_titles = {row.get("normalized_title") for row in group_rows}
        if len(normalized_titles) != 1:
            errors.append(f"duplicate group {group_id}: normalized titles differ")
        for row in group_rows:
            if row is keep_rows[0]:
                continue
            expected_action = f"MERGE_INTO:{primary_id}"
            if row.get("action") != expected_action or row.get("merge_into") != primary_id:
                errors.append(f"duplicate group {group_id}: {row.get('concept_id')} must map to {primary_id}")

    graph_files = sorted(queue_root.glob("isolated_graph_batch_*.json"))
    if len(graph_files) != 65:
        errors.append(f"expected 65 isolated graph batches, found {len(graph_files)}")
    graph_ids: list[str] = []
    graph_items: list[dict[str, Any]] = []
    for path in graph_files:
        try:
            batch = read_json(path, {})
        except (OSError, json.JSONDecodeError) as exc:
            errors.append(f"{path}: invalid JSON: {exc}")
            continue
        items = batch.get("items", []) if isinstance(batch, dict) else []
        if not isinstance(items, list) or not items:
            errors.append(f"{path}: items must be a non-empty list")
            continue
        if len(items) > 30:
            errors.append(f"{path}: batch contains more than 30 isolated nodes")
        for item in items:
            if not isinstance(item, dict):
                errors.append(f"{path}: item must be an object"); continue
            graph_items.append(item)
            concept_id = str(item.get("concept_id", ""))
            graph_ids.append(concept_id)
            if concept_id not in known_ids: errors.append(f"{path}: unknown isolated concept {concept_id!r}")
            refs = item.get("same_branch_reference_ids", [])
            if not isinstance(refs, list) or any(ref not in known_ids or ref == concept_id for ref in refs):
                errors.append(f"{path}: invalid same_branch_reference_ids for {concept_id}")
    if len(graph_ids) != 1950:
        errors.append(f"expected 1,950 isolated nodes, found {len(graph_ids)}")
    if len(set(graph_ids)) != len(graph_ids):
        errors.append("isolated graph queues contain duplicate concept IDs")

    existing_relationships = read_json(pack_root / "relationships.json", [])
    if not isinstance(existing_relationships, list):
        errors.append(f"{pack_root / 'relationships.json'} must contain a relationship list")
        existing_relationships = []
    invalid_existing = sum(not isinstance(item, dict) for item in existing_relationships)
    if invalid_existing:
        errors.append(f"{pack_root / 'relationships.json'} contains {invalid_existing} non-object relationship entries")
    # The queue is the authoritative Wave 3 source. Ignore a previously applied generated copy so
    # rebuilding batches is idempotent and metrics always describe the edges that will be merged.
    existing_relationships = [
        item for item in existing_relationships
        if isinstance(item, dict) and not str(item.get("id", "")).startswith("rel-wave3-")
    ]
    errors.extend(validate_graph_relationships(graph_items, known_ids, existing_relationships))

    queue_relationships = [
        relation
        for item in graph_items
        for relation in item.get("relationships", [])
        if isinstance(relation, dict)
    ]
    unique_relationships: set[tuple[str, str, str]] = set()
    incident_concepts: set[str] = set()
    for relation in [*existing_relationships, *queue_relationships]:
        source = str(relation.get("source_concept_id", ""))
        target = str(relation.get("target_concept_id", ""))
        relation_type = str(relation.get("type", relation.get("relation_type", ""))).upper()
        if source and target and relation_type:
            unique_relationships.add(_relationship_signature(source, target, relation_type))
            if source in known_ids: incident_concepts.add(source)
            if target in known_ids: incident_concepts.add(target)
    if len(unique_relationships) < 2500:
        errors.append(f"Wave 3 graph must contain at least 2,500 unique relationships, found {len(unique_relationships)}")
    connectivity_rate = len(incident_concepts) / len(known_ids) if known_ids else 0.0
    if connectivity_rate < 0.85:
        errors.append(f"Wave 3 graph connected-concept rate must be >= 85%, found {connectivity_rate:.1%}")

    counts: dict[str, int | float] = {}
    for row in unassigned_rows:
        branch = row.get("collection_id", "").removeprefix("physics/branch/")
        counts[branch] = counts.get(branch, 0) + 1
    return errors, {
        "unassigned_queue_rows": len(unassigned_rows), "dedup_groups": len(dedup_groups),
        "dedup_rows": len(dedup_rows), "isolated": len(graph_ids), "batches": len(unassigned_files),
        "wave3_relationships": len(queue_relationships),
        "relationships_total": len(unique_relationships),
        "connected_concepts": len(incident_concepts),
        "connected_rate": round(connectivity_rate, 4),
        **{f"assigned_{key}": value for key, value in counts.items()},
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", nargs="?", type=Path, default=ROOT / "content/workqueues")
    parser.add_argument("--physics-source", type=Path, default=ROOT / "app/src/main/assets/physics_concepts.json")
    parser.add_argument("--pack", type=Path, default=ROOT / "content/packs/physics-core")
    args = parser.parse_args()
    if args.source.is_dir():
        errors, counts = validate_directory(args.source, args.physics_source, args.pack)
    else:
        enum_path = args.source.parent / "collections_enum.txt"
        legal = {line.split("\t", 1)[0] for line in enum_path.read_text(encoding="utf-8").splitlines() if line.strip()}
        errors = validate_csv(args.source, legal, source_ids(args.physics_source))
        counts = {"rows": sum(1 for _ in read_csv(args.source))}
    for error in errors: print(f"ERROR: {error}")
    if not errors:
        print("workqueue verification PASS " + " ".join(f"{key}={value}" for key, value in sorted(counts.items())))
    else:
        print(f"workqueue verification FAILED errors={len(errors)}")
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
