// Modern pixel-art space scene behind the page.
//
// Pipeline (WebGL 1):
//   1. scene:     pixel art at ~270 lines into a low-res buffer. RGB is color,
//                 alpha is how emissive the pixel is (stars, lights, reactor).
//   2. blur x2:   half-res separable blur of the scene, for depth of field.
//   3. bloom x2:  half-res separable blur of emissive pixels only, for glow.
//   4. composite: full-res; crisp nearest-neighbor art pixels, offset by the
//                 sub-pixel part of the scroll so motion is smooth, then depth
//                 of field, bloom, light shafts, bokeh, vignette and grading.
//
// The hero scene is a planet, the sun, and small vignettes of past work: a
// rocket launching from a ridge with a smoke trail and a sky crane that
// delivers the next one (Pratt & Whitney), transmission lines on the far
// ridge (Powertech), a scrap baler (VIM Recyclers), and an office tower with a
// live market board (Goldman Sachs). It is attached to the page and scrolls away with the hero; below
// it a starfield and nebula sit softly out of focus behind the content.
(function () {
  "use strict";

  var LINES = 270; // target art resolution, vertical

  var VERT = "attribute vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }";

  var COMMON = `
precision highp float;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x), u.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + 11.7; a *= 0.5; } return v; }
`;

  var SCENE = COMMON + `
#define PI 3.14159265
uniform vec2 uBuf;        // buffer size in art pixels (one spare row above and below the screen)
uniform float uView;      // screen height in art pixels
uniform float uTime;
uniform float uScrollPx;  // whole art pixels of page scroll
uniform float uWarp;      // smoothed scroll speed, 0..1
uniform vec4 uScene;      // planet center xy, radius, horizon y (uv units)
uniform vec2 uPad;        // launch pad x, ground y
uniform vec2 uPath;       // how far the rocket drifts sideways and climbs over its ascent
uniform vec2 uSun;        // sun position
uniform vec2 uSites;      // x of the recycling yard and of the office tower

const vec3 SPACE = vec3(0.02, 0.045, 0.07);
const float CYCLE = 30.0;   // seconds per launch loop
const float LAUNCH = 2.5;   // ignition to liftoff
const float ASCENT = 12.0;  // liftoff to out of sight
const float PITCH = 0.25;   // share of the ascent flown straight up before the rocket pitches over
const float ARRIVE = 19.0;  // sky crane flies in carrying the next rocket
const float SETDOWN = 24.0; // rocket touches down on the pad
const float DEPART = 25.0;  // crane lets go and climbs away
const float GONE = 28.5;    // crane out of sight
const float CABLE = 10.0;   // crane cable length, in art pixels

float E;                  // emissive amount of the current pixel
float PXU;                // one art pixel in uv units

// Hue-shifted ramps: shadows lean violet, highlights lean warm.
vec3 rampPlanet(float t){
  return t < 0.18 ? vec3(0.12, 0.09, 0.25) : t < 0.4 ? vec3(0.36, 0.2, 0.38) : t < 0.64 ? vec3(0.74, 0.38, 0.36) : t < 0.86 ? vec3(0.96, 0.66, 0.46) : vec3(1.0, 0.88, 0.68);
}
// Muted sea-green horizon up through teal and navy to deep space.
vec3 skyGrad(float t){
  vec3 c = mix(vec3(0.34, 0.56, 0.5), vec3(0.17, 0.37, 0.41), smoothstep(0.0, 0.12, t));
  c = mix(c, vec3(0.08, 0.2, 0.29), smoothstep(0.1, 0.35, t));
  c = mix(c, vec3(0.035, 0.09, 0.16), smoothstep(0.3, 0.65, t));
  return mix(c, SPACE, smoothstep(0.6, 1.0, t));
}

vec3 space(vec2 uv, vec2 px){
  vec3 col = SPACE;
  // Nebula in clean posterized bands of teal, green and blue.
  vec2 q = uv * 1.4 + vec2(0.0, uScrollPx / uView * 0.15);
  float n = fbm(q + vec2(uTime * 0.008, 0.0) + fbm(q + 3.3) * 1.3);
  float lv = floor(smoothstep(0.42, 0.85, n) * 4.0) / 4.0;
  vec3 neb = mix(vec3(0.06, 0.22, 0.32), vec3(0.08, 0.32, 0.24), fbm(q * 0.6 + 7.0));
  neb = mix(neb, vec3(0.1, 0.16, 0.4), smoothstep(0.55, 0.8, fbm(q * 0.9 + 2.0)));
  col = mix(col, neb, lv * 0.55);

  // Pixel stars in three parallax layers; warp stretches them.
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float speed = 0.5 / (1.0 + fi * 1.4);
    vec2 p = px + floor(vec2(0.0, uScrollPx * speed + uTime * 1.2 * speed)) + vec2(fi * 97.0, fi * 53.0);
    float L = 1.0 + floor(uWarp * 26.0 * speed);
    float h = hash(vec2(p.x, floor(p.y / L)) + fi * 17.0);
    float on = step(0.9955 + fi * 0.001, h) * step(fract(p.y / L) * L, max(L * 0.75, 1.0));
    float tw = 0.6 + 0.4 * sin(uTime * (1.0 + fract(h * 91.0) * 2.0) + h * 50.0);
    vec3 tint = fract(h * 731.0) > 0.6 ? vec3(0.65, 0.9, 1.0) : (fract(h * 377.0) > 0.8 ? vec3(0.7, 1.0, 0.8) : vec3(1.0));
    if (on > 0.0) { col = mix(col, tint, tw * (1.0 - fi * 0.25)); E = max(E, tw * (1.0 - fi * 0.3)); }
  }
  // Bright four-point stars.
  vec2 qq = px + floor(vec2(0.0, uScrollPx * 0.6 + uTime * 0.8));
  vec2 g = floor(qq / 30.0);
  vec2 c = g * 30.0 + floor(vec2(hash(g), hash(g + 9.1)) * 24.0) + 3.0;
  vec2 d = abs(qq - c);
  if (hash(g + 4.4) > 0.93 && ((d.x < 0.5 && d.y < 2.5) || (d.y < 0.5 && d.x < 2.5))) {
    float core = d.x + d.y < 0.5 ? 1.0 : 0.55;
    col = mix(col, vec3(0.92, 1.0, 0.96), core);
    E = max(E, core);
  }
  return col;
}

vec4 planet(vec2 uv){
  vec2 d = uv - uScene.xy; float R = uScene.z;
  float r = length(d);
  if (r > R + PXU) return vec4(0.0);
  if (r > R) return vec4(0.03, 0.06, 0.1, 1.0); // 1px outline
  vec3 n = vec3(d / R, sqrt(max(1.0 - r * r / (R * R), 0.0)));
  vec3 L = normalize(vec3(uSun - uScene.xy, 0.35));
  float lat = n.y;
  float lon = atan(n.x, n.z) + uTime * 0.03;
  float band = fbm(vec2(lon * 1.6, lat * 14.0)) + lat * 3.0;
  float t = max(dot(n, L), 0.0) * 0.95 + 0.05;
  t += (fract(band * 2.0) < 0.5 ? 0.08 : -0.06);
  vec2 sp = vec2(mod(lon - 0.5 + PI, 2.0 * PI) - PI, (lat + 0.32) * 2.8);
  if (length(sp * vec2(1.0, 1.5)) < 0.3) t -= 0.2;
  vec3 col = rampPlanet(clamp(t, 0.0, 1.0));
  // Atmosphere: a glowing rim on the sunward edge.
  float rim = smoothstep(R - 2.5 * PXU, R, r) * smoothstep(-0.2, 0.6, dot(normalize(d), normalize(uSun - uScene.xy)));
  if (rim > 0.3) { col = mix(col, vec3(0.55, 0.95, 1.0), 0.7); E = max(E, 0.55); }
  return vec4(col, 1.0);
}

// ---------- Rocket ----------

// Rocket progress: k is 0 on the pad and 1 at the end of the ascent.
// The rocket climbs straight up first, then pitches over and arcs downrange.
float ascentK(float ph){ return clamp((ph - LAUNCH) / ASCENT, 0.0, 1.3); }
float turnK(float k){ return max(k - PITCH, 0.0) / (1.0 - PITCH); }
vec2 rocketPos(float k){ return uPad + vec2(uPath.x * pow(turnK(k), 2.6), uPath.y * k * k); }
float rocketScale(float k){ return mix(1.0, 0.35, smoothstep(0.0, 1.0, k)); }
// Tilt follows the direction of travel, so it stays upright until the turn begins.
float rocketTilt(float k){ return k > 0.0 ? atan(2.6 * uPath.x * pow(turnK(k), 1.6) / (1.0 - PITCH), 2.0 * uPath.y * k) : 0.0; }

// While being delivered, the rocket hangs under the crane as it glides down
// from the upper right and eases to a stop on the pad.
vec2 deliverOffset(float ph){ float u = 1.0 - clamp((ph - ARRIVE) / (SETDOWN - ARRIVE), 0.0, 1.0); return vec2(0.14, 0.9) * u * u * u; }

// Rocket placement at any moment of the loop: xy position, z scale (0 when
// out of sight), w tilt.
vec4 rocketState(float ph){
  if (ph >= ARRIVE) return vec4(uPad + deliverOffset(ph), 1.0, 0.0);
  float k = ascentK(ph);
  if (k > 1.25) return vec4(0.0);
  return vec4(rocketPos(k), rocketScale(k), rocketTilt(k));
}

// Two-stage launch vehicle in rocket-local pixels (y up from the engine
// mount, x across). Half-width 2px; ogive fairing on top. Grown by margin m.
float fairingHW(float y){ float t = clamp((y - 25.0) / 7.0, 0.0, 1.0); return 2.0 * sqrt(max(1.0 - t * t, 0.0)); }
bool inRocket(vec2 q, float m){
  float ax = abs(q.x);
  if (q.y >= -m && q.y <= 25.0 && ax <= 2.0 + m) return true;                    // stages
  if (q.y > 25.0 && q.y <= 32.0 + m && ax <= fairingHW(q.y) + 0.3 + m) return true; // fairing
  if (q.y < 0.0 && q.y >= -2.0 - m && ax <= 1.0 + (-q.y) * 0.35 + m) return true;   // nozzle bells
  if (q.y >= 16.0 - m && q.y <= 17.0 + m && ax <= 3.0 + m) return true;            // grid fins
  return false;
}

vec4 rocket(vec2 uv, float ph){
  vec4 st = rocketState(ph);
  if (st.z == 0.0) return vec4(0.0);
  float k = ascentK(ph);
  vec2 pos = st.xy;
  vec2 d = (uv - pos) / (PXU * st.z);
  if (dot(d, d) > 2500.0) return vec4(0.0);
  float tilt = st.w;
  float cs = cos(tilt), sn = sin(tilt);
  vec2 q = vec2(cs * d.x - sn * d.y, sn * d.x + cs * d.y);
  float ax = abs(q.x);

  // Exhaust plume: white-hot core with shock diamonds, fading to yellow and
  // orange, widening slightly downstream. Mostly steady, with a small flicker.
  if (ph > 0.6 && ph < ARRIVE && q.y < -2.0) {
    float flick = hash(vec2(floor(uTime * 15.0), 3.0));
    float len = (ph < LAUNCH ? mix(3.0, 12.0, smoothstep(0.6, LAUNCH, ph)) : mix(16.0, 22.0, smoothstep(0.0, 0.6, k))) + flick * 1.5;
    float dist = -2.0 - q.y;
    float f = dist / len;
    float w = 1.7 + dist * 0.12 * (1.0 + k);
    w *= 1.0 - smoothstep(0.75, 1.0, f) * 0.7;
    if (f < 1.0 && ax <= w) {
      E = 1.0;
      float diamond = abs(fract(dist / 4.0 + 0.25) - 0.5) * 2.0 + ax / max(w, 0.5);
      if (f < 0.55 && diamond < 0.75) return vec4(1.0, 1.0, 0.94, 1.0);
      if (f < 0.35 && ax < w * 0.6) return vec4(1.0, 0.93, 0.68, 1.0);
      if (f < 0.65) return vec4(1.0, 0.76, 0.4, 1.0);
      E = 0.8;
      return vec4(1.0, 0.52, 0.26, 1.0);
    }
  }
  if (!inRocket(q, 0.0)) return inRocket(q, 1.0) ? vec4(0.02, 0.05, 0.07, 1.0) : vec4(0.0);

  // Column shading from the sun side: highlight, two mids, shadow.
  vec2 L2 = normalize(uSun - pos);
  float side = cs * L2.x - sn * L2.y;
  float t = q.x * sign(side);
  float hw = q.y > 25.0 ? fairingHW(q.y) : 2.0;
  float lit = t / max(hw, 0.6);
  vec3 col = lit > 0.5 ? vec3(0.97, 0.99, 0.97) : lit > -0.1 ? vec3(0.84, 0.88, 0.88) : lit > -0.6 ? vec3(0.64, 0.7, 0.73) : vec3(0.4, 0.46, 0.52);
  float y = floor(q.y);
  if (q.y < 0.0) col = lit > 0.0 ? vec3(0.34, 0.36, 0.4) : vec3(0.16, 0.18, 0.22);        // nozzle bells
  else if (y < 2.0) col *= vec3(0.55, 0.58, 0.62);                                     // engine section
  else if (y == 17.0 || y == 18.0) col = lit > 0.0 ? vec3(0.22, 0.25, 0.28) : vec3(0.1, 0.12, 0.15); // interstage
  else if (y == 9.0 || y == 22.0) col *= 0.88;                                         // panel lines
  if (q.y >= 16.0 && q.y <= 17.0 && ax > 2.0) col = vec3(0.3, 0.33, 0.37);             // grid fins
  if (q.y >= 1.0 && q.y < 8.0 && ax > 1.2 && ax <= 2.0 && lit < -0.3) col = vec3(0.22, 0.25, 0.3); // stowed legs
  return vec4(col, 1.0);
}

// Sky crane that lowers the next rocket onto the pad, lets go, and climbs
// away. Local pixels: y up from the bottom of the hull, x across.
bool inCrane(vec2 q, float m){
  float ax = abs(q.x);
  if (q.y >= -m && q.y < 4.0 + m && ax <= (q.y < 1.0 ? 5.0 : 6.0) + m) return true;  // hull, chamfered belly
  if (q.y >= 4.0 - m && q.y < 6.0 + m && ax <= (q.y < 5.0 ? 3.0 : 2.0) + m) return true; // canopy
  if (q.y >= 2.0 - m && q.y < 3.0 + m && ax <= 9.0 + m) return true;                  // struts
  if (q.y >= -m && q.y < 5.0 + m && ax >= 9.0 - m && ax <= 12.0 + m) return true;     // engine pods
  return false;
}

vec4 crane(vec2 uv, float ph){
  if (ph < ARRIVE || ph > GONE) return vec4(0.0);
  float lift = clamp((ph - DEPART) / (GONE - DEPART), 0.0, 1.0);
  vec2 pos = uPad + vec2(0.0, (33.0 + CABLE) * PXU) + deliverOffset(ph) + vec2(-0.05, 1.0) * lift * lift;
  vec2 q = (uv - pos) / PXU;
  float ax = abs(q.x);
  if (ax > 14.0 || q.y < -CABLE - 2.0 || q.y > 8.0) return vec4(0.0);

  // Down-firing thrusters under the pods, working harder as it climbs away.
  float flick = hash(vec2(floor(uTime * 18.0), 5.0));
  float flen = 2.5 + flick * 1.5 + (ph < DEPART ? 0.5 : 3.0 * smoothstep(0.0, 0.4, lift));
  if (q.y < 0.0 && q.y > -flen && ax > 9.5 && ax < 11.5) {
    E = 1.0;
    return q.y > -1.5 ? vec4(1.0, 0.95, 0.8, 1.0) : vec4(1.0, 0.6, 0.3, 1.0);
  }

  // Cable and hook; the cable reels in once the rocket is released.
  float len = CABLE * (1.0 - smoothstep(DEPART, DEPART + 1.2, ph));
  if (q.y < 0.0 && q.y >= -len && ax < 0.5) return vec4(0.16, 0.18, 0.22, 1.0);
  if (len > 0.5 && q.y < -len && q.y >= -len - 1.0 && ax < 1.5) return vec4(0.5, 0.52, 0.55, 1.0);

  if (!inCrane(q, 0.0)) return inCrane(q, 1.0) ? vec4(0.02, 0.05, 0.07, 1.0) : vec4(0.0);

  // Industrial amber hull, lit from above and from the sun's side.
  float y = floor(q.y);
  float lit = (q.y - 2.5) / 3.0 + q.x * sign(uSun.x - pos.x) / 24.0;
  vec3 col = lit > 0.35 ? vec3(1.0, 0.84, 0.52) : lit > -0.1 ? vec3(0.9, 0.62, 0.34) : lit > -0.5 ? vec3(0.66, 0.4, 0.3) : vec3(0.38, 0.24, 0.26);
  if (y == 1.0 && ax < 6.0 && mod(floor(q.x), 2.0) == 0.0) col = vec3(0.16, 0.13, 0.16); // hazard stripe
  if (ax >= 9.0) col = lit > 0.0 ? vec3(0.42, 0.45, 0.5) : vec3(0.2, 0.22, 0.27);        // engine pods
  if (y >= 4.0 && ax < 3.0) {                                                         // canopy
    col = ax < 1.0 && y == 4.0 ? vec3(0.85, 1.0, 1.0) : vec3(0.4, 0.78, 0.88);
    E = max(E, 0.35);
  }
  if (y == 4.0 && ax >= 11.0) {                                                       // nav lights
    float on = step(0.55, fract(uTime * 1.1 + (q.x > 0.0 ? 0.5 : 0.0)));
    col = q.x > 0.0 ? mix(vec3(0.1, 0.3, 0.15), vec3(0.4, 1.0, 0.55), on) : mix(vec3(0.3, 0.1, 0.1), vec3(1.0, 0.3, 0.25), on);
    E = max(E, on);
  }
  return vec4(col, 1.0);
}

// Billowing smoke: a trail of puffs emitted on a fixed clock so they never
// slide. Each grows, drifts, and shrinks away. Crisp edges, three tones.
vec4 smoke(vec2 uv, float ph){
  float best = 0.0; vec2 bn = vec2(0.0); float bage = 99.0;
  float stepT = 0.2;
  float kNow = floor(ph / stepT);
  for (int i = 0; i < 56; i++) {
    float te = (kNow - float(i)) * stepT;
    if (te < 0.6) break;
    if (te > LAUNCH + ASCENT * 0.85) continue;
    float age = ph - te;
    float hs = hash(vec2(te, 7.0));
    vec2 c; float r;
    if (te < LAUNCH + 0.6) {
      // Ground cloud rolling out sideways from the pad.
      float dir = hs < 0.5 ? -1.0 : 1.0;
      c = uPad + vec2(dir * (0.012 + age * (0.012 + hs * 0.01)), 0.005 + age * 0.0035);
      r = min(0.012 + age * 0.0065, 0.042);
    } else {
      float k = ascentK(te);
      c = rocketPos(k) - vec2(0.0, 0.03 * rocketScale(k)) + vec2(age * 0.005 + (hs - 0.5) * 0.006, age * 0.0015);
      r = min((0.006 + age * 0.0045) * mix(1.0, 0.75, smoothstep(0.0, 1.0, k)), 0.035);
    }
    r *= smoothstep(10.0, 4.5, age);
    vec2 dd = uv - c;
    float rr = r * (1.0 + 0.12 * sin(atan(dd.y, dd.x) * 5.0 + hs * 20.0));
    float v = 1.0 - length(dd) / max(rr, 1e-4);
    if (v > best) { best = v; bn = dd / max(rr, 1e-4); bage = age; }
  }
  if (best <= 0.0) return vec4(0.0);
  float lit = dot(bn, normalize(uSun - uPad)) * 0.5 + 0.5 + best * 0.15;
  vec3 col = lit > 0.66 ? vec3(0.9, 0.94, 0.93) : lit > 0.4 ? vec3(0.66, 0.74, 0.76) : vec3(0.36, 0.43, 0.5);
  if (bage < 0.8) { col = mix(col, vec3(1.0, 0.72, 0.42), 0.6 * (1.0 - bage / 0.8)); E = max(E, 0.5 * (1.0 - bage / 0.8)); }
  return vec4(col, 1.0);
}

float ridgeH(float x, float base, float amp, float freq, float seed){
  return base + amp * fbm(vec2(x * freq + seed, seed));
}
float farRidge(float x){ return ridgeH(x, uScene.w - 0.01, 0.1, 2.4, 3.0); }
float midRidge(float x){ return ridgeH(x, uScene.w - 0.055, 0.08, 4.2, 9.0); }
// Level the ground at height y between a and b, blending back over a short slope.
float levelOut(float h, float x, float a, float b, float y){
  return mix(h, y, smoothstep(a - 0.035, a, x) * smoothstep(b + 0.035, b, x));
}

// ---------- Transmission line (Powertech) ----------

// Distant lattice pylons along the far ridge, strung with sagging conductors.
// Kept dim: a silhouette just darker than the sky behind it.
const float SPAN = 0.3;
const vec3 PYLON = vec3(0.12, 0.25, 0.29);
bool inPylon(vec2 q){
  float ax = abs(q.x), y = floor(q.y);
  if (q.y < 0.0 || q.y >= 15.0) return false;
  if (y == 10.0 && ax <= 5.0) return true;                 // lower crossarm
  if (y == 13.0 && ax <= 4.0) return true;                 // upper crossarm
  if ((y == 9.0 && abs(ax - 5.0) < 0.5) || (y == 12.0 && abs(ax - 4.0) < 0.5)) return true; // insulators
  if (y >= 10.0) return ax < 1.0;                          // mast
  float hw = 3.0 - y * 0.2;                                // tapering legs
  return ax <= hw && (ax > hw - 1.0 || mod(y, 3.0) == 0.0);
}
// 0: nothing, 1: pylon or conductor, 2+: a spark running along the lower
// conductor, its fractional part how far down the trail this pixel is.
float powerline(vec2 uv){
  float k = floor(uv.x / SPAN + 0.5);
  float bx = k * SPAN;
  vec2 q = (uv - vec2(bx, farRidge(bx))) / PXU;
  if (inPylon(q)) return 1.0;
  // Conductors from each crossarm tip to the same tip on the next pylon.
  float k0 = floor(uv.x / SPAN);
  float x0 = k0 * SPAN, x1 = x0 + SPAN;
  float y0 = farRidge(x0), y1 = farRidge(x1);
  float s = (uv.x - x0 - 5.0 * PXU) / (SPAN - 10.0 * PXU);
  if (s < 0.0 || s > 1.0) return 0.0;
  float base = mix(y0, y1, s) - 6.0 * PXU * 4.0 * s * (1.0 - s);
  float dy = (uv.y - base) / PXU;
  if (abs(dy - 10.5) < 0.5) {
    float behind = (-1.4 + mod(uTime, 13.0) * 0.22 - uv.x) / PXU;  // pixels behind the spark head
    if (behind >= 0.0 && behind < 5.0) return 2.0 + behind / 5.0;
    return 1.0;
  }
  return abs(dy - 13.5) < 0.5 ? 1.0 : 0.0;
}

// ---------- Recycling yard (VIM Recyclers) ----------

// A conveyor feeds cans and cardboard into a vertical baler; the ram crushes
// them into a bale, which is pushed out and rolled into the shed. Local
// pixels: y up from the ground, x across from the middle of the baler.
const float BALE_T = 7.0;    // seconds per bale
const float FEED = 3.8;      // conveyor runs, chamber fills
const float PRESS = 4.6;     // ram reaches the bottom
const float RAISE = 5.0;     // ram starts back up
const float EJECT = 5.7;     // ram is up, bale starts out
const float OUT = 6.6;       // bale is on the conveyor
const vec2 BELT_A = vec2(-21.0, 1.0), BELT_B = vec2(-8.0, 17.0);

vec3 scrap(vec2 c, float id){
  float h = hash(c + vec2(id * 7.13, id * 3.7));
  return h < 0.42 ? vec3(0.66, 0.5, 0.32) : h < 0.68 ? vec3(0.5, 0.37, 0.25) : h < 0.92 ? vec3(0.74, 0.78, 0.82) : vec3(0.8, 0.32, 0.28);
}

float ramBottom(float b){
  return b < FEED ? 16.0 : b < PRESS ? mix(16.0, 7.0, smoothstep(FEED, PRESS, b)) : b < RAISE ? 7.0 : mix(7.0, 16.0, smoothstep(RAISE, EJECT, b));
}

// Solid parts of the yard, for the outline. Grown by margin m.
bool inYard(vec2 q, float m, float b){
  float ax = abs(q.x);
  if (q.y >= -m && q.y < 15.0 + m && ax <= 7.0 + m) return true;                              // baler body
  if (q.y >= 15.0 - m && q.y < 27.0 + m && ax >= 5.0 - m && ax <= 7.0 + m) return true;        // frame posts
  if (q.y >= 25.0 - m && q.y < 27.0 + m && ax <= 7.0 + m) return true;                         // crossbeam
  if (q.y >= 20.0 - m && q.y < 25.0 + m && ax <= 1.5 + m) return true;                         // cylinder
  float ry = ramBottom(b);
  if (q.y >= ry - m && q.y < ry + 1.5 + m && ax < 5.0 + m) return true;                        // ram plate
  if (q.y >= 15.0 - m && q.y < 19.0 + m && q.x >= -11.0 - m && q.x <= -5.0 + m) return true;  // feed chute
  if (q.x >= 19.0 - m && q.x <= 33.0 + m && q.y >= -m && q.y < 9.0 + min(q.x - 19.0, 33.0 - q.x) * 0.4 + m) return true; // shed
  return false;
}

vec4 yard(vec2 uv, vec2 o){
  vec2 q = (uv - o) / PXU;
  if (q.x < -23.0 || q.x > 35.0 || q.y < 0.0 || q.y > 29.0) return vec4(0.0);
  float cyc = floor(uTime / BALE_T), b = uTime - cyc * BALE_T;
  vec2 c = floor(q);
  float ax = abs(q.x);
  float sun = sign(uSun.x - o.x);
  float ry = ramBottom(b);

  // Shed: corrugated walls and a rust roof. Bales vanish behind it.
  float roof = 9.0 + min(q.x - 19.0, 33.0 - q.x) * 0.4;
  if (q.x >= 19.0 && q.x <= 33.0 && q.y < roof) {
    if (q.y >= roof - 2.0) return vec4(q.y >= roof - 1.0 ? vec3(0.72, 0.4, 0.32) : vec3(0.5, 0.26, 0.24), 1.0);
    if (c.x == 19.0 && q.y < 8.0) return vec4(0.05, 0.08, 0.1, 1.0);                    // door in the end wall
    return vec4(mod(c.x, 2.0) == 0.0 ? vec3(0.36, 0.48, 0.52) : vec3(0.29, 0.4, 0.45), 1.0);
  }

  // Bales: the newest is pressed in the chamber, the last one rolls into the shed.
  float e = smoothstep(OUT - 0.9, OUT, b);
  for (int i = 0; i < 2; i++) {
    float j = float(i);
    if (j == 0.0 && b < PRESS) continue;
    vec2 d = q - vec2(13.0 * (j + e), 0.0);
    if (abs(d.x) < 5.0 && q.y >= 1.0 && q.y < 7.0) {
      vec2 bc = floor(d + vec2(5.0, 0.0));
      if (bc.x == 0.0 || bc.x == 9.0 || c.y == 6.0) return vec4(scrap(bc, cyc - j) * 0.72, 1.0);  // shaded edges
      if ((j > 0.0 || b > RAISE) && (bc.x == 2.0 || bc.x == 7.0)) return vec4(0.18, 0.19, 0.22, 1.0); // wire straps
      return vec4(scrap(bc, cyc - j), 1.0);
    }
  }

  // Ram plate and its rod, driven by the hydraulic cylinder above.
  if (q.y >= ry && q.y < ry + 1.5 && ax < 5.0) return vec4(c.y == floor(ry) ? vec3(0.34, 0.37, 0.4) : vec3(0.62, 0.66, 0.7), 1.0);
  if (q.y >= ry + 1.5 && q.y < 20.0 && ax < 0.5) return vec4(0.85, 0.88, 0.9, 1.0);
  if (q.y >= 20.0 && q.y < 25.0 && ax <= 1.5) return vec4(q.x * sun > 0.0 ? vec3(0.8, 0.84, 0.86) : vec3(0.48, 0.52, 0.56), 1.0);

  // Loose scrap filling the chamber until the ram packs it down.
  float fill = b < PRESS ? min(1.0 + 13.0 * clamp(b / FEED, 0.0, 1.0), ry) : 0.0;
  if (ax < 5.0 && q.y >= 1.0 && q.y < fill) {
    vec2 sc = c + vec2(0.0, b < FEED ? 0.0 : floor(14.0 - ry));
    return vec4(hash(sc + cyc) > 0.82 ? vec3(0.08, 0.1, 0.12) : scrap(sc, cyc), 1.0);
  }

  // Feed chute over the top of the conveyor.
  if (q.y >= 15.0 && q.y < 19.0 && q.x >= -11.0 && q.x <= -5.0) {
    return vec4(c.y == 18.0 ? vec3(0.95, 0.78, 0.36) : vec3(0.76, 0.56, 0.26), 1.0);
  }

  // Baler body: green steel, an open chamber, hazard band, frame and crossbeam.
  bool frame = (q.y >= 15.0 && q.y < 27.0 && ax >= 5.0 && ax <= 7.0) || (q.y >= 25.0 && q.y < 27.0 && ax <= 7.0);
  if ((q.y < 15.0 && ax <= 7.0) || frame) {
    if (!frame && ax < 5.0 && q.y >= 1.0 && q.y < 13.0) return vec4(mod(c.x, 3.0) == 0.0 ? vec3(0.1, 0.15, 0.18) : vec3(0.06, 0.1, 0.13), 1.0); // chamber
    if (c.y == 13.0 || c.y == 14.0) return vec4(mod(c.x + c.y, 4.0) < 2.0 ? vec3(0.95, 0.78, 0.3) : vec3(0.12, 0.12, 0.14), 1.0); // hazard band
    float lit = q.x * sun;
    return vec4(lit > 5.5 ? vec3(0.46, 0.68, 0.62) : lit > -5.5 ? vec3(0.3, 0.5, 0.48) : vec3(0.18, 0.32, 0.34), 1.0);
  }

  // Outfeed rollers between the baler and the shed.
  if (c.y == 0.0 && q.x > 7.0 && q.x < 19.0) return vec4(mod(c.x, 3.0) == 0.0 ? vec3(0.5, 0.54, 0.58) : vec3(0.16, 0.19, 0.22), 1.0);

  // Infeed conveyor: belt, legs, and scrap riding up it. It stops while the ram works.
  vec2 dir = normalize(BELT_B - BELT_A), nrm = vec2(-dir.y, dir.x);
  vec2 rel = q - BELT_A;
  float s = dot(rel, dir), n = dot(rel, nrm);
  float blen = length(BELT_B - BELT_A);
  float belt = (cyc * FEED + min(b, FEED)) * 5.0;
  if (s >= 0.0 && s <= blen) {
    if (n >= 0.0 && n < 3.0) {
      float k = floor((s - belt) / 5.0);
      float h = hash(vec2(k, 31.0));
      float u = s - belt - k * 5.0;
      if (h > 0.2 && u < (h > 0.6 ? 3.0 : 2.0) && n < (h > 0.6 ? 2.0 : 2.6)) {
        if (h > 0.6) return vec4(u < 1.0 ? vec3(0.5, 0.37, 0.25) : vec3(0.68, 0.52, 0.34), 1.0);     // cardboard
        return vec4(h > 0.45 ? vec3(0.82, 0.86, 0.9) : vec3(0.85, 0.34, 0.3), 1.0);                 // cans
      }
    }
    if (n >= -1.8 && n < 0.0) return vec4(n > -0.8 ? vec3(0.3, 0.34, 0.38) : vec3(0.1, 0.12, 0.15), 1.0);
  }
  float legTop = BELT_A.y + (q.x - BELT_A.x) * (BELT_B.y - BELT_A.y) / (BELT_B.x - BELT_A.x);
  if ((c.x == -18.0 || c.x == -13.0) && q.y < legTop - 1.0) return vec4(0.16, 0.2, 0.24, 1.0);

  return inYard(q, 1.0, b) ? vec4(0.02, 0.05, 0.07, 1.0) : vec4(0.0);
}

// ---------- Office tower (Goldman Sachs) ----------

// Glass tower with lit windows. Its rooftop board alternates between a live
// candlestick chart and code being typed, and an antenna on the board trades
// signal pulses with the outside world (APIs and integrations). Local pixels
// as above, x across from the middle of the tower.
float price(float n){ return noise(vec2(n * 0.32, 4.0)) * 0.8 + hash(vec2(n, 9.0)) * 0.2; }

vec4 tower(vec2 uv, vec2 o){
  vec2 q = (uv - o) / PXU;
  vec2 c = floor(q);
  if (c.x < -10.0 || c.x > 15.0 || c.y < 0.0 || c.y > 46.0) return vec4(0.0);
  float lit = c.x * sign(uSun.x - o.x);

  // Antenna on the board, with pulses going out and replies coming back.
  if (c.x == 6.0 && c.y >= 36.0 && c.y <= 40.0) {
    if (c.y == 40.0) { float on = step(0.6, fract(uTime * 0.9)); E = on; return vec4(mix(vec3(0.3, 0.45, 0.5), vec3(0.6, 1.0, 0.85), on), 1.0); }
    return vec4(0.4, 0.46, 0.52, 1.0);
  }
  vec2 ad = q - vec2(6.5, 40.5);
  float ar = length(ad);
  if (ad.y > -1.0 && abs(ad.y) < abs(ad.x) * 1.2 + 0.5) {
    for (int i = 0; i < 2; i++) {
      float fi = float(i);
      float ph2 = fract(uTime * 0.55 + fi * 0.5);
      float rad = fi == 0.0 ? 1.5 + ph2 * 6.0 : 7.5 - ph2 * 6.0;   // out, then back in
      float fade = fi == 0.0 ? 1.0 - ph2 : ph2;
      if (abs(ar - rad) < 0.5 && fade > 0.3) {
        E = max(E, fade * 0.8);
        return vec4(fi == 0.0 ? vec3(0.5, 1.0, 0.8) : vec3(0.55, 0.8, 1.0), 1.0);
      }
    }
  }

  // Board: frame, then code or the market. A wipe swaps between them.
  if (c.x >= -9.0 && c.x <= 8.0 && c.y >= 25.0 && c.y <= 35.0) {
    if (c.x == -9.0 || c.x == 8.0 || c.y == 25.0 || c.y == 35.0) return vec4(0.3, 0.36, 0.42, 1.0);
    float row = c.y - 26.0;                    // 0..8
    float p = c.x + 8.0;                       // 0..15
    float m = mod(uTime, 15.0);
    if (m >= 8.0 && p < (m - 8.0) / 0.4 * 16.0 && p >= (m - 14.6) / 0.4 * 16.0) {
      // Code: syntax-colored lines scroll up as a new one is typed at the bottom.
      if (mod(row, 2.0) == 0.0) return vec4(0.02, 0.05, 0.07, 1.0);
      float tline = uTime / 1.1;
      float ln = floor(tline) + (7.0 - row) * 0.5;          // line number, bottom line newest
      float indent = floor(hash(vec2(ln, 1.0)) * 3.0) * 2.0;
      float len = indent + 5.0 + floor(hash(vec2(ln, 2.0)) * 9.0);
      if (row == 1.0) len = min(len, indent + floor(fract(tline) * 1.6 * (len - indent)));
      float tp = p - indent;
      if (row == 1.0 && p == len && fract(uTime * 2.0) < 0.5) { E = 0.8; return vec4(0.85, 0.95, 0.95, 1.0); } // cursor
      if (tp >= 0.0 && p < len && mod(tp, 4.0) < 3.0) {
        float tk = hash(vec2(ln, floor(tp / 4.0) + 3.0));
        E = 0.6;
        return vec4(tk < 0.3 ? vec3(0.85, 0.55, 1.0) : tk < 0.55 ? vec3(0.5, 0.85, 1.0) : tk < 0.75 ? vec3(0.55, 1.0, 0.6) : vec3(0.82, 0.86, 0.9), 1.0);
      }
      return vec4(0.02, 0.05, 0.07, 1.0);
    }
    float tick = floor(uTime / 0.4);
    float col = c.x + 8.0 + tick;              // board column, in scrolling coordinates
    vec3 bg = (row == 4.0 && mod(c.x, 3.0) == 0.0) ? vec3(0.07, 0.14, 0.16) : vec3(0.02, 0.05, 0.07);
    if (mod(col, 2.0) == 1.0) {
      float n = floor(col / 2.0);
      float live = c.x == 7.0 || (c.x == 6.0 && mod(tick, 2.0) == 0.0) ? (hash(vec2(floor(uTime * 3.0), 2.0)) - 0.5) * 0.25 : 0.0;
      float op = floor(price(n) * 8.99), cl = floor(clamp(price(n + 1.0) + live, 0.0, 1.0) * 8.99);
      float lo = min(op, cl), hi = max(op, cl);
      bool up = cl >= op;
      vec3 hue = up ? vec3(0.4, 1.0, 0.6) : vec3(1.0, 0.38, 0.36);
      if (row >= lo && row <= hi) { E = 0.9; return vec4(hue, 1.0); }
      if ((row == hi + 1.0 && hash(vec2(n, 5.0)) > 0.45) || (row == lo - 1.0 && hash(vec2(n, 6.0)) > 0.55)) { E = 0.5; return vec4(hue * 0.6, 1.0); }
    }
    return vec4(bg, 1.0);
  }
  if ((c.x == -5.0 || c.x == 4.0) && c.y >= 22.0 && c.y < 25.0) return vec4(0.18, 0.22, 0.27, 1.0); // board legs
  if (c.y == 22.0 && c.x >= -5.0 && c.x <= 4.0) return vec4(0.26, 0.34, 0.4, 1.0);                   // roof parapet

  if (c.x >= -6.0 && c.x <= 5.0 && c.y < 22.0) {
    if (c.y < 3.0 && (c.x == -1.0 || c.x == 0.0)) { E = 0.4; return vec4(0.95, 0.82, 0.55, 1.0); } // lobby door
    bool inner = c.x >= -5.0 && c.x <= 4.0 && c.y >= 3.0 && c.y <= 20.0;
    if (inner && mod(c.x + 5.0, 3.0) != 0.0 && mod(c.y - 3.0, 3.0) != 2.0) {
      vec2 w = vec2(floor((c.x + 5.0) / 3.0), floor((c.y - 3.0) / 3.0));
      float h = hash(w + floor(uTime / 5.0 + hash(w) * 3.0) * 0.37);
      if (h > 0.55) { E = 0.35; return vec4(h > 0.8 ? vec3(0.6, 0.92, 1.0) : vec3(1.0, 0.86, 0.56), 1.0); }
      return vec4(0.08, 0.15, 0.22, 1.0);
    }
    return vec4(lit > 4.5 ? vec3(0.52, 0.62, 0.68) : lit > -4.5 ? vec3(0.32, 0.42, 0.5) : vec3(0.2, 0.27, 0.34), 1.0);
  }
  bool solid = (c.x >= -10.0 && c.x <= 9.0 && c.y >= 24.0 && c.y <= 36.0) || (c.x >= -7.0 && c.x <= 6.0 && c.y <= 23.0);
  return solid && (c.y <= 36.0) && (c.x == -10.0 || c.x == 9.0 || c.y == 36.0 || ((c.x == -7.0 || c.x == 6.0) && c.y < 23.0) || (c.y == 23.0 && (c.x == -6.0 || c.x == 5.0)))
    ? vec4(0.02, 0.05, 0.07, 1.0) : vec4(0.0);
}

void main(){
  vec2 px = floor(gl_FragCoord.xy) - vec2(0.0, 1.0);
  PXU = 1.0 / uView;
  E = 0.0;
  vec2 uv = (px + 0.5 - 0.5 * vec2(uBuf.x, uView)) / uView;
  vec2 huv = uv - vec2(0.0, uScrollPx / uView);
  float horizon = uScene.w;
  float edge = -0.5;
  float ph = mod(uTime, CYCLE);
  vec3 col = space(uv, px);

  if (huv.y > edge) {
    // Sky, sun and planet.
    float t = max(huv.y - horizon, 0.0) / 0.8;
    vec3 sky = skyGrad((floor(t * 26.0) + 0.5) / 26.0); // clean color bands
    col = mix(sky, col, smoothstep(0.25, 0.7, t) * 0.85);
    if (t < 0.06) E = max(E, 0.12 * (1.0 - t / 0.06));
    float sd = length(huv - uSun);
    if (sd < 0.07) { col = mix(col, vec3(1.0, 0.86, 0.66), 0.35); E = max(E, 0.3); }
    if (sd < 0.045) { col = mix(col, vec3(1.0, 0.92, 0.76), 0.6); E = max(E, 0.6); }
    if (sd < 0.024) { col = vec3(1.0, 0.98, 0.92); E = 1.0; }
    vec4 pl = planet(huv);
    if (pl.a > 0.0) { col = pl.rgb; if (length(huv - uScene.xy) <= uScene.z && E < 0.5) E = 0.0; }

    // Far ridge with its transmission line; the mid ridge levels out under
    // the launch pad, the recycling yard and the office tower.
    float x = huv.x;
    float pw = powerline(huv);
    if (pw >= 2.0) {
      float f = fract(pw);
      float flick = 0.75 + 0.25 * hash(vec2(floor(uTime * 20.0), 8.0));
      col = f < 0.2 ? vec3(1.0, 0.97, 0.8) : mix(vec3(0.55, 0.85, 1.0), PYLON, f);
      E = (1.0 - f) * flick;
    } else if (pw > 0.0) { col = PYLON; E = 0.0; }
    float farH = farRidge(x);
    if (huv.y < farH) {
      col = huv.y > farH - PXU ? vec3(0.3, 0.5, 0.48) : vec3(0.14, 0.27, 0.3);
      E = 0.0;
    }
    vec2 yardO = vec2(uSites.x, midRidge(uSites.x));
    vec2 towerO = vec2(uSites.y, midRidge(uSites.y));
    float midH = midRidge(x);
    midH = levelOut(midH, x, yardO.x - 22.0 * PXU, yardO.x + 34.0 * PXU, yardO.y);
    midH = levelOut(midH, x, towerO.x - 8.0 * PXU, towerO.x + 7.0 * PXU, towerO.y);
    midH = mix(midH, uPad.y, smoothstep(0.075, 0.04, abs(x - uPad.x)));
    if (huv.y < midH) {
      col = huv.y > midH - PXU ? vec3(0.22, 0.4, 0.42) : vec3(0.06, 0.13, 0.17);
      E = 0.0;
    }
    vec4 yd = yard(huv, yardO);
    if (yd.a > 0.0) col = yd.rgb;
    vec4 tw = tower(huv, towerO);
    if (tw.a > 0.0) col = tw.rgb;

    // Launch pad slab and lattice tower with a blinking beacon.
    vec2 pp = (huv - uPad) / PXU;
    if (abs(pp.x) < 10.0 && pp.y < 0.0 && pp.y >= -3.0) col = pp.y > -1.0 ? vec3(0.42, 0.52, 0.55) : vec3(0.16, 0.22, 0.27);
    vec2 tp = floor(pp - vec2(-14.0, 0.0));
    if (tp.x >= 0.0 && tp.x < 4.0 && tp.y >= 0.0 && tp.y < 36.0) {
      bool solid = tp.x == 0.0 || tp.x == 3.0 || mod(tp.y, 4.0) == 0.0 || mod(tp.x + tp.y, 4.0) == 0.0;
      if (solid) col = tp.x == 0.0 ? vec3(0.36, 0.5, 0.54) : vec3(0.12, 0.2, 0.25);
    }
    // Swing arm: retracts just before ignition, swings back once the next rocket is set down.
    float arm = ph < LAUNCH ? 1.0 - smoothstep(LAUNCH - 1.2, LAUNCH - 0.4, ph) : smoothstep(DEPART + 0.6, DEPART + 1.6, ph);
    if ((tp.y == 23.0 || tp.y == 24.0) && tp.x >= 4.0 && tp.x < 4.0 + floor(8.0 * arm + 0.5)) col = tp.y == 24.0 ? vec3(0.36, 0.48, 0.52) : vec3(0.18, 0.26, 0.3);
    if ((tp.x == 1.0 || tp.x == 2.0) && tp.y == 36.0) { float on = step(0.5, fract(uTime * 0.8)); col = mix(vec3(0.3, 0.1, 0.1), vec3(1.0, 0.3, 0.25), on); E = on; }

    // Engine light washing over the ground during ignition and liftoff.
    float glowAmt = smoothstep(0.6, LAUNCH, ph) * (1.0 - smoothstep(LAUNCH + 1.0, LAUNCH + 4.0, ph));
    if (huv.y < uPad.y + 0.02) {
      float gd = length((huv - uPad) * vec2(1.0, 2.5));
      col += vec3(1.0, 0.62, 0.32) * exp(-gd * 30.0) * glowAmt * 0.7;
    }

    vec4 sm = smoke(huv, ph);
    if (sm.a > 0.0) col = sm.rgb;
    vec4 rk = rocket(huv, ph);
    if (rk.a > 0.0) col = rk.rgb;
    vec4 cr = crane(huv, ph);
    if (cr.a > 0.0) col = cr.rgb;

    // Dust motes that catch the light.
    vec2 mp = vec2(px.x, px.y + uScrollPx);
    vec2 mg = floor(mp / 22.0);
    float mh = hash(mg + 2.2);
    vec2 mc = mg * 22.0 + vec2(11.0 + sin(uTime * 0.6 + mh * 20.0) * 7.0, mod(uTime * (3.0 + mh * 4.0) + mh * 22.0, 22.0));
    if (huv.y > horizon && mh > 0.72 && floor(mp) == floor(mc)) { col = mix(col, vec3(0.85, 1.0, 0.9), 0.8); E = max(E, 0.7); }

    // Near ridge in the foreground; it melts into deep space at the hero's bottom edge.
    float nearH = ridgeH(x, horizon - 0.17, 0.1, 1.8, 21.0);
    if (huv.y < nearH) {
      vec3 nc = huv.y > nearH - PXU ? vec3(0.1, 0.2, 0.24) : vec3(0.03, 0.065, 0.09);
      col = mix(SPACE, nc, smoothstep(edge, edge + 0.18, huv.y));
      E = 0.0;
    }
  }
  gl_FragColor = vec4(col, E);
}
`;

  var BLUR = `
precision highp float;
uniform sampler2D uTex;
uniform vec2 uDir;    // step between taps, in source uv units
uniform vec2 uOut;    // output size in pixels
uniform float uMode;  // 1: weight by emissive alpha (bloom source)
vec3 tap(vec2 uv){ vec4 s = texture2D(uTex, uv); return uMode > 0.5 ? s.rgb * s.a : s.rgb; }
void main(){
  vec2 uv = gl_FragCoord.xy / uOut;
  vec3 c = tap(uv) * 0.227027;
  c += (tap(uv + uDir) + tap(uv - uDir)) * 0.1945946;
  c += (tap(uv + 2.0 * uDir) + tap(uv - 2.0 * uDir)) * 0.1216216;
  c += (tap(uv + 3.0 * uDir) + tap(uv - 3.0 * uDir)) * 0.054054;
  c += (tap(uv + 4.0 * uDir) + tap(uv - 4.0 * uDir)) * 0.016216;
  gl_FragColor = vec4(c, 1.0);
}
`;

  var COMPOSITE = COMMON + `
uniform sampler2D uSceneTex, uBlurTex, uBloomTex;
uniform vec2 uBuf;
uniform vec2 uScreen;
uniform float uScale;     // device pixels per art pixel
uniform float uFrac;      // sub-pixel part of the scroll, in art pixels
uniform float uView;
uniform float uScrollPx;
uniform float uTime;
uniform vec4 uScene;
uniform vec2 uSun;
void main(){
  vec2 a = gl_FragCoord.xy / uScale;
  vec2 bp = vec2(a.x, a.y - uFrac + 1.0);
  vec3 base = texture2D(uSceneTex, (floor(bp) + 0.5) / uBuf).rgb;
  vec3 blur = texture2D(uBlurTex, bp / uBuf).rgb;
  vec3 bloom = texture2D(uBloomTex, bp / uBuf).rgb;

  vec2 hp = vec2((a.x - 0.5 * uBuf.x) / uView, (a.y - uFrac - 0.5 * uView - uScrollPx) / uView);
  // Depth of field: focus on the planet and launch site; the near ridge, the top of
  // the sky, and the background behind page content fall out of focus.
  float dof = max(smoothstep(-0.3, -0.48, hp.y) * 0.85, smoothstep(0.3, 0.6, hp.y) * 0.45);
  dof = hp.y < -0.5 ? 0.6 : dof;
  vec3 col = mix(base, blur, dof);
  col += bloom * 1.5;

  if (hp.y > -0.5) {
    // Light shafts fanning out from the sun.
    vec2 d = hp - uSun;
    float ang = atan(d.y, d.x);
    float shafts = pow(noise(vec2(ang * 7.0, uTime * 0.12)), 3.0) * smoothstep(1.3, 0.05, length(d));
    col += vec3(1.0, 0.93, 0.8) * shafts * 0.13 * step(uScene.w, hp.y);
    // Soft out-of-focus foreground bokeh.
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      vec2 c = vec2(hash(vec2(fi, 1.0)) - 0.5, hash(vec2(fi, 2.0)) - 0.5) * vec2(uBuf.x / uView, 1.0);
      c.y = mod(c.y + 0.5 + uTime * 0.01 * (1.0 + fi * 0.3), 1.2) - 0.6;
      c.x += sin(uTime * 0.1 + fi) * 0.03;
      float rad = 0.03 + hash(vec2(fi, 3.0)) * 0.05;
      float dd = length(hp - c);
      float disc = smoothstep(rad, rad * 0.85, dd);
      vec3 bc = mod(fi, 2.0) == 0.0 ? vec3(0.6, 1.0, 0.8) : vec3(0.55, 0.8, 1.0);
      col += bc * disc * (0.035 + 0.03 * smoothstep(rad * 0.7, rad, dd));
    }
  }

  // Vignette and a gentle grade: cool shadows, warm highlights.
  vec2 q = gl_FragCoord.xy / uScreen - 0.5;
  col *= 1.0 - 0.45 * dot(q, q);
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col + vec3(-0.005, 0.005, 0.015), col * vec3(1.01, 1.0, 0.98), smoothstep(0.2, 0.8, l));
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

  var canvas = document.getElementById("cosmos");
  var nav = document.getElementById("nav");
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  initNav();
  var year = document.getElementById("year");
  if (year) year.textContent = new Date().getFullYear();

  var gl = canvas && canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" });
  if (!gl) return fail();

  var progScene = program(SCENE), progBlur = program(BLUR), progComp = program(COMPOSITE);
  if (!progScene || !progBlur || !progComp) return fail();

  var buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  var targets = { scene: null, blurA: null, blurB: null, bloomA: null, bloomB: null };
  var layout = {};
  var warp = 0, lastScroll = window.scrollY, lastT = 0;
  var start = performance.now();
  var frozenTime = 7.9; // reduced motion: a still frame mid-ascent, trail in view
  var raf = 0;

  function resize() {
    var vw = window.innerWidth, vh = window.innerHeight;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr);
    canvas.height = Math.round(vh * dpr);
    var cssScale = Math.max(2, Math.round(vh / LINES)); // CSS px per art pixel
    var w = Math.ceil(vw / cssScale), h = Math.ceil(vh / cssScale);
    layout = { cssScale: cssScale, scale: canvas.height / (vh / cssScale), w: w, h: h, bh: h + 2, hw: Math.ceil(w / 2), hh: Math.ceil((h + 2) / 2) };

    for (var k in targets) if (targets[k]) { gl.deleteTexture(targets[k].tex); gl.deleteFramebuffer(targets[k].fb); }
    targets.scene = target(w, h + 2);
    targets.blurA = target(layout.hw, layout.hh);
    targets.blurB = target(layout.hw, layout.hh);
    targets.bloomA = target(layout.hw, layout.hh);
    targets.bloomB = target(layout.hw, layout.hh);

    var aspect = w / h;
    // Desktop: scene to the right of the title. Portrait: scene above the text.
    if (aspect > 1.05) {
      var cx = Math.min(aspect * 0.25, 0.62);
      layout.planet = [cx + 0.06, 0.12, 0.22, -0.2];
      layout.sun = [cx + 0.27, 0.36];
      layout.pad = [cx - 0.2, -0.215];
      layout.path = [0.3, 0.85];
      // Recycling yard well left of the pad, but never under the hero buttons.
      var cta = document.querySelector(".hero__cta > :last-child");
      var clear = cta ? (cta.getBoundingClientRect().right / cssScale - w / 2 + 28) / h : -Infinity;
      layout.sites = [Math.min(layout.pad[0] - 63 / h, Math.max(layout.pad[0] - 92 / h, clear)), layout.pad[0] + 110 / h];
    } else {
      layout.planet = [0.08, 0.31, 0.15, 0.13];
      layout.sun = [-0.16, 0.38];
      layout.pad = [-0.1, 0.115];
      layout.path = [0.18, 0.45];
      layout.sites = [layout.pad[0] + 52 / h, layout.pad[0] - 26 / h];
    }
    kick();
  }

  function frame(now) {
    raf = 0;
    var dt = Math.min((now - (lastT || now)) / 1000, 0.5);
    lastT = now;
    var still = reduceMotion.matches;
    var sy = window.scrollY, vh = window.innerHeight;
    var speed = dt > 0 ? Math.abs(sy - lastScroll) / vh / dt : 0;
    lastScroll = sy;
    var target = still ? 0 : Math.min(speed / 4, 1);
    warp += (target - warp) * (1 - Math.exp(-dt * (target > warp ? 10 : 3)));

    var L = layout;
    var t = still ? frozenTime : (now - start) / 1000;
    var scrollArt = sy / L.cssScale;
    var whole = Math.floor(scrollArt);

    // 1. Scene.
    gl.useProgram(progScene.p);
    bindTarget(targets.scene, L.w, L.bh);
    set(progScene, "uBuf", L.w, L.bh);
    set(progScene, "uView", L.h);
    set(progScene, "uTime", t);
    set(progScene, "uScrollPx", whole);
    set(progScene, "uWarp", warp);
    set(progScene, "uScene", L.planet[0], L.planet[1], L.planet[2], L.planet[3]);
    set(progScene, "uPad", L.pad[0], L.pad[1]);
    set(progScene, "uPath", L.path[0], L.path[1]);
    set(progScene, "uSun", L.sun[0], L.sun[1]);
    set(progScene, "uSites", L.sites[0], L.sites[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2-3. Blur chains at half resolution.
    gl.useProgram(progBlur.p);
    blur(targets.scene, targets.blurA, 1.5 / L.w, 0, 0);
    blur(targets.blurA, targets.blurB, 0, 1.5 / L.bh, 0);
    blur(targets.scene, targets.bloomA, 3.0 / L.w, 0, 1);
    blur(targets.bloomA, targets.bloomB, 0, 3.0 / L.bh, 0);

    // 4. Composite to the screen.
    gl.useProgram(progComp.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    texUnit(0, targets.scene.tex); set(progComp, "uSceneTex", 0, "i");
    texUnit(1, targets.blurB.tex); set(progComp, "uBlurTex", 1, "i");
    texUnit(2, targets.bloomB.tex); set(progComp, "uBloomTex", 2, "i");
    set(progComp, "uBuf", L.w, L.bh);
    set(progComp, "uScreen", canvas.width, canvas.height);
    set(progComp, "uScale", L.scale);
    set(progComp, "uFrac", scrollArt - whole);
    set(progComp, "uView", L.h);
    set(progComp, "uScrollPx", whole);
    set(progComp, "uTime", t);
    set(progComp, "uScene", L.planet[0], L.planet[1], L.planet[2], L.planet[3]);
    set(progComp, "uSun", L.sun[0], L.sun[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Keep animating unless motion is reduced; then only redraw on input until settled.
    if (!still || warp > 0.001) kick();
  }

  function blur(src, dst, dx, dy, mode) {
    bindTarget(dst, layout.hw, layout.hh);
    texUnit(0, src.tex);
    set(progBlur, "uTex", 0, "i");
    set(progBlur, "uDir", dx, dy);
    set(progBlur, "uOut", layout.hw, layout.hh);
    set(progBlur, "uMode", mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function kick() { if (!raf && !document.hidden) raf = requestAnimationFrame(frame); }

  window.addEventListener("resize", resize);
  window.addEventListener("scroll", kick, { passive: true });
  document.addEventListener("visibilitychange", function () { lastT = 0; kick(); });
  reduceMotion.addEventListener("change", kick);
  canvas.addEventListener("webglcontextlost", function (e) { e.preventDefault(); cancelAnimationFrame(raf); raf = 0; });

  resize();

  // ---------- WebGL helpers ----------

  function fail() { if (canvas) canvas.remove(); }

  function program(fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, fs]].forEach(function (s) {
      var sh = gl.createShader(s[0]);
      gl.shaderSource(sh, s[1]);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(sh));
      gl.attachShader(p, sh);
    });
    gl.bindAttribLocation(p, 0, "p");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { console.error(gl.getProgramInfoLog(p)); return null; }
    return { p: p, loc: {} };
  }

  function set(prog, name, a, b, c, d) {
    var loc = prog.loc[name];
    if (loc === undefined) loc = prog.loc[name] = gl.getUniformLocation(prog.p, name);
    if (b === "i") gl.uniform1i(loc, a);
    else if (d !== undefined) gl.uniform4f(loc, a, b, c, d);
    else if (c !== undefined) gl.uniform3f(loc, a, b, c);
    else if (b !== undefined) gl.uniform2f(loc, a, b);
    else gl.uniform1f(loc, a);
  }

  // Linear filtering everywhere: the composite samples the scene at exact texel
  // centers (crisp pixels), while the blur passes read between texels.
  function target(w, h) {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    var fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex: tex, fb: fb };
  }

  function bindTarget(t, w, h) { gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb); gl.viewport(0, 0, w, h); }
  function texUnit(i, tex) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); }

  function initNav() {
    if (!nav) return;
    var onScroll = function () { nav.classList.toggle("is-stuck", window.scrollY > 40); };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    var links = {};
    nav.querySelectorAll("nav a").forEach(function (a) { links[a.getAttribute("href").slice(1)] = a; });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) {
          Object.keys(links).forEach(function (k) { links[k].classList.toggle("is-active", k === e.target.id); });
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    Object.keys(links).forEach(function (id) { var el = document.getElementById(id); if (el) io.observe(el); });
  }
})();
