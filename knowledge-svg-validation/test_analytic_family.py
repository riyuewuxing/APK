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
    def test_deterministic_svg_and_static_flags(self):
        keys=list(a.FIGURES)
        first=a.generate(keys)
        self.assertEqual(first,a.generate(keys))
        self.assertEqual(len(first),9)
        for key,payload in first.items():
            with self.subTest(key=key):
                self.assertEqual(payload["aspect_ratio"],1.7778)
                self.assertEqual(static_flags(check_svg(payload["svg"])),[])
    def test_selection_validation(self):
        for keys in ([],["nope"],["static-sample-91","static-sample-91"]):
            with self.assertRaises(ValueError): a.generate(keys)

if __name__=="__main__": unittest.main()
