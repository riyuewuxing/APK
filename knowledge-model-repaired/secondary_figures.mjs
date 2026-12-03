function makeSecondary(){
 const ink="currentColor",blue="#2563EB",amber="#B66A12",green="#059669",red="#DC2626",violet="#7C3AED",cyan="#0891B2";
 const n=x=>String(Math.round(x*1000)/1000),esc=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
 const c0=title=>{let a=[];return {
 t:(x,y,s,size=14,anchor="start")=>a.push(`<text x="${n(x)}" y="${n(y)}" font-size="${size}" text-anchor="${anchor}" fill="${ink}">${esc(s)}</text>`),
 l:(x,y,X,Y,c=ink,w=2,d=false,ar=false)=>a.push(`<line x1="${n(x)}" y1="${n(y)}" x2="${n(X)}" y2="${n(Y)}" stroke="${c}" stroke-width="${w}"${d?' stroke-dasharray="5 5"':""}${ar?' marker-end="url(#arr)"':""}/>`),
 p:(pts,c=ink,w=2,d=false)=>a.push(`<path d="${pts.map(([x,y],i)=>(i?"L":"M")+n(x)+" "+n(y)).join(" ")}" stroke="${c}" stroke-width="${w}" fill="none" stroke-linejoin="round" stroke-linecap="round"${d?' stroke-dasharray="5 5"':""}/>`),
 q:(d,col=ink,w=2,fill="none",dash=false)=>a.push(`<path d="${d}" stroke="${col}" stroke-width="${w}" fill="${fill}"${dash?' stroke-dasharray="5 5"':""}/>`),
 o:(x,y,r,c=ink,solid=true)=>a.push(`<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" stroke="${c}" stroke-width="1.5" fill="${solid?c:"none"}"/>`),
 rect:(x,y,w,h,c=ink)=>a.push(`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" stroke="${c}" stroke-width="1.6" fill="none" rx="3"/>`),
 done:()=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" role="img"><title>${esc(title)}</title><defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10Z" fill="currentColor"/></marker></defs>${a.join("")}</svg>`}};
 const sample=(a,b,N,f)=>Array.from({length:N+1},(_,i)=>f(a+(b-a)*i/N));
 function plot(c,x0,x1,y0,y1,l,r,t,b){const X=x=>l+(x-x0)/(x1-x0)*(r-l),Y=y=>b-(y-y0)/(y1-y0)*(b-t);c.l(l,b,r+8,b,ink,1.4,false,true);c.l(l,b,l,t-8,ink,1.4,false,true);return{X,Y,curve:(fn,col,w=2.4,d=false)=>{let pts=[];for(const x of sample(x0,x1,360,x=>x)){let y=fn(x);if(Number.isFinite(y)&&y>=y0-1e-10&&y<=y1+1e-10)pts.push([X(x),Y(y)]);else{if(pts.length>1)c.p(pts,col,w,d);pts=[]}}if(pts.length>1)c.p(pts,col,w,d)},xt:(x,s)=>{c.l(X(x),b,X(x),b+4);c.t(X(x),b+18,s,11,"middle")},yt:(y,s)=>{c.l(l-4,Y(y),l,Y(y));c.t(l-7,Y(y)+4,s,11,"end")}}}
 const fixtures={},checks=[];const save=(id,c,data)=>{fixtures[id]={svg:c.done(),aspect_ratio:1.7778};checks.push({id,...data})};
 const sinc=x=>Math.abs(x)<1e-10?1:Math.sin(x)/x;
 // Grating: complete missing order and resolving power panels.
 {const c=c0("Grating missing order and Rayleigh resolution");c.t(320,27,"光栅：缺级与 Rayleigh 分辨",20,"middle");
 const N=6,ratio=3,G=x=>sinc(Math.PI*x/ratio)**2*(Math.abs(Math.sin(Math.PI*x))<1e-10?1:(Math.sin(N*Math.PI*x)/(N*Math.sin(Math.PI*x)))**2),p=plot(c,-3.2,3.2,0,1.06,46,296,86,264);
 c.t(167,60,"① 单缝包络与多缝峰",14,"middle");p.curve(G,blue,2);p.curve(x=>sinc(Math.PI*x/ratio)**2,amber,1.4,true);for(const x of [-3,0,3])p.xt(x,String(x));p.yt(0,"0");p.yt(1,"1");c.o(p.X(3),p.Y(0),3,red);c.t(p.X(3)-8,p.Y(0)-15,"缺级",12,"end");c.t(166,305,"s=d sinθ/λ；N=6，d/a=3",12,"middle");
 let q=plot(c,-1.5,2.5,0,1.08,367,602,86,264);c.t(484,60,"② 主峰与第一零点",14,"middle");
 const narrow=u=>sinc(Math.PI*u)**2;q.curve(narrow,blue,2.1);q.curve(u=>narrow(u-1),red,2.1,true);for(let x of [-1,0,1,2])q.xt(x,String(x));q.yt(0,"0");q.yt(1,"1");c.l(q.X(0),q.Y(0),q.X(0),q.Y(1),blue,1,true);c.l(q.X(1),q.Y(0),q.X(1),q.Y(1),red,1,true);c.t(485,305,"u=N(s−m)，相邻峰距=1",12,"middle");c.t(320,342,"相同级次 m 的近邻波长：Δλ/λ≈1/(|m|N)，R≈|m|N",14,"middle");save("reference-t07-09",c,{model:"grating",missing:G(3),central:G(0),rayleigh_zero:narrow(1),peak:narrow(0)});}
 // Fresnel both directions; equal index boundary.
 {const c=c0("Fresnel reflectance and total internal reflection");c.t(320,27,"Fresnel：Brewster 角与全反射",20,"middle");
 const f=(d,a,b)=>{if(a===b)return[0,0];let th=d*Math.PI/180,s=a/b*Math.sin(th);if(s>=1)return[1,1];let u=Math.cos(th),v=Math.sqrt(1-s*s);return[((a*u-b*v)/(a*u+b*v))**2,((b*u-a*v)/(b*u+a*v))**2]};
 for(const [a,b,l,r] of [[1,1.5,50,294],[1.5,1,370,603]]){let p=plot(c,0,90,0,1.06,l,r,86,265),B=Math.atan(b/a)*180/Math.PI;c.t((l+r)/2,60,`n₁=${a} → n₂=${b}`,14,"middle");p.curve(x=>f(x,a,b)[0],blue);p.curve(x=>f(x,a,b)[1],red,2.3,true);for(let x of [0,30,60,90])p.xt(x,String(x));p.yt(0,"0");p.yt(1,"1");c.o(p.X(B),p.Y(0),3,green);c.t(p.X(B),p.Y(0)-13,`θB=${B.toFixed(1)}°`,11,"middle");if(a>b){let C=Math.asin(b/a)*180/Math.PI;c.l(p.X(C),p.Y(0),p.X(C),p.Y(1),amber,1.3,true);c.t(p.X(C)+9,p.Y(.75),`θc=${C.toFixed(1)}°`,11);c.t(p.X(73),p.Y(.9),"全反射",12,"middle")}c.t((l+r)/2,305,"θi（度）",12,"middle")}
 c.t(320,330,"蓝实线 Rₛ；红虚线 Rₚ；同折射率无界面反射",13,"middle");c.t(320,348,"无吸收、各向同性、非磁介质",12,"middle");save("reference-t07-10",c,{model:"fresnel",equal_index:f(90,1,1),brewster:f(Math.atan(1.5)*180/Math.PI,1,1.5),tir:f(50,1.5,1)});}
 // Seesaw stable eigenvalues and explicit axis ticks.
 {const c=c0("Type-I seesaw eigenvalue scaling");c.t(320,27,"I 型 Seesaw：轻重本征质量",20,"middle");
 const mD=100,e=M=>{const hi=.5*M+.5*Math.hypot(M,2*mD);return[-mD*mD/hi,hi]},p=plot(c,9,15,-12,16,94,591,75,272);
 p.curve(x=>Math.log10(e(10**x)[1]),red);p.curve(x=>Math.log10(Math.abs(e(10**x)[0])),blue);p.curve(()=>2,amber,1.4,true);
 for(let x of [9,10,11,12,13,14,15])p.xt(x,String(x));for(let y of [-10,-5,0,5,10,15])p.yt(y,String(y));c.t(94,54,"log₁₀(|m|/GeV)",13);c.t(588,309,"log₁₀(MR/GeV)",13,"end");
 c.t(441,81,"重态 ≈ MR",13,"middle");c.t(417,155,"mD=100 GeV",13,"middle");c.t(301,227,"轻态 ≈ mD²/MR",13,"middle");let x=14,y=Math.log10(Math.abs(e(1e14)[0]));c.o(p.X(x),p.Y(y),4,blue);c.t(p.X(x)-8,p.Y(y)-12,"0.1 eV",12,"end");c.t(320,340,"m₋m₊=−mD²；物理质量为 |m₋|、m₊（实一代模型）",14,"middle");save("reference-t07-11",c,{model:"seesaw",eigenvalues:e(1e14),det:e(1e14)[0]*e(1e14)[1]});}
 // BW with elastic Argand circle and unitarity, not general inelastic optical theorem.
 {const c=c0("Breit-Wigner and elastic partial wave Argand circle");c.t(320,27,"Breit–Wigner：线形与弹性幺正性",20,"middle");
 const a=x=>[-2*x/(1+4*x*x),1/(1+4*x*x)],p=plot(c,-3,3,0,1.08,52,294,86,264);c.t(174,60,"① |a|² 共振线形",14,"middle");p.curve(x=>a(x)[1],violet);for(let x of [-3,0,3])p.xt(x,String(x));p.yt(0,"0");p.yt(1,"1");let xL=p.X(-.5),xR=p.X(.5),y=p.Y(.5);c.l(xL,y,xR,y,green,2);c.o(xL,y,3,green);c.o(xR,y,3,green);c.t((xL+xR)/2,y-12,"FWHM=Γ",12,"middle");c.t(174,305,"x=(E−M)/Γ",13,"middle");
 c.t(485,60,"② 单通道弹性 Argand 圆",14,"middle");let ox=485,oy=264,s=164,X=u=>ox+s*u,Y=v=>oy-s*v;c.l(X(-.65),Y(0),X(.65),Y(0),ink,1.4,false,true);c.l(X(0),Y(0),X(0),Y(1.1),ink,1.4,false,true);c.o(X(0),Y(.5),s*.5,blue,false);c.o(X(0),Y(1),4,red);c.o(X(-.5),Y(.5),3,green);c.o(X(.5),Y(.5),3,green);c.t(X(.65),Y(0)+17,"Re a",12,"end");c.t(X(0)+8,Y(1.1)+2,"Im a",12);c.t(X(.48),Y(.5)-12,"x=−½",11,"middle");c.t(X(-.48),Y(.5)-12,"x=+½",11,"middle");c.t(485,305,"Im a=|a|²",13,"middle");
 c.t(320,342,"a=−1/(2x+i)；孤立、纯弹性、无背景相位的归一化例",14,"middle");save("reference-t07-12",c,{model:"bw",halfs:[a(-.5),a(.5)],peak:a(0),unitarity:sample(-3,3,40,x=>{let [r,i]=a(x);return Math.abs(i-r*r-i*i)}).reduce((a,b)=>Math.max(a,b),0)});}
 // Wilson: pure area vs hypothetical perimeter terms, crossing not a physical threshold.
 {const c=c0("Wilson contour scaling in two idealized regimes");c.t(320,27,"Wilson 圈：面积项与周长项",20,"middle");
 c.t(151,65,"矩形轮廓 C",14,"middle");c.rect(70,105,162,124,blue);c.t(151,165,"A=RT",17,"middle");c.t(151,188,"P=2(R+T)",14,"middle");c.t(151,250,"R",13,"middle");c.t(52,171,"T",13,"end");c.t(151,282,"方形 R=T=L",13,"middle");
 let p=plot(c,0,5,0,6.5,319,600,85,265);p.curve(L=>.22*L*L,blue);p.curve(L=>1.1*L,amber,2.2,true);for(let x of [0,1,2,3,4,5])p.xt(x,String(x));for(let y of [0,2,4,6])p.yt(y,String(y));c.t(319,66,"−ln ⟨W⟩（示意）",12);c.t(425,98,"蓝：σL²",13);c.t(425,121,"橙虚线：4μL",13);c.t(597,306,"L（任意单位）",13,"end");
 c.t(320,327,"两曲线为独立理想标度，交点不是普适弦断裂阈值",13,"middle");c.t(320,348,"纯禁闭规范理论面积律：T→∞ 时 V(R)≈σR",13,"middle");save("reference-t07-13",c,{model:"wilson",scaling:"independent idealized area/perimeter, no physical crossover claimed"});}
 // Wave11 - steepest descent.
 {const c=c0("Local Gaussian saddle");c.t(320,27,"最速下降：复平面局部高斯鞍点",20,"middle");let ox=199,oy=180,s=78,X=x=>ox+s*x,Y=y=>oy-s*y;
 c.l(X(-1.75),oy,X(1.75),oy,ink,1.4,false,true);c.l(ox,Y(-1.5),ox,Y(1.5),ink,1.4,false,true);c.t(X(1.75)+3,oy+19,"Re z",12);c.t(ox+9,Y(1.5),"Im z",12);
 for(let k of [.45,.9]){for(let sg of [-1,1]){c.p(sample(-1.07,1.07,80,y=>[X(sg*Math.sqrt(y*y+k)),Y(y)]),blue,1.2,true);c.p(sample(-1.07,1.07,80,x=>[X(x),Y(sg*Math.sqrt(x*x+k))]),amber,1.2,true)}}
 c.l(ox,oy,X(-1.55),oy,green,3,false,true);c.l(ox,oy,X(1.55),oy,green,3,false,true);c.l(ox,Y(-1.35),ox,Y(1.35),red,2,true);c.o(ox,oy,4,ink);
 c.t(460,77,"φ(z)=−z²/2",18,"middle");c.t(460,111,"Re φ=(y²−x²)/2",15,"middle");c.t(460,139,"Im φ=−xy",15,"middle");c.t(460,182,"实轴：下降方向",15,"middle");c.t(460,211,"虚轴：上升方向",15,"middle");c.t(460,254,"双曲线：Re φ 等值线",14,"middle");c.t(320,340,"仅局部鞍点构型；原积分路径必须允许变形且不跨奇点",14,"middle");save("reference-t07-14",c,{model:"saddle",axes_orthogonal:true,phi:"-z^2/2"});}
 // Green function triangle exact boundary values.
 {const c=c0("Dirichlet Green function on interval");c.t(320,27,"Green 函数：有边界的响应与叠加",20,"middle");const G=(x,z)=>Math.min(x,z)*(1-Math.max(x,z));let p=plot(c,0,1,0,.26,48,293,85,265);c.t(171,60,"① 单位点源 ξ=0.3",14,"middle");p.curve(x=>G(x,.3),blue);for(let x of [0,.3,1])p.xt(x,String(x));p.yt(0,"0");p.yt(.2,".2");c.o(p.X(.3),p.Y(G(.3,.3)),3,blue);c.t(171,305,"G 在 ξ 处斜率跳变 −1",13,"middle");
 let q=plot(c,0,1,0,.38,365,602,85,265);c.t(483,60,"② 两源线性叠加",14,"middle");q.curve(x=>G(x,.3),blue,1.6,true);q.curve(x=>.6*G(x,.7),amber,1.6,true);q.curve(x=>G(x,.3)+.6*G(x,.7),green);for(let x of [0,.3,.7,1])q.xt(x,String(x));q.yt(0,"0");q.yt(.3,".3");c.t(483,305,"权重：1 与 0.6；绿线为总响应",12,"middle");
 c.t(320,340,"L=−d²/dx²，G=min(x,ξ)[1−max(x,ξ)]；G(0,ξ)=G(1,ξ)=0",13,"middle");save("reference-t07-15",c,{model:"green",boundaries:[G(0,.3),G(1,.3)],reciprocity:G(.2,.7)-G(.7,.2),jump:-1});}
 // D-brane endpoint and closed string T-duality.
 {const c=c0("D-brane endpoint boundary and closed-string duality");c.t(320,27,"D-brane 边界条件与 T 对偶",20,"middle");
 c.t(151,60,"① 开弦端点在 Dp-brane",14,"middle");c.l(48,195,265,195,blue,3);c.q("M86 195 C95 77 204 77 224 195",amber,3);c.o(86,195,4,red);c.o(224,195,4,red);c.t(155,217,"沿膜：Neumann",14,"middle");c.l(155,195,155,142,green,1.6,false,true);c.t(155,91,"横向：Dirichlet",12,"middle");c.t(155,250,"膜世界体维数 p+1",13,"middle");c.t(155,279,"对偶紧致方向交换 N ↔ D",12,"middle");
 c.t(471,60,"② 闭弦圆紧致化（示意）",14,"middle");c.o(394,145,44,blue,false);c.o(543,145,29,amber,false);c.l(439,145,511,145,ink,1.5,false,true);c.l(511,158,439,158,ink,1.5,false,true);c.t(394,210,"半径 R",13,"middle");c.t(543,210,"R′=α′/R",13,"middle");c.t(470,244,"(n′,w′)=(w,n)",14,"middle");c.t(470,275,"n′/R′=wR/α′",13,"middle");c.t(470,298,"w′R′/α′=n/R",13,"middle");
 c.t(320,340,"闭弦动量/绕数交换与开弦 N/D 交换是不同描述",14,"middle");save("reference-t07-16",c,{model:"T-duality",closed_string:"n'=w,w'=n,R'=alpha'/R",open_string:"N/D exchanged"});}
 // RT semicircle and actual homology region, use hatch lines not fixed light fill.
 {const c=c0("Static AdS3 Ryu-Takayanagi geodesic");c.t(320,27,"AdS₃ 静态切片：RT 测地线",20,"middle");let x0=195,z0=101,s=100,X=x=>x0+s*x,Y=z=>z0+s*z;const eps=.08,xe=Math.sqrt(1-eps*eps);
 c.l(44,z0,349,z0,ink,1.5,false,true);c.l(44,z0,44,286,ink,1.5,false,true);c.t(353,z0+5,"x",13);c.t(29,287,"z",13);c.l(X(-1),z0,X(1),z0,green,4);c.t(x0,z0-13,"边界区间 A",14,"middle");c.l(65,Y(eps),335,Y(eps),ink,1,true);
 for(let x of sample(-.9,.9,12,x=>x)){const zz=Math.sqrt(1-x*x);c.l(X(x),Y(eps),X(x),Y(zz),cyan,.8);}
 c.p(sample(Math.asin(eps),Math.PI-Math.asin(eps),140,t=>[X(Math.cos(t)),Y(Math.sin(t))]),blue,3);
 c.o(X(-xe),Y(eps),3,red);c.o(X(xe),Y(eps),3,red);c.t(x0,Y(1)+20,"γA",14,"middle");c.t(x0,Y(.47),"同调空间区域",13,"middle");
 c.t(480,77,"z>0，等比例 (x,z)",15,"middle");c.t(480,109,"x²+z²=(ℓ/2)²",16,"middle");c.t(480,151,"截止 z=ε",14,"middle");c.t(480,185,"S_A=L(γA)/(4GN)",15,"middle");c.t(480,217,"取 ℏ=1",13,"middle");c.t(480,251,"楔是空间区域的",13,"middle");c.t(480,275,"因果发展域",13,"middle");c.t(320,340,"静态半经典 AdS₃ 例；阴影线只表示空间同调区域",14,"middle");c.l(195,97,195,105,ink,1.5);c.t(195,75,"x=0",11,"middle");save("reference-t07-17",c,{model:"rt",radius:1,cutoff:eps,endpoints:[[-xe,eps],[xe,eps]],semicircle_residual:Math.abs(xe*xe+eps*eps-1)});}
 // BCFW with split shifted legs.
 {const c=c0("BCFW tree factorization");c.t(320,27,"BCFW：移位与在壳因子化",20,"middle");let L=[204,164],R=[437,164];c.o(...L,46,blue,false);c.o(...R,46,green,false);c.t(...[L[0],L[1]+6],"A_L",17,"middle");c.t(R[0],R[1]+6,"A_R",17,"middle");c.l(250,164,391,164,ink,2.5,false,true);c.t(320,151,"P_I(z*)",14,"middle");
 for(const [x,y,xx,yy,col] of [[65,82,169,134,red],[50,164,158,164,ink],[70,247,169,195,ink],[573,82,472,134,red],[589,164,483,164,ink],[570,247,472,195,ink]])c.l(x,y,xx,yy,col,2.2);
 c.t(66,72,"î(z*)",15,"middle");c.t(574,72,"ĵ(z*)",15,"middle");c.t(320,214,"P_I²(z*)=0",16,"middle");c.t(320,269,"A_n(0)=Σ_{I,h} A_L(z*) A_R(z*) / P_I²(0)",17,"middle");c.t(320,302,"移位两条腿在不同子振幅；求和包括内部态 h",14,"middle");c.t(320,339,"树级 stripped 约定；要求 A_n(z) 在无穷远消失",14,"middle");save("reference-t07-18",c,{model:"bcfw",shifted_legs:["left","right"],propagator:"P_I^2(0)",on_shell:"P_I^2(z*)=0"});}
 // Large N ribbon topology as combinatorial permutations, clear pairing lines not claiming crossing proof.
 {const c=c0("Ribbon graph permutation count");c.t(320,27,"大 N_c：双线图的拓扑计数",20,"middle");
 const sigma=[1,2,3,0],alphas=[[1,0,3,2],[2,3,0,1]],cycles=a=>{let seen=new Set(),cs=[];for(let i=0;i<4;i++)if(!seen.has(i)){let row=[],j=i;while(!seen.has(j)){seen.add(j);row.push(j+1);j=sigma[a[j]]}cs.push(row)}return cs};
 const draw=(cx,alpha,label)=>{let cy=158,r=48,P=[[cx,cy-r],[cx+r,cy],[cx,cy+r],[cx-r,cy]],col=[blue,amber];c.o(cx,cy,r,ink,false);for(let i=0;i<4;i++){c.o(...P[i],3,ink);c.t(P[i][0]+(i===1?10:i===3?-13:0),P[i][1]+(i===0?-12:i===2?19:5),String(i+1),13,"middle")}
 let pairs=[];for(let i=0;i<4;i++)if(i<alpha[i])pairs.push([i,alpha[i]]);for(let k=0;k<pairs.length;k++){let [i,j]=pairs[k],a=P[i],b=P[j];c.q(`M${a[0]} ${a[1]} Q${cx} ${cy} ${b[0]} ${b[1]}`,col[k],2.8)}
 let f=cycles(alpha),chi=1-2+f.length,g=(2-chi)/2;c.t(cx,67,label,14,"middle");c.t(cx,244,"α="+pairs.map(([i,j])=>`(${i+1}${j+1})`).join(""),14,"middle");c.t(cx,271,"σα="+f.map(x=>"("+x.join("")+")").join(""),14,"middle");c.t(cx,296,`F=${f.length}，χ=${chi}，g=${g}`,15,"middle");return{f:f.length,chi,g}};
 const a=draw(170,alphas[0],"① 配对 α：平面"),b=draw(470,alphas[1],"② 配对 α：一柄");c.t(320,326,"固定循环序 σ=(1234)，V=1、E=2，面数由 σα 的循环数给出",13,"middle");c.t(320,347,"闭合可定向真空 ribbon 图：N_c^(2−2g)；b 个边界另减 b",13,"middle");save("reference-t07-19",c,{model:"ribbon",planar:a,handle:b});}
 // MPS: periodic trace with actual closure and open boundary rank comparison.
 {const c=c0("MPS open versus periodic boundary");c.t(320,27,"矩阵乘积态 MPS：开放与周期边界",20,"middle");
 const X=[122,220,318,416,514],site=(y,i)=>{c.rect(X[i]-18,y-16,36,32,blue);c.t(X[i],y+5,"A",14,"middle");c.l(X[i],y-16,X[i],y-39,green,1.8);c.t(X[i],y-48,"s"+(i+1),12,"middle")};
 c.t(22,75,"开放 OBC",14);for(let i=0;i<5;i++){if(i<4)c.l(X[i]+18,126,X[i+1]-18,126,ink,2);site(126,i)}c.l(72,126,104,126);c.l(532,126,568,126);c.t(65,147,"1",12);c.t(571,147,"1",12);c.l(270,99,270,154,red,1.6,true);c.t(272,167,"单切口：rank≤χ",12,"middle");
 c.t(22,207,"周期 PBC",14);for(let i=0;i<5;i++){if(i<4)c.l(X[i]+18,245,X[i+1]-18,245,ink,2);site(245,i)}c.q("M104 245 H69 V282 H571 V245 H532",violet,2);c.l(270,220,270,288,red,1.5,true);c.t(320,306,"闭环 trace；连续区域切两条虚键：rank≤χ²",13,"middle");c.t(320,341,"每个物理腿为 sᵢ；相邻虚指标维数不超过 χ",14,"middle");save("reference-t07-20",c,{model:"mps",obc_cut:1,pbc_cut:2,bounds:["chi","chi^2"]});}
 // EP parameter circle nonzero r and eigenvalue sheets after one and two circuits.
 {const c=c0("Exceptional point eigenvalue monodromy");c.t(320,27,"异常点：平方根分支的交换",20,"middle");
 c.t(157,60,"① 参数平面 z",14,"middle");let cx=155,cy=170,r=72;c.l(54,cy,261,cy,ink,1.4,false,true);c.l(cx,268,cx,73,ink,1.4,false,true);c.o(cx,cy,r,blue,false);c.o(cx,cy,4,red);c.o(cx+r,cy,4,blue);c.t(cx+7,cy+17,"EP",12);c.t(cx+r+6,cy-10,"z=r",12);c.t(258,cy+17,"Re z",11,"end");c.t(cx+8,82,"Im z",11);c.l(cx-9,cy-r,cx-30,cy-r+5,blue,1.8,false,true);c.t(cx,281,"r>0：路径不经过 EP",13,"middle");
 c.t(474,60,"② Re λ/√r 随 θ 连续变化",14,"middle");let p=plot(c,0,4*Math.PI,-1.1,1.1,340,600,86,264);p.curve(t=>Math.cos(t/2),blue);p.curve(t=>-Math.cos(t/2),amber,2.2,true);for(let [x,l] of [[0,"0"],[Math.PI,"π"],[2*Math.PI,"2π"],[3*Math.PI,"3π"],[4*Math.PI,"4π"]])p.xt(x,l);p.yt(-1,"−1");p.yt(1,"1");c.l(p.X(2*Math.PI),p.Y(-1),p.X(2*Math.PI),p.Y(1),ink,1,true);c.t(474,305,"一周交换；两周恢复",13,"middle");
 c.t(320,330,"H=[[0,1],[z,0]]，λ±=±√r e^(iθ/2)；Re 相交不等于简并",13,"middle");c.t(320,348,"z=0 才发生缺陷简并；此图不声称动态绝热跟随",12,"middle");save("reference-t07-21",c,{model:"ep",loop_radius:1,one_loop_exchange:true,two_loop_restore:true,degenerate_only_zero:true});}
 return{fixtures,checks};
}
console.log(JSON.stringify(makeSecondary(),null,2));
