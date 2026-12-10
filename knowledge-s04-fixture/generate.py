"""Deterministic TEST_ONLY content; never reads any production directory."""
import hashlib
import json
import pathlib
import random
import sys

SEED=1211
r=random.Random(SEED)
math={
    "inline":r"\sigma^2=\mathbb{E}[(X-\mu)^2]",
    "aligned":r"\begin{aligned}Q&=\sum_{j=1}^{12}(x_j-\bar{x})^2\\ \bar{x}&=\frac{1}{12}\sum_{j=1}^{12}x_j\\ \sigma_x&=\sqrt{\frac{Q}{12}}\end{aligned}",
    "unwrapped":r"\frac{(a_1+a_2+a_3+a_4+a_5+a_6+a_7+a_8+a_9+a_{10}+a_{11}+a_{12})(b_1+b_2+b_3+b_4+b_5+b_6+b_7+b_8+b_9+b_{10})}{\sqrt{1+\alpha^2+\beta^2+\gamma^2}}",
    "case":r"f(x)=\begin{cases}x^2,&x\geq0\\ 0,&x<0\end{cases}",
    "note":r"x^2+y^2=r^2",
    "late":r"\lim_{n\to\infty}\frac1n\sum_{k=1}^n f\!\left(\frac{k}{n}\right)=\int_0^1f(x)\,\mathrm{d}x",
}
math["tall"]=r"\begin{aligned}" + r"\\".join([r"\boxed{111}&=1",*[f"x_{{{i}}}&={i}" for i in range(2,64)],r"\boxed{999}&=64"]) + r"\end{aligned}"
names="Mechanics Geometry Optics Acoustics Astronomy Materials Spectra Information Probability Statistics Algebra Analysis Computation Thermal Fluids Fields Measurement Waves".split()
branches=[{"name":s,"id":f"fixture-{i:02d}","chapter":f"Chapter {i:02d}: Sample","section":f"Section {i:02d}: Test only"} for i,s in enumerate(names,1)]
texts=[
    "固定样本只用于检查换行、可读性和纵向滚动，不是生产词条。",
    "先检查单位，再沿着等号逐步读到式尾；最窄的屏幕也应保留完整信息。",
    "Short text checks rhythm. A long token challenges line breaks without widening the whole page.",
    "交替使用 CJK、Latin、μ、ℏ、Δ 与负号 −，让字体回退和公式基线都可观察。",
    "无空格压力标记：TEST_ONLY_UNBROKEN_SAMPLE_"+"abc123"*17,
]
sections=[{"id":f"section-{i:02d}","title":f"第 {i:02d} 节 · Reading boundary","texts":r.sample(texts,4),"equation":"aligned" if i%3==0 else "case"} for i in range(1,55)]
obj={"contract":"TEST_ONLY","seed":SEED,"branches":branches,"sections":sections,"math":math}
raw=json.dumps(obj,ensure_ascii=False,sort_keys=True,separators=(",",":")).encode()
root=pathlib.Path(sys.argv[1]);root.mkdir(parents=True,exist_ok=True)
(root/"fixture.json").write_bytes(raw)
(root/"fixture.js").write_bytes(b"window.TEST_FIXTURE="+raw+b";\n")
sha=lambda name:hashlib.sha256((root/name).read_bytes()).hexdigest()
manifest={"contract":"TEST_ONLY","seed":SEED,"branches":len(branches),"sections":len(sections),"formula_count":len(math),"fixture_json_sha256":sha("fixture.json"),"fixture_js_sha256":sha("fixture.js")}
(root/"fixture-manifest.json").write_text(json.dumps(manifest,sort_keys=True,indent=2)+"\n")
print(json.dumps(manifest,sort_keys=True))
