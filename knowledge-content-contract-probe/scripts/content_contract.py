#!/usr/bin/env python3
"""Shared Structured Block v1 contract for compiler, linter and migration tools."""
from __future__ import annotations

import json
import math
import re
from xml.etree import ElementTree
from functools import lru_cache
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1] if Path(__file__).resolve().parent.name == "scripts" else Path(__file__).resolve().parent
REGISTRY_PATH = ROOT / "content" / "schema" / "structured_block_v1.json"

BARE_FORMULA_DELIMITER = re.compile(r"^\s*(?:\$|\\\(|\\\[)|(?:\$|\\\)|\\\])\s*$")
ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]*$")
SVG_EVENT_ATTRIBUTE = re.compile(r"\bon[a-z]+\s*=", re.IGNORECASE)
SVG_RESOURCE_ATTRIBUTE = re.compile(r"\b(?:href|xlink:href|src)\s*=\s*(['\"])(.*?)\1", re.IGNORECASE | re.DOTALL)
SVG_CSS_URL = re.compile(r"url\(\s*(['\"]?)(.*?)\1\s*\)", re.IGNORECASE | re.DOTALL)
SVG_FORBIDDEN_MARKUP = re.compile(r"<!\s*(?:DOCTYPE|ENTITY)|<\s*(?:script|foreignObject)\b|javascript\s*:|data\s*:\s*text/html|@import", re.IGNORECASE)
SVG_STATIC_ELEMENTS = {
    "svg", "g", "defs", "marker", "clipPath", "linearGradient", "radialGradient", "stop",
    "path", "line", "rect", "circle", "ellipse", "polyline", "polygon", "text", "tspan",
    "title", "desc", "symbol", "use", "image",
}


@lru_cache(maxsize=1)
def registry() -> dict[str, Any]:
    data = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    if data.get("schema_version") != 1:
        raise ValueError(f"unsupported structured block registry: {data.get('schema_version')}")
    return data


def canonical_types() -> tuple[str, ...]:
    return tuple(str(item["type"]).upper() for item in registry()["canonical_types"])


def canonical_type_set() -> set[str]:
    return set(canonical_types())


def legacy_runtime_types() -> set[str]:
    return {str(item).upper() for item in registry().get("legacy_runtime_types", [])}


def payload_kind(block_type: str) -> str | None:
    target = block_type.upper()
    for item in registry()["canonical_types"]:
        if str(item["type"]).upper() == target:
            return str(item["payload"])
    return None


def _nonblank(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _bare_formula_issues(value: Any, label: str) -> list[str]:
    if not _nonblank(value):
        return [f"{label} must be a non-blank string"]
    text = str(value).strip()
    issues: list[str] = []
    if text.startswith(("$", "\\(", "\\[")) or text.endswith(("$", "\\)", "\\]")):
        issues.append(f"{label} must be bare LaTeX without outer delimiters")
    if "```" in text:
        issues.append(f"{label} must not contain Markdown fences")
    return issues


def _figure_svg_issues(value: Any, label: str) -> list[str]:
    if not _nonblank(value):
        return [f"{label} must be a non-blank SVG string"]
    svg = value.strip()
    issues: list[str] = []
    if not svg.startswith("<svg") or not svg.endswith("</svg>"):
        issues.append(f"{label} must start with <svg and end with </svg>")
    if not re.search(r"\bviewBox\s*=", svg):
        issues.append(f"{label} must contain a viewBox attribute")
    if "<script" in svg.lower():
        issues.append(f"{label} must not contain <script>")
    if SVG_EVENT_ATTRIBUTE.search(svg):
        issues.append(f"{label} must not contain inline event attributes")
    if re.search(r"<\s*foreignObject\b", svg, re.IGNORECASE):
        issues.append(f"{label} must not contain <foreignObject>")
    if SVG_FORBIDDEN_MARKUP.search(svg):
        issues.append(f"{label} contains forbidden executable or document markup")
    for match in SVG_RESOURCE_ATTRIBUTE.finditer(svg):
        target = match.group(2).strip()
        if target and not target.startswith("#"):
            issues.append(f"{label} must not reference external resources")
            break
    for match in SVG_CSS_URL.finditer(svg):
        target = match.group(2).strip()
        if target and not target.startswith("#"):
            issues.append(f"{label} must not reference external resources")
            break
    if not issues:
        try:
            root = ElementTree.fromstring(svg)
            root_name = root.tag.rsplit("}", 1)[-1]
            if root_name != "svg":
                issues.append(f"{label} root element must be <svg>")
            if not any(key.rsplit("}", 1)[-1] == "viewBox" for key in root.attrib):
                issues.append(f"{label} root element must declare viewBox")
            for element in root.iter():
                element_name = element.tag.rsplit("}", 1)[-1]
                if element_name not in SVG_STATIC_ELEMENTS:
                    issues.append(f"{label} contains unsupported SVG element <{element_name}>")
                    break
        except ElementTree.ParseError:
            issues.append(f"{label} must be well-formed SVG XML")
    return issues


def validate_payload(block_type: str, payload: Any, *, label: str = "payload") -> list[str]:
    """Validate the canonical payload shape. Semantic text hygiene remains content_lint's job."""
    kind = payload_kind(block_type)
    if kind is None:
        return [f"{label} has unknown canonical block type {block_type.upper()}"]
    if not isinstance(payload, dict):
        return [f"{label} for {block_type.upper()} must be a JSON object"]

    issues: list[str] = []
    if kind == "text":
        if not _nonblank(payload.get("text")):
            issues.append(f"{label}.text must be a non-blank string")
        fmt = str(payload.get("format", "plain")).lower()
        if fmt not in set(registry().get("text_formats", [])):
            issues.append(f"{label}.format has unsupported value {fmt!r}")
    elif kind == "formula":
        issues.extend(_bare_formula_issues(payload.get("latex"), f"{label}.latex"))
    elif kind == "symbols":
        items = payload.get("items")
        if not isinstance(items, list) or not items:
            issues.append(f"{label}.items must be a non-empty list")
        else:
            for index, item in enumerate(items):
                if not isinstance(item, dict):
                    issues.append(f"{label}.items[{index}] must be an object")
                    continue
                if not _nonblank(item.get("symbol")):
                    issues.append(f"{label}.items[{index}].symbol must be non-blank")
                if not _nonblank(item.get("meaning")):
                    issues.append(f"{label}.items[{index}].meaning must be non-blank")
                if item.get("unit") not in (None, "") and not _nonblank(item.get("dimension")):
                    issues.append(f"{label}.items[{index}] with a unit must declare dimension")
    elif kind == "units":
        items = payload.get("items")
        if not isinstance(items, list) or not items:
            issues.append(f"{label}.items must be a non-empty list")
        else:
            for index, item in enumerate(items):
                if not isinstance(item, dict):
                    issues.append(f"{label}.items[{index}] must be an object")
                    continue
                for field in ("quantity", "unit", "dimension"):
                    if not _nonblank(item.get(field)):
                        issues.append(f"{label}.items[{index}].{field} must be non-blank")
    elif kind == "review_prompt":
        if not _nonblank(payload.get("prompt")):
            issues.append(f"{label}.prompt must be a non-blank string")
        if not _nonblank(payload.get("answer")):
            issues.append(f"{label}.answer must be a non-blank string")
        fmt = str(payload.get("answer_format", "plain")).lower()
        if fmt not in set(registry().get("text_formats", [])):
            issues.append(f"{label}.answer_format has unsupported value {fmt!r}")
        formula = payload.get("formula_latex")
        if formula not in (None, ""):
            issues.extend(_bare_formula_issues(formula, f"{label}.formula_latex"))
    elif kind == "figure":
        issues.extend(_figure_svg_issues(payload.get("svg"), f"{label}.svg"))
        for field in ("title", "caption", "alt_text"):
            if not _nonblank(payload.get(field)):
                issues.append(f"{label}.{field} must be a non-blank string")
        aspect_ratio = payload.get("aspect_ratio")
        if aspect_ratio is not None and (
            isinstance(aspect_ratio, bool)
            or not isinstance(aspect_ratio, (int, float))
            or not math.isfinite(aspect_ratio)
            or aspect_ratio <= 0
        ):
            issues.append(f"{label}.aspect_ratio must be a positive finite number")
    else:
        issues.append(f"{label}: unsupported payload kind {kind!r}")
    return issues
