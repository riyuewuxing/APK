"""Construct reversible, isolated MathJax zero/none path pairs."""
import copy, hashlib, json, math, pathlib, sys
from xml.etree import ElementTree as ET
NS="http://www.w3.org/2000/svg"
ET.register_namespace("", NS)
tag=lambda n:f"{{{NS}}}{n}"
sha=lambda b:hashlib.sha256(b).hexdigest()
def fmt(x):return format(x,".8g")
def xml(e):return ET.tostring(e,encoding="unicode")
def clean(e):
    assert e.tag in {tag(x) for x in ("g","path","rect","line")},e.tag
    assert not (e.text or "").strip() and not (e.tail or "").strip()
    for k,v in list(e.attrib.items()):
        if k.startswith("data-"):
            del e.attrib[k];continue
        assert k in {"d","transform","fill","stroke","stroke-width","fill-rule","x","y","width","height","x1","y1","x2","y2","rx","ry"},k
        if k in {"fill","stroke"}:
            assert v in {"currentColor","none","black","#000","#000000"}
            if v in {"black","#000","#000000"}:e.set(k,"currentColor")
        assert not any(t in v.lower() for t in ("url(","javascript:","data:"))
    for child in e:clean(child)

source=json.loads(pathlib.Path(sys.argv[1]).read_text())
assert source["engine"]=="MathJax" and source["version"]=="3.2.2"
assert len(source["rows"])==len({r["id"] for r in source["rows"]})==19
rows=[]
for r in source["rows"]:
    original=ET.fromstring(r["svg"])
    assert original.tag==tag("svg")
    vb=list(map(float,original.get("viewBox").split()))
    assert len(vb)==4 and all(math.isfinite(n) for n in vb) and vb[2]>0 and vb[3]>0
    s=r["em"]/1000
    assert r["em"] in (18,20,24)
    width,height=vb[2]*s,vb[3]*s
    assert width<=340 and height<=100
    x=(360-width)/2-vb[0]*s
    y=(120-height)/2-vb[1]*s
    root=ET.Element(tag("svg"),{"viewBox":"0 0 360 120"})
    g=ET.SubElement(root,tag("g"),{"id":"math-"+r["id"],"transform":f"translate({fmt(x)} {fmt(y)}) scale({fmt(s)})","fill":"currentColor"})
    for child in list(original):
        clean(child);g.append(child)
    assert any(e.tag==tag("path") for e in root.iter())
    zero=xml(root)
    changed=copy.deepcopy(root)
    n=0
    for e in changed.iter():
        if e.get("stroke-width")=="0" and e.get("stroke")=="currentColor":
            e.set("stroke","none");n+=1
    assert n>=1,r["id"]
    none=xml(changed)
    reverted=copy.deepcopy(changed)
    # Verify the actual edit set, not a global string replacement.
    for a,b,c in zip(root.iter(),changed.iter(),reverted.iter()):
        if a.get("stroke")=="currentColor" and a.get("stroke-width")=="0":
            assert b.get("stroke")=="none"
            c.set("stroke","currentColor")
        else:
            assert a.attrib==b.attrib
        assert a.tag==b.tag and a.text==b.text
    assert xml(reverted)==zero and zero!=none
    rows.append({"id":r["id"],"latex":r["latex"],"em":r["em"],"changed":n,
                 "glyphPaths":sum(e.tag==tag("path") for e in root.iter()),
                 "zero":zero,"none":none,"zeroSha256":sha(zero.encode()),"noneSha256":sha(none.encode())})
out={"scope":"original public neutral math fixtures; isolated renderer only","engine":"MathJax","version":"3.2.2","viewBox":[0,0,360,120],"rows":rows}
pathlib.Path(sys.argv[2]).write_text(json.dumps(out,ensure_ascii=False,separators=(",",":"))+"\n",encoding="utf-8")
print("19 neutral MathJax formulas, exact reversible stroke-only changes")
