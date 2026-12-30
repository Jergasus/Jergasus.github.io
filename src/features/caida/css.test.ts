import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { caidaCss, minifyCss } from './css';

describe('the page’s CSS', () => {
  it('travels inside the HTML, so it stays small', () => {
    expect(gzipSync(caidaCss().replace(/url\(data:[^)]*\)/g, '')).length).toBeLessThan(6 * 1024);
    // the arrows go inside too: one that came later would show the system's first
    expect(gzipSync(caidaCss()).length).toBeLessThan(14 * 1024);
  });
});

describe('minifyCss', () => {
  it('drops comments and the whitespace that carries no meaning', () => {
    expect(minifyCss('/* the wall */\n .wall  {\n color : red ;\n font-family: a,  b ;\n }\n\n .card,\n .dock { margin: 0 }')).toBe('.wall{color:red;font-family:a,b}.card,.dock{margin:0}');
  });
  it('keeps the spaces that carry meaning', () => {
    expect(minifyCss('.a .b :where(p) { width: calc(100% - 2rem); margin: 0 auto }')).toBe('.a .b :where(p){width:calc(100% - 2rem);margin:0 auto}');
  });
  it('leaves strings and urls as they are, and tells them from comments', () => {
    expect(minifyCss('.a { content: "a  ,  b"; background: url("/x y.png") }')).toBe('.a{content:"a  ,  b";background:url("/x y.png")}');
    expect(minifyCss("/* the owner's exception */ .a { color: red } /* Next's runtime */ .b { color: blue }")).toBe('.a{color:red}.b{color:blue}');
    expect(minifyCss('.a { content: "/* not a comment */" } .b { color: red }')).toBe('.a{content:"/* not a comment */"}.b{color:red}');
  });
  it('keeps at-rules working', () => {
    expect(minifyCss('@media (min-width: 768px) {\n .a { color: red; }\n}')).toBe('@media (min-width:768px){.a{color:red}}');
  });
});
