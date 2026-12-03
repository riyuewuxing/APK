"""Portable mathematical reference kernels for isolated physics diagram validation.
No application data, UI dependencies, or file-system assumptions.
Conventions are explicit; invalid physical domains are rejected, not clamped.
"""
from __future__ import annotations
import math
import cmath

def _finite(*args):
    if not all(math.isfinite(x) for x in args):
        raise ValueError("nonfinite parameter")

def _positive(*args):
    _finite(*args)
    if not all(x>0 for x in args):
        raise ValueError("positive parameter required")

def film_reflectance(n0, n1, n2, optical_thickness):
    """Normal incidence, real positive refractive indices, lossless coherent film.
    optical_thickness = n1*d/lambda0; exact Airy amplitude sum.
    """
    _positive(n0,n1,n2); _finite(optical_thickness)
    if optical_thickness<0: raise ValueError("negative thickness")
    r01=(n0-n1)/(n0+n1); r12=(n1-n2)/(n1+n2)
    phase=cmath.exp(4j*math.pi*optical_thickness)
    return abs((r01+r12*phase)/(1+r01*r12*phase))**2

def film_phase(n,d,cos_r,lambda0,reflection_phase=0):
    _positive(n,lambda0); _finite(d,cos_r,reflection_phase)
    if d<0 or not 0<=cos_r<=1: raise ValueError("film geometry")
    return 4*math.pi*n*d*cos_r/lambda0+reflection_phase

def two_beam_relative_intensity(delta, amplitude_ratio=1):
    """Two-beam approximation normalized by constructive maximum; not absolute R."""
    _finite(delta,amplitude_ratio)
    if amplitude_ratio<0: raise ValueError("negative amplitude ratio")
    return abs(1+amplitude_ratio*cmath.exp(1j*delta))**2/(1+amplitude_ratio)**2

def sinc(x):
    return 1.0 if abs(x)<1e-12 else math.sin(x)/x

def grating_intensity(theta,N,a,d,lambda0):
    """Normalized Fraunhofer pattern, identical uniformly illuminated slits."""
    _positive(a,d,lambda0); _finite(theta)
    if type(N) is not int or N<1 or a>d or abs(theta)>math.pi/2: raise ValueError("grating domain")
    s=math.sin(theta)
    u=math.pi*a*s/lambda0; v=math.pi*d*s/lambda0
    # Reduce phase modulo pi to evaluate ratio accurately near principal peaks.
    w=math.remainder(v,math.pi)
    multi=(sinc(N*w)/sinc(w))**2
    return sinc(u)**2*multi

def resolving_power(m,N,d,lambda0):
    _positive(d,lambda0)
    if type(m) is not int or type(N) is not int or m==0 or N<1 or abs(m)*lambda0>=d:
        raise ValueError("nonzero propagating non-grazing order required")
    return abs(m)*N

def abbe_image_distance(n1,n2,R,d_o):
    """Light travels +x; real object d_o>0, virtual object d_o<0;
    image d_i>0 on transmitted side; R>0 when center is to right.
    R or object at infinity allowed; focal case returns infinity.
    """
    _positive(n1,n2)
    if math.isnan(R) or math.isnan(d_o) or R==0 or d_o==0: raise ValueError("distance domain")
    c=(n2-n1)/R; o=n1/d_o; rhs=c-o
    if abs(rhs)<=1e-14*max(abs(c),abs(o),1e-300): return math.inf
    return n2/rhs

def spherical_ray_intercept(n1,n2,R,d_o,h):
    """Exact meridional Snell refraction for a real on-axis object, finite R.
    Return x-coordinate at image-axis intersection, or None for TIR.
    """
    _positive(n1,n2,d_o); _finite(R,h)
    if R==0 or abs(h)>=abs(R): raise ValueError("height outside front surface")
    if h==0: return abbe_image_distance(n1,n2,R,d_o)
    # Rationalized sag avoids cancellation for small h.
    x_s=h*h/(R+math.copysign(math.sqrt(R*R-h*h),R))
    if x_s+d_o<=0: raise ValueError("nonforward incident ray")
    normal=-math.asin(h/R)
    inc=math.atan2(h,x_s+d_o); t=inc-normal
    if abs(t)>=math.pi/2: raise ValueError("back-facing incidence")
    sin_t=n1/n2*math.sin(t)
    if abs(sin_t)>1: return None
    out=normal+math.asin(sin_t)
    if abs(out)>=math.pi/2: raise ValueError("nonforward refracted ray")
    return math.inf if abs(math.tan(out))<1e-14 else x_s-h/math.tan(out)

def fresnel(theta,n1=1.0,n2=1.5):
    """Lossless, isotropic, nonmagnetic; theta in [0,pi/2].
    Equal-index grazing is the continuous zero-reflection limit.
    """
    _positive(n1,n2); _finite(theta)
    if not 0<=theta<=math.pi/2: raise ValueError("incidence angle")
    if n1==n2: return 0.0,0.0
    sin_t=n1/n2*math.sin(theta)
    if sin_t>=1: return 1.0,1.0
    ci=math.cos(theta); ct=math.sqrt(max(0,1-sin_t*sin_t))
    return ((n1*ci-n2*ct)/(n1*ci+n2*ct))**2,((n2*ci-n1*ct)/(n2*ci+n1*ct))**2

def running_alpha(t,alpha0,b,perturbative_limit=None):
    """d alpha/dt=b alpha^2/(2pi), t=ln(mu/mu0).
    Never continue through one-loop pole or fake a saturation plateau.
    Optional perturbative cutoff is a modeling choice, not a physical pole.
    """
    _positive(alpha0); _finite(t,b)
    denom=1-b*alpha0*t/(2*math.pi)
    if denom<=1e-14: raise ValueError("at or beyond one-loop pole")
    result=alpha0/denom
    if perturbative_limit is not None:
        _positive(perturbative_limit)
        if result>perturbative_limit: raise ValueError("outside chosen perturbative interval")
    return result

def seesaw(mD,MR):
    """Real one-generation symmetric mass matrix; MR>0.
    Signed eigenvalues, physical masses are their absolute values.
    """
    _positive(MR); _finite(mD)
    hi=MR/2+math.hypot(MR/2,mD)
    lo=-mD*(mD/hi)
    return lo,hi

def bw_amplitude(E,M,Gamma):
    """Dimensionless isolated purely elastic partial wave without background phase."""
    _positive(Gamma); _finite(E,M)
    x=(E-M)/Gamma
    return -1/(complex(2*x,1))

def wilson_terms(R,T,sigma,mu):
    """Independent idealized area and perimeter terms, not a crossover prediction."""
    _positive(R,T); _finite(sigma,mu)
    if min(sigma,mu)<0: raise ValueError("negative coefficient")
    return sigma*R*T,2*mu*(R+T)

def lorentz_gamma(beta):
    _finite(beta)
    if abs(beta)>=1: raise ValueError("subluminal beta required")
    return 1/math.sqrt((1-beta)*(1+beta))

def lorentz(x,ct,beta):
    _finite(x,ct); g=lorentz_gamma(beta)
    return g*(x-beta*ct),g*(ct-beta*x)

def lorentz_unit_ticks(beta):
    g=lorentz_gamma(beta)
    return (g,beta*g),(beta*g,g)

def penrose(ct,r,L=1):
    """Radial Minkowski compactification in equal-scale T,R coordinates."""
    _positive(L); _finite(ct,r)
    if r<0: raise ValueError("radial coordinate")
    U=math.atan((ct-r)/L); V=math.atan((ct+r)/L)
    return U+V,V-U

def schwarzschild_veff(x,j):
    """x=r/r_s>1, j=ell/(c r_s), specific timelike radial potential."""
    _finite(x,j)
    if x<=1: raise ValueError("exterior radius required")
    return .5*(1-1/x)*(1+(j/x)**2)

def schwarzschild_extrema(j):
    """Return distinct unstable/stable circular radii or the degenerate ISCO."""
    _finite(j); a=j*j
    if a<3-1e-13: return ()
    if abs(a-3)<1e-13: return (3.0,)
    root=math.sqrt(a*(a-3))
    # Rationalized lower root avoids subtractive cancellation.
    return (3*a/(a+root),a+root)

def flrw_densities(a,omega_r,omega_m,omega_L):
    _positive(a); _finite(omega_r,omega_m,omega_L)
    if min(omega_r,omega_m,omega_L)<0: raise ValueError("nonnegative components")
    return omega_r*a**-4,omega_m*a**-3,omega_L

def flrw_equalities(omega_r,omega_m,omega_L):
    _finite(omega_r,omega_m,omega_L)
    if min(omega_r,omega_m,omega_L)<0: raise ValueError("nonnegative components")
    return (omega_r/omega_m if omega_r>0 and omega_m>0 else None,
            (omega_m/omega_L)**(1/3) if omega_m>0 and omega_L>0 else None)

def jc_doublet(n,wc,wa,g):
    """RWA, energies in angular-frequency units E/hbar;
    n counts photons of |e,n>, excitation sector n+1.
    """
    _positive(wc,wa); _finite(g)
    if type(n) is not int or n<0: raise ValueError("nonnegative integer photon count")
    center=(n+.5)*wc
    halfgap=math.hypot((wa-wc)/2,g*math.sqrt(n+1))
    return center-halfgap,center+halfgap
