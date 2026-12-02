"""Real Chromium rendering with resumable, hash-bound dual-theme evidence."""
from __future__ import annotations
import argparse,csv,hashlib,json,re,sys
from pathlib import Path
from xml.etree import ElementTree as ET
from figure_core import THEMES

STATIC={'svg','g','defs','marker','clipPath','linearGradient','radialGradient','stop','path','line','rect','circle','ellipse','polyline','polygon','text','tspan','title','desc','symbol','use','image'}
def check_svg(s):
 if re.search(r'<!\s*(?:DOCTYPE|ENTITY)|@import|javascript\s*:|data\s*:\s*text/html|\bon[a-z]+\s*=',s,re.I):raise ValueError('forbidden SVG')
 root=ET.fromstring(s)
 if root.tag.rsplit('}',1)[-1]!='svg' or root.get('viewBox')!='0 0 640 360':raise ValueError('viewBox')
 for node in root.iter():
  if node.tag.rsplit('}',1)[-1] not in STATIC:raise ValueError('unsupported SVG element')
  for key,value in node.attrib.items():
   if key.rsplit('}',1)[-1] in {'href','src'} and value and not value.startswith('#'):raise ValueError('external resource')
   if any(not v.strip(' \"\'').startswith('#') for v in re.findall(r'url\((.*?)\)',value,re.I)):raise ValueError('external url')
 return root

BBOX='''() => {
 const root=document.querySelector('svg'), r=root.getBoundingClientRect();
 const labels=[...root.querySelectorAll('text')].filter(x=>x.textContent.trim()).map(x=>{const b=x.getBoundingClientRect();return {s:x.textContent,x:b.x-r.x,y:b.y-r.y,w:b.width,h:b.height}});
 const outside=labels.filter(b=>b.x<-.5||b.y<-.5||b.x+b.w>640.5||b.y+b.h>360.5).map(b=>b.s);
 const overlap=[];for(let i=0;i<labels.length;i++)for(let j=i+1;j<labels.length;j++){const a=labels[i],b=labels[j],w=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),h=Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y);if(w>2&&h>2&&w*h>Math.min(a.w*a.h,b.w*b.h)*.08)overlap.push(a.s+' | '+b.s)};
 return {labels:labels.length,outside,overlap};
}'''
def static_flags(root):
 flags=[]
 for n in root.iter():
  tag=n.tag.rsplit('}',1)[-1];fill=n.get('fill','');stroke=n.get('stroke','')
  if tag=='text' and fill!='currentColor':flags.append('text not currentColor')
  for value in (fill,stroke):
   if re.fullmatch(r'#[0-9a-fA-F]{6}',value):
    from figure_core import contrast
    threshold=4.5 if tag=='text' else 3
    if min(contrast(value,bg) for bg,_ in THEMES.values())<threshold:flags.append(f'contrast candidate {tag}:{value}')
  if tag in {'circle','rect','ellipse','path','polygon'} and re.fullmatch(r'#[0-9a-fA-F]{6}',fill) and min(int(fill[i:i+2],16) for i in (1,3,5))>=220:flags.append('light fill '+fill)
 return sorted(set(flags))
def html(svg,bg,ink):
 return '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'none\'"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden}body{background:'+bg+';color:'+ink+'}svg{display:block;width:100%;height:100%;color:inherit}text{font-family:"Noto Sans CJK SC",sans-serif}</style></head><body>'+svg+'</body></html>'

def main():
 ap=argparse.ArgumentParser();ap.add_argument('--out',type=Path,required=True);ap.add_argument('--fixture',type=Path,required=True,help='SVG-only test input, no repository gate');ap.add_argument('--only',nargs='*');ap.add_argument('--chromium');a=ap.parse_args();a.out.mkdir(parents=True,exist_ok=True)
 entries=[(cid,cid+'/figure-0',p) for cid,p in json.loads(a.fixture.read_text(encoding='utf-8')).items()];print('SVG-only fixture; official content contract and repository scope NOT tested')
 if a.only:
  entries=[x for x in entries if x[0] in a.only]
  if set(a.only)!={x[0] for x in entries}:raise ValueError('requested concepts missing figures')
 from playwright.sync_api import sync_playwright
 fields=['concept_id','figure_block_id','svg_sha256','static_flags','light_render','light_outside','light_overlap','dark_render','dark_outside','dark_overlap','physics_review','visual_review'];fail=0;flags=0
 with sync_playwright() as pw,(a.out/'render_manifest.csv').open('w',encoding='utf-8',newline='') as f:
  browser=pw.chromium.launch(executable_path=a.chromium,headless=True,args=['--disable-gpu']);ctx=browser.new_context(viewport={'width':640,'height':360},device_scale_factor=2);ctx.route('**/*',lambda r:r.abort());page=ctx.new_page();w=csv.DictWriter(f,fieldnames=fields);w.writeheader()
  try:
   for i,(cid,bid,payload) in enumerate(entries,1):
    svg=payload['svg'];root=check_svg(svg);hash_=hashlib.sha256(svg.encode()).hexdigest();stem=re.sub(r'[^a-zA-Z0-9_.-]','_',bid)+'_'+hash_[:12];row={'concept_id':cid,'figure_block_id':bid,'svg_sha256':hash_,'static_flags':'; '.join(static_flags(root)),'physics_review':'PENDING','visual_review':'PENDING'}
    if payload.get('aspect_ratio')!=1.7778:raise ValueError('aspect_ratio '+bid)
    for theme,(bg,ink) in THEMES.items():
     try:
      page.set_content(html(svg,bg,ink),wait_until='load',timeout=10000);page.evaluate('document.fonts.ready');info=page.evaluate(BBOX);page.screenshot(path=str(a.out/(stem+'_'+theme+'.png')),timeout=10000,animations='disabled');row[theme+'_render']='RENDERED';row[theme+'_outside']='; '.join(info['outside']);row[theme+'_overlap']='; '.join(info['overlap'])
     except Exception as ex:row[theme+'_render']='ERROR';row[theme+'_outside']=str(ex);row[theme+'_overlap']='';fail+=1
    flagged=any(row[k] for k in ('static_flags','light_outside','light_overlap','dark_outside','dark_overlap'));flags+=int(flagged);w.writerow(row);f.flush();print(f'[{i}/{len(entries)}] {cid}: {row["light_render"]}/{row["dark_render"]} flags={flagged}',flush=True)
  finally:ctx.close();browser.close()
 print(f'render_errors={fail} flagged_figures={flags}; physics and visual review separate');return 2 if fail or flags else 0
if __name__=='__main__':raise SystemExit(main())
