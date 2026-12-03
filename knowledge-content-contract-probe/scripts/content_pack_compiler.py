#!/usr/bin/env python3
"""Compile and validate a Knowledge ContentPack authoring directory."""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any, Iterable

try:
    from scripts.content_contract import canonical_type_set, validate_payload
except ModuleNotFoundError:  # direct script execution: sys.path starts at scripts/
    from content_contract import canonical_type_set, validate_payload

LIST_FILES = {
    "disciplines": "disciplines.json",
    "collections": "collections.json",
    "concepts": "concepts.json",
    "placements": "placements.json",
    "relationships": "relationships.json",
    "blocks": "blocks.json",
    "aliases": "aliases.json",
    "citations": "citations.json",
    "external_concept_ids": "external_concept_ids.json",
    "identity_redirects": "identity_redirects.json",
}
RELATION_TYPES = {
    "BROADER", "NARROWER", "PREREQUISITE", "DERIVES_FROM", "GENERALIZES",
    "EQUIVALENT", "ANALOGOUS", "CONTRASTS_WITH", "APPLIES_TO", "PART_OF", "RELATED",
}
IMPORT_MODES = {"replace", "overlay"}

LEGACY_SECTION_MARKER = re.compile(r"【\s*([^】\n]+?)\s*】")
LEGACY_ALLOWED_HTML_TAG = re.compile(
    r"</?(?:p|div|br|b|strong|i|em|u|span|ul|ol|li|h[1-6]|sub|sup|code|pre|blockquote|hr|table|thead|tbody|tr|th|td|a)(?:\s[^>]*)?>",
    re.IGNORECASE,
)
HTML_BREAK_TAGS = (
    (re.compile(r"(?i)<br\s*/?>"), "\n"),
    (re.compile(r"(?i)</p\s*>"), "\n"),
    (re.compile(r"(?i)</li\s*>"), "\n"),
    (re.compile(r"(?i)</h[1-6]\s*>"), "\n"),
)
INLINE_DOLLAR_MATH = re.compile(r"(?s)(?<!\$)\$(?!\$).+?(?<!\$)\$(?!\$)")
DISPLAY_DOLLAR_MATH = re.compile(r"(?s)\$\$.+?\$\$")
SLASH_DELIMITED_MATH = re.compile(r"(?s)\\[\[(].+?\\[\])]")
LATEX_COMMAND = re.compile(
    r"\\(?:frac|dfrac|tfrac|sqrt|vec|mathbf|mathrm|mathcal|boldsymbol|mathsf|mathfrak|text|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|hbar|ell|sum|int|iint|iiint|oint|prod|partial|nabla|cdot|times|div|pm|mp|approx|propto|leq?|geq?|neq|equiv|sim|simeq|perp|parallel|langle|rangle|to|rightarrow|leftarrow|leftrightarrow|Rightarrow|Leftrightarrow|infty|binom|left|right|begin|end|hat|bar|tilde|dot|ddot)\b"
)
COMPILED_LEGACY_MARKER = re.compile(r"legacy_rich", re.IGNORECASE)
COMPILED_DIV_TAG = re.compile(r"<\s*div\b", re.IGNORECASE)


def load_json(path: Path, default: Any = None) -> Any:
    if not path.exists():
        return copy.deepcopy(default)
    return json.loads(path.read_text(encoding="utf-8"))


def duplicate_values(values: Iterable[Any]) -> list[Any]:
    counts = Counter(values)
    return sorted(value for value, count in counts.items() if count > 1)


def require_nonblank(value: Any, label: str, errors: list[str]) -> None:
    if not isinstance(value, str) or not value.strip():
        errors.append(f"{label} must be a non-blank string")


def load_authoring_directory(source: Path) -> dict[str, Any]:
    manifest_path = source / "manifest.json"
    if not manifest_path.exists():
        raise FileNotFoundError(f"missing required file: {manifest_path}")
    pack: dict[str, Any] = {"manifest": load_json(manifest_path)}
    for field, filename in LIST_FILES.items():
        pack[field] = load_json(source / filename, [])
    concept_root = source / "concepts"
    if concept_root.is_dir():
        for path in sorted(concept_root.rglob("*.json")):
            record = load_json(path)
            if not isinstance(record, dict):
                raise ValueError(f"concept file must contain a JSON object: {path}")
            concept = record.get("concept") if isinstance(record.get("concept"), dict) else record
            if not concept.get("id"):
                raise ValueError(f"concept file is missing concept.id: {path}")
            concept_id = str(concept["id"])
            concept_fields = {
                "blocks", "aliases", "citations", "formulas", "review_prompt", "text_blocks",
                "symbols", "units", "concept",
            }
            compiled_concept = {key: value for key, value in concept.items() if key not in concept_fields}
            formulas = record.get("formulas", [])
            if not compiled_concept.get("primary_formula") and isinstance(formulas, list) and formulas:
                first_formula = formulas[0]
                if isinstance(first_formula, dict):
                    compiled_concept["primary_formula"] = first_formula.get("latex")
            pack["concepts"].append(compiled_concept)

            for block_index, item in enumerate(record.get("blocks", [])):
                if isinstance(item, dict):
                    pack["blocks"].append(_concept_block(item, concept_id, block_index))
            for block_index, item in enumerate(record.get("text_blocks", []), start=len(record.get("blocks", []))):
                if isinstance(item, dict):
                    pack["blocks"].append(_concept_block(item, concept_id, block_index))
            formula_items = formulas
            existing_latex: set[str] = set()
            for item in record.get("blocks", []):
                if not isinstance(item, dict) or str(item.get("type", "")).upper() != "FORMULA":
                    continue
                payload = item.get("payload")
                if isinstance(payload, dict) and isinstance(payload.get("latex"), str):
                    existing_latex.add(payload["latex"].strip())
                elif isinstance(item.get("payload_json"), str):
                    try:
                        raw_payload = json.loads(item["payload_json"])
                    except json.JSONDecodeError:
                        continue
                    if isinstance(raw_payload, dict) and isinstance(raw_payload.get("latex"), str):
                        existing_latex.add(raw_payload["latex"].strip())
            if isinstance(formula_items, list):
                for block_index, formula in enumerate(formula_items):
                    if not isinstance(formula, dict):
                        continue
                    latex = formula.get("latex")
                    if not isinstance(latex, str) or latex.strip() in existing_latex:
                        continue
                    payload = {key: formula[key] for key in ("latex", "title", "explanation") if key in formula}
                    pack["blocks"].append(_concept_block(
                        {"type": "FORMULA", "payload": payload}, concept_id,
                        len(record.get("blocks", [])) + len(record.get("text_blocks", [])) + block_index,
                    ))
                    existing_latex.add(latex.strip())
            next_order = max(
                (item.get("sequence_order", -1) for item in pack["blocks"] if item.get("concept_id") == concept_id and isinstance(item.get("sequence_order", -1), int)),
                default=-1,
            ) + 1
            if isinstance(record.get("symbols"), list) and record["symbols"]:
                pack["blocks"].append(_concept_block(
                    {"type": "SYMBOLS", "payload": {"items": record["symbols"]}}, concept_id,
                    next_order,
                ))
                next_order += 1
            if isinstance(record.get("units"), list) and record["units"]:
                pack["blocks"].append(_concept_block(
                    {"type": "UNITS", "payload": {"items": record["units"]}}, concept_id,
                    next_order,
                ))
                next_order += 1
            review = record.get("review_prompt")
            if isinstance(review, dict) and not any(
                isinstance(item, dict) and str(item.get("type", "")).upper() == "REVIEW_PROMPT"
                for item in record.get("blocks", [])
            ):
                pack["blocks"].append(_concept_block(
                    {"type": "REVIEW_PROMPT", "payload": review}, concept_id,
                    next_order,
                ))
            for index, alias in enumerate(record.get("aliases", [])):
                if isinstance(alias, str):
                    item = {"id": f"{concept_id}/alias-{index}", "concept_id": concept_id, "alias": alias}
                elif isinstance(alias, dict):
                    item = {**alias, "concept_id": concept_id}
                    item.setdefault("id", f"{concept_id}/alias-{index}")
                else:
                    continue
                pack["aliases"].append(item)
            for index, citation in enumerate(record.get("citations", [])):
                if not isinstance(citation, dict):
                    continue
                item = {**citation, "concept_id": concept_id}
                item.setdefault("id", f"{concept_id}/citation-{index}")
                item.setdefault("sequence_order", index)
                pack["citations"].append(item)
    return pack


def project_legacy_rich_blocks(pack: dict[str, Any]) -> dict[str, Any]:
    """Project authoring-only legacy_rich HTML blocks into canonical reader blocks.

    The source tree stays untouched. The generated pack follows the same section mapping and
    text-format decisions as CanonicalPhysicsContentPackFactory, then adds a REVIEW_PROMPT for
    concepts that had a legacy block but no authored review block.
    """
    output = copy.deepcopy(pack)
    concepts = {
        str(item.get("id")): item
        for item in output.get("concepts", [])
        if isinstance(item, dict) and item.get("id")
    }
    blocks_by_concept: dict[str, list[dict[str, Any]]] = {}
    for item in output.get("blocks", []):
        if isinstance(item, dict):
            blocks_by_concept.setdefault(str(item.get("concept_id", "")), []).append(item)

    projected: list[dict[str, Any]] = []
    for concept_id, blocks in blocks_by_concept.items():
        concept = concepts.get(concept_id, {})
        ordered = sorted(blocks, key=lambda item: (item.get("sequence_order", 0), str(item.get("id", ""))))
        next_order = 0
        first_legacy_answer: str | None = None
        has_review_prompt = any(str(item.get("type", "")).upper() == "REVIEW_PROMPT" for item in ordered)

        for block in ordered:
            payload = _decode_block_payload(block)
            if str(payload.get("format", "")).lower() != "legacy_rich":
                preserved = dict(block)
                preserved["sequence_order"] = next_order
                projected.append(preserved)
                next_order += 1
                continue

            raw_text = payload.get("text")
            if not isinstance(raw_text, str):
                raw_text = ""
            sections = _legacy_sections(raw_text)
            if sections and first_legacy_answer is None:
                first_legacy_answer = next(
                    (text for block_type, _title, text in sections if block_type == "SUMMARY"),
                    sections[0][2],
                )

            base_id = str(block.get("id") or f"{concept_id}/legacy-source")
            for section_index, (block_type, title, text) in enumerate(sections):
                if not text.strip():
                    continue
                projected.append({
                    "id": f"{base_id}/section-{section_index}",
                    "concept_id": concept_id,
                    "type": block_type,
                    "sequence_order": next_order,
                    "schema_version": block.get("schema_version", 1),
                    "payload_json": json.dumps(
                        {"text": text, "format": _text_format_for(text), "title": title},
                        ensure_ascii=False,
                        separators=(",", ":"),
                    ),
                })
                next_order += 1

        if first_legacy_answer is not None and not has_review_prompt:
            title = str(concept.get("title") or concept_id)
            primary_formula = concept.get("primary_formula")
            review_payload: dict[str, Any] = {
                "prompt": f"什么是“{title}”？请先回忆其核心含义和适用条件。",
                "answer": first_legacy_answer,
                "answer_format": _text_format_for(first_legacy_answer),
            }
            if isinstance(primary_formula, str) and primary_formula.strip():
                review_payload["formula_latex"] = primary_formula.strip()
            projected.append({
                "id": f"{concept_id}/legacy-review",
                "concept_id": concept_id,
                "type": "REVIEW_PROMPT",
                "sequence_order": next_order,
                "schema_version": 1,
                "payload_json": json.dumps(review_payload, ensure_ascii=False, separators=(",", ":")),
            })

    output["blocks"] = projected
    return output


def _decode_block_payload(block: dict[str, Any]) -> dict[str, Any]:
    raw = block.get("payload_json")
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except json.JSONDecodeError:
            parsed = {}
        return parsed if isinstance(parsed, dict) else {}
    payload = block.get("payload")
    return payload if isinstance(payload, dict) else {}


def _plain_text(raw: str) -> str:
    if not raw.strip():
        return ""
    text = raw
    for pattern, replacement in HTML_BREAK_TAGS:
        text = pattern.sub(replacement, text)
    text = LEGACY_ALLOWED_HTML_TAG.sub("", text)
    for entity, replacement in (
        ("&nbsp;", " "), ("&lt;", "<"), ("&gt;", ">"),
        ("&amp;", "&"), ("&quot;", '"'), ("&#39;", "'"),
    ):
        text = text.replace(entity, replacement)
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines: list[str] = []
    for line in text.split("\n"):
        line = line.rstrip()
        if line.strip() or (lines and lines[-1].strip()):
            lines.append(line)
    return "\n".join(lines).strip()


def _legacy_sections(raw_body: str) -> list[tuple[str, str, str]]:
    body = _plain_text(raw_body)
    if not body:
        return []
    matches = list(LEGACY_SECTION_MARKER.finditer(body))
    if not matches:
        return [("INTUITION", "知识讲解", body)]

    sections: list[tuple[str, str, str]] = []
    prefix = body[:matches[0].start()].strip()
    if prefix:
        sections.append(("INTUITION", "知识讲解", prefix))
    for index, match in enumerate(matches):
        start = match.end()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(body)
        text = body[start:end].strip()
        if not text:
            continue
        marker = match.group(1).strip()
        block_type, title = _section_descriptor(marker)
        sections.append((block_type, title, text))
    return sections


def _section_descriptor(marker: str) -> tuple[str, str]:
    compact = re.sub(r"\s+", "", marker)
    if "一句话" in compact or "速记" in compact:
        return "SUMMARY", "一句话理解"
    if "核心定义" in compact or "概念定义" in compact or compact == "定义":
        return "DEFINITION", "核心定义"
    if "核心定理公式" in compact or "核心公式" in compact:
        return "REPRESENTATION", "核心定理公式"
    if "公式符号说明" in compact or "符号说明" in compact:
        return "REPRESENTATION", "公式符号说明"
    if any(term in compact for term in ("成立条件", "适用条件", "前提", "假设")):
        return "ASSUMPTIONS", "成立条件"
    if "表示方式" in compact or "数学表示" in compact:
        return "REPRESENTATION", "表示方式"
    if "推导" in compact or "证明" in compact:
        return "DERIVATION", "数学推导"
    if "例题" in compact or "例子" in compact or "示例" in compact:
        return "EXAMPLE", "典型例子"
    if "误区" in compact or "易错" in compact:
        return "MISCONCEPTION", "常见误区"
    if any(term in compact for term in ("失效", "边界", "局限")):
        return "LIMIT", "边界与失效条件"
    if "实验" in compact or "证据" in compact:
        return "EXPERIMENT", "实验与证据"
    if "应用" in compact:
        return "APPLICATION", "应用"
    if "科学史" in compact or "历史" in compact or "背景" in compact:
        return "HISTORY", "科学史"
    if "前沿" in compact:
        return "FRONTIER", "延伸与前沿"
    if "相关" in compact or "关联" in compact:
        return "RELATED", "关联知识"
    if "直觉" in compact or "物理意义" in compact or "物理本质" in compact:
        return "INTUITION", "物理直觉"
    return "INTUITION", marker


def _text_format_for(text: str) -> str:
    if (
        DISPLAY_DOLLAR_MATH.search(text)
        or INLINE_DOLLAR_MATH.search(text)
        or SLASH_DELIMITED_MATH.search(text)
        or LATEX_COMMAND.search(text)
    ):
        return "markdown"
    return "plain"


def validate_compiled_projection(pack: dict[str, Any]) -> list[str]:
    serialized = json.dumps(pack, ensure_ascii=False)
    errors = []
    if COMPILED_LEGACY_MARKER.search(serialized):
        errors.append("compiled pack must not contain legacy_rich markers")
    if COMPILED_DIV_TAG.search(serialized):
        errors.append("compiled pack must not contain raw <div HTML tags")
    return errors


def _concept_block(item: dict[str, Any], concept_id: str, index: int) -> dict[str, Any]:
    block_type = str(item.get("type", "")).upper()
    block_id = str(item.get("id") or f"{concept_id}/{block_type.lower()}-{index}")
    payload = item.get("payload")
    if not isinstance(payload, dict) and isinstance(item.get("payload_json"), str):
        payload_json = item["payload_json"]
    else:
        if not isinstance(payload, dict):
            payload = {key: item[key] for key in ("text", "format", "title", "latex", "explanation", "items", "prompt", "answer", "answer_format", "formula_latex") if key in item}
        payload_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    return {
        "id": block_id,
        "concept_id": concept_id,
        "type": block_type,
        "sequence_order": item.get("sequence_order", index),
        "schema_version": item.get("schema_version", 1),
        "payload_json": payload_json,
    }


def detect_collection_cycles(collections: list[dict[str, Any]]) -> list[list[str]]:
    parent_by_id = {item.get("id"): item.get("parent_id") for item in collections if isinstance(item, dict) and item.get("id")}
    globally_resolved: set[str] = set()
    cycles: list[list[str]] = []
    for start in parent_by_id:
        if start in globally_resolved:
            continue
        path: list[str] = []
        index_by_id: dict[str, int] = {}
        current: str | None = start
        while current is not None and current in parent_by_id:
            if current in index_by_id:
                cycles.append(path[index_by_id[current]:] + [current])
                break
            if current in globally_resolved:
                break
            index_by_id[current] = len(path)
            path.append(current)
            current = parent_by_id[current]
        globally_resolved.update(path)
    unique: dict[tuple[str, ...], list[str]] = {}
    for cycle in cycles:
        unique.setdefault(tuple(sorted(set(cycle))), cycle)
    return list(unique.values())


def validate(pack: dict[str, Any]) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    manifest = pack.get("manifest") or {}
    require_nonblank(manifest.get("pack_id"), "manifest.pack_id", errors)
    require_nonblank(manifest.get("discipline_id"), "manifest.discipline_id", errors)
    require_nonblank(manifest.get("version"), "manifest.version", errors)
    require_nonblank(manifest.get("title"), "manifest.title", errors)
    if not isinstance(manifest.get("schema_version"), int) or manifest.get("schema_version", 0) <= 0:
        errors.append("manifest.schema_version must be an integer > 0")
    mode = str(manifest.get("import_mode", "replace")).lower()
    if mode not in IMPORT_MODES:
        errors.append(f"manifest.import_mode must be one of {sorted(IMPORT_MODES)}")

    fields = {name: pack.get(name) or [] for name in LIST_FILES}
    for name, value in fields.items():
        if not isinstance(value, list):
            errors.append(f"{name} must be a JSON list")
    disciplines = fields["disciplines"] if isinstance(fields["disciplines"], list) else []
    collections = fields["collections"] if isinstance(fields["collections"], list) else []
    concepts = fields["concepts"] if isinstance(fields["concepts"], list) else []
    placements = fields["placements"] if isinstance(fields["placements"], list) else []
    relationships = fields["relationships"] if isinstance(fields["relationships"], list) else []
    blocks = fields["blocks"] if isinstance(fields["blocks"], list) else []
    aliases = fields["aliases"] if isinstance(fields["aliases"], list) else []
    citations = fields["citations"] if isinstance(fields["citations"], list) else []
    external_ids = fields["external_concept_ids"] if isinstance(fields["external_concept_ids"], list) else []
    identity_redirects = fields["identity_redirects"] if isinstance(fields["identity_redirects"], list) else []

    if mode == "overlay":
        for name in ("collections", "placements", "relationships", "external_concept_ids", "identity_redirects"):
            if fields[name]:
                errors.append(f"overlay pack must not contain non-empty {name}")
    if identity_redirects and (
        manifest.get("schema_version", 0) < 2
        or manifest.get("minimum_app_schema_version", 1) < 2
    ):
        errors.append("identity_redirects require pack schema 2 and minimum_app_schema_version 2")

    groups = {
        "discipline": [x.get("id", "") for x in disciplines if isinstance(x, dict)],
        "collection": [x.get("id", "") for x in collections if isinstance(x, dict)],
        "concept": [x.get("id", "") for x in concepts if isinstance(x, dict)],
        "placement": [x.get("id", "") for x in placements if isinstance(x, dict)],
        "relationship": [x.get("id", "") for x in relationships if isinstance(x, dict)],
        "block": [x.get("id", "") for x in blocks if isinstance(x, dict)],
        "alias": [x.get("id", "") for x in aliases if isinstance(x, dict)],
        "citation": [x.get("id", "") for x in citations if isinstance(x, dict)],
    }
    for label, values in groups.items():
        for duplicate in duplicate_values(values):
            errors.append(f"duplicate {label} id: {duplicate}")

    discipline_set = set(groups["discipline"])
    collection_set = set(groups["collection"])
    concept_set = set(groups["concept"])
    external_set = set(external_ids)
    manifest_discipline = manifest.get("discipline_id")
    if manifest_discipline not in discipline_set:
        errors.append(f"manifest discipline {manifest_discipline!r} is not declared")

    for item in disciplines:
        if not isinstance(item, dict):
            errors.append("discipline item must be an object"); continue
        iid = item.get("id")
        require_nonblank(iid, "discipline.id", errors)
        require_nonblank(item.get("name"), f"discipline[{iid}].name", errors)
        difficulty = item.get("difficulty_level", 1)
        if not isinstance(difficulty, int) or not 1 <= difficulty <= 10:
            errors.append(f"discipline[{iid}].difficulty_level must be 1..10")

    for item in collections:
        if not isinstance(item, dict):
            errors.append("collection item must be an object"); continue
        iid = item.get("id")
        require_nonblank(iid, "collection.id", errors)
        require_nonblank(item.get("title"), f"collection[{iid}].title", errors)
        require_nonblank(item.get("type"), f"collection[{iid}].type", errors)
        if item.get("discipline_id") not in discipline_set:
            errors.append(f"collection[{iid}] references missing discipline {item.get('discipline_id')}")
        if item.get("discipline_id") != manifest_discipline:
            errors.append(f"collection[{iid}] is outside manifest discipline {manifest_discipline}")
        parent = item.get("parent_id")
        if parent is not None and parent not in collection_set:
            errors.append(f"collection[{iid}] references missing parent {parent}")
        if parent == iid:
            errors.append(f"collection[{iid}] cannot parent itself")
    for cycle in detect_collection_cycles(collections):
        errors.append("collection cycle detected: " + " -> ".join(cycle))

    for item in concepts:
        if not isinstance(item, dict):
            errors.append("concept item must be an object"); continue
        iid = item.get("id")
        require_nonblank(iid, "concept.id", errors)
        require_nonblank(item.get("title"), f"concept[{iid}].title", errors)
        if item.get("discipline_id") not in discipline_set:
            errors.append(f"concept[{iid}] references missing discipline {item.get('discipline_id')}")
        if item.get("discipline_id") != manifest_discipline:
            errors.append(f"concept[{iid}] is outside manifest discipline {manifest_discipline}")
        difficulty = item.get("difficulty", 1)
        if not isinstance(difficulty, int) or not 1 <= difficulty <= 10:
            errors.append(f"concept[{iid}].difficulty must be 1..10")
        difficulty_tier = item.get("difficulty_tier")
        if difficulty_tier is not None and difficulty_tier not in {"intro", "undergraduate", "advanced", "frontier"}:
            errors.append(f"concept[{iid}].difficulty_tier is invalid")
        content_tier = item.get("content_tier")
        if content_tier is not None and content_tier not in {"core", "extended", "frontier"}:
            errors.append(f"concept[{iid}].content_tier is invalid")

    for external_id in external_ids:
        require_nonblank(external_id, "external_concept_ids[]", errors)
        if external_id in concept_set:
            errors.append(f"external concept {external_id} is already owned by this pack")
    for duplicate in duplicate_values(external_ids):
        errors.append(f"duplicate external concept id: {duplicate}")

    redirect_sources: set[str] = set()
    for item in identity_redirects:
        if not isinstance(item, dict):
            errors.append("identity redirect item must be an object")
            continue
        old_id = item.get("old_concept_id")
        canonical_id = item.get("canonical_concept_id")
        require_nonblank(old_id, "identity_redirect.old_concept_id", errors)
        require_nonblank(canonical_id, f"identity_redirect[{old_id}].canonical_concept_id", errors)
        require_nonblank(item.get("reason"), f"identity_redirect[{old_id}].reason", errors)
        require_nonblank(item.get("effective_version"), f"identity_redirect[{old_id}].effective_version", errors)
        if isinstance(old_id, str) and old_id not in concept_set:
            errors.append(f"identity redirect source {old_id} is not owned by this pack")
        if isinstance(canonical_id, str) and canonical_id not in concept_set:
            errors.append(f"identity redirect target {canonical_id} is not owned by this pack")
        if old_id == canonical_id:
            errors.append(f"identity redirect cannot map {old_id} to itself")
        if isinstance(old_id, str):
            redirect_sources.add(old_id)
    for duplicate in duplicate_values(
        item.get("old_concept_id") for item in identity_redirects if isinstance(item, dict)
    ):
        errors.append(f"duplicate identity redirect source: {duplicate}")
    for item in identity_redirects:
        target_id = item.get("canonical_concept_id") if isinstance(item, dict) else None
        if isinstance(target_id, str) and target_id in redirect_sources:
            errors.append(
                f"identity redirect target {target_id} is itself redirected; mappings must resolve in one step"
            )

    primary_counts: Counter[str] = Counter()
    placement_pairs: Counter[tuple[str, str]] = Counter()
    for item in placements:
        if not isinstance(item, dict):
            errors.append("placement item must be an object"); continue
        iid, cid, collection = item.get("id"), item.get("concept_id"), item.get("collection_id")
        if cid not in concept_set:
            errors.append(f"placement[{iid}] references missing concept {cid}")
        if collection not in collection_set:
            errors.append(f"placement[{iid}] references missing collection {collection}")
        if item.get("is_primary", False): primary_counts[cid] += 1
        placement_pairs[(cid, collection)] += 1
    for cid, count in primary_counts.items():
        if count > 1: errors.append(f"concept[{cid}] has more than one primary placement")
    for pair, count in placement_pairs.items():
        if count > 1: errors.append(f"duplicate placement pair: {pair[0]} -> {pair[1]}")
    if mode == "replace":
        placed = {x.get("concept_id") for x in placements if isinstance(x, dict)}
        for cid in sorted(concept_set - placed):
            warnings.append(f"concept[{cid}] has no collection placement")

    allowed_targets = concept_set | external_set
    for item in relationships:
        if not isinstance(item, dict):
            errors.append("relationship item must be an object"); continue
        iid, source, target = item.get("id"), item.get("source_concept_id"), item.get("target_concept_id")
        rtype = str(item.get("type", "")).upper()
        if source not in concept_set: errors.append(f"relationship[{iid}] source {source} is not owned by this pack")
        if target not in allowed_targets: errors.append(f"relationship[{iid}] references undeclared target {target}")
        if source == target: errors.append(f"relationship[{iid}] cannot be a self-loop")
        if rtype not in RELATION_TYPES: errors.append(f"relationship[{iid}] has unknown type {rtype}")
        confidence = item.get("confidence", 1.0)
        if not isinstance(confidence, (int, float)) or not 0 <= confidence <= 1: errors.append(f"relationship[{iid}].confidence must be 0..1")
        weight = item.get("weight", 1.0)
        if not isinstance(weight, (int, float)) or weight < 0: errors.append(f"relationship[{iid}].weight must be >= 0")

    block_orders: Counter[tuple[str, int]] = Counter()
    allowed_blocks = canonical_type_set()
    for item in blocks:
        if not isinstance(item, dict):
            errors.append("block item must be an object"); continue
        iid, cid = item.get("id"), item.get("concept_id")
        btype = str(item.get("type", "")).upper()
        if cid not in concept_set: errors.append(f"block[{iid}] references missing concept {cid}")
        if btype not in allowed_blocks: errors.append(f"block[{iid}] has unknown type {btype}")
        order = item.get("sequence_order")
        if not isinstance(order, int) or order < 0:
            errors.append(f"block[{iid}].sequence_order must be an integer >= 0")
        else:
            block_orders[(cid, order)] += 1
        schema = item.get("schema_version", 1)
        if not isinstance(schema, int) or schema <= 0: errors.append(f"block[{iid}].schema_version must be > 0")
        raw = item.get("payload_json")
        require_nonblank(raw, f"block[{iid}].payload_json", errors)
        if isinstance(raw, str) and raw.strip():
            try:
                payload = json.loads(raw)
            except json.JSONDecodeError as exc:
                errors.append(f"block[{iid}].payload_json is invalid JSON: {exc.msg}")
            else:
                if btype in allowed_blocks:
                    errors.extend(f"block[{iid}]: {issue}" for issue in validate_payload(btype, payload, label="payload"))
    for (cid, order), count in block_orders.items():
        if count > 1: errors.append(f"concept[{cid}] has duplicate block sequence_order {order}")

    for item in aliases:
        if not isinstance(item, dict): errors.append("alias item must be an object"); continue
        if item.get("concept_id") not in concept_set: errors.append(f"alias[{item.get('id')}] references missing concept {item.get('concept_id')}")
        require_nonblank(item.get("alias"), f"alias[{item.get('id')}].alias", errors)
    for item in citations:
        if not isinstance(item, dict): errors.append("citation item must be an object"); continue
        if item.get("concept_id") not in concept_set: errors.append(f"citation[{item.get('id')}] references missing concept {item.get('concept_id')}")
        require_nonblank(item.get("title"), f"citation[{item.get('id')}].title", errors)
        url = item.get("url")
        if url is not None and not str(url).startswith(("http://", "https://")):
            errors.append(f"citation[{item.get('id')}].url must use http/https")
    return sorted(set(errors)), sorted(set(warnings))


def deterministic_pack(pack: dict[str, Any]) -> dict[str, Any]:
    output = copy.deepcopy(pack)
    output["disciplines"] = sorted(output.get("disciplines", []), key=lambda x: (x.get("sequence_order", 0), x.get("id", "")))
    output["collections"] = sorted(output.get("collections", []), key=lambda x: (x.get("sequence_order", 0), x.get("id", "")))
    output["concepts"] = sorted(output.get("concepts", []), key=lambda x: (x.get("sequence_order", 0), x.get("id", "")))
    output["placements"] = sorted(output.get("placements", []), key=lambda x: (x.get("collection_id", ""), x.get("sequence_order", 0), x.get("id", "")))
    output["relationships"] = sorted(output.get("relationships", []), key=lambda x: (x.get("source_concept_id", ""), x.get("target_concept_id", ""), x.get("type", ""), x.get("id", "")))
    output["blocks"] = sorted(output.get("blocks", []), key=lambda x: (x.get("concept_id", ""), x.get("sequence_order", 0), x.get("id", "")))
    output["aliases"] = sorted(output.get("aliases", []), key=lambda x: (x.get("concept_id", ""), x.get("alias", ""), x.get("id", "")))
    output["citations"] = sorted(output.get("citations", []), key=lambda x: (x.get("concept_id", ""), x.get("sequence_order", 0), x.get("id", "")))
    output["external_concept_ids"] = sorted(set(output.get("external_concept_ids", [])))
    output["identity_redirects"] = sorted(output.get("identity_redirects", []), key=lambda x: (x.get("old_concept_id", ""), x.get("canonical_concept_id", "")))
    return output


def canonical_bytes(pack: dict[str, Any]) -> bytes:
    return json.dumps(pack, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def add_content_hash(pack: dict[str, Any]) -> dict[str, Any]:
    output = copy.deepcopy(pack)
    manifest = output.setdefault("manifest", {})
    manifest.pop("content_hash", None)
    manifest["content_hash"] = hashlib.sha256(canonical_bytes(output)).hexdigest()
    return output


def write_asset_index(output_path: Path, pack: dict[str, Any]) -> Path:
    """Write/merge the index relative to build/content, which becomes the Android assets root."""
    index_path = output_path.parent / "index.json"
    existing = load_json(index_path, {"schema_version": 1, "packs": []})
    entries = existing.get("packs", []) if isinstance(existing, dict) else []
    if not isinstance(entries, list):
        entries = []
    manifest = pack.get("manifest", {})
    pack_id = str(manifest.get("pack_id", ""))
    asset_path = (Path("packs") / output_path.name).as_posix()
    entry = {
        "pack_id": pack_id,
        "asset_path": asset_path,
        "version": manifest.get("version"),
        "content_hash": manifest.get("content_hash"),
        "import_mode": str(manifest.get("import_mode", "replace")).lower(),
    }
    entries = [item for item in entries if not isinstance(item, dict) or item.get("pack_id") != pack_id]
    entries.append(entry)
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps({"schema_version": 1, "packs": sorted(entries, key=lambda x: str(x.get("pack_id", "")))}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return index_path


def print_report(pack: dict[str, Any], errors: list[str], warnings: list[str]) -> None:
    manifest = pack.get("manifest", {})
    print(f"pack: {manifest.get('pack_id', '<unknown>')}  version: {manifest.get('version', '<unknown>')}")
    print("counts:", f"disciplines={len(pack.get('disciplines', []))}", f"collections={len(pack.get('collections', []))}", f"concepts={len(pack.get('concepts', []))}", f"relationships={len(pack.get('relationships', []))}", f"blocks={len(pack.get('blocks', []))}")
    for warning in warnings: print(f"WARNING: {warning}")
    for error in errors: print(f"ERROR: {error}", file=sys.stderr)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--validate-only", action="store_true")
    parser.add_argument("--strict", action="store_true")
    args = parser.parse_args()
    try:
        authoring_pack = load_authoring_directory(args.source)
        pack = deterministic_pack(project_legacy_rich_blocks(authoring_pack))
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR: cannot load authoring directory: {exc}", file=sys.stderr); return 2
    errors, warnings = validate(pack)
    errors.extend(validate_compiled_projection(pack))
    print_report(pack, errors, warnings)
    if errors or (args.strict and warnings): return 1
    if not args.validate_only:
        if args.out is None:
            print("ERROR: --out is required unless --validate-only is used", file=sys.stderr); return 2
        compiled = add_content_hash(pack)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(compiled, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"wrote: {args.out}")
        print(f"content_hash: {compiled['manifest']['content_hash']}")
        index_path = write_asset_index(args.out, compiled)
        print(f"wrote asset index: {index_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
