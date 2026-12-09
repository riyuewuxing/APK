#!/usr/bin/env python3
"""Semantic/content-quality lint for Knowledge ContentPack authoring sources."""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path
from typing import Any

try:
    from scripts.content_contract import ID_PATTERN, canonical_type_set, payload_kind, validate_payload
    from scripts.content_pack_compiler import load_authoring_directory
except ModuleNotFoundError:  # direct script execution: sys.path starts at scripts/
    from content_contract import ID_PATTERN, canonical_type_set, payload_kind, validate_payload
    from content_pack_compiler import load_authoring_directory

MATH_DELIMITER = re.compile(r"\$\$|(?<!\\)\$(?!\$)|\\\(|\\\)|\\\[|\\\]")
LATEX_COMMAND = re.compile(r"\\(?:frac|dfrac|tfrac|sqrt|mathbf|vec|hat|bar|lim|sum|prod|int|partial|nabla|cdot|times|begin|end|left|right|mathrm|text|theta|alpha|beta|gamma|pi|hbar|to|rightarrow|mathcal|boldsymbol|mathsf|mathfrak|Delta|Omega|Sigma|Gamma|langle|rangle)\b")
HTML_TAG = re.compile(r"<\s*/?\s*[A-Za-z][^>]*>")
FORMULA_HTML_WRAPPER = re.compile(r"</?(?:div|span|p|br|strong|em|b|i|code|pre|sub|sup|math|table|tr|td|th|ul|ol|li|h[1-6])(?:\s+[^>]*)?/?>", re.I)
CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\t]")
SYMBOL_LIST_SEPARATOR = re.compile(r"[、，;；]|,(?:\s+|$)")

FORBIDDEN_COLLECTION_TITLE = re.compile(r"(?:研究生|博士|资格考|Wave\s|未分类|综合杂项|其他)")
CHAPTER_NUMBER_RE = re.compile(r"^第\s*(\d+)\s*章\b")
SECTION_NUMBER_RE = re.compile(r"^(\d+)\.(\d+)\b")
BOILERPLATE_PATTERNS = (
    re.compile(r"物理图像是："),
    re.compile(r"公式把这一结构编码为"),
    re.compile(r"公式把这一关系编码为"),
    re.compile(r"说明“.*”的条件、核心关系及一个失效边界"),
    re.compile(r"该关系的适用前提是什么"),
    re.compile(r"依场归一化"),
    re.compile(r"依场规范化"),
    re.compile(r"视具体体系"),
    re.compile(r"按体系约定"),
)
P1_BENCHMARK_IDS = (
    "chiral_perturbation_theory",
    "feynman_propagator",
    "em_ch4_sec2_darwin_lagrangian",
    "maxwell_equations",
    "kepler_third_law",
    "landau_damping_plasma_waves",
    "c42",
    "bloch_theorem",
    "einstein_field_eq",
    "superconductivity_and_bcs_theory",
)


def _char_bigrams(text: str) -> set[str]:
    cleaned = re.sub(r"\s+", "", text)
    if len(cleaned) < 2:
        return {cleaned} if cleaned else set()
    return {cleaned[i : i + 2] for i in range(len(cleaned) - 1)}


def _similarity_ratio(a: str, b: str) -> float:
    sa = _char_bigrams(a)
    sb = _char_bigrams(b)
    if not sa or not sb:
        return 0.0
    inter = len(sa & sb)
    union = len(sa | sb)
    return inter / union if union else 0.0


def load(path: Path, default: Any) -> Any:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def has_plain_markup(text: str) -> list[str]:
    issues: list[str] = []
    if "\ufffd" in text: issues.append("contains U+FFFD replacement character")
    if MATH_DELIMITER.search(text): issues.append("contains math delimiter in plain text")
    if LATEX_COMMAND.search(text): issues.append("contains raw LaTeX command in plain text")
    if HTML_TAG.search(text): issues.append("contains raw HTML in plain text")
    if CONTROL.search(text): issues.append("contains control character")
    return issues


def bare_formula_issues(latex: str) -> list[str]:
    issues: list[str] = []
    value = latex.strip()
    if "\ufffd" in value: issues.append("contains U+FFFD replacement character")
    if value.startswith(("$", "\\(", "\\[")) or value.endswith(("$", "\\)", "\\]")):
        issues.append("formula must be bare LaTeX without outer delimiters")
    if "```" in value or FORMULA_HTML_WRAPPER.search(value): issues.append("formula contains Markdown/HTML wrapper")
    if CONTROL.search(value): issues.append("formula contains control character")
    return issues


def _walk_strings(value: Any, label: str = "$json"):
    if isinstance(value, str):
        yield label, value
    elif isinstance(value, dict):
        for key, child in value.items():
            yield from _walk_strings(child, f"{label}.{key}")
    elif isinstance(value, list):
        for index, child in enumerate(value):
            yield from _walk_strings(child, f"{label}[{index}]")


def _prerequisite_cycles(relationships: list[dict[str, Any]]) -> list[list[str]]:
    adjacency: dict[str, list[str]] = {}
    for relation in relationships:
        if str(relation.get("type", relation.get("relation_type", ""))).upper() != "PREREQUISITE":
            continue
        source = str(relation.get("source_concept_id", ""))
        target = str(relation.get("target_concept_id", ""))
        if source and target:
            adjacency.setdefault(source, []).append(target)
    color: dict[str, int] = {}
    stack: list[str] = []
    cycles: set[tuple[str, ...]] = set()

    def visit(node: str) -> None:
        color[node] = 1
        stack.append(node)
        for child in sorted(adjacency.get(node, [])):
            if color.get(child, 0) == 0:
                visit(child)
            elif color.get(child) == 1:
                start = stack.index(child)
                cycle = stack[start:] + [child]
                cycles.add(tuple(cycle))
        stack.pop()
        color[node] = 2

    for node in sorted(set(adjacency) | {x for targets in adjacency.values() for x in targets}):
        if color.get(node, 0) == 0:
            visit(node)
    return [list(cycle) for cycle in sorted(cycles)]


def _plain_field(value: Any, label: str, errors: list[str]) -> None:
    if not isinstance(value, str):
        return
    for issue in has_plain_markup(value):
        errors.append(f"{label}: {issue}")


def lint_directory(source: Path, strict: bool, check_graph_cycles: bool = False) -> tuple[list[str], list[str]]:
    errors: list[str] = []
    warnings: list[str] = []
    pack = load_authoring_directory(source)
    manifest = pack.get("manifest", {})
    concepts = pack.get("concepts", [])
    placements = pack.get("placements", [])
    blocks = pack.get("blocks", [])
    citations = pack.get("citations", [])
    aliases = pack.get("aliases", [])
    relationships = pack.get("relationships", [])
    mode = str(manifest.get("import_mode", "replace")).lower()

    for path in sorted(source.rglob("*.json")):
        try:
            document = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue  # The compiler reports malformed JSON with its source path.
        for field_path, value in _walk_strings(document, path.relative_to(source).as_posix()):
            if CONTROL.search(value):
                errors.append(f"{field_path}: contains control character")

    concept_ids = {c.get("id") for c in concepts if isinstance(c, dict)}
    placed_ids = {p.get("concept_id") for p in placements if isinstance(p, dict)}
    cited_ids = {c.get("concept_id") for c in citations if isinstance(c, dict)}

    for concept in concepts:
        if not isinstance(concept, dict): continue
        cid = str(concept.get("id", "<unknown>"))
        if not ID_PATTERN.fullmatch(cid): errors.append(f"concept[{cid}].id is not a stable ASCII identifier")
        for field in ("title", "summary"):
            value = concept.get(field)
            if isinstance(value, str):
                for issue in has_plain_markup(value): errors.append(f"concept[{cid}].{field}: {issue}")
        formula = concept.get("primary_formula")
        if isinstance(formula, str) and formula.strip():
            for issue in bare_formula_issues(formula): errors.append(f"concept[{cid}].primary_formula: {issue}")
        summary = concept.get("summary")
        if isinstance(summary, str) and len(summary) > 320: warnings.append(f"concept[{cid}].summary is {len(summary)} chars; summary should remain scan-friendly")
        if mode == "replace" and cid not in placed_ids: warnings.append(f"concept[{cid}] has no placement")
        if cid not in cited_ids: warnings.append(f"concept[{cid}] has no citation yet")

    alias_pairs: set[tuple[str, str]] = set()
    for alias in aliases:
        if not isinstance(alias, dict): continue
        cid = str(alias.get("concept_id", "")); value = str(alias.get("alias", ""))
        pair = (cid, value.casefold())
        if pair in alias_pairs: errors.append(f"alias[{alias.get('id')}]: duplicate alias for concept {cid}")
        alias_pairs.add(pair)
        for issue in has_plain_markup(value): errors.append(f"alias[{alias.get('id')}].alias: {issue}")

    seen_block_ids: set[str] = set()
    canonical = canonical_type_set()
    for block in blocks:
        if not isinstance(block, dict): continue
        bid = str(block.get("id", "<unknown>")); btype = str(block.get("type", "")).upper()
        if bid in seen_block_ids: errors.append(f"block[{bid}]: duplicate id")
        seen_block_ids.add(bid)
        if btype not in canonical: errors.append(f"block[{bid}]: type {btype!r} is outside Structured Block v1")
        raw = block.get("payload_json")
        if not isinstance(raw, str): continue
        try: payload = json.loads(raw)
        except json.JSONDecodeError: continue
        if btype in canonical:
            for issue in validate_payload(btype, payload, label="payload"): errors.append(f"block[{bid}]: {issue}")
        kind = payload_kind(btype)
        if not isinstance(payload, dict): continue
        if kind == "text":
            text = payload.get("text", ""); fmt = str(payload.get("format", "plain")).lower()
            if isinstance(text, str):
                if fmt == "plain":
                    for issue in has_plain_markup(text): errors.append(f"block[{bid}].text: {issue}")
                elif "\ufffd" in text: errors.append(f"block[{bid}].text: contains U+FFFD replacement character")
                if btype == "SUMMARY" and len(text) > 1200 and fmt != "legacy_rich":
                    warnings.append(f"block[{bid}] is {len(text)} chars; split long {btype} into semantic blocks")
                if btype == "INTUITION" and len(text) > 2800 and fmt != "legacy_rich":
                    warnings.append(f"block[{bid}] is {len(text)} chars; split long {btype} into semantic blocks")
        elif kind == "formula":
            latex = payload.get("latex", "")
            if isinstance(latex, str):
                for issue in bare_formula_issues(latex): errors.append(f"block[{bid}].latex: {issue}")
            explanation = payload.get("explanation")
            _plain_field(explanation, f"block[{bid}].explanation", errors)
        elif kind == "review_prompt":
            prompt = payload.get("prompt", "")
            _plain_field(prompt, f"block[{bid}].prompt", errors)
            answer = payload.get("answer", ""); fmt = str(payload.get("answer_format", "plain")).lower()
            if isinstance(answer, str):
                if fmt == "plain":
                    for issue in has_plain_markup(answer): errors.append(f"block[{bid}].answer: {issue}")
                elif "\ufffd" in answer: errors.append(f"block[{bid}].answer: contains U+FFFD replacement character")
            formula = payload.get("formula_latex")
            if isinstance(formula, str) and formula.strip():
                for issue in bare_formula_issues(formula): errors.append(f"block[{bid}].formula_latex: {issue}")
        elif kind == "symbols":
            for index, item in enumerate(payload.get("items", [])):
                if not isinstance(item, dict): continue
                symbol = item.get("symbol")
                if isinstance(symbol, str):
                    if SYMBOL_LIST_SEPARATOR.search(symbol):
                        errors.append(f"block[{bid}].items[{index}].symbol must contain one symbol per item")
                    if MATH_DELIMITER.search(symbol) or HTML_TAG.search(symbol) or CONTROL.search(symbol):
                        errors.append(f"block[{bid}].items[{index}].symbol contains markup or control character")
                for field in ("meaning", "unit", "dimension"):
                    _plain_field(item.get(field), f"block[{bid}].items[{index}].{field}", errors)
                symbol = item.get("symbol")
                if isinstance(symbol, str) and (MATH_DELIMITER.search(symbol) or HTML_TAG.search(symbol) or CONTROL.search(symbol)):
                    errors.append(f"block[{bid}].items[{index}].symbol contains delimiter, HTML, or control character")
        elif kind == "units":
            for index, item in enumerate(payload.get("items", [])):
                if not isinstance(item, dict): continue
                for field in ("quantity", "unit", "dimension"):
                    _plain_field(item.get(field), f"block[{bid}].items[{index}].{field}", errors)
                symbol = item.get("symbol")
                if isinstance(symbol, str) and (MATH_DELIMITER.search(symbol) or HTML_TAG.search(symbol) or CONTROL.search(symbol)):
                    errors.append(f"block[{bid}].items[{index}].symbol contains delimiter, HTML, or control character")

        title = payload.get("title")
        _plain_field(title, f"block[{bid}].title", errors)

    if check_graph_cycles:
        for cycle in _prerequisite_cycles(relationships):
            errors.append("prerequisite cycle detected: " + " -> ".join(cycle))
        by_title: dict[str, list[str]] = {}
        for concept in concepts:
            if isinstance(concept, dict) and isinstance(concept.get("title"), str):
                normalized = " ".join(concept["title"].casefold().split())
                by_title.setdefault(normalized, []).append(str(concept.get("id", "<unknown>")))
        for title, ids in sorted(by_title.items()):
            if title and len(ids) > 1:
                warnings.append(f"duplicate title {title!r}: {', '.join(sorted(ids))}")

    if strict and warnings: errors.extend(f"strict: {warning}" for warning in warnings)
    return sorted(set(errors)), sorted(set(warnings))


def v2_quality_gate(
    source: Path,
    *,
    concept_scope: set[str] | None = None,
) -> tuple[list[str], list[str]]:
    """Enforce Knowledge v2.0 18-branch 4-level structure, formula hygiene, and anti-bloat rules."""
    errors: list[str] = []
    warnings: list[str] = []
    pack = load_authoring_directory(source)
    collections = [c for c in pack.get("collections", []) if isinstance(c, dict)]
    placements = [p for p in pack.get("placements", []) if isinstance(p, dict)]
    concepts = [c for c in pack.get("concepts", []) if isinstance(c, dict)]
    blocks = [b for b in pack.get("blocks", []) if isinstance(b, dict)]
    redirects = {
        r.get("old_concept_id"): r.get("canonical_concept_id")
        for r in pack.get("identity_redirects", [])
        if isinstance(r, dict)
    }

    # 1. 18 branches & 4-level placement gate (always full-pack)
    col_by_id = {str(c.get("id")): c for c in collections}
    branches = [c for c in collections if c.get("type") == "branch"]
    if len(branches) != 18:
        errors.append(f"v2.0 requires exactly 18 branches, found {len(branches)}")

    for col in collections:
        cid = str(col.get("id", ""))
        title = str(col.get("title", ""))
        if FORBIDDEN_COLLECTION_TITLE.search(title):
            errors.append(f"collection[{cid}] has prohibited non-academic title {title!r}")

    children_by_parent: dict[str, list[dict[str, Any]]] = {}
    for col in collections:
        parent = col.get("parent_id")
        if parent:
            children_by_parent.setdefault(str(parent), []).append(col)

    for branch in branches:
        bid = str(branch.get("id"))
        topics = sorted(
            [c for c in children_by_parent.get(bid, []) if c.get("type") == "topic"],
            key=lambda x: (x.get("sequence_order", 0), str(x.get("id", ""))),
        )
        prev_num = 0
        for topic in topics:
            ttitle = str(topic.get("title", ""))
            m = CHAPTER_NUMBER_RE.match(ttitle)
            if not m:
                errors.append(f"topic[{topic.get('id')}] missing sequential '第N章' prefix: {ttitle!r}")
            else:
                num = int(m.group(1))
                if num <= prev_num:
                    errors.append(f"topic[{topic.get('id')}] chapter number {num} is not strictly increasing (prev={prev_num})")
                prev_num = num

    branch_root_placements = 0
    topic_direct_placements = 0
    placed_in_col: dict[str, set[str]] = {str(c.get("id")): set() for c in collections}
    for pl in placements:
        col_id = str(pl.get("collection_id", ""))
        col = col_by_id.get(col_id)
        if not col:
            continue
        ctype = col.get("type")
        if ctype == "branch":
            branch_root_placements += 1
        elif ctype == "topic":
            topic_direct_placements += 1
        raw_cid = str(pl.get("concept_id", ""))
        active_cid = str(redirects.get(raw_cid, raw_cid))
        cur = col
        hops = 0
        while cur and hops < 8:
            placed_in_col.setdefault(str(cur.get("id")), set()).add(active_cid)
            pid = cur.get("parent_id")
            cur = col_by_id.get(str(pid)) if pid else None
            hops += 1

    if branch_root_placements > 0:
        errors.append(f"branch_root_placements={branch_root_placements} (must be 0)")
    if topic_direct_placements > 0:
        errors.append(f"topic_direct_placements={topic_direct_placements} (must be 0)")

    empty_cols = [cid for cid, members in placed_in_col.items() if len(members) == 0]
    if empty_cols:
        errors.append(f"empty_collections={len(empty_cols)} (sample={empty_cols[:5]})")

    # 2. Bare formula '$' and stray newline check (always full-pack)
    for concept in concepts:
        cid = str(concept.get("id", ""))
        pf = concept.get("primary_formula")
        if isinstance(pf, str) and pf.strip():
            if "$" in pf or "\r" in pf or ("\n" in pf and "\\begin{" not in pf):
                errors.append(f"concept[{cid}].primary_formula contains illegal $ or newline")

    blocks_by_concept: dict[str, list[dict[str, Any]]] = {}
    for block in blocks:
        cid = str(block.get("concept_id", ""))
        blocks_by_concept.setdefault(cid, []).append(block)
        btype = str(block.get("type", "")).upper()
        try:
            payload = json.loads(block.get("payload_json") or "{}")
        except json.JSONDecodeError:
            continue
        if btype == "FORMULA":
            lx = payload.get("latex", "")
            if isinstance(lx, str) and ("$" in lx or "\r" in lx or ("\n" in lx and "\\begin{" not in lx)):
                errors.append(f"block[{block.get('id')}].latex contains illegal $ or newline")
        elif btype == "REVIEW_PROMPT":
            lx = payload.get("formula_latex") or ""
            if isinstance(lx, str) and ("$" in lx or "\r" in lx or ("\n" in lx and "\\begin{" not in lx)):
                errors.append(f"block[{block.get('id')}].formula_latex contains illegal $ or newline")

    # 3. Anti-bloat, anti-duplication & derivation substance checks (scoped or full)
    active_ids = {
        str(redirects.get(str(p.get("concept_id", "")), p.get("concept_id", "")))
        for p in placements
    }
    target_ids = sorted(active_ids if concept_scope is None else (active_ids & concept_scope))
    para_occurrences: dict[str, list[str]] = {}

    for cid in target_ids:
        cblocks = blocks_by_concept.get(cid, [])
        by_type: dict[str, list[dict[str, Any]]] = {}
        for b in cblocks:
            t = str(b.get("type", "")).upper()
            try:
                p = json.loads(b.get("payload_json") or "{}")
            except json.JSONDecodeError:
                p = {}
            by_type.setdefault(t, []).append({"id": b.get("id"), "payload": p})

        concept_obj = next((c for c in concepts if str(c.get("id")) == cid), {})
        summary_text = str(concept_obj.get("summary") or "")
        if not summary_text and by_type.get("SUMMARY"):
            summary_text = str(by_type["SUMMARY"][0]["payload"].get("text", ""))
        def_text = " ".join(str(x["payload"].get("text", "")) for x in by_type.get("DEFINITION", []))
        int_text = " ".join(str(x["payload"].get("text", "")) for x in by_type.get("INTUITION", []))

        if summary_text.strip() and def_text.strip():
            sim = _similarity_ratio(summary_text, def_text)
            if summary_text.strip() == def_text.strip() or sim > 0.45:
                errors.append(f"concept[{cid}]: SUMMARY and DEFINITION overlap too high (similarity={sim:.2f})")

        if int_text.strip() and def_text.strip():
            def_head = re.sub(r"\s+", "", def_text)[:40]
            int_head = re.sub(r"\s+", "", int_text)[:40]
            if len(def_head) >= 20 and def_head == int_head:
                errors.append(f"concept[{cid}]: INTUITION duplicates DEFINITION prefix")

        # Symbols vs Units duplication
        sym_items = [it for blk in by_type.get("SYMBOLS", []) for it in blk["payload"].get("items", []) if isinstance(it, dict)]
        unit_items = [it for blk in by_type.get("UNITS", []) for it in blk["payload"].get("items", []) if isinstance(it, dict)]
        if sym_items and unit_items:
            sym_set = {str(it.get("symbol", "")).strip() for it in sym_items if it.get("symbol")}
            for u in unit_items:
                usym = str(u.get("symbol", "")).strip()
                if usym and usym in sym_set:
                    errors.append(f"concept[{cid}]: duplicate UNITS item repeating SYMBOLS entry {usym!r}")
                    break

        # Boilerplate & cross-concept paragraph repetition
        for btype in ("ASSUMPTIONS", "LIMIT", "MISCONCEPTION", "INTUITION", "EXAMPLE", "DERIVATION"):
            for blk in by_type.get(btype, []):
                txt = str(blk["payload"].get("text", ""))
                for pat in BOILERPLATE_PATTERNS:
                    if pat.search(txt):
                        errors.append(f"block[{blk['id']}]: prohibited boilerplate phrase ({pat.pattern})")
                for para in re.split(r"\n\s*\n", txt):
                    norm = re.sub(r"\s+", " ", para).strip()
                    if len(norm) >= 30:
                        para_occurrences.setdefault(norm, []).append(f"{cid}:{btype}")

        for blk in by_type.get("REVIEW_PROMPT", []):
            pr = str(blk["payload"].get("prompt", ""))
            ans = str(blk["payload"].get("answer", ""))
            for pat in BOILERPLATE_PATTERNS:
                if pat.search(pr) or pat.search(ans):
                    errors.append(f"block[{blk['id']}]: prohibited boilerplate in REVIEW_PROMPT")
            norm_pr = re.sub(r"\s+", " ", pr).strip()
            if len(norm_pr) >= 30:
                para_occurrences.setdefault(norm_pr, []).append(f"{cid}:REVIEW_PROMPT")

        # Derivation substance
        for blk in by_type.get("DERIVATION", []):
            dtxt = str(blk["payload"].get("text", "")).strip()
            steps = [s for s in re.split(r"(?:【步骤\s*\d+】|\n\s*\n)", dtxt) if s.strip()]
            has_eq = bool(re.search(r"(?:=|\\to|\\Rightarrow|\\equiv|\\propto|\\approx)", dtxt))
            if len(steps) < 2 or not has_eq:
                errors.append(f"block[{blk['id']}]: DERIVATION must contain >=2 steps and genuine mathematical equations")

        # Symbols placeholder scan
        for blk in by_type.get("SYMBOLS", []):
            for idx, item in enumerate(blk["payload"].get("items", [])):
                if not isinstance(item, dict):
                    continue
                row_text = " ".join(str(item.get(k, "")) for k in ("meaning", "unit", "dimension"))
                for pat in BOILERPLATE_PATTERNS:
                    if pat.search(row_text):
                        errors.append(f"block[{blk['id']}].items[{idx}]: prohibited placeholder ({pat.pattern})")

    for para, refs in para_occurrences.items():
        distinct_concepts = {r.split(":", 1)[0] for r in refs}
        if len(distinct_concepts) >= 3:
            errors.append(f"cross-concept copy-paste paragraph repeated in {len(distinct_concepts)} concepts: {para[:50]!r}")

    return sorted(set(errors)), sorted(set(warnings))


def _branch_concept_ids(source: Path, branch_slugs: list[str]) -> set[str]:
    slug_set = {s.strip() for s in branch_slugs if s.strip()}
    ids: set[str] = set()
    concepts_root = source / "concepts"
    for slug in sorted(slug_set):
        bdir = concepts_root / slug
        if not bdir.is_dir():
            raise ValueError(f"unknown --v2-branches directory: {slug}")
        for path in bdir.glob("*.json"):
            try:
                doc = json.loads(path.read_text(encoding="utf-8"))
                cid = str(doc.get("id", "")).strip()
                if cid:
                    ids.add(cid)
            except (OSError, json.JSONDecodeError):
                continue
    return ids


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--strict", action="store_true")
    parser.add_argument("--check-graph-cycles", action="store_true")
    parser.add_argument("--v2-quality-gate", action="store_true")
    parser.add_argument("--v2-scope", choices=["all", "p1-benchmarks"], default="all")
    parser.add_argument("--v2-branches", default="", help="Comma-separated branch directory slugs to scope v2 quality gate")
    args = parser.parse_args()
    try:
        errors, warnings = lint_directory(args.source, args.strict, args.check_graph_cycles)
        if args.v2_quality_gate:
            if args.v2_branches.strip():
                scope_ids: set[str] | None = _branch_concept_ids(args.source, args.v2_branches.split(","))
            elif args.v2_scope == "p1-benchmarks":
                scope_ids = set(P1_BENCHMARK_IDS)
            else:
                scope_ids = None
            v2_err, v2_warn = v2_quality_gate(args.source, concept_scope=scope_ids)
            errors = sorted(set(errors) | set(v2_err))
            warnings = sorted(set(warnings) | set(v2_warn))
    except (OSError, json.JSONDecodeError, ValueError) as exc:
        print(f"ERROR {args.source}: {exc}"); return 1
    for warning in warnings: print(f"WARN  {args.source}: {warning}")
    for error in errors: print(f"ERROR {args.source}: {error}")
    print(f"content-lint source={args.source} errors={len(errors)} warnings={len(warnings)}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
