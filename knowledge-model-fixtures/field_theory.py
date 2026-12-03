import math
from shared import Canvas, PALETTE, Plot, samples


def running_alpha_1loop(t: float, alpha0: float, b0: float) -> float:
    denom = 1.0 - (b0 / (2.0 * math.pi)) * alpha0 * t
    if denom <= 0.05:
        return alpha0 / 0.05
    return alpha0 / denom


def seesaw_eigenvalues(m_D: float, M_R: float) -> tuple[float, float]:
    # Numerically stable rationalized eigenvalues of [[0, m_D], [m_D, M_R]]:
    # avoid catastrophic cancellation in (M_R - sqrt(M_R^2 + 4 m_D^2)) when M_R >> m_D
    m_plus = 0.5 * (M_R + math.hypot(M_R, 2.0 * m_D))
    m_minus = -(m_D * m_D) / m_plus
    return m_minus, m_plus


def breit_wigner_norm(E: float, M: float, gamma: float) -> float:
    g2 = 0.5 * gamma
    return (g2 * g2) / ((E - M) ** 2 + g2 * g2)


def wilson_area_vs_perimeter_neglog(L: float, sigma: float = 0.18, mu_perim: float = 0.65) -> tuple[float, float]:
    return sigma * (L ** 2), mu_perim * 4.0 * L


def render_rg_running_coupling_svg() -> str:
    c = Canvas("1-loop 跑动耦合：QCD 渐近自由 vs b₀>0 增长")
    p = Plot(0.0, 8.0, 0.0, 0.42, left=82, right=582, top=64, bottom=286)
    p.axes(c, "t = ln(μ/μ₀)", "α(μ)")
    c.path([p.xy(t, running_alpha_1loop(t, 0.30, -9.0)) for t in samples(0.0, 8.0, 180)], PALETTE["blue"], 2.8)
    c.path([p.xy(t, running_alpha_1loop(t, 0.10, 4.0 / 3.0)) for t in samples(0.0, 8.0, 180)], PALETTE["red"], 2.6)
    c.text(260, 145, "QCD (b₀=−9<0)：渐近自由", 12)
    c.text(440, 200, "b₀>0：随能标增长", 12)
    c.text(320, 340, "μ dg/dμ = β(g)；RG 流刻画耦合随分辨率能标 μ 演化", 12, "middle")
    return c.finish()


def render_seesaw_spectrum_svg(m_D: float = 100.0) -> str:
    c = Canvas("Type-I Seesaw：M_R 升高对称压低轻中微子质量")
    p = Plot(9.0, 15.0, -12.0, 16.0, left=86, right=584, top=64, bottom=286)
    p.axes(c, "log₁₀(M_R/GeV)", "log₁₀(|m|/GeV)")
    heavy_pts, light_pts = [], []
    for log_mr in samples(9.0, 15.0, 120):
        ml, mh = seesaw_eigenvalues(m_D, 10.0 ** log_mr)
        heavy_pts.append(p.xy(log_mr, math.log10(mh)))
        light_pts.append(p.xy(log_mr, math.log10(abs(ml))))
    c.path(heavy_pts, PALETTE["red"], 2.6)
    c.path(light_pts, PALETTE["blue"], 2.8)
    x0, y_md = p.xy(9.0, math.log10(m_D))
    x1, _ = p.xy(15.0, math.log10(m_D))
    c.line((x0, y_md), (x1, y_md), PALETTE["amber"], 1.6, dash=True)
    c.text(x0 + 8, y_md - 8, "m_D = 10² GeV", 11)
    c.text(448, 86, "重态 m_+ ≈ M_R", 12)
    c.text(448, 248, "轻态 |m_-| ≈ m_D²/M_R", 12)
    c.text(320, 340, "本征乘积 |m_+ m_-| ≡ m_D²；M_R=10¹⁴ GeV 时 |m_-| = 0.1 eV", 11, "middle")
    return c.finish()


def render_breit_wigner_resonance_svg() -> str:
    c = Canvas("Breit–Wigner 共振峰与半高全宽 Γ")
    p = Plot(-3.0, 3.0, 0.0, 1.12, left=82, right=584, top=64, bottom=286)
    p.axes(c, "(E−M)/Γ", "σ/σ_max")
    c.path([p.xy(dx, breit_wigner_norm(dx, 0.0, 1.0)) for dx in samples(-3.0, 3.0, 220)], PALETTE["violet"], 2.8)
    lx, ly = p.xy(-0.5, 0.5)
    rx, ry = p.xy(0.5, 0.5)
    c.line((lx, ly), (rx, ry), PALETTE["green"], 2.0)
    c.circle((lx, ly), 3.8, PALETTE["green"], 2, solid=True)
    c.circle((rx, ry), 3.8, PALETTE["green"], 2, solid=True)
    c.text(333, ly - 10, "FWHM = Γ", 12, "middle")
    c.text(320, 340, "S 矩阵极点 M − iΓ/2 与光学定理幺正圆相容（弱耦合窄共振极限）", 12, "middle")
    return c.finish()


def render_wilson_loop_scaling_svg() -> str:
    c = Canvas("Wilson 圈：面积律 σL² vs 弦断裂周长律 4μL")
    p = Plot(0.0, 20.0, 0.0, 75.0, left=82, right=584, top=64, bottom=286)
    p.axes(c, "方形圈尺度 L (fm)", "−ln⟨W⟩")
    c.path([p.xy(L, wilson_area_vs_perimeter_neglog(L)[0]) for L in samples(0.0, 20.0, 140)], PALETTE["blue"], 2.6)
    c.path([p.xy(L, wilson_area_vs_perimeter_neglog(L)[1]) for L in samples(0.0, 20.0, 140)], PALETTE["amber"], 2.6, dash=True)
    Lc = 4.0 * 0.65 / 0.18
    cx, cy = p.xy(Lc, wilson_area_vs_perimeter_neglog(Lc)[0])
    c.circle((cx, cy), 4.5, PALETTE["red"], 2, solid=True)
    c.text(cx - 10, cy - 12, "弦断裂交叉尺度", 11, "end")
    c.text(310, 108, "纯 Yang–Mills 面积律 ∝ L²", 12)
    c.text(500, 198, "周长律 ∝ L", 12)
    c.text(320, 340, "纯规范理论呈线性禁闭势 σR；动力学轻夸克大距离触发弦断裂", 12, "middle")
    return c.finish()


MODELS_F10 = {
    "qcd_qed_rg_running_coupling": render_rg_running_coupling_svg,
    "type_i_seesaw_spectrum_scaling": render_seesaw_spectrum_svg,
    "breit_wigner_optical_theorem_resonance": render_breit_wigner_resonance_svg,
    "wilson_loop_area_vs_perimeter": render_wilson_loop_scaling_svg,
}
