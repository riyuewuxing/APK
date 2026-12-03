import math,unittest
from corrected_models import *
class CorrectedModels(unittest.TestCase):
    def test_film_exact(self):
        for n0,n2 in [(1,1.52),(1.33,2),(1,4)]:
            n1=math.sqrt(n0*n2)
            self.assertAlmostEqual(film_reflectance(n0,n1,n2,.25),0,places=13)
            self.assertAlmostEqual(film_reflectance(n0,n1,n2,0),((n0-n2)/(n0+n2))**2)
            self.assertAlmostEqual(film_reflectance(n0,n1,n2,.1),film_reflectance(n0,n1,n2,.6))
        self.assertAlmostEqual(film_reflectance(1,1.38,1.52,.25),.01260079021463029)
        self.assertAlmostEqual(two_beam_relative_intensity(math.pi),0)
        self.assertAlmostEqual(two_beam_relative_intensity(math.pi,.5),1/9)
    def test_grating(self):
        for N in [1,2,6,20]:
            self.assertAlmostEqual(grating_intensity(0,N,.2,.6,.1),1)
            self.assertAlmostEqual(grating_intensity(math.asin(.5),N,.2,.6,.1),0,places=12)
        self.assertEqual(resolving_power(2,20,.6,.1),40)
        for args in [(0,0,.6,.1),(7,6,.6,.1)]:
            with self.assertRaises(ValueError): resolving_power(*args)
    def test_abbe_limits(self):
        self.assertAlmostEqual(abbe_image_distance(1,1.5,math.inf,4),-6)
        self.assertAlmostEqual(abbe_image_distance(1,1.5,1,math.inf),3)
        self.assertTrue(math.isinf(abbe_image_distance(1,1.5,1,2)))
        self.assertAlmostEqual(abbe_image_distance(1,1.5,1,4),6)
        self.assertAlmostEqual(spherical_ray_intercept(1,1.5,1,4,.001),6,places=4)
        self.assertAlmostEqual(spherical_ray_intercept(1,1.5,1,4,.14),5.869339874323241,places=9)
        self.assertAlmostEqual(spherical_ray_intercept(1,1.5,-1,4,.001),abbe_image_distance(1,1.5,-1,4),places=4)
    def test_fresnel_limits(self):
        for theta in [0,.7,math.pi/2]:
            self.assertEqual(fresnel(theta,1,1),(0,0))
        self.assertAlmostEqual(fresnel(0,1,1.5)[0],.04)
        self.assertAlmostEqual(fresnel(math.atan(1.5),1,1.5)[1],0)
        self.assertAlmostEqual(fresnel(math.atan(1/1.5),1.5,1)[1],0)
        self.assertEqual(fresnel(math.radians(50),1.5,1),(1,1))
        with self.assertRaises(ValueError): fresnel(-.1)
    def test_rg(self):
        for b in [-9,0,4/3]:
            self.assertAlmostEqual(running_alpha(0,.1,b),.1)
        self.assertLess(running_alpha(8,.3,-9),.3)
        self.assertGreater(running_alpha(8,.1,4/3),.1)
        pole=2*math.pi/(.1*(4/3))
        for t in [pole,1.01*pole]:
            with self.assertRaises(ValueError): running_alpha(t,.1,4/3)
        with self.assertRaises(ValueError): running_alpha(10,.1,4/3,.11)
    def test_seesaw(self):
        for m,M in [(0,1),(1,10),(100,1e14),(1e150,1e155)]:
            lo,hi=seesaw(m,M)
            self.assertAlmostEqual((lo+hi)/M,1)
            if m: self.assertAlmostEqual((lo/m)*(hi/m),-1)
        self.assertAlmostEqual(seesaw(100,1e14)[0],-1e-10,places=20)
    def test_bw(self):
        for x in [-100,-3,-.5,0,.5,3,100]:
            a=bw_amplitude(x,0,1)
            self.assertAlmostEqual(a.imag,abs(a)**2,places=13)
        self.assertAlmostEqual(abs(bw_amplitude(-.5,0,1))**2,.5)
        self.assertAlmostEqual(abs(bw_amplitude(.5,0,1))**2,.5)
        with self.assertRaises(ValueError): bw_amplitude(0,0,0)
    def test_wilson(self):
        area,per=wilson_terms(2,3,.2,.5)
        self.assertAlmostEqual(area,1.2);self.assertAlmostEqual(per,5)
        a,p=wilson_terms(4,6,.2,.5)
        self.assertAlmostEqual(a/area,4);self.assertAlmostEqual(p/per,2)
    def test_lorentz(self):
        for b in [-.9,-.6,0,.25,.6,.9]:
            g=lorentz_gamma(b);A,B=lorentz_unit_ticks(b)
            self.assertAlmostEqual(A[0]**2-A[1]**2,1)
            self.assertAlmostEqual(B[1]**2-B[0]**2,1)
            ax,at=lorentz(*A,b);bx,bt=lorentz(*B,b)
            self.assertAlmostEqual(ax,1);self.assertAlmostEqual(at,0)
            self.assertAlmostEqual(bx,0);self.assertAlmostEqual(bt,1)
            x,t=lorentz(2,3,b);xx,tt=lorentz(x,t,-b)
            self.assertAlmostEqual(xx,2);self.assertAlmostEqual(tt,3)
        with self.assertRaises(ValueError): lorentz_gamma(1)
    def test_penrose(self):
        self.assertEqual(penrose(0,0),(0,0))
        self.assertAlmostEqual(penrose(0,1e7)[1],math.pi,places=6)
        for u in [-1,0,1]:
            a=penrose(2+u,2);b=penrose(3+u,3)
            self.assertAlmostEqual(a[0]-a[1],b[0]-b[1])
        with self.assertRaises(ValueError): penrose(0,-1)
    def test_schwarzschild(self):
        self.assertAlmostEqual(schwarzschild_veff(3,math.sqrt(3)),4/9)
        self.assertEqual(schwarzschild_extrema(1.4),())
        self.assertEqual(schwarzschild_extrema(math.sqrt(3)),(3,))
        j=2.15;unstable,stable=schwarzschild_extrema(j)
        self.assertLess(unstable,3);self.assertGreater(stable,3)
        for x in [unstable,stable]:
            self.assertAlmostEqual(x*x-2*j*j*x+3*j*j,0)
        eps=.001
        self.assertGreater(schwarzschild_veff(unstable,j),schwarzschild_veff(unstable+eps,j))
        self.assertLess(schwarzschild_veff(stable,j),schwarzschild_veff(stable+eps,j))
    def test_flrw(self):
        for r,m,L in [(1e-4,.3,.6999),(.001,.4,.599),(.01,.2,.79)]:
            a,b=flrw_equalities(r,m,L);R,M,_=flrw_densities(a,r,m,L);_,M2,L2=flrw_densities(b,r,m,L)
            self.assertAlmostEqual(R/M,1);self.assertAlmostEqual(M2/L2,1)
        self.assertEqual(flrw_equalities(0,.3,0),(None,None))
        with self.assertRaises(ValueError): flrw_densities(0,.1,.3,.6)
    def test_jc(self):
        for n in [0,1,2,10]:
            lo,hi=jc_doublet(n,2,2,.14)
            self.assertAlmostEqual((lo+hi)/2,(n+.5)*2)
            self.assertAlmostEqual(hi-lo,2*.14*math.sqrt(n+1))
            a,b=jc_doublet(n,2,2.5,.14)
            self.assertAlmostEqual(b-a,math.hypot(.5,2*.14*math.sqrt(n+1)))
        with self.assertRaises(ValueError): jc_doublet(-1,1,1,.1)
if __name__=="__main__": unittest.main()
