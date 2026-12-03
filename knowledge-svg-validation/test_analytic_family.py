import math, unittest
from xml.etree import ElementTree as ET
import analytic_family as a
from render_fixture import check_svg, static_flags

class AnalyticPhysics(unittest.TestCase):
    def test_rotation(self):
        self.assertAlmostEqual(a.rotation_kepler(4),.5)
        self.assertAlmostEqual(a.rotation_kepler(1),1)
    def test_point_field_is_negative_gradient(self):
        for x in (1,2,4):
            h=1e-5
            self.assertAlmostEqual(-(a.point_potential(x+h)-a.point_potential(x-h))/(2*h),a.point_field(x),places=8)
    def test_polytrope(self):
        self.assertAlmostEqual(a.polytrope(0),.6)
        self.assertGreater(a.polytrope(4.5),a.polytrope(3))
    def test_line_field(self):
        self.assertAlmostEqual(a.line_potential(1),0)
        for x in (.5,1,3):
            h=1e-5
            self.assertAlmostEqual(-(a.line_potential(x+h)-a.line_potential(x-h))/(2*h),a.line_field(x),places=8)
    def test_kepler(self):
        self.assertEqual(a.kepler_period_squared(4,2),2)
        self.assertEqual(a.kepler_period_squared(4,1),4)
    def test_lorentz(self):
        self.assertEqual(a.lorentz(0),1)
        self.assertAlmostEqual(a.lorentz(.6),1.25)
        self.assertGreater(a.lorentz(.98),a.lorentz(.9))
    def test_love(self):
        self.assertEqual(a.love(0),1.5)
        self.assertLess(a.love(2),a.love(.5))
    def test_derivative(self):
        self.assertEqual((a.quadratic(3)-a.quadratic(1))/2,4)
        self.assertEqual(a.derivative(1),2)
        self.assertAlmostEqual((a.quadratic(1.00001)-a.quadratic(.99999))/.00002,2,places=8)
    def test_trajectory_tangent(self):
        for t in (.2,.5,.8):
            h=1e-5
            left=a.trajectory_point(t-h); right=a.trajectory_point(t+h)
            for i,d in enumerate(a.trajectory_tangent(t)):
                self.assertAlmostEqual((right[i]-left[i])/(2*h),d,places=7)
    def test_p02_signed_impulse(self):
        n=400;dt=4/n
        total=dt*sum(a.signed_impulse((i+.5)*dt) for i in range(n))
        self.assertAlmostEqual(total,1.,places=10)
        self.assertAlmostEqual(a.angular_energy(math.sqrt(3)),3.)
    def test_p02_lorentz_velocity(self):
        self.assertAlmostEqual(a.velocity_boost(1),1)
        self.assertAlmostEqual(a.velocity_boost(-1),-1)
        self.assertAlmostEqual(a.velocity_boost(.6),0)
        for b in (-.8,-.2,0,.3,.9):
            self.assertAlmostEqual(a.velocity_boost(a.velocity_boost(b),-.6),b)
    def test_p02_friction(self):
        self.assertEqual(a.friction_example(0),0)
        self.assertEqual(a.friction_example(.8),.8)
        self.assertEqual(a.friction_example(1),1)
        self.assertEqual(a.friction_example(1.1),.7)
    def test_p02_shm(self):
        for i in range(20):
            t=math.pi*i/10
            x,v,acc=a.shm_components(t);K,U=a.shm_energy(t)
            self.assertAlmostEqual(acc,-x)
            self.assertAlmostEqual(v*v,1-x*x)
            self.assertAlmostEqual(K+U,1.)
        vals=[a.shm_energy(2*math.pi*i/200) for i in range(200)]
        for j in (0,1):self.assertAlmostEqual(sum(x[j] for x in vals)/len(vals),.5)
    def test_p02_damping(self):
        h=1e-4
        for z in (.2,1.,2.):
            f=lambda t:a.damped_response(t,z)
            self.assertAlmostEqual(f(0),1)
            self.assertAlmostEqual((f(h)-f(-h))/(2*h),0,places=6)
            for u in (.2,1.5,3):
                d=(f(u+h)-f(u-h))/(2*h)
                d2=(f(u+h)-2*f(u)+f(u-h))/(h*h)
                self.assertAlmostEqual(d2+2*z*d+f(u),0,places=6)
        self.assertLess(a.damped_response(3,1),a.damped_response(3,2))
        self.assertLess(a.damped_response(3.2,.2),0)
    def test_p02_potential(self):
        h=1e-4
        self.assertEqual(a.example_potential(0),0)
        self.assertAlmostEqual((a.example_potential(h)-a.example_potential(-h))/(2*h),0,places=7)
        self.assertAlmostEqual((a.example_potential(h)+a.example_potential(-h))/h**2,1,places=6)
    def test_p02_jerk(self):
        h=1e-5
        for t in (.5,1.2,1.5,1.8,2.5):
            self.assertAlmostEqual((a.smooth_accel(t+h)-a.smooth_accel(t-h))/(2*h),a.smooth_jerk(t),places=7)
        self.assertEqual(a.smooth_accel(2),2)
        self.assertEqual(a.smooth_jerk(2),0)
    def test_p02_constant_acceleration(self):
        self.assertEqual(a.decel_x(3)-a.decel_x(0),7.5)
        for t in (0,1,3):
            h=1e-5
            self.assertAlmostEqual((a.decel_x(t+h)-a.decel_x(t-h))/(2*h),a.decel_v(t),places=7)
    def test_p02_spatial_acceleration(self):
        self.assertEqual(a.spatial_v2(1),3)
        self.assertEqual(a.spatial_v2(2),0)
        for x in (.5,1,1.5):
            h=1e-5
            self.assertAlmostEqual((a.spatial_v2(x+h)-a.spatial_v2(x-h))/(2*h),2*a.spatial_accel(x),places=7)
    def test_prior_svg_hashes_unchanged(self):
        import hashlib
        expected={
            "static-sample-91":"8caa2c57207480feff1893ef6c1d0318877344a2e1373442ca1514c975cc42e6",
            "static-sample-92":"00143e941f95c112c71743bc3f438ffa1289634f9330f15b45033457e51fdb44",
            "static-sample-93":"9536629d557a6e8c686b7728f99272cf4a6ffaa6dec0ac34ae00c3b6cfd7b988",
            "static-sample-94":"50d9b7349181176d56c083d0ebe8bc366feef3d010598c82abad9b2cf44885bb",
            "static-sample-95":"fcd29b0bfc572c6faec03ea10e8c56aaef9aad2648acb286020b18243b4e04d0",
            "static-sample-96":"d534225482d9647f9325933544121027948d65d09fdb3bc0479e0144e3abef26",
            "static-sample-97":"d946864f45e99f81218dff641393c37797174f95b56f9c60baed19ce57d6a3a9",
            "static-sample-98":"15ff156a0141d1f535823d52506ce93c88dab55cf1e1f71eeaf6886adb2d48e9",
            "static-sample-99":"e4db335b2f366fc9917df3b6e5b893b5ef2358f4f30db4347da86e25a2fdd59c",
        }
        for key,p in a.generate(list(expected)).items():
            self.assertEqual(hashlib.sha256(p["svg"].encode()).hexdigest(),expected[key])

    def test_deterministic_svg_and_static_flags(self):
        keys=list(a.FIGURES)
        first=a.generate(keys)
        self.assertEqual(first,a.generate(keys))
        self.assertEqual(len(first),21)
        for key,payload in first.items():
            with self.subTest(key=key):
                self.assertEqual(payload["aspect_ratio"],1.7778)
                self.assertEqual(static_flags(check_svg(payload["svg"])),[])
    def test_selection_validation(self):
        for keys in ([],["nope"],["static-sample-91","static-sample-91"]):
            with self.assertRaises(ValueError): a.generate(keys)

if __name__=="__main__": unittest.main()
