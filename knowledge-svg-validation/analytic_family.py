"""Reusable analytic plot family for public standard-physics SVG projections."""
from __future__ import annotations
import argparse, json, math
from pathlib import Path
from figure_core import Canvas, Plot, INK, PALETTE

A=PALETTE["amber"]
B=PALETTE["blue"]
G=PALETTE["green"]

def rotation_kepler(x): return x**(-0.5)
def point_potential(x): return -1/x
def point_field(x): return -1/x**2
def polytrope(n): return 3/(5-n)
def line_potential(x): return math.log(x)
def line_field(x): return -1/x
def kepler_period_squared(x,m): return x/m
def lorentz(beta): return 1/math.sqrt(1-beta*beta)
def love(rigidity): return 1.5/(1+9.5*rigidity)
def quadratic(t): return t*t
def derivative(t): return 2*t

def axes(c,p,xt,yt,xlabel,ylabel,zero=False):
    """Axis values are explicitly normalized or carry units; no hidden scales."""
    c.line((p.left,p.bottom),(p.right+7,p.bottom),arrow=True)
    c.line((p.left,p.bottom),(p.left,p.top-7),arrow=True)
    c.text(p.left,p.top-16,ylabel,14)
    for x,s in xt:
        X,_=p.xy(x,p.ymin)
        c.line((X,p.bottom),(X,p.bottom+4),width=1)
        c.text(X,p.bottom+19,s,13,'middle')
    for y,s in yt:
        _,Y=p.xy(p.xmin,y)
        c.line((p.left-4,Y),(p.left,Y),width=1)
        c.text(p.left-9,Y+4,s,13,'end')
    if zero and p.ymin<0<p.ymax:
        c.line(p.xy(p.xmin,0),p.xy(p.xmax,0),width=1,dash=True)
    c.text((p.left+p.right)/2,p.bottom+41,xlabel,14,'middle')

def legend(c,x,y,color,s):
    c.line((x,y-5),(x+26,y-5),color,3)
    c.text(x+35,y,s,14)

def footer(c,s): c.text(320,344,s,14,'middle')
def fig_rotation():
    c=Canvas("球对称引力：圆轨道速度比较")
    p=Plot(1,4,0,1.4,84,555,96,270)
    axes(c,p,[(1,'1'),(2,'2'),(3,'3'),(4,'4')],[(0,'0'),(.5,'0.5'),(1,'1')],"r / r₀","v / v₀")
    p.curve(c,lambda x:(x,rotation_kepler(x)),1,4,A)
    p.curve(c,lambda x:(x,1),1,4,B)
    legend(c,110,61,A,"包围质量固定")
    legend(c,335,61,B,"包围质量 ∝ r")
    footer(c,"同一参考点；示意球对称圆轨道，并非星系观测数据。")
    return c.finish()

def fig_point():
    c=Canvas("点质量的引力势与径向场")
    p=Plot(1,4,-1.1,0,72,282,100,270)
    q=Plot(1,4,-1.1,0,382,592,100,270)
    ticks=[(1,'1'),(2,'2'),(3,'3'),(4,'4')]
    y=[(-1,'−1'),(-.5,'−0.5'),(0,'0')]
    axes(c,p,ticks,y,"r / R","Φ / (GM/R)")
    axes(c,q,ticks,y,"r / R","gᵣ / (GM/R²)")
    p.curve(c,lambda x:(x,point_potential(x)),1,4,A)
    q.curve(c,lambda x:(x,point_field(x)),1,4,B)
    c.text(177,61,"势：−R/r",16,'middle')
    c.text(487,61,"场：−(R/r)²",16,'middle')
    footer(c,"gᵣ = −dΦ/dr；无穷远取零势，负场指向质量源。")
    return c.finish()

def fig_polytrope():
    c=Canvas("多方球：引力自能系数")
    p=Plot(0,4.5,0,6.5,88,550,98,270)
    axes(c,p,[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4'),(4.5,'4.5')],[(0,'0'),(2,'2'),(4,'4'),(6,'6')],"多方指数 n","|Uɡ| / (GM²/R)")
    p.curve(c,lambda n:(n,polytrope(n)),0,4.5,A)
    c.circle(p.xy(0,polytrope(0)),3,A,1,True)
    c.text(106,226,"均匀球：3/5",15)
    c.text(320,61,"|Uɡ| / (GM²/R) = 3/(5−n)",16,'middle')
    footer(c,"有限半径静力平衡模型，n < 5；引力自能 Uɡ < 0。")
    return c.finish()

def fig_line():
    c=Canvas("无限线质量：势的参考零点")
    p=Plot(.5,3,-.8,1.2,72,282,100,270)
    q=Plot(.5,3,-2.1,0,382,592,100,270)
    ticks=[(.5,'0.5'),(1,'1'),(2,'2'),(3,'3')]
    axes(c,p,ticks,[(-.5,'−0.5'),(0,'0'),(.5,'0.5'),(1,'1')],"r / r₀","ΔΦ / (2Gλ)",True)
    axes(c,q,ticks,[(-2,'−2'),(-1,'−1'),(0,'0')],"r / r₀","gᵣ / (2Gλ/r₀)")
    p.curve(c,lambda x:(x,line_potential(x)),.5,3,A)
    q.curve(c,lambda x:(x,line_field(x)),.5,3,B)
    for P in (p,q):
        P0=P.xy(1,P.ymin);P1=P.xy(1,P.ymax)
        c.line(P0,P1,width=1,dash=True)
    c.text(177,61,"势差：ln(r/r₀)",16,'middle')
    c.text(487,61,"场：−r₀/r",16,'middle')
    footer(c,"无限线源的势差在无穷远发散，不能取无穷远为有限零势。")
    return c.finish()

def fig_kepler():
    c=Canvas("开普勒第三定律：总质量决定斜率")
    p=Plot(0,4,0,4.5,73,342,100,270)
    axes(c,p,[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4')],[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4')],"(a/a₀)³","T² / T₀²")
    p.curve(c,lambda x:(x,kepler_period_squared(x,1)),0,4,A)
    p.curve(c,lambda x:(x,kepler_period_squared(x,2)),0,4,B)
    legend(c,86,61,A,"总质量 M₀")
    legend(c,242,61,B,"总质量 2M₀")
    c.text(492,103,"圆轨道示意",16,'middle')
    c.circle((430,176),15,A,2)
    c.circle((544,176),9,B,2)
    c.line((445,176),(535,176),width=1,dash=True)
    c.circle((468,176),3,INK,1,True)
    c.text(430,146,"M = 2m",14,'middle')
    c.text(544,146,"m",14,'middle')
    c.text(468,210,"质心",14,'middle')
    c.line((430,231),(544,231),width=1.5)
    c.line((430,224),(430,238),width=1.5)
    c.line((544,224),(544,238),width=1.5)
    c.text(487,254,"a = a₁ + a₂",15,'middle')
    c.text(492,289,"T₀² = 4π²a₀³/(GM₀)",13,'middle')
    footer(c,"a 是相对轨道半长轴；m≪M 时才可忽略 m。")
    return c.finish()

def fig_lorentz():
    c=Canvas("洛伦兹因子随相对速率变化")
    p=Plot(0,1,0,6,85,555,98,270)
    axes(c,p,[(0,'0'),(.25,'0.25'),(.5,'0.5'),(.75,'0.75'),(1,'1')],[(0,'0'),(1,'1'),(2,'2'),(4,'4'),(6,'6')],"β = v/c","γ")
    p.curve(c,lambda b:(b,lorentz(b)),0,.985,A)
    c.line(p.xy(0,1),p.xy(1,1),width=1,dash=True)
    c.text(318,61,"γ = 1/√(1−β²)",17,'middle')
    c.text(202,202,"低速趋近 1",15)
    c.text(465,128,"β→1⁻ 时发散",14,'end')
    footer(c,"惯性系相对速度 0≤v<c；γ 是无量纲因子，不是质量。")
    return c.finish()

def fig_love():
    c=Canvas("均匀弹性球：二阶引力势 Love 数")
    p=Plot(0,2,0,1.6,85,555,98,270)
    axes(c,p,[(0,'0'),(.5,'0.5'),(1,'1'),(1.5,'1.5'),(2,'2')],[(0,'0'),(.5,'0.5'),(1,'1'),(1.5,'1.5')],"μₑ / (ρgR)","k₂")
    p.curve(c,lambda x:(x,love(x)),0,2,A)
    c.circle(p.xy(0,1.5),3,A,1,True)
    c.text(108,114,"零刚度：3/2",15)
    c.text(320,61,"k₂ = (3/2) / [1+19μₑ/(2ρgR)]",16,'middle')
    footer(c,"均匀不可压、线弹性、静态响应；k₂ 是势响应系数。")
    return c.finish()

def derivative_plot(c,ylabel,unit):
    p=Plot(0,3.2,-.2,10.5,74,340,100,270)
    axes(c,p,[(0,'0'),(1,'1'),(2,'2'),(3,'3')],[(0,'0'),(4,'4'),(8,'8')],"t / s",ylabel)
    p.curve(c,lambda t:(t,quadratic(t)),0,3.2,INK)
    c.line(p.xy(1,1),p.xy(3,9),A,3)
    c.line(p.xy(.5,0),p.xy(3,5),B,2)
    for t in (1,3): c.circle(p.xy(t,t*t),3,INK,1,True)
    legend(c,75,61,A,"割线斜率 4 "+unit)
    legend(c,265,61,B,"切线斜率 2 "+unit)
    return p

def trajectory_point(t):
    p=(405,241); q=(430,90); r=(570,150)
    return tuple((1-t)**2*p[i]+2*t*(1-t)*q[i]+t*t*r[i] for i in range(2))

def trajectory_tangent(t):
    p=(405,241); q=(430,90); r=(570,150)
    return tuple(2*((1-t)*(q[i]-p[i])+t*(r[i]-q[i])) for i in range(2))

def fig_avg_velocity():
    c=Canvas("平均速度与瞬时速度")
    derivative_plot(c,"x / m","m/s")
    c.text(495,100,"空间轨迹",16,'middle')
    P=(405,241);Q=(570,150)
    c.path([trajectory_point(i/80) for i in range(81)],width=2.5)
    c.line(P,Q,A,2.8,True)
    p=trajectory_point(.5); d=trajectory_tangent(.5)
    c.line(p,tuple(p[i]+.30*d[i] for i in range(2)),B,2.5,True)
    c.circle(P,3,INK,1,True);c.circle(Q,3,INK,1,True)
    c.text(400,262,"初位置",13,'middle');c.text(575,174,"末位置",13,'middle')
    c.text(509,227,"Δr",16,'middle')
    c.text(525,131,"v",16)
    footer(c,"左图 x=(1 m/s²)t²；平均速度由位移而非路程决定。")
    return c.finish()

def fig_avg_acceleration():
    c=Canvas("平均加速度与瞬时加速度")
    derivative_plot(c,"vₓ / (m/s)","m/s²")
    c.text(495,100,"等速率也可有 Δv",16,'middle')
    O=(440,230);U=(535,230);V=(440,135)
    c.line(O,U,INK,2.5,True)
    c.line(O,V,INK,2.5,True)
    c.line(U,V,A,2.5,True)
    c.text(550,249,"v₁",15)
    c.text(420,127,"v₂",15)
    c.text(501,168,"Δv",16)
    c.text(492,283,"|v₁| = |v₂|",14,'middle')
    footer(c,"左图 vₓ=(1 m/s³)t²；矢量加速度包含方向变化。")
    return c.finish()

FIGURES={
    "static-sample-91":fig_rotation,
    "static-sample-92":fig_point,
    "static-sample-93":fig_polytrope,
    "static-sample-94":fig_line,
    "static-sample-95":fig_kepler,
    "static-sample-96":fig_lorentz,
    "static-sample-97":fig_love,
    "static-sample-98":fig_avg_velocity,
    "static-sample-99":fig_avg_acceleration,
}

def generate(keys):
    if not keys or len(keys)!=len(set(keys)) or set(keys)-set(FIGURES):
        raise ValueError("invalid or duplicate sample keys")
    return {key:{"svg":FIGURES[key](),"aspect_ratio":1.7778} for key in keys}

def main():
    p=argparse.ArgumentParser()
    p.add_argument("--selection",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    args=p.parse_args()
    keys=json.loads(args.selection.read_text(encoding="utf-8"))
    args.out.parent.mkdir(parents=True,exist_ok=True)
    args.out.write_text(json.dumps(generate(keys),ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
    print("GENERATED_PUBLIC_ANALYTIC_FIXTURES",len(keys))

if __name__=="__main__": main()
