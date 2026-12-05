"""Independent browser vs exact Android neutral MathJax paths, unchanged gate."""
import hashlib, io, json, pathlib, statistics, zipfile
from PIL import Image, ImageChops, ImageFilter
from playwright.sync_api import sync_playwright
P=pathlib.Path
root=P("evidence")
raw=(root/"fixtures.json").read_bytes()
fixture=json.loads(raw)
sha=lambda b:hashlib.sha256(b).hexdigest()
assert fixture["engine"]=="MathJax" and fixture["version"]=="3.2.2"
assert len(fixture["rows"])==19
archive=root/"neutral-math-glyphs.zip"
z=zipfile.ZipFile(archive)
assert z.testzip() is None
manifest=json.loads(z.read("device_manifest.json"))
assert manifest["assetSha256"]==sha(raw) and manifest["api"]==36
assert manifest["captures"]==152 and len(manifest["records"])==152
records={r["stem"]:r for r in manifest["records"]}
assert len(records)==152 and len(z.namelist())==153
assert set(z.namelist())=={"device_manifest.json"}|{k+".png" for k in records}
browser=root/"browser";browser.mkdir()
native=root/"native";native.mkdir()
def ink(raw,theme,size):
    with Image.open(io.BytesIO(raw)) as im:
        assert im.size==size
        g=im.convert("L")
        return ImageChops.invert(g) if theme=="light" else g
def count(a):return a.histogram()[255]
def compare(ref,got):
    a=ref.point(lambda x:255 if x>=64 else 0)
    b=got.point(lambda x:255 if x>=64 else 0)
    na,nb=count(a),count(b)
    assert na>=4 and nb>=4
    recall=count(ImageChops.multiply(a,b.filter(ImageFilter.MaxFilter(3))))/na
    precision=count(ImageChops.multiply(b,a.filter(ImageFilter.MaxFilter(3))))/nb
    delta=max(abs(x-y) for x,y in zip(a.getbbox(),b.getbbox()))
    area=nb/na
    ink_ratio=sum(i*n for i,n in enumerate(got.histogram()))/sum(i*n for i,n in enumerate(ref.histogram()))
    return dict(referencePixels=na,observedPixels=nb,recall=recall,precision=precision,bboxMaxDelta=delta,areaRatio=area,inkRatio=ink_ratio,
                gate=recall>=.95 and precision>=.95 and delta<=1 and .65<=area<=1.45)
rows=[];consumed=set()
with sync_playwright() as p:
    chrome=p.chromium.launch(headless=True)
    for f in fixture["rows"]:
        for w in (216,360):
            h=w//3
            for theme in ("light","dark"):
                color,bg=("#000000","#FFFFFF") if theme=="light" else ("#FFFFFF","#000000")
                page=chrome.new_page(viewport={"width":w,"height":h},device_scale_factor=1)
                refs={};gots={};proof={}
                for variant in ("zero","none"):
                    stem=f"{f['id']}_{w}_{theme}_{variant}"
                    consumed.add(stem)
                    svg=f[variant];r=records[stem]
                    assert r["actualViewSourceBound"] and r["sourceSha256"]==sha(svg.encode())==f[variant+"Sha256"]
                    assert (r["width"],r["height"],r["ink"])==(w,h,color)
                    actual=z.read(stem+".png")
                    assert sha(actual)==r["pngSha256"]
                    (native/(stem+".png")).write_bytes(actual)
                    page.set_content(f"<style>html,body{{margin:0;background:{bg}}}svg{{display:block;width:100vw;height:100vh;color:{color}}}</style>"+svg)
                    ref=page.screenshot(animations="disabled")
                    (browser/(stem+".png")).write_bytes(ref)
                    refs[variant]=ink(ref,theme,(w,h));gots[variant]=ink(actual,theme,(w,h))
                    proof[variant]=dict(stem=stem,svgSha256=r["sourceSha256"],browserPngSha256=sha(ref),nativePngSha256=sha(actual))
                page.close()
                same=ImageChops.difference(refs["zero"],refs["none"]).getbbox() is None
                rows.append(dict(id=f["id"],width=w,theme=theme,browserZeroEqualsNone=same,
                                 nativeZeroEqualsNone=ImageChops.difference(gots["zero"],gots["none"]).getbbox() is None,
                                 zero={**proof["zero"],**compare(refs["zero"],gots["zero"])},
                                 none={**proof["none"],**compare(refs["zero"],gots["none"])}))
    chrome.close()
assert consumed==set(records) and len(rows)==76
summary={"scope":"neutral real MathJax 3.2.2 glyph paths, isolated AndroidSVG 1.4; not canonical figures or Reader acceptance",
         "assetSha256":sha(raw),"nativeZipSha256":sha(archive.read_bytes()),"formulas":19,"paired":76,
         "browserEqual":sum(r["browserZeroEqualsNone"] for r in rows),
         "nativeEqual":sum(r["nativeZeroEqualsNone"] for r in rows),
         "baselinePass":sum(r["zero"]["gate"] for r in rows),"nonePass":sum(r["none"]["gate"] for r in rows),
         "baselineAreaRange":[min(r["zero"]["areaRatio"] for r in rows),max(r["zero"]["areaRatio"] for r in rows)],
         "noneAreaRange":[min(r["none"]["areaRatio"] for r in rows),max(r["none"]["areaRatio"] for r in rows)],
         "baselineMedianInk":statistics.median(r["zero"]["inkRatio"] for r in rows),
         "noneMedianInk":statistics.median(r["none"]["inkRatio"] for r in rows),
         "improvedInkError":sum(abs(r["none"]["inkRatio"]-1)<abs(r["zero"]["inkRatio"]-1) for r in rows),
         "rows":rows}
(root/"math_glyph_results.json").write_text(json.dumps(summary,indent=2)+"\n")
print(json.dumps({k:v for k,v in summary.items() if k!="rows"},indent=2))
assert summary["browserEqual"]==76,"browser source-only equivalence failed"
assert summary["nonePass"]==76,"fixed neutral glyphs still fail unchanged pixel gate"
print("NEUTRAL_MATH_GLYPH_AB_PASS")
