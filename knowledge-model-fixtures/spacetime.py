import math
from shared import Canvas, INK, PALETTE, Plot, samples


def lorentz_gamma(beta: float) -> float:
    return 1.0 / math.sqrt(1.0 - beta * beta)


def penrose_TR(ct: float, r: float) -> tuple[float, float]:
    U = math.atan(ct - r)
    V = math.atan(ct + r)
    return V + U, V - U


def schwarzschild_veff(r_over_rs: float, l_tilde: float) -> float:
    return 0.5 * (1.0 - 1.0 / r_over_rs) * (1.0 + (l_tilde ** 2) / (r_over_rs ** 2))


def flrw_densities(a: float, om_r0: float = 1e-4, om_m0: float = 0.3, om_l0: float = 0.6999) -> tuple[float, float, float]:
    return om_r0 * (a ** -4), om_m0 * (a ** -3), om_l0


def render_minkowski_boost_svg(beta: float = 0.25) -> str:
    assert abs(beta) < 1.0
    c = Canvas(f"等比例 Minkowski 时空图：β = {beta:.2f}")
    ox, oy = 320.0, 260.0
    c.line((76, oy), (574, oy), INK, 1.8, arrow=True)
    c.line((ox, 336), (ox, 44), INK, 1.8, arrow=True)
    c.text(580, oy + 5, "x", 14)
    c.text(ox + 12, 52, "ct", 14)
    c.line((ox - 60, oy + 60), (ox + 200, oy - 200), PALETTE["amber"], 2.4)
    c.line((ox + 60, oy + 60), (ox - 200, oy - 200), PALETTE["amber"], 2.4)
    c.text(514, 52, "光锥 |dx/d(ct)| = 1 (45°)", 12, "end")
    w_lo, w_hi = -50.0, 200.0
    c.line((ox + beta * w_lo, oy - w_lo), (ox + beta * w_hi, oy - w_hi), PALETTE["blue"], 2.8, arrow=True)
    c.text(ox + beta * w_hi + 8, oy - w_hi + 26, f"ct′ (v={beta:.2f}c)", 12)
    u_lo, u_hi = -200.0, 200.0
    c.line((ox + u_lo, oy - beta * u_lo), (ox + u_hi, oy - beta * u_hi), PALETTE["green"], 2.4, arrow=True)
    c.text(ox + u_hi + 4, oy - beta * u_hi - 6, f"x′ (t′=0)", 11)
    c.circle((ox, oy), 4.0, PALETTE["red"], 2, solid=True)
    c.text(ox + 10, oy + 20, "事件 O (0,0)", 12)
    c.text(320, 348, "ct′ 与 x′ 关于 45° 光锥对称靠拢；惯性物体严格留在 |v|<c 光锥内", 12, "middle")
    return c.finish()


def render_penrose_causal_diamond_svg() -> str:
    c = Canvas("Minkowski 径向时空 Penrose 共形图 (r ≥ 0)")
    p = Plot(0.0, math.pi, -math.pi, math.pi, left=160, right=480, top=48, bottom=308)
    x_top, y_top = p.xy(0.0, math.pi)
    x_bot, y_bot = p.xy(0.0, -math.pi)
    x_right, y_right = p.xy(math.pi, 0.0)
    c.line((x_top, y_top), (x_bot, y_bot), INK, 2.2)
    c.line((x_top, y_top), (x_right, y_right), PALETTE["amber"], 2.5)
    c.line((x_bot, y_bot), (x_right, y_right), PALETTE["amber"], 2.5)
    for r_val in (0.5, 1.5):
        pts = [p.xy(R, T) for (T, R) in (penrose_TR(ct, r_val) for ct in samples(-8.0, 8.0, 120))]
        c.path(pts, PALETTE["blue"], 1.6, dash=True)
    for ct_val in (-1.2, 0.0, 1.2):
        pts = [p.xy(R, T) for (T, R) in (penrose_TR(ct_val, r) for r in samples(0.0, 10.0, 120))]
        c.path(pts, PALETTE["green"], 1.6)
    c.circle((x_top, y_top), 4.0, PALETTE["red"], 2, solid=True)
    c.circle((x_bot, y_bot), 4.0, PALETTE["red"], 2, solid=True)
    c.circle((x_right, y_right), 4.0, PALETTE["red"], 2, solid=True)
    c.text(x_top - 12, y_top + 4, "i⁺", 13, "end")
    c.text(x_bot - 12, y_bot + 4, "i⁻", 13, "end")
    c.text(x_right + 12, y_right + 4, "i⁰", 13)
    c.text(310, 95, "ℐ⁺ (未来类光无穷)", 12)
    c.text(310, 260, "ℐ⁻ (过去类光无穷)", 12)
    c.text(142, 180, "r=0", 12, "end")
    c.text(320, 342, "所有类时线起于 i⁻ 止于 i⁺（蓝虚线常 r）；等时面交于空间无穷 i⁰（绿常 t）", 11, "middle")
    return c.finish()


def render_schwarzschild_veff_isco_svg() -> str:
    c = Canvas("史瓦西有效势：ISCO 位于 r = 3r_s (l̃/r_s = √3)")
    p = Plot(1.0, 8.0, 0.0, 0.62, left=82, right=584, top=64, bottom=286)
    p.axes(c, "r / r_s", "V_eff/(mc²)²")
    for lt, col in [
        (2.15, PALETTE["blue"]),
        (math.sqrt(3.0), PALETTE["red"]),
        (1.40, PALETTE["amber"]),
    ]:
        pts = [p.xy(x, min(0.61, schwarzschild_veff(x, lt))) for x in samples(1.05, 8.0, 200)]
        c.path(pts, col, 2.4)
    ix, iy = p.xy(3.0, schwarzschild_veff(3.0, math.sqrt(3.0)))
    c.circle((ix, iy), 4.5, PALETTE["red"], 2, solid=True)
    c.text(ix + 8, iy - 12, "ISCO (3 r_s, 4/9)", 11)
    c.text(566, 94, "l̃/r_s=2.15 | ISCO √3 | 1.40", 11, "end")
    c.text(320, 340, "广义相对论 −r_s l̃²/(2r³) 吸引修正使 r < 3r_s = 6GM/c² 不存在稳定圆轨", 12, "middle")
    return c.finish()


def render_flrw_multicomponent_svg(om_r0: float = 1e-4, om_m0: float = 0.3, om_l0: float = 0.6999) -> str:
    c = Canvas("平直 FLRW 多组分标度：辐射 a⁻⁴、物质 a⁻³、暗能量常数")
    p = Plot(-5.0, 0.5, -2.0, 17.0, left=86, right=584, top=64, bottom=286)
    p.axes(c, "log₁₀(a)", "log₁₀(ρ_i/ρ_c,0)")
    r_pts, m_pts, l_pts = [], [], []
    for la in samples(-5.0, 0.5, 160):
        rr, rm, rl = flrw_densities(10.0 ** la, om_r0, om_m0, om_l0)
        r_pts.append(p.xy(la, math.log10(rr)))
        m_pts.append(p.xy(la, math.log10(rm)))
        l_pts.append(p.xy(la, math.log10(rl)))
    c.path(r_pts, PALETTE["amber"], 2.4)
    c.path(m_pts, PALETTE["blue"], 2.6)
    c.path(l_pts, PALETTE["violet"], 2.4, dash=True)
    a_eq = om_r0 / om_m0
    ex, ey = p.xy(math.log10(a_eq), math.log10(flrw_densities(a_eq, om_r0, om_m0, om_l0)[0]))
    c.circle((ex, ey), 4.2, PALETTE["red"], 2, solid=True)
    c.text(ex + 8, ey - 8, "a_eq≈3.3e-4", 11)
    a_lam = (om_m0 / om_l0) ** (1.0 / 3.0)
    lx, ly = p.xy(math.log10(a_lam), math.log10(om_l0))
    c.circle((lx, ly), 4.2, PALETTE["green"], 2, solid=True)
    c.text(lx - 8, ly + 16, "a_Λ≈0.75", 11, "end")
    c.text(566, 86, "辐射 a⁻⁴ | 物质 a⁻³ | 暗能量常数", 11, "end")
    c.text(320, 340, "平直示例 Ω_r0=10⁻⁴, Ω_m0=0.3, Ω_Λ0=0.6999；ρ 为等效能量/质量密度", 11, "middle")
    return c.finish()


MODELS_F11 = {
    "minkowski_spacetime_lorentz_axes": render_minkowski_boost_svg,
    "penrose_conformal_causal_diamond": render_penrose_causal_diamond_svg,
    "schwarzschild_effective_potential_isco": render_schwarzschild_veff_isco_svg,
    "flrw_multicomponent_density_crossover": render_flrw_multicomponent_svg,
}
