import math,unittest
from xml.etree import ElementTree as ET
from figure_core import *
class Core(unittest.TestCase):
 def test_palette(self):
  for c in PALETTE.values():
   for bg,fg in THEMES.values():
    self.assertGreaterEqual(contrast(c,bg),3);self.assertGreaterEqual(contrast(fg,bg),4.5)
 def test_sinc(self):
  self.assertEqual(sinc2(0),1)
  for n in range(1,6):self.assertAlmostEqual(sinc2(n*math.pi),0);self.assertAlmostEqual(sinc2(n),sinc2(-n))
 def test_malus(self):
  self.assertAlmostEqual(malus(math.pi/2),0);self.assertAlmostEqual(malus(math.pi),1)
 def test_resonance(self):
  for z in (.08,.22,.45):
   r=math.sqrt(1-2*z*z);self.assertGreater(resonance(r,z),resonance(r+.01,z));self.assertGreater(resonance(r,z),resonance(r-.01,z))
 def test_thermo(self):
  self.assertAlmostEqual(adiabatic(2,1,1,1.4)*2**1.4,1);self.assertAlmostEqual(isothermal(2,.75)*2,.75)
 def test_optics(self):
  th=math.atan(4/3);self.assertAlmostEqual(th+refraction(th,1,4/3),math.pi/2);self.assertIsNone(refraction(math.pi/3,1.5,1))
 def test_rg(self):
  u,t=rg_flow(1,1,2,-1,1);self.assertLess(u,1);self.assertGreater(t,1)
 def test_svg(self):
  c=Canvas('测试 <安全>');p=Plot(-3,3,0,1);p.axes(c,'u','I');p.curve(c,lambda x:(x,sinc2(x*math.pi)),-3,3,PALETTE['blue']);c.vector((100,100),(20,-20),'v');c.radial_field((220,140),15,15);c.level(300,340,100,'E');c.wave((400,80),(480,80));c.rect(50,60,10,20);s=c.finish();self.assertEqual(ET.fromstring(s).get('viewBox'),'0 0 640 360');self.assertNotIn('<安全>',s)
 def test_bad(self):
  with self.assertRaises(ValueError):num(float('nan'))
  with self.assertRaises(ValueError):Plot(1,0,0,1)
if __name__=='__main__':unittest.main()
