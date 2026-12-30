import { LIENZO, LUZ, TRONCO } from '../encaje';

const f = (n: number) => (Number.isInteger(n) ? `${n}.` : String(n));

/** What every shader shares. Everything is measured on the screen, in CSS px; only the painting has its own px. */
const COMUN = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform vec4 uTree;    // where the light of the tree is on the screen, the size of the painting there, and how far it is (1, the title's)
uniform vec2 uVista;   // the canvas
uniform float uMedio;  // half the height the picture is framed in: on phones the canvas goes on under Safari's bar
uniform float uSoplo;  // the wind, added up: forwards going on, backwards going back, and never still
uniform float uTiempo; // the world's clock
uniform float uAgita;  // how much the wind shakes the crown
uniform vec4 uGolpe;   // a press on the crown: where, in px of the painting, and how long ago
uniform float uDpr;
uniform vec3 uCam;     // the camera of the explosion: its size, and where it leaves the corner of the screen
const vec2 LUZ = vec2(${f(LUZ.x)}, ${f(LUZ.y)});
const vec2 LIENZO = vec2(${f(LIENZO.ancho)}, ${f(LIENZO.alto)});
const float TRONCO = ${f(TRONCO)};
vec4 lugar(vec2 px) { px = px * uCam.x + uCam.yz; return vec4(px.x * 2. / uVista.x - 1., 1. - px.y * 2. / uVista.y, 0., 1.); }
// the crown breathes: big slow masses, and each bunch of leaves on its own
vec2 mece(vec2 p) {
  float lejos = smoothstep(150., 1500., length((p - vec2(TRONCO, 1050.)) * vec2(1., 1.25)));
  float t = uTiempo;
  vec2 a = vec2(sin(t * .62 + p.x * .0021 + p.y * .0013), .55 * sin(t * .81 + p.x * .0032 + 1.7));
  vec2 b = vec2(sin(t * 1.55 + p.x * .013 - p.y * .009), sin(t * 1.27 + p.y * .015 + p.x * .006));
  vec2 g = p - uGolpe.xy; float lejosG = length(g);
  vec2 soplido = uGolpe.z > .5 ? g / max(lejosG, 40.) * 13. * exp(-lejosG * lejosG / 1.5e5) * exp(-2.6 * uGolpe.w) * sin(min(uGolpe.w * 9., 14.) - lejosG * .008) : vec2(0.);
  return soplido + (a * (1.5 + 6.5 * lejos) + b * (.7 + 1.7 * lejos)) * (1. + uAgita);
}
`;

export const PANTALLA_V = /* glsl */ `#version 300 es
in vec2 aQ;
void main() { gl_Position = vec4(aQ, 0., 1.); }`;

/** The picture itself: the tree, always with its whole crown, the light, the mist. */
export const CUADRO_F = COMUN + /* glsl */ `
uniform sampler2D uArbol, uLejano, uMapa, uRuido;
uniform vec4 uZona;    // which part of the canvas the near picture holds
uniform float uLuz, uLejos, uLejania, uSinPie, uFuera, uSombra;
uniform vec2 uNivel; // the size of a texel on this screen, for each picture: no guessing
uniform vec4 uHalo;         // the warm air behind him, in CSS px
uniform float uHaloF;
uniform vec4 uMarco;        // the web in its place: a little light behind it, so that no dark one is lost in the dark
uniform float uMarcoF;
out vec4 o;
const vec3 NEGRO = vec3(.043, .035, .031);
const vec4 ENTERO = vec4(400., -700., 4000., 3000.); // what the whole tree's picture holds (edicion/lejano.mjs)
vec3 cuadro(vec2 p, float bias) { return textureLod(uArbol, (p - uZona.xy) / uZona.zw, uNivel.x + bias).rgb; }
void main() {
  vec2 s = vec2(gl_FragCoord.x, uVista.y * uDpr - gl_FragCoord.y) / uDpr - vec2(uVista.x * .5, uMedio);
  vec2 p = LUZ + (s + vec2(uVista.x * .5, uMedio) - uTree.xy) / uTree.z;
  float zoom = smoothstep(1., 2.1, uTree.w); // how far it is: 1 is the title's
  vec3 m = texture(uMapa, p / LIENZO).rgb;
  vec2 d = mece(p) * m.b * (1. - .75 * m.g * smoothstep(1000., 1300., p.y));
  d *= smoothstep(LIENZO.x, LIENZO.x - 220., p.x); // the swaying never looks past the edge of the painting
  vec3 c = cuadro(p + d, uLejos);
  float fondo = smoothstep(LIENZO.y - 240., LIENZO.y - 20., p.y); // under its last row the painting is only its dark: that row, stretched, was a comb of lines
  if (fondo > 0.) c = mix(c, textureLod(uArbol, (p + d - uZona.xy) / uZona.zw, 7.).rgb, fondo);
  // the light behind the crown, very slowly
  float late = .5 + .5 * sin(uTiempo * .62) * (.75 + .25 * sin(uTiempo * .23));
  float cerca = smoothstep(1050., 60., length((p - LUZ) * vec2(1., 1.15)));
  float lum = dot(c, vec3(.3, .59, .11));
  c += c * cerca * (late - .35) * .20 * smoothstep(.12, .7, lum);
  // the rays, one by one
  vec2 rl = p - LUZ;
  float ang = atan(rl.x, max(rl.y, 1.));
  float rayo = texture(uRuido, vec2(ang * .55 + uTiempo * .0045, .37)).r;
  float zonaRayo = smoothstep(420., 760., rl.y) * smoothstep(1250., 600., rl.y) * (1. - m.g) * smoothstep(.02, .09, lum);
  c *= 1. + zonaRayo * (rayo - .5) * 1.5;
  // the mist, in two sheets, in front of the foot of the tree
  float n1 = texture(uRuido, vec2(p.x * .00052 + uTiempo * .0065, p.y * .00105)).r;
  float n2 = texture(uRuido, vec2(p.x * .00098 - uTiempo * .0092, p.y * .0019 + .31)).r;
  float banda = smoothstep(1330., 1880., p.y) * smoothstep(2650., 2050., p.y);
  float bruma = smoothstep(.36, .92, n1 * .62 + n2 * .46) * banda;
  vec3 aire = mix(vec3(.112, .098, .084), vec3(.21, .155, .105), smoothstep(1100., 100., abs(p.x - LUZ.x)));
  c = mix(c, aire, bruma * .46);
  // from afar: the picture has no edges, only warm dark, and the tree stays lit in it
  // and where the near picture ends, the whole one goes on
  // a wide seam with no straight side: on the way it is in sight, and at rest it stays out of it
  vec2 un = (p - uZona.xy) / uZona.zw;
  float ancha = smoothstep(0., .18, uFuera), roto = ancha * (texture(uRuido, p * .00021 + .13).r - .5);
  float lejos = max(uLejania, smoothstep(mix(.90, .52, ancha), .97, un.x + .34 * roto * smoothstep(1., .8, un.x)) * smoothstep(0., .02, uFuera));
  lejos = max(lejos, max(smoothstep(mix(60., 520., ancha), 0., p.y * (1. + 1.2 * roto)), smoothstep(mix(.05, .44, ancha), 0., un.x * (1. + 1.2 * roto)) * step(1., uZona.x)));
  if (lejos > 0.) {
    vec2 a = vec2(s.x * .00085 - uSoplo * .16, s.y * .0016 - uSoplo * .03);
    float n5 = texture(uRuido, a * .55 + vec2(uTiempo * .002, .2)).r;
    float n6 = texture(uRuido, a * 1.35 + vec2(uTiempo * .005, n5 * .35)).r;
    float nube = smoothstep(.30, .95, n5 * .62 + n6 * .46);
    // warm black, the same everywhere; the gold, only near the light of the tree
    vec2 rl2 = (p - LUZ) * vec2(1., 1.12);
    float dl = length(rl2), oro = exp(-dl * dl / 7.5e5);
    vec3 niebla = NEGRO * (.88 + .34 * nube) + vec3(.34, .20, .09) * oro * (.22 + .5 * nube);
    // the whole tree, cut out: the same painting, and up close its own finest picture
    vec2 e = (p + d - ENTERO.xy) / ENTERO.zw;
    vec4 t4 = textureLod(uLejano, e, uNivel.y + uLejos);
    vec2 bordes = smoothstep(vec2(0.), vec2(.04), e) * smoothstep(vec2(0.), vec2(.04), 1. - e);
    float hay = t4.a * bordes.x * bordes.y;
    vec3 t = t4.rgb / max(t4.a, .02);
    float fino = (1. - smoothstep(1.15, 1.7, uTree.w)) * smoothstep(.0, .06, un.x) * smoothstep(0., .06, 1. - un.x) * smoothstep(0., .05, un.y) * smoothstep(.55, .95, hay);
    t = mix(t, c, fino);
    // red and ivory petals seen from afar do not add up to coral: each one keeps its side
    float gr = t.g / max(t.r, .01), coral = exp(-pow((gr - .47) / .15, 2.)) * smoothstep(.12, .4, t.r) * smoothstep(.62, .95, t.b / max(t.g, .01)) * smoothstep(1., 1.25, uTree.w);
    t *= mix(vec3(1.), vec3(.86, .56, .56), coral);
    // the light is shared out among the branches: no white disc in the middle
    float pico = max(t.r, max(t.g, t.b));
    t *= mix(1., min(1., .74 / max(pico, .01)), smoothstep(620., 60., dl));
    // far away it is the same crimson of the title: the air only darkens it, a little
    t *= 1. + .30 * zoom * smoothstep(.9, .3, pico);
    t = mix(t, NEGRO * 1.7, zoom * (.05 + .10 * nube + .22 * smoothstep(900., 1700., p.y)));
    hay *= 1. - uSinPie * smoothstep(1330., 1640., p.y);
    vec3 lejana = mix(niebla, t, hay);
    // at its foot, a bed of mist
    float pie = smoothstep(mix(1500., 1230., uSinPie), mix(1950., 1640., uSinPie), p.y) * exp(-pow((p.x - LUZ.x) / 1300., 2.)) * smoothstep(3100., 2000., p.y);
    lejana = mix(lejana, vec3(.105, .080, .058) * (.45 + .75 * nube), pie * .7);
    c = mix(c, lejana, lejos);
  }
  // the warm air behind him
  vec2 hp = (s + vec2(uVista.x * .5, uMedio) - uHalo.xy) / uHalo.zw;
  float halo = max(1. - dot(hp, hp), 0.);
  c += vec3(.24, .165, .085) * .42 * halo * halo * uHaloF * (.92 + .16 * late);
  if (uMarcoF > 0.) {
    float dm = length(max(abs(s + vec2(uVista.x * .5, uMedio) - uMarco.xy) - uMarco.zw, 0.)) / uMedio;
    c += vec3(.24, .160, .075) * uMarcoF * (.34 * exp(-dm * 9.) + .16 * exp(-dm * 3.2)) * (.92 + .16 * late);
  }
  c = mix(c, min(c, vec3(1., .94, .76)), uFuera); // on the way the light is always gold
  // it lights up from the light outwards
  float radio = length((p - LUZ) * vec2(1., 1.1));
  if (uLuz < 1.) { // it goes from branch to branch, not in a circle
    vec2 r = p - LUZ;
    float a = atan(r.y, r.x);
    float n = texture(uRuido, vec2(a * .3183 * .5 + .5, .13)).r * .6 + texture(uRuido, p * .0011).r * .5 + texture(uRuido, p * .0042).r * .3;
    radio *= .62 + .62 * n;
    radio += (.35 - lum) * 420. * smoothstep(0., 500., radio);
  }
  float frente = uLuz * 3600. - 420.;
  float luz = smoothstep(frente + 420., frente - 520., radio) * smoothstep(0., .12, uLuz);
  float borde = smoothstep(520., 0., abs(radio - frente)) * (1. - smoothstep(.55, 1., uLuz));
  if (uLuz >= 1.) luz = 1.; // lit, and lit all the way down
  c = c * luz * (1. + .7 * borde * step(.001, uLuz)) + c * vec3(1., .5, .2) * borde * .5 * step(.001, uLuz);
  // out of the canvas, its own dark
  vec2 u = (p - uZona.xy) / uZona.zw;
  float dentro = smoothstep(0., .02, u.x) * smoothstep(0., .02, 1. - u.x);
  c = mix(NEGRO * luz, c, mix(1., dentro, uFuera * (1. - lejos)));
  c = max(c * (1. - uSombra), NEGRO * .82);
  // a grain that hides the steps of the darkest tones
  float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(c + (g - .5) / 255., 1.);
}`;

/** Every petal there is, one program: what the wind and the burst have worked out for each one (estallido.ts, Hojas). */
export const HOJA_V = COMUN + /* glsl */ `
in vec2 aQ;
in vec4 aP;  // where it is on the screen, half its side, and how near it is (1, on the plane of the screen)
in vec4 aG;  // how it is turned, pitched and rolled; which one of the sheet it is, and its opacity in the decimals
uniform float uCeldaPx, uLuz, uVe; // how much all of them can be seen
uniform float uMetralla; // the explosion's: aG is how it points, how long and how wide it is
out vec2 vQ; out vec2 vCelda; out vec3 vLuz; out float vLod; out float vBorro; out float vFilo; out float vA; out vec2 vHacia;
mat2 rota(float a) { float s = sin(a), c = cos(a); return mat2(c, s, -s, c); }
void main() {
  float cel = floor(aG.w), alfa = min(fract(aG.w) * 1.02, 1.) * smoothstep(.55, .95, uLuz) * uVe, tam = aP.z;
  if (alfa < .01 || tam < .4) { gl_Position = vec4(2., 2., 2., 1.); vQ = vCelda = vHacia = vec2(0.); vLuz = vec3(0.); vLod = vBorro = vFilo = vA = 0.; return; }
  vCelda = vec2(mod(cel, 4.), floor(cel / 4.));
  vBorro = smoothstep(1.7, 3.9, aP.w); // only what is much nearer than what you look at
  if (uMetralla > .5) { // long, as what flies too fast to be seen, and pointing where it goes: the petals of the sheet lean 45 degrees
    float largo = max(1., aG.y);
    vBorro = smoothstep(1.7, 3.9, aP.w * .55);
    gl_Position = lugar(aP.xy + rota(aG.x) * (vec2(largo, aG.z / sqrt(largo)) * (rota(.7854) * aQ)) * tam);
    vLod = clamp(log2(uCeldaPx / max(2. * tam * uDpr, 1.)) + .25 * (largo - 1.), 0., 5.);
    vLuz = vec3(1.04, 1., .94) * (1. - .22 * vBorro); vFilo = .3 * (1. - min(vBorro * 1.6, 1.)); vHacia = vec2(-.7071, .7071);
    vQ = aQ; vA = alfa * (1. - .15 * vBorro);
    return;
  }
  // it rolls and pitches as a loose petal does, but it is never a thread
  float llano = 1. - .6 * smoothstep(0., .25, vBorro), deCanto = step(1.5, vCelda.y);
  float a = aG.y * mix(1.12, .5, deCanto) * llano, b = aG.z * mix(.95, .4, deCanto) * llano;
  vec3 l = vec3(rota(aG.x) * aQ, .22 * (1. - smoothstep(0., .25, vBorro)) * (dot(aQ, aQ) - .6));
  l = vec3(l.x, l.y * cos(a) - l.z * sin(a), l.y * sin(a) + l.z * cos(a));
  l = vec3(l.x * cos(b) + l.z * sin(b), l.y, -l.x * sin(b) + l.z * cos(b));
  gl_Position = lugar(aP.xy + l.xy * tam);
  vLod = clamp(log2(uCeldaPx / max(2. * tam * uDpr, 1.)), 0., 5.);
  // the tree lights them from behind: the nearer to it, the more gold; far away, in the dark
  vec2 aLuz = aP.xy - uTree.xy; float dl = length(aLuz) / (uMedio * 2.), cara = abs(cos(a) * cos(b));
  float cae = exp(-dl * 3.6);
  vLuz = (.40 + .42 * cara + .72 * cae) * mix(.60, 1., smoothstep(.3, .95, aP.w)) * (1. - .28 * vBorro) * mix(vec3(1., .94, .87), vec3(1.10, .98, .80), cae);
  vFilo = (.16 + .8 * exp(-dl * 3.)) * (1. - .85 * min(vBorro * 1.6, 1.));
  vHacia = normalize(-aLuz + .001) * rota(aG.x);
  vQ = aQ; vA = alfa * (1. - .18 * vBorro);
}`;
export const HOJA_F = COMUN + /* glsl */ `
uniform sampler2D uPetalos;
in vec2 vQ; in vec2 vCelda; in vec3 vLuz; in float vLod; in float vBorro; in float vFilo; in float vA; in vec2 vHacia;
out vec4 o;
vec4 trozo(vec2 q, float lod) { return textureLod(uPetalos, (vCelda + clamp(q * .5 + .5, .03, .97)) / vec2(4., 3.), lod); }
void main() {
  vec4 c;
  if (vBorro > .01) { // out of focus: a soft disc of samples, never a hard edge
    float w = vBorro * .13, l = min(vLod + vBorro * 2.2, 3.8);
    c = trozo(vQ, l) * .28;
    for (int i = 0; i < 6; i++) { float a = float(i) * 1.0472 + .4; c += trozo(vQ + w * vec2(cos(a), sin(a)), l) * .12; }
  } else c = trozo(vQ, vLod);
  // against the light the edge catches fire
  float filo = c.a * (1. - smoothstep(.45, .98, trozo(vQ, min(vLod + 2.6, 5.)).a));
  filo *= smoothstep(.05, .85, dot(vQ, vHacia)) * smoothstep(4.6, 2.4, vLod);
  c.rgb = c.rgb * vLuz + vec3(1., .66, .27) * filo * vFilo;
  // never brighter than the light itself, and nothing left at the edge of its square
  c.rgb = min(c.rgb, vec3(1., .94, .80) * c.a);
  vec2 e = abs(vQ);
  o = c * vA * smoothstep(1., .84, max(e.x, e.y));
  if (o.a < .004) discard;
}`;
/** The gold light of the explosion, added to what there is: warm, never white. */
export const BRILLO_F = COMUN + /* glsl */ `
uniform vec4 uLuces; // two lights: how strong and how wide, each
uniform vec2 uCentro;
out vec4 o;
void main() {
  vec2 s = (vec2(gl_FragCoord.x, uVista.y * uDpr - gl_FragCoord.y) / uDpr - uCentro);
  float d = dot(s, s), g = uLuces.x * exp(-d / (uLuces.y * uLuces.y)) + uLuces.z * exp(-d / (uLuces.w * uLuces.w));
  float r = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  o = vec4(max(min(g, 1.05) * vec3(.922, .588, .275) + (r - .5) * step(.002, g) / 255., 0.), 0.);
}`;

/**
 * A web in its place, with a very thin edge of gold. It leaves in petals: a front goes over it from the side of the crown,
 * lit and torn. The petals are born on that same front (mundo.ts, rasga), so both share its sum.
 */
export const WEB_V = COMUN + /* glsl */ `
in vec2 aQ;
uniform vec4 uWeb;     // centre and half sides
out vec2 vU;
void main() { vU = aQ * .5 + .5; gl_Position = lugar(uWeb.xy + aQ * uWeb.zw); }`;
export const WEB_F = COMUN + /* glsl */ `
uniform sampler2D uImagen, uRuido;
uniform vec2 uCorte, uDonde; // the share of the picture that fits in the frame, and from where
uniform vec2 uLados;  // half its sides, in CSS px
uniform float uFase, uAlto, uBrillo, uHay, uCalor; // and how much it is there, and the heat of the blow it still has
in vec2 vU;
out vec4 o;
float azar(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
/** A petal in each cell of a grid: how far inside it, 0 to 1, which one it is, and its light. */
vec3 trozo(vec2 p, float k) {
  vec3 m = vec3(0.);
  vec2 c = floor(p);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 q = c + vec2(i, j); float r = azar(q + k), g = azar(q + k + 41.) * 6.283;
    vec2 v = p - q - vec2(azar(q + k + 9.), azar(q + k + 23.));
    v = vec2(cos(g) * v.x + sin(g) * v.y, cos(g) * v.y - sin(g) * v.x) / vec2(.82, .44) / (.65 + .5 * r);
    v.y *= 1. + .55 * v.x; // rounder at one end
    float e = max(0., 1. - dot(v, v));
    if (e > m.x) m = vec3(e, azar(q + k + 77.), r);
  }
  return m;
}
void main() {
  vec3 c = texture(uImagen, uDonde + vU * uCorte).rgb;
  vec2 b = (1. - abs(vU * 2. - 1.)) * uLados;
  c = mix(c, vec3(.80, .62, .34), .85 * (1. - smoothstep(.9, 1.5, min(b.x, b.y))));
  float hay = 1.;
  if (uFase > 0.) {
    float a = (uAlto > .5 ? vU.y * .86 + vU.x * .14 : vU.x * .72 + vU.y * .28) + .30 * (texture(uRuido, vU * vec2(.55, .42)).r - .5) + .10 * (texture(uRuido, vU * vec2(2.7, 2.1)).r - .5);
    float d = a - (-.30 + 1.46 * uFase);
    // on the front only petals are left, each one turned its own way, that get smaller until the wind takes them
    vec2 px = vU * uLados * 2. + vec2(.30, .24) * uLados * max(-d, 0.) * (1. + 4. * max(-d, 0.)); float g = clamp(uLados.x / 28., 8., 15.); vec3 h = trozo(px / g, 0.), h2 = trozo(px / (g * .67) + 7.3, 3.);
    if (h2.x > h.x) h = h2;
    float queda = d + .17 * h.x * (1. - smoothstep(.02, -.03, d) * (1. - smoothstep(2., 26. + 40. * azar(floor(px / 24.)), min(b.x, b.y)))); // no straight row of them on its edges
    hay = smoothstep(0., .012, queda);
    float suelto = smoothstep(.02, -.05, d), filo = exp(-max(d, 0.) * 22.), cerca = exp(-max(d, 0.) * 7.);
    vec3 hoja = h.y < .5 ? vec3(.47, .045, .07) : vec3(.74, .66, .54);
    c = mix(c, hoja * (.62 + .5 * h.z) * (.8 + .35 * h.x), suelto);
    c = c * (1. + .25 * cerca * (1. - suelto)) + vec3(1., .60, .24) * (.55 * filo + .14 * cerca) * (1. - .93 * suelto) * smoothstep(0., .1, uFase);
  }
  o = vec4(min(c * uBrillo + uCalor * vec3(.31, .15, .055), vec3(1.)), 1.) * hay * uHay;
}`;

/** The balcony and him, on their own planes. */
export const PLANO_V = COMUN + /* glsl */ `
in vec2 aQ;
uniform vec3 uCaja;  // corner and side of the balcony on the screen
uniform vec4 uTrozo; // which part of the square this picture holds
out vec2 vU; out vec2 vC;
void main() {
  vec2 q = aQ * .5 + .5;
  vC = uTrozo.xy + q * uTrozo.zw; vU = q;
  gl_Position = lugar(uCaja.xy + vC * uCaja.z);
}`;
const PLANO_F = COMUN + /* glsl */ `
uniform float uLuz, uPie, uCorta, uBrillo;
in vec2 vU; in vec2 vC;
out vec4 o;
vec4 luz(vec4 c) {
  float late = .5 + .5 * sin(uTiempo * .62) * (.75 + .25 * sin(uTiempo * .23));
  c.rgb *= .95 + .12 * late;
  c *= 1. - uPie * smoothstep(.70, .95, vC.y);
  c *= 1. - uCorta * smoothstep(.62, .97, vC.x); // no straight end where the picture is cut
  return vec4(c.rgb * smoothstep(.42, .9, uLuz) * uBrillo, c.a * smoothstep(.25, .5, uLuz));
}
`;
export const TERRAZA_F = PLANO_F + /* glsl */ `
uniform sampler2D uImagen;
void main() { o = luz(texture(uImagen, vU)); }`;
/**
 * Him: the still picture and, while a gust lasts, its video over it (the colour in its left half, the shape in the right
 * one). The bars of the front railing are cut out of both here, so they never move.
 */
export const EL_F = PLANO_F + /* glsl */ `
uniform sampler2D uImagen, uReja, uVideo;
uniform float uNivel, uCuanto;
vec4 rafaga(vec2 u) {
  float m = exp2(ceil(uNivel)) / float(textureSize(uVideo, 0).x); // the halves do not mix
  vec3 c = textureLod(uVideo, vec2(min(u.x * .5, .5 - m), u.y), uNivel).rgb;
  float a = clamp((textureLod(uVideo, vec2(max(.5 + u.x * .5, .5 + m), u.y), uNivel).g - .02) / .96, 0., 1.);
  return vec4(c * a, a);
}
void main() {
  vec4 c = textureLod(uImagen, vU, uNivel);
  if (uCuanto > 0.) c = mix(c, rafaga(vU), uCuanto);
  // at the very edge of a bar the cloth goes on under it: with both half there, the lit tree would show between them as a red thread
  o = luz(c * (1. - smoothstep(.42, .98, texture(uReja, vU).r)));
}`;
