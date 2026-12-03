"""Isolated public validation adapter using the existing generic SVG substrate."""
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "knowledge-svg-validation"))
import figure_core
import render_fixture
Canvas=figure_core.Canvas
INK=figure_core.INK
PALETTE=figure_core.PALETTE
Plot=figure_core.Plot
samples=figure_core.samples
def verify_svg_contract(svg):
    root=render_fixture.check_svg(svg)
    assert "currentColor" in svg
    for color in PALETTE.values():
        for bg, fg in figure_core.THEMES.values():
            assert figure_core.contrast(color,bg)>=3
            assert figure_core.contrast(fg,bg)>=4.5
    return root
