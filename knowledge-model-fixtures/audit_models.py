"""Generate original model fixtures and execute additional diagnostic cases."""
import json, math, pathlib, hashlib
from xml.etree import ElementTree as ET
from optics import MODELS_F05, abbe_image_distance, fresnel_reflectance, thin_film_phase_difference, thin_film_two_beam_intensity
from field_theory import MODELS_F10, running_alpha_1loop, seesaw_eigenvalues
from spacetime import MODELS_F11, flrw_densities, schwarzschild_veff
out=pathlib.Path("evidence")
out.mkdir(exist_ok=True)
models={**MODELS_F05,**MODELS_F10,**MODELS_F11}
fixtures={}
for i,(key,fn) in enumerate(models.items(),1):
    svg=fn()
    fixtures[f"model-{i:02d}"]={"svg":svg,"aspect_ratio":1.7778}
(out/"original_fixtures.json").write_text(json.dumps(fixtures,ensure_ascii=False,indent=2),encoding="utf-8")
checks=[]
def record(name,value,expected,passed):
    checks.append({"name":name,"observed":value,"expected":expected,"pass":bool(passed)})
# A physically meaningful finite reflectance test needs amplitude balance, not just equal phase.
n=1.38; r01=(1-n)/(1+n); r12=(n-1.52)/(n+1.52)
R=((r01-r12)/(1-r01*r12))**2
I=thin_film_two_beam_intensity(thin_film_phase_difference(n,.25/n,1,1,0))
record("film equal-amplitude toy versus unmatched film",{"toy":I,"exact_R":R},"do not equate toy zero with exact R",abs(R-I)<1e-10)
# Actual source clamps an unphysical continuation across the one-loop pole.
t_pole=2*math.pi/(.1*(4/3))
beyond=running_alpha_1loop(t_pole*1.01,.1,4/3)
record("RG beyond pole",beyond,"reject/undefined beyond perturbative pole",not math.isfinite(beyond))
# Normal incidence no interface, continuous grazing limit should be zero at identical index.
s,p=fresnel_reflectance(math.pi/2,1,1)
record("Fresnel equal-index grazing", [s,p],"zero identical interface",abs(s)+abs(p)<1e-12)
# Original Abbe arc vertex x must coincide with labeled V. Extract physical line/circle coordinates.
svg=models["abbe_spherical_refraction_sign"]()
root=ET.fromstring(svg)
paths=[x for x in root.iter() if x.tag.endswith("path") and x.get("stroke")=="#0891B2"]
circles=[x for x in root.iter() if x.tag.endswith("circle")]
import re
pts=[(float(x),float(y)) for x,y in re.findall(r"[ML]([-0-9.]+) ([-0-9.]+)",paths[0].get("d",""))]
vertex=min(pts,key=lambda p:abs(p[1]-174))
v=next(x for x in circles if x.get("fill")=="currentColor")
record("Abbe vertex alignment",{"arc":vertex,"marked":float(v.get("cx"))},"arc passes marked vertex",abs(vertex[0]-float(v.get("cx")))<1e-6)
# Inspect actual Penrose boundary line slope.
root=ET.fromstring(models["penrose_conformal_causal_diamond"]())
slopes=[]
for x in root.iter():
    if x.tag.endswith("line") and x.get("stroke")=="#B66A12":
        slopes.append(abs((float(x.get("y2"))-float(x.get("y1")))/(float(x.get("x2"))-float(x.get("x1")))))
record("Penrose equal aspect null slopes",slopes,"both 1",len(slopes)==2 and all(abs(x-1)<1e-6 for x in slopes))
# Fixed display annotations must change when parameters change.
custom=models["flrw_multicomponent_density_crossover"](.001,.4,.599)
record("FLRW parameter-dependent equality labels","3.3e-4" in custom,"no stale default equality label", "3.3e-4" not in custom)
# Stable seesaw determinant, positive physical masses represented by absolute eigenvalues.
ml,mh=seesaw_eigenvalues(100,1e14)
record("seesaw determinant",ml*mh,-10000,abs(ml*mh+10000)<1e-7)
record("Abbe paraxial default",abbe_image_distance(1,1.5,1,4),6,abs(abbe_image_distance(1,1.5,1,4)-6)<1e-12)
record("Schwarzschild ISCO",schwarzschild_veff(3,math.sqrt(3)),4/9,abs(schwarzschild_veff(3,math.sqrt(3))-4/9)<1e-12)
(out/"diagnostic_results.json").write_text(json.dumps(checks,ensure_ascii=False,indent=2),encoding="utf-8")
print(json.dumps(checks,ensure_ascii=False))
print("Diagnostic failures are evidence, not suppressed as PASS.")
