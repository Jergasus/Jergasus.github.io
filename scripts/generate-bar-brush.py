# Generates the plaza bar's brush texture as two inline SVGs (seeded, so a re-run gives the same marks) and writes
# them into globals.css. Run: python3 scripts/generate-bar-brush.py <path to globals.css>
import random, sys, re
INK = '%2315110e'; PAPER = '%23efe6d2'
def enc(svg): return svg.replace('<', '%3C').replace('>', '%3E').replace('"', "'")
def f(v): return ('%.1f' % v).rstrip('0').rstrip('.')

def lens(cx, cy, w, t, fill, a):
    """A bristle's mark: a long thin shape along the stroke, pointed at both ends, a little thicker toward its start."""
    x0 = cx - w / 2
    return f'<path d="M{f(x0)} {f(cy)}q{f(w*0.3)} {f(-t)} {f(w)} 0q{f(-w*0.7)} {f(t*0.7)} {f(-w)} 0Z" fill="{fill}" fill-opacity="{("%.2f" % a)}"/>'

# 1. the top edge: the long side of a dry stroke. The loaded body ends in a line that wavers a little (smooth, never
#    stepped), and over it the outer bristles leave their own thin marks, overlapping, fainter the further out, with
#    paper between them. viewBox 1200 x 16 (the band starts at y = 16), stretched to the band's width.
r = random.Random(11)
pts, x = [], 0.0
while x < 1200:
    pts.append((x, r.uniform(9.2, 12.6)))
    x += r.uniform(38, 120)
pts.append((1200, r.uniform(9.5, 12)))
d = f'M0 16V{f(pts[0][1])}'
for i in range(1, len(pts)):                                    # smooth: each point is joined through the midpoints
    (x0, y0), (x1, y1) = pts[i - 1], pts[i]
    d += f'Q{f(x0)} {f(y0)} {f((x0 + x1) / 2)} {f((y0 + y1) / 2)}'
d += f'L1200 {f(pts[-1][1])}V16Z'
edge = [f'<path d="{d}" fill="{INK}"/>']
for _ in range(64):
    out = r.random() ** 1.6                                       # 0: on the body's edge, 1: the outermost bristle
    cy = 11.6 - out * 10.4 + r.uniform(-0.5, 0.5)
    w = r.uniform(70, 330) * (1 - 0.45 * out)
    edge.append(lens(r.uniform(-20, 1220), cy, w, r.uniform(0.7, 1.9) * (1 - 0.5 * out), INK, 0.95 - 0.6 * out))
EDGE = enc(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 16" preserveAspectRatio="none">{"".join(edge)}</svg>')

# 2. inside the band: what the bristles leave along the stroke ("flying white"): paper showing through where they ran
#    dry. Under the top edge and over the foot they are many and plain to see; in the middle, under the words, the
#    brush was loaded and there are only a few faint ones. More of them toward the stroke's end, at the right. And
#    a few darker lines where ink pooled between two bristles. viewBox 1200 x 64.
r = random.Random(29)
marks = []
for _ in range(74):
    zone = r.random()
    if zone < 0.5: cy = r.uniform(0.6, 13)                        # under the top edge
    elif zone < 0.8: cy = r.uniform(52, 63.4)                     # over the foot
    else: cy = r.uniform(15, 50)                                  # the loaded middle
    edge_zone = zone < 0.8
    cx = 1200 * (r.random() ** 0.7)
    w = r.uniform(60, 380) if edge_zone else r.uniform(50, 200)
    t = r.uniform(0.45, 1.5) if edge_zone else r.uniform(0.3, 0.6)
    depth = (1 - cy / 13) if cy < 14 else ((cy - 52) / 11.4 if cy > 51 else 0)
    a = ((0.16 + 0.3 * depth) if edge_zone else r.uniform(0.04, 0.075)) * (0.6 + 0.4 * cx / 1200)
    marks.append(lens(cx, cy, w, t, PAPER, a))
for _ in range(16):
    marks.append(lens(r.uniform(0, 1200), r.uniform(5, 59), r.uniform(140, 460), 0.9, '%23000', r.uniform(0.25, 0.45)))
STREAKS = enc(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 64" preserveAspectRatio="none">{"".join(marks)}</svg>')

p = sys.argv[1]; s = open(p).read()
s, n1 = re.subn(r'(/\* brush:edge \*/ url\(")[^"]*("\))', lambda m: m.group(1) + 'data:image/svg+xml,' + EDGE + m.group(2), s)
s, n2 = re.subn(r'(/\* brush:streaks \*/ url\(")[^"]*("\))', lambda m: m.group(1) + 'data:image/svg+xml,' + STREAKS + m.group(2), s)
assert (n1, n2) == (1, 1), (n1, n2)
open(p, 'w').write(s)
print('edge', len(EDGE), 'bytes; streaks', len(STREAKS), 'bytes')
