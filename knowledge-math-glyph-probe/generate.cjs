'use strict';
// Original, neutral mathematical fixtures. No knowledge pack or production formulas.
const fs = require('node:fs');
const {mathjax} = require('mathjax-full/js/mathjax.js');
const {TeX} = require('mathjax-full/js/input/tex.js');
const {SVG} = require('mathjax-full/js/output/svg.js');
const {liteAdaptor} = require('mathjax-full/js/adaptors/liteAdaptor.js');
const {RegisterHTMLHandler} = require('mathjax-full/js/handlers/html.js');
require('mathjax-full/js/input/tex/ams/AmsConfiguration.js');
require('mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js');
const version = require('mathjax-full/package.json').version;
if (version !== '3.2.2') throw Error('Unexpected engine version');
const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const tex = new TeX({packages:['base','ams','boldsymbol'],maxBuffer:4096,maxMacros:1000,formatError:(_jax,error)=>{throw error;}});
const doc = mathjax.document('',{InputJax:tex,OutputJax:new SVG({fontCache:'none'})});
const cases = [
  {
    "id": "single-x",
    "latex": "x",
    "em": 18,
    "display": false
  },
  {
    "id": "digit-one",
    "latex": "1",
    "em": 18,
    "display": false
  },
  {
    "id": "difference",
    "latex": "x-y",
    "em": 18,
    "display": false
  },
  {
    "id": "subscript",
    "latex": "a_i",
    "em": 18,
    "display": false
  },
  {
    "id": "superscript",
    "latex": "a^2",
    "em": 18,
    "display": false
  },
  {
    "id": "less-than",
    "latex": "x<y",
    "em": 20,
    "display": false
  },
  {
    "id": "greater-equal",
    "latex": "a\\ge b",
    "em": 20,
    "display": false
  },
  {
    "id": "fraction",
    "latex": "\\frac{a}{b}",
    "em": 18,
    "display": true
  },
  {
    "id": "radical",
    "latex": "\\sqrt{x}",
    "em": 18,
    "display": true
  },
  {
    "id": "integral",
    "latex": "\\int_0^1 t\\,dt",
    "em": 20,
    "display": true
  },
  {
    "id": "summation",
    "latex": "\\sum_{i=1}^n i",
    "em": 20,
    "display": true
  },
  {
    "id": "vector",
    "latex": "\\vec{a}",
    "em": 18,
    "display": false
  },
  {
    "id": "bold-greek",
    "latex": "\\boldsymbol{\\alpha}",
    "em": 18,
    "display": false
  },
  {
    "id": "partial",
    "latex": "\\partial_x f",
    "em": 20,
    "display": false
  },
  {
    "id": "divergence",
    "latex": "\\nabla\\cdot\\vec{u}",
    "em": 20,
    "display": false
  },
  {
    "id": "function",
    "latex": "\\sin(\\theta)",
    "em": 20,
    "display": false
  },
  {
    "id": "matrix",
    "latex": "\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}",
    "em": 24,
    "display": true
  },
  {
    "id": "absolute",
    "latex": "\\left|x\\right|",
    "em": 18,
    "display": false
  },
  {
    "id": "nested-fraction",
    "latex": "\\frac{1}{\\sqrt{1+x^2}}",
    "em": 24,
    "display": true
  }
];
const rows = cases.map(c=>{
  const container = doc.convert(c.latex,{display:c.display,em:16,ex:8,containerWidth:1280});
  const svg = adaptor.outerHTML(adaptor.firstChild(container));
  if (!svg.startsWith('<svg') || /data-mjx-error|data-mml-node="merror"|<text\b|<use\b|<foreignObject\b|<script\b/i.test(svg)) throw Error(c.id);
  return {...c,svg};
});
fs.writeFileSync(process.argv[2],JSON.stringify({engine:'MathJax',version,rows})+'\n');
