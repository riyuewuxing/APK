"""Paired cross-engine neutral-path diagnostic; no production admission claim."""
import hashlib
import json
from pathlib import Path
from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import sync_playwright

ROOT = Path("evidence")
dirs = list(ROOT.rglob("stroke_probe"))
assert len(dirs) == 1, f"expected one device output directory: {dirs}"
native = dirs[0]
browser = ROOT / "stroke_browser"
browser.mkdir(exist_ok=True)
shapes = ("box", "thin", "curve", "hole")
variants = ("zero", "none", "fill", "positive")
expected = {f"{shape}_{w}_{theme}_{variant}" for shape in shapes
            for w in (216, 360) for theme in ("light", "dark") for variant in variants}
assert {p.stem for p in native.glob("*.svg")} == expected
assert {p.stem for p in native.glob("*.png")} == expected

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def coverage(path, theme, size):
    with Image.open(path) as im:
        assert im.size == size, (path, im.size, size)
        gray = im.convert("L")
        return ImageChops.invert(gray) if theme == "light" else gray

def count(mask):
    return mask.histogram()[255]

def binary(ink):
    return ink.point(lambda x: 255 if x >= 64 else 0)

def compare(ref, actual):
    a, b = binary(ref), binary(actual)
    na, nb = count(a), count(b)
    assert na and nb, "blank drawing"
    recall = count(ImageChops.multiply(a, b.filter(ImageFilter.MaxFilter(3)))) / na
    precision = count(ImageChops.multiply(b, a.filter(ImageFilter.MaxFilter(3)))) / nb
    box = max(abs(x-y) for x,y in zip(a.getbbox(),b.getbbox()))
    mass_a = sum(i*n for i,n in enumerate(ref.histogram()))
    mass_b = sum(i*n for i,n in enumerate(actual.histogram()))
    area = nb / na
    return dict(reference_pixels=na, actual_pixels=nb, recall=recall, precision=precision,
                bbox_max_delta=box, area_ratio=area, ink_ratio=mass_b/mass_a,
                gate=(recall >= .95 and precision >= .95 and box <= 1 and .65 <= area <= 1.45))

cross, paired = [], []
with sync_playwright() as pw:
    chromium = pw.chromium.launch(headless=True)
    for shape in shapes:
        for w in (216,360):
            for theme in ("light","dark"):
                ink,bg = ("#000000","#FFFFFF") if theme=="light" else ("#FFFFFF","#000000")
                size=(w,w//2)
                page=chromium.new_page(viewport={"width":w,"height":w//2}, device_scale_factor=1)
                images={}
                for variant in variants:
                    stem=f"{shape}_{w}_{theme}_{variant}"
                    svg_file=native/f"{stem}.svg"
                    src=svg_file.read_text()
                    html=f"<style>html,body{{margin:0;background:{bg}}}svg{{display:block;width:100vw;height:100vh;color:{ink}}}</style>"+src
                    page.set_content(html)
                    ref=browser/f"{stem}.png"
                    page.screenshot(path=str(ref),animations="disabled")
                    actual=native/f"{stem}.png"
                    a,b=coverage(ref,theme,size),coverage(actual,theme,size)
                    images[variant]=(a,b)
                    cross.append(dict(stem=stem,svg_sha256=sha(svg_file),
                                      browser_sha256=sha(ref),native_sha256=sha(actual),**compare(a,b)))
                page.close()
                for label,index in (("browser",0),("native",1)):
                    fill=images["fill"][index]
                    zero=images["zero"][index]
                    none=images["none"][index]
                    positive=images["positive"][index]
                    result=dict(shape=shape,width=w,theme=theme,engine=label,
                                zero_vs_fill=compare(fill,zero),none_vs_fill=compare(fill,none),
                                positive_vs_fill=compare(fill,positive),
                                zero_equals_fill=ImageChops.difference(fill,zero).getbbox() is None,
                                none_equals_fill=ImageChops.difference(fill,none).getbbox() is None)
                    paired.append(result)
    chromium.close()
assert len(cross)==64 and len(paired)==32
summary={"scope":"neutral synthetic paths / public isolated renderer only",
         "cross_engine":cross,"within_engine":paired,
         "counts":{v:{"pass":sum(row["gate"] for row in cross if row["stem"].endswith("_"+v)),
                      "total":sum(row["stem"].endswith("_"+v) for row in cross)} for v in variants}}
(ROOT/"stroke_probe_results.json").write_text(json.dumps(summary,indent=2)+"\n")
print(json.dumps(summary["counts"],indent=2))
# Controls validate the experiment, not the proposed cause or production gate.
assert all(r["none_equals_fill"] for r in paired), "explicit none and default fill differ"
assert all(r["positive_vs_fill"]["area_ratio"] > 1 for r in paired), "positive stroke control failed"
assert all(r["zero_equals_fill"] for r in paired if r["engine"]=="browser"), "browser baseline failed"
print("NEUTRAL_STROKE_DIAGNOSTIC_COMPLETE; inspect within_engine and cross_engine before any source change")
