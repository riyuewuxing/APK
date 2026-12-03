import math
import pathlib
import sys
import unittest
from xml.etree import ElementTree as ET

MODELS_DIR = pathlib.Path(__file__).resolve().parent
if str(MODELS_DIR) not in sys.path:
    sys.path.insert(0, str(MODELS_DIR))

from shared import verify_svg_contract  # noqa: E402
from optics import (  # noqa: E402
    MODELS_F05,
    abbe_image_distance,
    fresnel_reflectance,
    grating_intensity,
    thin_film_phase_difference,
    thin_film_two_beam_intensity,
)
from field_theory import (  # noqa: E402
    MODELS_F10,
    breit_wigner_norm,
    running_alpha_1loop,
    seesaw_eigenvalues,
    wilson_area_vs_perimeter_neglog,
)
from spacetime import (  # noqa: E402
    MODELS_F11,
    flrw_densities,
    lorentz_gamma,
    penrose_TR,
    schwarzschild_veff,
)


class TestPhase2Models(unittest.TestCase):
    def test_f05_thin_film_quarter_and_half_wave(self):
        # AR condition: 2*n*d = lam/2 (nd = lam/4), net phi_ref = 0 -> destructive interference
        phi_ar = thin_film_phase_difference(n=1.38, d=0.25 / 1.38, cos_r=1.0, lam0=1.0, phi_ref=0.0)
        self.assertAlmostEqual(thin_film_two_beam_intensity(phi_ar), 0.0, places=12)
        # Half-wave optical thickness: constructive
        phi_hw = thin_film_phase_difference(n=1.38, d=0.50 / 1.38, cos_r=1.0, lam0=1.0, phi_ref=0.0)
        self.assertAlmostEqual(thin_film_two_beam_intensity(phi_hw), 1.0, places=12)

    def test_f05_grating_missing_order_and_principal_max(self):
        self.assertAlmostEqual(grating_intensity(0.0, N=6, a=1.0, d=3.0, lam0=1.0), 1.0, places=12)
        # d/a = 3, m = 3 => sin(theta) = 3 * lam0 / d = 1 => wait: take lam0=0.2, a=0.2, d=0.6 -> sin_theta = 3*0.2/0.6 = 1.0 or lam0=0.1, sin_theta = 0.5
        theta_m3 = math.asin(3 * 0.1 / 0.6)
        self.assertAlmostEqual(grating_intensity(theta_m3, N=6, a=0.2, d=0.6, lam0=0.1), 0.0, places=12)

    def test_f05_abbe_planar_and_focal_limits(self):
        # Planar interface R -> inf: d_i = -(n2/n1) * d_o
        self.assertAlmostEqual(abbe_image_distance(1.0, 1.5, 1e12, 4.0), -6.0, places=6)
        # Collimated d_o -> inf: f' = n2 * R / (n2 - n1)
        self.assertAlmostEqual(abbe_image_distance(1.0, 1.5, 1.0, 1e12), 3.0, places=6)

    def test_f05_fresnel_brewster_and_tir(self):
        theta_b = math.atan(1.5 / 1.0)
        rs, rp = fresnel_reflectance(theta_b, 1.0, 1.5)
        self.assertAlmostEqual(rp, 0.0, places=12)
        self.assertGreater(rs, 0.1)
        rs0, rp0 = fresnel_reflectance(0.0, 1.0, 1.5)
        self.assertAlmostEqual(rs0, 0.04, places=12)
        self.assertAlmostEqual(rp0, 0.04, places=12)
        # TIR from dense to rare above critical angle
        self.assertEqual(fresnel_reflectance(math.radians(50.0), 1.5, 1.0), (1.0, 1.0))

    def test_f10_rg_running_and_seesaw_invariants(self):
        a0 = 0.30
        self.assertAlmostEqual(running_alpha_1loop(0.0, a0, -9.0), a0, places=12)
        self.assertLess(running_alpha_1loop(3.0, a0, -9.0), a0)
        self.assertGreater(running_alpha_1loop(3.0, 0.10, 4.0 / 3.0), 0.10)
        # Seesaw invariants: product = -m_D^2, sum = M_R
        m_D, M_R = 100.0, 1e14
        ml, mh = seesaw_eigenvalues(m_D, M_R)
        self.assertAlmostEqual(ml + mh, M_R, places=3)
        self.assertAlmostEqual(abs(ml * mh) / (m_D ** 2), 1.0, places=10)
        self.assertAlmostEqual(abs(ml), 1e-10, places=14)

    def test_f10_breit_wigner_and_wilson_crossover(self):
        self.assertAlmostEqual(breit_wigner_norm(10.0, 10.0, 2.0), 1.0, places=12)
        self.assertAlmostEqual(breit_wigner_norm(9.0, 10.0, 2.0), 0.5, places=12)
        self.assertAlmostEqual(breit_wigner_norm(11.0, 10.0, 2.0), 0.5, places=12)
        a_small, p_small = wilson_area_vs_perimeter_neglog(2.0, 0.18, 0.65)
        a_large, p_large = wilson_area_vs_perimeter_neglog(18.0, 0.18, 0.65)
        self.assertLess(a_small, p_small)
        self.assertGreater(a_large, p_large)

    def test_f11_minkowski_geometry_and_penrose_boundaries(self):
        self.assertAlmostEqual(lorentz_gamma(0.0), 1.0, places=12)
        self.assertAlmostEqual(lorentz_gamma(0.6), 1.25, places=12)
        svg = MODELS_F11["minkowski_spacetime_lorentz_axes"](0.25)
        root = ET.fromstring(svg)
        lines = [el for el in root.iter() if el.tag.endswith("line")]
        # Verify light rays pass strictly through O(320, 260) at exact +/-45 deg slope
        light_lines = [ln for ln in lines if ln.attrib.get("stroke") == "#B66A12"]
        self.assertEqual(len(light_lines), 2)
        for ln in light_lines:
            x1, y1, x2, y2 = (float(ln.attrib[k]) for k in ("x1", "y1", "x2", "y2"))
            self.assertAlmostEqual(abs((y2 - y1) / (x2 - x1)), 1.0, places=9)
            # Check collinearity with (320, 260)
            cross = (x1 - 320.0) * (y2 - 260.0) - (y1 - 260.0) * (x2 - 320.0)
            self.assertAlmostEqual(cross, 0.0, places=6)
        # Penrose boundaries
        t0, r0 = penrose_TR(0.0, 0.0)
        self.assertAlmostEqual(t0, 0.0)
        self.assertAlmostEqual(r0, 0.0)
        t_inf, r_inf = penrose_TR(0.0, 1e6)
        self.assertAlmostEqual(t_inf, 0.0, places=4)
        self.assertAlmostEqual(r_inf, math.pi, places=4)

    def test_f11_schwarzschild_isco_and_flrw_equalities(self):
        # At ISCO r = 3 r_s, l_tilde = sqrt(3): V_eff = 4/9, and dV/dx = 0, d^2V/dx^2 = 0
        lt = math.sqrt(3.0)
        v_isco = schwarzschild_veff(3.0, lt)
        self.assertAlmostEqual(v_isco, 4.0 / 9.0, places=12)
        h = 1e-4
        d1 = (schwarzschild_veff(3.0 + h, lt) - schwarzschild_veff(3.0 - h, lt)) / (2 * h)
        d2 = (schwarzschild_veff(3.0 + h, lt) - 2 * v_isco + schwarzschild_veff(3.0 - h, lt)) / (h * h)
        self.assertAlmostEqual(d1, 0.0, places=7)
        self.assertAlmostEqual(d2, 0.0, places=5)
        # FLRW cross-overs (relative check across 10^10 dynamic range)
        a_eq = 1e-4 / 0.3
        rr, rm, _ = flrw_densities(a_eq)
        self.assertAlmostEqual(rr / rm, 1.0, places=12)
        a_lam = (0.3 / 0.6999) ** (1.0 / 3.0)
        _, rm2, rl2 = flrw_densities(a_lam)
        self.assertAlmostEqual(rm2 / rl2, 1.0, places=12)

    def test_all_12_models_pass_svg_contract(self):
        all_models = {**MODELS_F05, **MODELS_F10, **MODELS_F11}
        self.assertEqual(len(all_models), 12)
        for key, fn in all_models.items():
            with self.subTest(model=key):
                svg = fn()
                root = verify_svg_contract(svg)
                self.assertEqual(root.attrib.get("viewBox"), "0 0 640 360")


if __name__ == "__main__":
    unittest.main()
