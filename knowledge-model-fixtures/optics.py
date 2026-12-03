import math
from shared import Canvas, INK, PALETTE, Plot, figure_core, samples, verify_svg_contract


def thin_film_phase_difference(n: float, d: float, cos_r: float, lam0: float, phi_ref: float = math.pi) -> float:
    return (4.0 * math.pi * n * d * cos_r) / lam0 + phi_ref


def thin_film_two_beam_intensity(delta_phi: float) -> float:
    return math.cos(0.5 * delta_phi) ** 2


def grating_intensity(theta: float, N: int, a: float, d: float, lam0: float) -> float:
    s = math.sin(theta)
    u = math.pi * a * s / lam0
    v = math.pi * d * s / lam0
    single = figure_core.sinc2(u)
    if abs(math.sin(v)) < 1e-12:
        multi = 1.0
    else:
        multi = (math.sin(N * v) / (N * math.sin(v))) ** 2
    return single * multi


def abbe_image_distance(n1: float, n2: float, R: float, d_o: float) -> float:
    rhs = (n2 - n1) / R - n1 / d_o
    return n2 / rhs


def fresnel_reflectance(theta_rad: float, n1: float = 1.0, n2: float = 1.5) -> tuple[float, float]:
    sin_t = (n1 / n2) * math.sin(theta_rad)
    if sin_t >= 1.0:
        return 1.0, 1.0
    cos_i = math.cos(theta_rad)
    cos_t = math.sqrt(max(0.0, 1.0 - sin_t * sin_t))
    rs = (n1 * cos_i - n2 * cos_t) / (n1 * cos_i + n2 * cos_t)
    rp = (n2 * cos_i - n1 * cos_t) / (n2 * cos_i + n1 * cos_t)
    return rs * rs, rp * rp


def render_thin_film_interference_svg(n_film: float = 1.38, phi_ref: float = 0.0) -> str:
    c = Canvas("薄膜双反射干涉：I/I_max = cos²(Δφ/2)")
    c.text(145, 58, "① 光程差 2nd cos r + Δφ_ref", 13, "middle")
    c.rect(36, 130, 218, 64, PALETTE["cyan"])
    c.text(248, 120, "n₀=1.0", 11, "end")
    c.text(248, 166, f"n={n_film} (厚度 d)", 11, "end")
    c.text(248, 212, "基底 n_sub=1.52", 11, "end")
    c.line((68, 78), (118, 130), PALETTE["blue"], 2.2, arrow=True)
    c.line((118, 130), (168, 78), PALETTE["blue"], 2.0, arrow=True)
    c.line((118, 130), (145, 194), PALETTE["amber"], 2.2, arrow=True)
    c.line((145, 194), (172, 130), PALETTE["amber"], 2.2, arrow=True)
    c.line((172, 130), (222, 78), PALETTE["amber"], 2.0, arrow=True)
    c.text(36, 252, "n₀<n<n_sub 时两界面半波损失抵消", 11)

    c.text(460, 58, "② 归一化反射强度 (r=0)", 13, "middle")
    p = Plot(0.0, 1.0, 0.0, 1.15, left=330, right=600, top=82, bottom=286)
    p.axes(c, "nd / λ₀", "I/I₀")
    pts = [p.xy(x, thin_film_two_beam_intensity(4.0 * math.pi * x + phi_ref)) for x in samples(0.0, 1.0, 200)]
    c.path(pts, PALETTE["red"], 2.6)
    mx, my = p.xy(0.25, thin_film_two_beam_intensity(math.pi + phi_ref))
    c.circle((mx, my), 4.5, PALETTE["green"], 2, solid=True)
    c.text(mx + 6, my - 10, "增透 nd=λ₀/4", 11)
    c.text(320, 342, "Δφ = 4πnd cos r / λ₀ + Δφ_ref；区分几何厚度 d 与光程 nd", 12, "middle")
    return c.finish()


def render_grating_rayleigh_svg(N: int = 6, ratio_d_a: float = 3.0) -> str:
    c = Canvas(f"光栅衍射图样 (N={N}, d/a={ratio_d_a:.0f} ⇒ ±{int(ratio_d_a)} 级缺级)")
    p = Plot(-3.4, 3.4, 0.0, 1.08, left=78, right=590, top=64, bottom=288)
    p.axes(c, "d sinθ / λ₀", "I / I₀")

    def env(s: float) -> float:
        return figure_core.sinc2(math.pi * (1.0 / ratio_d_a) * s)

    def full(s: float) -> float:
        v = math.pi * s
        multi = 1.0 if abs(math.sin(v)) < 1e-12 else (math.sin(N * v) / (N * math.sin(v))) ** 2
        return env(s) * multi

    c.path([p.xy(s, env(s)) for s in samples(-3.4, 3.4, 260)], PALETTE["amber"], 1.8, dash=True)
    c.path([p.xy(s, full(s)) for s in samples(-3.4, 3.4, 520)], PALETTE["blue"], 2.4)
    mx, my = p.xy(3.0, 0.0)
    c.circle((mx, my), 4.5, PALETTE["red"], 2, solid=True)
    c.text(mx - 6, my - 12, "m=3 缺级", 11, "end")
    c.text(566, 92, "实线：总强 I | 虚线：单缝包络", 12, "end")
    c.text(320, 340, "I(θ) = I₀ (sin u/u)² (sin Nv / N sin v)²；Rayleigh 分辨本领 R = |m|N", 12, "middle")
    return c.finish()


def render_abbe_spherical_refraction_svg(n1: float = 1.0, n2: float = 1.5, R: float = 1.0, d_o: float = 4.0) -> str:
    d_i = abbe_image_distance(n1, n2, R, d_o)
    c = Canvas("单球面阿贝不变量：n₁/d_o + n₂/d_i = (n₂−n₁)/R")
    vx, vy = 300.0, 174.0
    c.line((54, vy), (594, vy), INK, 1.5, arrow=True)
    c.text(594, vy + 18, "+x (传播方向)", 12, "end")
    # Draw smooth spherical interface curve via sampled quadratic arc points
    arc_pts = [((vx - 26.0 * (1.0 - t * t)), vy + 96.0 * t) for t in samples(-1.0, 1.0, 40)]
    c.path(arc_pts, PALETTE["cyan"], 2.6)
    c.text(145, 72, f"介质 n₁={n1}", 13)
    c.text(470, 72, f"介质 n₂={n2}", 13)
    ox, cx, ix = 120.0, vx + 82.0, 500.0
    c.circle((ox, vy), 4.2, PALETTE["red"], 2, solid=True)
    c.circle((vx, vy), 3.5, INK, 1.5, solid=True)
    c.circle((cx, vy), 4.0, PALETTE["violet"], 2, solid=True)
    c.circle((ix, vy), 4.2, PALETTE["green"], 2, solid=True)
    c.text(ox, vy + 20, f"物 O (d_o={d_o})", 12)
    c.text(vx - 12, vy + 18, "V", 11)
    c.text(cx, vy + 20, "C (R>0)", 12)
    c.text(ix, vy + 20, f"像 I (d_i={d_i:.1f})", 12)
    hy = vy - 46.0
    hx = vx - 26.0 * (1.0 - (46.0 / 96.0) ** 2)
    c.line((ox, vy), (hx, hy), PALETTE["blue"], 2.3, arrow=True)
    c.line((hx, hy), (ix, vy), PALETTE["blue"], 2.3, arrow=True)
    c.line((cx, vy), (hx, hy), PALETTE["violet"], 1.3, dash=True)
    c.text(320, 338, f"光沿 +x 入射：球心 C 在顶点 V 右侧取 R > 0；傍轴小角成像 d_i = {d_i:.2f}", 12, "middle")
    return c.finish()


def render_fresnel_brewster_svg(n1: float = 1.0, n2: float = 1.5) -> str:
    theta_b = math.degrees(math.atan(n2 / n1))
    c = Canvas(f"Fresnel 反射率 R_s 与 R_p (n₁={n1}→n₂={n2}, θ_B={theta_b:.1f}°)")
    p = Plot(0.0, 90.0, 0.0, 1.05, left=80, right=580, top=64, bottom=286)
    p.axes(c, "入射角 θ_i (°)", "反射率 R")
    c.path([p.xy(deg, fresnel_reflectance(math.radians(deg), n1, n2)[0]) for deg in samples(0.0, 90.0, 180)], PALETTE["blue"], 2.6)
    c.path([p.xy(deg, fresnel_reflectance(math.radians(deg), n1, n2)[1]) for deg in samples(0.0, 90.0, 180)], PALETTE["red"], 2.6)
    bx, by = p.xy(theta_b, 0.0)
    c.circle((bx, by), 4.5, PALETTE["green"], 2, solid=True)
    c.text(bx, by - 14, f"θ_B={theta_b:.1f}° (R_p=0)", 11, "middle")
    c.text(420, 118, "R_s (TE)", 13)
    c.text(472, 182, "R_p (TM)", 13)
    c.text(320, 340, "θ_i = arctan(n₂/n₁) 时反射与折射光线正交，p 偏振反射严格消零", 12, "middle")
    return c.finish()


MODELS_F05 = {
    "thin_film_fabry_perot_fringe": render_thin_film_interference_svg,
    "grating_diffraction_rayleigh_resolution": render_grating_rayleigh_svg,
    "abbe_spherical_refraction_sign": render_abbe_spherical_refraction_svg,
    "fresnel_brewster_reflectance": render_fresnel_brewster_svg,
}
