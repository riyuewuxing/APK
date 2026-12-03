#!/usr/bin/env python3
"""Semantic/content-quality lint for Knowledge ContentPack authoring sources."""
from __future__ import annotations

import argparse
import json
import re
import sys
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
                if btype in {"SUMMARY", "INTUITION"} and len(text) > 1200 and fmt != "legacy_rich":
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


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("--strict", action="store_true")
    parser.add_argument("--check-graph-cycles", action="store_true")
    args = parser.parse_args()
    try: errors, warnings = lint_directory(args.source, args.strict, args.check_graph_cycles)
    except (OSError, json.JSONDecodeError) as exc:
        print(f"ERROR {args.source}: {exc}"); return 1
    for warning in warnings: print(f"WARN  {args.source}: {warning}")
    for error in errors: print(f"ERROR {args.source}: {error}")
    print(f"content-lint source={args.source} errors={len(errors)} warnings={len(warnings)}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
