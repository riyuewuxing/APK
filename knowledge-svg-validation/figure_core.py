"""Deterministic static SVG authoring primitives; no Android/runtime dependencies."""
from __future__ import annotations
from dataclasses import dataclass
from html import escape
import math
from xml.etree import ElementTree as ET

INK='currentColor'
PALETTE={'blue':'#2563EB','red':'#DC2626','green':'#059669','violet':'#7C3AED','amber':'#B66A12','cyan':'#0891B2'}
THEMES={'light':('#F8F7F3','#16202E'),'dark':('#070B14','#E6EEF9')}

def contrast(a,b):
    def lum(s):
        v=[int(s[i:i+2],16)/255 for i in (1,3,5)]
        return sum(w*(x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for w,x in zip((.2126,.7152,.0722),v))
    x,y=sorted((lum(a),lum(b)));return (y+.05)/(x+.05)

def num(x):
    x=float(x)
    if not math.isfinite(x):raise ValueError('nonfinite geometry')
    return f'{x:.3f}'.rstrip('0').rstrip('.') if x else '0'

def attrs(**kw):
    return ' '.join(f'{k.replace("_","-")}="{escape(num(v) if isinstance(v,(float,int)) else str(v),quote=True)}"' for k,v in kw.items() if v is not None)

class Canvas:
    def __init__(self,title):
        self.title=title;self.items=[];self.text(320,29,title,19,'middle')
    def text(self,x,y,s,size=15,anchor='start'):
        self.items.append(f'<text {attrs(x=x,y=y,fill=INK,font_size=size,text_anchor=anchor)}>{escape(str(s))}</text>')
    def line(self,a,b,color=INK,width=2,arrow=False,dash=False):
        self.items.append(f'<line {attrs(x1=a[0],y1=a[1],x2=b[0],y2=b[1],stroke=color,stroke_width=width,marker_end="url(#arrow)" if arrow else None,stroke_dasharray="5 5" if dash else None)}/>')
    def path(self,points,color=INK,width=2.5,arrow=False,dash=False,close=False):
        points=list(points)
        if len(points)<2:raise ValueError('need two points')
        d=' '.join(('M' if i==0 else 'L')+num(x)+' '+num(y) for i,(x,y) in enumerate(points))+(' Z' if close else '')
        self.items.append(f'<path {attrs(d=d,fill="none",stroke=color,stroke_width=width,stroke_linejoin="round",stroke_linecap="round",marker_end="url(#arrow)" if arrow else None,stroke_dasharray="5 5" if dash else None)}/>')
    def circle(self,p,r,color=INK,width=2,solid=False,dash=False):
        if r<=0:raise ValueError('nonpositive radius')
        self.items.append(f'<circle {attrs(cx=p[0],cy=p[1],r=r,stroke=color,stroke_width=width,fill=color if solid else "none",stroke_dasharray="5 5" if dash else None)}/>')
    def rect(self,x,y,w,h,color=INK):
        if min(w,h)<=0:raise ValueError('nonpositive rectangle')
        self.items.append(f'<rect {attrs(x=x,y=y,width=w,height=h,stroke=color,stroke_width=2,fill="none")}/>')
    def vector(self,origin,delta,label,color=INK,label_offset=(8,-8)):
        end=tuple(x+d for x,d in zip(origin,delta));self.line(origin,end,color,3,True);self.text(end[0]+label_offset[0],end[1]+label_offset[1],label);return end
    def wave(self,a,b,cycles=5,amplitude=4,color=INK):
        dx,dy=b[0]-a[0],b[1]-a[1];length=math.hypot(dx,dy)
        if length<=0 or cycles<1:raise ValueError('invalid wave')
        self.path(((a[0]+dx*t-amplitude*dy/length*math.sin(2*math.pi*cycles*t),a[1]+dy*t+amplitude*dx/length*math.sin(2*math.pi*cycles*t)) for t in samples(0,1,cycles*24)),color)
    def level(self,x1,x2,y,label):
        self.line((x1,y),(x2,y));self.text(x2+8,y+4,label,13)
    def radial_field(self,center,r,length,n=8,color=INK):
        for t in samples(0,2*math.pi,n)[:-1]:
            u=(math.cos(t),math.sin(t));self.line(tuple(a+r*b for a,b in zip(center,u)),tuple(a+(r+length)*b for a,b in zip(center,u)),color,2,True)
    def finish(self):
        svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img"><title>'+escape(self.title)+'</title><defs><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="currentColor"/></marker></defs>'+''.join(self.items)+'</svg>'
        ET.fromstring(svg);return svg

def samples(a,b,n=120):
    if n<1 or n>4000:raise ValueError('sample count')
    return [a+(b-a)*i/n for i in range(n+1)]

@dataclass(frozen=True)
class Plot:
    xmin:float;xmax:float;ymin:float;ymax:float
    left:float=80;right:float=565;top:float=65;bottom:float=285
    def __post_init__(self):
        if not self.xmin<self.xmax or not self.ymin<self.ymax:raise ValueError('invalid ranges')
    def xy(self,x,y):
        return (self.left+(x-self.xmin)/(self.xmax-self.xmin)*(self.right-self.left),self.bottom-(y-self.ymin)/(self.ymax-self.ymin)*(self.bottom-self.top))
    def axes(self,c,xlabel,ylabel):
        c.line((self.left,self.bottom),(self.right+12,self.bottom),arrow=True);c.line((self.left,self.bottom),(self.left,self.top-10),arrow=True);c.text(self.right,self.bottom+25,xlabel,14,'end');c.text(self.left-12,self.top,ylabel,14,'end')
    def curve(self,c,fn,a,b,color=INK,n=180,arrow=False):
        """Clip by splitting out-of-domain/nonfinite segments; no fabricated bridges."""
        run=[]
        for t in samples(a,b,n):
            x,y=fn(t)
            if math.isfinite(x) and math.isfinite(y) and self.xmin<=x<=self.xmax and self.ymin<=y<=self.ymax:run.append(self.xy(x,y))
            else:
                if len(run)>1:c.path(run,color)
                run=[]
        if len(run)>1:c.path(run,color,arrow=arrow)

def sinc2(u):return 1.0 if abs(u)<1e-12 else (math.sin(u)/u)**2

def malus(theta):return math.cos(theta)**2

def resonance(r,zeta):
    if zeta<=0:raise ValueError('finite positive damping required')
    return 1/math.sqrt((1-r*r)**2+4*zeta*zeta*r*r)

def isothermal(v,T):return T/v

def adiabatic(v,v0,p0,gamma):
    if min(v,v0,p0)<=0 or gamma<=1:raise ValueError('ideal gas positive states, gamma>1')
    return p0*(v0/v)**gamma

def refraction(theta,n1,n2):
    if min(n1,n2)<=0 or not 0<=theta<math.pi/2:raise ValueError('invalid incidence')
    s=n1*math.sin(theta)/n2
    return None if s>1 else math.asin(s)

def rg_flow(u,t,ell,yu,yt):
    if not yu<0<yt:raise ValueError('saddle eigenvalues')
    return u*math.exp(yu*ell),t*math.exp(yt*ell)

FAMILIES={'function':('Plot','curve','sinc2','malus','resonance'),'mechanics':('vector','path','circle'),'field_circuit':('radial_field','line','rect','wave'),'optics':('line','refraction','wave'),'thermodynamics':('Plot','isothermal','adiabatic'),'quantum':('level','vector','Plot'),'field_theory':('wave','line','circle','rg_flow'),'spacetime':('Plot','line','path')}
