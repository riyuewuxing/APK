#!/usr/bin/env python3
"""Export the legacy physics dataset into ContentPack-shaped staging authoring.

This bridge preserves Concept IDs and graph ownership while explicitly marking
legacy mixed prose as legacy_rich. It is inventory/migration input, not production content.
"""
from __future__ import annotations

import argparse
import json
import re
from collections import Counter
from pathlib import Path
from typing import Any

MATH_MARKUP = re.compile(r"\$\$|(?<!\\)\$(?!\$)|\\(?:frac|mathbf|vec|lim|sum|int|partial|nabla|sqrt)\b")
SUPPORTED_RELATIONS = {
    "BROADER", "NARROWER", "PREREQUISITE", "DERIVES_FROM", "GENERALIZES",
    "EQUIVALENT", "ANALOGOUS", "CONTRASTS_WITH", "APPLIES_TO", "PART_OF", "RELATED",
}
GREEK_DISPLAY_SYMBOLS = {
    "alpha":"α","beta":"β","gamma":"γ","delta":"δ","epsilon":"ε","varepsilon":"ϵ",
    "zeta":"ζ","eta":"η","theta":"θ","vartheta":"ϑ","iota":"ι","kappa":"κ","lambda":"λ",
    "mu":"μ","nu":"ν","xi":"ξ","omicron":"ο","pi":"π","varpi":"ϖ","rho":"ρ","varrho":"ϱ",
    "sigma":"σ","varsigma":"ς","tau":"τ","upsilon":"υ","phi":"φ","varphi":"ϕ","chi":"χ","psi":"ψ","omega":"ω",
    "Gamma":"Γ","Delta":"Δ","Theta":"Θ","Lambda":"Λ","Xi":"Ξ","Pi":"Π","Sigma":"Σ","Upsilon":"Υ","Phi":"Φ","Psi":"Ψ","Omega":"Ω",
}


def dump(path: Path, value: Any) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def bare_formula(value: str | None) -> str | None:
    if not value or not value.strip(): return None
    text = value.strip()
    if text.startswith("$$") and text.endswith("$$"): text = text[2:-2]
    elif text.startswith("$") and text.endswith("$"): text = text[1:-1]
    elif text.startswith("\\(") and text.endswith("\\)"): text = text[2:-2]
    elif text.startswith("\\[") and text.endswith("\\]"): text = text[2:-2]
    return re.sub(r"\s+", " ", text).strip()


def plain_display_text(value: str | None) -> str:
    if not value: return ""
    text = value.strip().replace("$$", "").replace("$", "").replace("\\(", "").replace("\\)", "").replace("\\[", "").replace("\\]", "")
    wrapper = re.compile(r"\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}")
    for _ in range(4):
        updated = wrapper.sub(r"\1", text)
        if updated == text: break
        text = updated
    text = re.sub(r"\\sqrt\s*\{([^{}]+)\}", lambda m: f"√{m.group(1)}", text)
    for command, symbol in sorted(GREEK_DISPLAY_SYMBOLS.items(), key=lambda x: -len(x[0])):
        text = re.sub(rf"\\{re.escape(command)}\b", symbol, text)
    for command, symbol in {
        "times":"×","cdot":"·","pm":"±","infty":"∞","approx":"≈","propto":"∝","neq":"≠",
        "leq":"≤","geq":"≥","rightarrow":"→","to":"→","partial":"∂","nabla":"∇","hbar":"ℏ","ell":"ℓ",
    }.items():
        text = re.sub(rf"\\{re.escape(command)}\b", symbol, text)
    return re.sub(r"\s+", " ", text).strip()


def map_relation_type(value: str) -> tuple[str, bool]:
    normalized = value.strip().upper().replace("-", "_").replace(" ", "_")
    normalized = {
        "PREREQUISITE_OF":"PREREQUISITE","DERIVATION":"DERIVES_FROM","DERIVED_FROM":"DERIVES_FROM",
        "RELATED_TO":"RELATED","SIMILAR":"ANALOGOUS","APPLICATION":"APPLIES_TO",
    }.get(normalized, normalized)
    return (normalized, False) if normalized in SUPPORTED_RELATIONS else ("RELATED", True)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("source", nargs="?", type=Path, default=Path("app/src/main/assets/physics_concepts.json"))
    parser.add_argument("--out", type=Path, default=Path("build/legacy-authoring/physics-core-staging"))
    parser.add_argument("--discipline", default="physics")
    args = parser.parse_args()

    source = json.loads(args.source.read_text(encoding="utf-8"))
    disciplines = [x for x in source.get("disciplines", []) if isinstance(x, dict)]
    concepts = [x for x in source.get("concepts", []) if isinstance(x, dict)]
    relationships = [x for x in source.get("relationships", []) if isinstance(x, dict)]
    discipline = next((x for x in disciplines if x.get("id") == args.discipline), None)
    if discipline is None: raise SystemExit(f"requested discipline {args.discipline!r} is not declared")
    owned = [x for x in concepts if x.get("discipline_id") == args.discipline]
    owned_ids = {str(x.get("id")) for x in owned if x.get("id")}
    all_ids = {str(x.get("id")) for x in concepts if x.get("id")}
    if not owned_ids: raise SystemExit(f"discipline {args.discipline!r} owns no concepts")
    args.out.mkdir(parents=True, exist_ok=True)

    root_id = f"{args.discipline}/legacy-staging"
    pack_concepts: list[dict[str, Any]] = []
    placements: list[dict[str, Any]] = []
    blocks: list[dict[str, Any]] = []
    debt: list[dict[str, Any]] = []
    for index, c in enumerate(owned):
        cid = str(c["id"]); formula = bare_formula(c.get("formula_latex")); explanation = c.get("intuitive_explanation", "") or ""
        source_title = str(c.get("title", cid) or cid); title = plain_display_text(source_title)
        pack_concepts.append({
            "id":cid,"discipline_id":args.discipline,"title":title,"summary":title,"difficulty":1,
            "progression_level":c.get("progression_level", "intro"),"sequence_order":c.get("sequence_order", index),
            "primary_formula":formula,"content_tier":"core"
        })
        placements.append({"id":f"legacy-placement-{cid}","concept_id":cid,"collection_id":root_id,"sequence_order":c.get("sequence_order", index),"is_primary":True})
        order = 0
        if explanation.strip():
            blocks.append({
                "id":f"{cid}/legacy-intuition","concept_id":cid,"type":"INTUITION","sequence_order":order,"schema_version":1,
                "payload_json":json.dumps({"text":explanation,"format":"legacy_rich","title":"Legacy explanation"}, ensure_ascii=False)
            }); order += 1
        if formula:
            blocks.append({
                "id":f"{cid}/formula","concept_id":cid,"type":"FORMULA","sequence_order":order,"schema_version":1,
                "payload_json":json.dumps({"latex":formula,"title":"核心公式"}, ensure_ascii=False)
            })
        flags: list[str] = []
        if MATH_MARKUP.search(explanation): flags.append("legacy_rich_math")
        if len(explanation) > 1200: flags.append("long_explanation")
        if not formula: flags.append("no_primary_formula")
        if "\ufffd" in explanation or "\ufffd" in source_title: flags.append("replacement_character")
        if title != source_title: flags.append("title_markup_normalized")
        if not c.get("historical_context"): flags.append("no_structured_history")
        if not c.get("common_misconceptions"): flags.append("no_structured_misconceptions")
        debt.append({"concept_id":cid,"title":source_title,"display_title":title,"explanation_chars":len(explanation),"flags":flags})

    mapped: list[dict[str, Any]] = []; fallbacks: Counter[str] = Counter(); external: set[str] = set(); skipped = 0; dangling: list[dict[str, Any]] = []
    for index, r in enumerate(relationships):
        source_id = str(r.get("source_concept_id") or ""); target_id = str(r.get("target_concept_id") or "")
        if source_id not in owned_ids: skipped += 1; continue
        if target_id not in all_ids:
            dangling.append({"id":r.get("id") or f"legacy-rel-{index}","source_concept_id":source_id,"target_concept_id":target_id,"reason":"target_not_declared_in_legacy_dataset"}); continue
        if target_id not in owned_ids: external.add(target_id)
        rtype, fell_back = map_relation_type(str(r.get("relation_type", "RELATED")))
        if fell_back: fallbacks[str(r.get("relation_type", ""))] += 1
        mapped.append({
            "id":r.get("id") or f"legacy-rel-{index}","source_concept_id":source_id,"target_concept_id":target_id,"type":rtype,
            "weight":1.0,"bidirectional":False,"description":r.get("description", "") or "","confidence":0.7 if fell_back else 1.0
        })

    dump(args.out / "manifest.json", {
        "schema_version":1,"pack_id":f"{args.discipline}-core-staging","discipline_id":args.discipline,"version":"0.2.0-staging",
        "title":f"{discipline.get('name', args.discipline)} legacy migration staging","locale":"zh-CN","minimum_app_schema_version":1,"import_mode":"replace"
    })
    dump(args.out / "disciplines.json", [{
        "id":args.discipline,"name":discipline.get("name", args.discipline),"description":discipline.get("description", ""),
        "difficulty_level":discipline.get("difficulty_level", 1),"accent_key":args.discipline,"sequence_order":0
    }])
    dump(args.out / "collections.json", [{
        "id":root_id,"discipline_id":args.discipline,"parent_id":None,"type":"migration_staging","title":"Legacy migration staging",
        "description":"Temporary migration placement; not the production catalog taxonomy.","sequence_order":0,"accent_key":args.discipline
    }])
    dump(args.out / "concepts.json", pack_concepts); dump(args.out / "placements.json", placements); dump(args.out / "relationships.json", mapped)
    dump(args.out / "blocks.json", blocks); dump(args.out / "aliases.json", []); dump(args.out / "citations.json", []); dump(args.out / "external_concept_ids.json", sorted(external))
    report = {
        "source":str(args.source),"discipline_id":args.discipline,"source_concept_count":len(concepts),"owned_concept_count":len(owned),
        "source_relationship_count":len(relationships),"exported_relationship_count":len(mapped),"external_target_count":len(external),"external_targets":sorted(external),
        "skipped_foreign_source_relationship_count":skipped,"dangling_relationship_count":len(dangling),"dangling_relationships":dangling,
        "raw_math_concepts":sum("legacy_rich_math" in x["flags"] for x in debt),"long_explanation_concepts":sum("long_explanation" in x["flags"] for x in debt),
        "replacement_character_concepts":sum("replacement_character" in x["flags"] for x in debt),"normalized_title_concepts":sum("title_markup_normalized" in x["flags"] for x in debt),
        "relation_type_fallbacks":dict(sorted(fallbacks.items())),"concept_debt":debt
    }
    dump(args.out / "migration_report.json", report)
    print(f"legacy-export discipline={args.discipline} owned_concepts={len(owned)} relationships={len(mapped)} external_targets={len(external)} dangling={len(dangling)} raw_math={report['raw_math_concepts']} long={report['long_explanation_concepts']} normalized_titles={report['normalized_title_concepts']} out={args.out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
