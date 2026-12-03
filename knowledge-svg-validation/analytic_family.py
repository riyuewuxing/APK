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


# Analytic production batch P02: generic models, no private concept IDs.
def polygon(c,p,points,color):
    coordinates=" ".join(f"{x:.3f},{y:.3f}" for x,y in (p.xy(a,b) for a,b in points))
    c.items.append(f'<polygon points="{coordinates}" fill="{color}" fill-opacity="0.18"/>')

def signed_impulse(t):
    if 0<=t<=1:return 2*t
    if 1<t<=2:return 4-2*t
    if 2<t<=3:return 2-t
    if 3<t<=4:return t-4
    return 0.0

def angular_energy(omega):return omega**2  # I_z=2 kg m²
def velocity_boost(beta,b=.6):return (beta-b)/(1-b*beta)
def shm_components(t):return math.cos(t),-math.sin(t),-math.cos(t)
def shm_energy(t):return math.sin(t)**2,math.cos(t)**2

def damped_response(t,z):
    if z<0:raise ValueError("damping must be nonnegative")
    if z==1:return (1+t)*math.exp(-t)
    if z<1:
        d=math.sqrt(1-z*z)
        return math.exp(-z*t)*(math.cos(d*t)+z/d*math.sin(d*t))
    d=math.sqrt(z*z-1)
    r1=-1/(z+d);r2=-z-d
    return (-r2*math.exp(r1*t)+r1*math.exp(r2*t))/(r1-r2)

def example_potential(x):return .5*x*x+.25*x**3+.1*x**4
def smooth_accel(t):
    if t<=1:return 0.
    if t>=2:return 2.
    return 1-math.cos(math.pi*(t-1))
def smooth_jerk(t):
    return math.pi*math.sin(math.pi*(t-1)) if 1<t<2 else 0.
def decel_v(t):return 4-t
def decel_x(t):return 2+4*t-.5*t*t
def spatial_accel(x):return -x
def spatial_v2(x):return 4-x*x
def friction_example(f):
    return f if 0<=f<=1 else .7

def fig_impulse():
    c=Canvas("角冲量：力矩的有向时间积分")
    p=Plot(0,4.4,-1.4,2.5,88,552,95,270)
    polygon(c,p,[(0,0),(1,2),(2,0)],A)
    polygon(c,p,[(2,0),(3,-1),(4,0)],B)
    axes(c,p,[(i,str(i)) for i in range(5)],[(-1,'−1'),(0,'0'),(1,'1'),(2,'2')],"t / s","τ_z / (N·m)",True)
    c.path([p.xy(0,0),p.xy(1,2),p.xy(2,0)],A,2.8)
    c.path([p.xy(2,0),p.xy(3,-1),p.xy(4,0)],B,2.8)
    legend(c,100,61,A,"正角冲量 +2")
    legend(c,350,61,B,"负角冲量 −1")
    c.text(520,120,"同一固定轴",14,'end')
    footer(c,"ΔL_z = ∫τ_z dt = 1 N·m·s；力矩不是角动量。")
    return c.finish()

def fig_rot_work():
    c=Canvas("转动功与转动动能")
    p=Plot(0,3.25,-1.5,2.5,70,288,100,270)
    q=Plot(0,2.1,0,4.6,380,580,100,270)
    polygon(c,p,[(0,0),(0,2),(2,2),(2,0)],A)
    polygon(c,p,[(2,0),(2,-1),(3,-1),(3,0)],B)
    axes(c,p,[(i,str(i)) for i in range(4)],[(-1,'−1'),(0,'0'),(1,'1'),(2,'2')],"θ / rad","τ_z / (N·m)",True)
    axes(c,q,[(0,'0'),(1,'1'),(2,'2')],[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4')],"ω / (rad/s)","K / J")
    c.line(p.xy(0,2),p.xy(2,2),A,3)
    c.line(p.xy(2,-1),p.xy(3,-1),B,3)
    c.line(p.xy(2,2),p.xy(2,-1),width=1,dash=True)
    c.text(177,61,"净功：4−1=3 J",15,'middle')
    c.text(480,61,"I_z = 2 kg·m²",15,'middle')
    q.curve(c,lambda x:(x,angular_energy(x)),0,2.1,A)
    pt=q.xy(math.sqrt(3),3)
    c.line(q.xy(0,3),pt,width=1,dash=True)
    c.line(q.xy(math.sqrt(3),0),pt,width=1,dash=True)
    c.circle(pt,3,A,1,True)
    footer(c,"固定惯性轴、I_z 恒定；由静止出发，末态 K = 3 J。")
    return c.finish()

def fig_velocity_boost():
    c=Canvas("共线速度的洛伦兹变换")
    p=Plot(-1,1,-1.75,1.25,86,554,95,270)
    axes(c,p,[(-1,'−1'),(-.5,'−0.5'),(0,'0'),(.5,'0.5'),(1,'1')],[(-1,'−1'),(0,'0'),(1,'1')],"β = u/c","β′ = u′/c",True)
    p.curve(c,lambda x:(x,velocity_boost(x)),-1,1,A)
    p.curve(c,lambda x:(x,x-.6),-1,1,B)
    for v in (-1,1):c.circle(p.xy(v,v),3,A,1,True)
    legend(c,85,61,A,"相对论：(β−0.6)/(1−0.6β)")
    legend(c,393,61,B,"经典：β−0.6")
    c.text(151,111,"光速端点不变",14)
    footer(c,"参考系速度 v=0.6c；只有两速度均远小于 c 才用经典近似。")
    return c.finish()

def fig_friction_threshold():
    c=Canvas("静摩擦自适应与滑动阈值")
    p=Plot(0,1.8,0,1.25,70,320,100,270)
    axes(c,p,[(0,'0'),(.5,'0.5'),(1,'1'),(1.5,'1.5')],[(0,'0'),(.7,'0.7'),(1,'1')],"F / (μ_s N)","f / (μ_s N)")
    c.line(p.xy(0,0),p.xy(1,1),A,3)
    c.circle(p.xy(1,1),3,A,1,True)
    c.line(p.xy(1,.7),p.xy(1.8,.7),B,3)
    c.circle(p.xy(1,.7),3,B,1)
    c.line(p.xy(1,0),p.xy(1,1),width=1,dash=True)
    c.text(195,61,"水平箱体：逐渐增大推力",15,'middle')
    c.text(128,149,"静摩擦",14,'middle')
    c.text(271,150,"滑动",14,'middle')
    c.text(488,61,"加速传送带",15,'middle')
    c.rect(382,235,216,22)
    c.line((395,246),(565,246),B,2.5,True)
    c.rect(453,179,73,56,A)
    c.line((489,171),(565,171),A,3,True)
    c.text(531,159,"a",15)
    c.line((489,233),(570,233),INK,2.5,True)
    c.text(545,217,"f_s",15)
    c.text(489,285,"不相对滑动，静摩擦向右",14,'middle')
    footer(c,"例取 μ_k=0.7μ_s；滑动阈值和下降幅度并非普适常数。")
    return c.finish()

def phase_ticks():
    return [(0,'0'),(math.pi/2,'π/2'),(math.pi,'π'),(3*math.pi/2,'3π/2'),(2*math.pi,'2π')]

def fig_shm_energy():
    c=Canvas("简谐振动：周期平均动能与势能")
    p=Plot(0,2*math.pi,0,1.18,86,554,95,270)
    axes(c,p,phase_ticks(),[(0,'0'),(.5,'0.5'),(1,'1')],"τ = ωt + φ","能量 / E")
    p.curve(c,lambda x:(x,shm_energy(x)[0]),0,2*math.pi,A)
    p.curve(c,lambda x:(x,shm_energy(x)[1]),0,2*math.pi,B)
    c.line(p.xy(0,1),p.xy(2*math.pi,1),INK,2.2)
    c.line(p.xy(0,.5),p.xy(2*math.pi,.5),width=1,dash=True)
    legend(c,74,61,A,"动能 sin²τ")
    legend(c,253,61,B,"势能 cos²τ")
    legend(c,440,61,INK,"总能量")
    footer(c,"无阻尼；完整周期内 ⟨E_k⟩ = ⟨E_p⟩ = E/2。")
    return c.finish()

def fig_damping():
    c=Canvas("自由振动：三种阻尼响应")
    p=Plot(0,10,-.65,1.2,86,554,95,270)
    axes(c,p,[(0,'0'),(2,'2'),(4,'4'),(6,'6'),(8,'8'),(10,'10')],[(-.5,'−0.5'),(0,'0'),(.5,'0.5'),(1,'1')],"τ = ω₀t","x / A",True)
    for z,color in ((.2,A),(1,B),(2,G)):
        p.curve(c,lambda x:(x,damped_response(x,z)),0,10,color,n=240)
    legend(c,72,61,A,"欠阻尼 ζ=0.2")
    legend(c,265,61,B,"临界 ζ=1")
    legend(c,443,61,G,"过阻尼 ζ=2")
    footer(c,"同一初值 x(0)=A、v(0)=0；临界为最快的非振荡回归。")
    return c.finish()

def fig_local_potential():
    c=Canvas("稳定平衡点附近的二次势近似")
    p=Plot(-2,2,0,6,84,554,95,270)
    polygon(c,p,[(-.45,0),(-.45,6),(.45,6),(.45,0)],G)
    axes(c,p,[(-2,'−2'),(-1,'−1'),(0,'0'),(1,'1'),(2,'2')],[(0,'0'),(2,'2'),(4,'4'),(6,'6')],"归一化位移 ξ","归一化势能 U")
    p.curve(c,lambda x:(x,example_potential(x)),-2,2,A)
    p.curve(c,lambda x:(x,.5*x*x),-2,2,B)
    c.circle(p.xy(0,0),3,INK,1,True)
    legend(c,70,61,A,"示例势：ξ²/2+ξ³/4+ξ⁴/10")
    legend(c,390,61,B,"二次近似 ξ²/2")
    c.text(319,124,"局部近似区",14,'middle')
    footer(c,"极小值 ξ=0，U′=0、U″>0；超出邻域须保留高阶项。")
    return c.finish()

def fig_mass_response():
    c=Canvas("惯性质量：合力与加速度的斜率")
    p=Plot(0,4.2,0,8.6,86,554,95,270)
    axes(c,p,[(i,str(i)) for i in range(5)],[(0,'0'),(2,'2'),(4,'4'),(6,'6'),(8,'8')],"a / (m/s²)","F_net / N")
    p.curve(c,lambda x:(x,x),0,4.2,A)
    p.curve(c,lambda x:(x,2*x),0,4.2,B)
    c.line(p.xy(0,4),p.xy(4,4),width=1,dash=True)
    for a,color in ((2,B),(4,A)):
        c.line(p.xy(a,0),p.xy(a,4),width=1,dash=True)
        c.circle(p.xy(a,4),3,color,1,True)
    legend(c,130,61,A,"m=1 kg")
    legend(c,360,61,B,"m=2 kg")
    c.text(125,174,"同一合力 4 N",14)
    footer(c,"恒质量、经典惯性系；同一合力下质量加倍，加速度减半。")
    return c.finish()

def fig_jerk():
    c=Canvas("急动度：加速度的时间变化率")
    p=Plot(0,3,0,2.5,74,283,100,270)
    q=Plot(0,3,0,3.5,378,587,100,270)
    ticks=[(i,str(i)) for i in range(4)]
    axes(c,p,ticks,[(0,'0'),(1,'1'),(2,'2')],"t / s","a / (m/s²)")
    axes(c,q,ticks,[(0,'0'),(1,'1'),(2,'2'),(3,'3')],"t / s","j / (m/s³)")
    p.curve(c,lambda x:(x,smooth_accel(x)),0,3,A,n=180)
    q.curve(c,lambda x:(x,smooth_jerk(x)),0,3,B,n=180)
    c.line(p.xy(1,0),p.xy(1,2),width=1,dash=True)
    c.line(p.xy(1,2),p.xy(3,2),width=1,dash=True)
    c.text(179,61,"平滑加速度过渡",15,'middle')
    c.text(483,61,"j = da/dt",15,'middle')
    c.text(183,119,"突变对照",14,'middle')
    c.text(548,145,"有限峰值",14,'middle')
    footer(c,"虚线突变处无普通导数；匀加速段 j=0，即使 a≠0。")
    return c.finish()

def fig_constant_acceleration():
    c=Canvas("一维匀加速运动：速度积分得位置")
    p=Plot(0,3,0,4.5,74,283,100,270)
    q=Plot(0,3,0,11,378,587,100,270)
    ticks=[(i,str(i)) for i in range(4)]
    polygon(c,p,[(0,0),(0,4),(3,1),(3,0)],A)
    axes(c,p,ticks,[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4')],"t / s","v / (m/s)")
    axes(c,q,ticks,[(0,'0'),(2,'2'),(4,'4'),(6,'6'),(8,'8'),(10,'10')],"t / s","x / m")
    p.curve(c,lambda x:(x,decel_v(x)),0,3,A)
    q.curve(c,lambda x:(x,decel_x(x)),0,3,B)
    c.text(179,61,"v = 4−t",15,'middle')
    c.text(483,61,"x = 2+4t−t²/2",15,'middle')
    c.text(167,226,"面积 7.5 m",14,'middle')
    c.circle(q.xy(0,2),3,B,1,True);c.circle(q.xy(3,9.5),3,B,1,True)
    c.text(561,111,"9.5",14,'end')
    footer(c,"示例采用 SI；a=−1 m/s²、x₀=2 m，位移为速度的有向积分。")
    return c.finish()

def fig_spatial_accel():
    c=Canvas("位置依赖加速度：有向积分求速率")
    p=Plot(0,2,-2.3,.35,74,283,100,270)
    q=Plot(0,2,0,4.5,378,587,100,270)
    ticks=[(0,'0'),(1,'1'),(2,'2')]
    polygon(c,p,[(0,0),(1,-1),(1,0)],A)
    axes(c,p,ticks,[(-2,'−2'),(-1,'−1'),(0,'0')],"x / m","a / (m/s²)",True)
    axes(c,q,ticks,[(0,'0'),(1,'1'),(2,'2'),(3,'3'),(4,'4')],"x / m","v² / (m²/s²)")
    p.curve(c,lambda x:(x,spatial_accel(x)),0,2,A)
    q.curve(c,lambda x:(x,spatial_v2(x)),0,2,B)
    c.line(p.xy(1,0),p.xy(1,-1),width=1,dash=True)
    c.circle(q.xy(1,3),3,B,1,True);c.circle(q.xy(2,0),3,B,1,True)
    c.text(178,61,"a(x)=−x（SI）",15,'middle')
    c.text(482,61,"v²=4−x²（SI）",15,'middle')
    c.text(143,232,"阴影：−0.5 m²/s²",13,'middle')
    c.text(518,256,"转向点 v=0",14,'middle')
    footer(c,"a=−(1 s⁻²)x，v₀=2 m/s；v² 不定速度符号，换向须分段。")
    return c.finish()

def fig_shm_phase():
    c=Canvas("简谐运动：位移、速度与加速度")
    p=Plot(0,2*math.pi,-1.2,1.2,86,554,95,270)
    axes(c,p,phase_ticks(),[(-1,'−1'),(0,'0'),(1,'1')],"τ = ωt + φ","归一化值",True)
    for i,color in enumerate((A,B,G)):
        p.curve(c,lambda x:(x,shm_components(x)[i]),0,2*math.pi,color)
    legend(c,55,61,A,"x/A = cosτ")
    legend(c,236,61,B,"v/(ωA) = −sinτ")
    legend(c,433,61,G,"a/(ω²A) = −cosτ")
    footer(c,"转折点 v=0、|a| 最大；平衡点 a=0、|v| 最大。v²=ω²(A²−x²)。")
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
    "static-sample-101":fig_impulse,
    "static-sample-102":fig_rot_work,
    "static-sample-103":fig_velocity_boost,
    "static-sample-104":fig_friction_threshold,
    "static-sample-105":fig_shm_energy,
    "static-sample-106":fig_damping,
    "static-sample-107":fig_local_potential,
    "static-sample-108":fig_mass_response,
    "static-sample-109":fig_jerk,
    "static-sample-110":fig_constant_acceleration,
    "static-sample-111":fig_spatial_accel,
    "static-sample-112":fig_shm_phase,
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
