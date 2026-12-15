/*!
 * MoonWalk — an interactive first-person walk on the lunar surface.
 * Reuses the WebGL helpers and shaders in engine.js. Units: metres, seconds, kilograms.
 */
(function (global) {
  'use strict';
  var P = global.SpaceSimPhysics;
  var E = global.SpaceSimEngine;
  var clamp = E.clamp;
  var G_MOON = 1.62;          // m/s^2, lunar surface gravity
  var EYE = 1.66;             // eye height in the suit, metres
  var WALK = 2.4;             // m/s comfortable suited walk
  var RUN = 4.2;
  var JUMP_V = 3.0;           // m/s  -> apex v^2/2g = 2.78 m, airtime 3.7 s

  var STYLE_ID = 'moonwalk-style';
  var CSS = [
    '.ss-root{position:relative;width:100%;height:100%;overflow:hidden;background:#000;',
    'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#dbe9f7;',
    '-webkit-user-select:none;user-select:none;touch-action:none;direction:ltr;text-align:left;',
    'font-variant-numeric:tabular-nums;line-height:1.35}',
    '.ss-canvas{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.ss-hud{position:absolute;inset:0;pointer-events:none}',
    '.ss-tel{position:absolute;left:12px;top:12px;padding:9px 11px;border-radius:11px;',
    'background:linear-gradient(180deg,rgba(8,10,14,.72),rgba(8,10,14,.42));',
    'border:1px solid rgba(190,210,230,.18);font-size:10.5px;letter-spacing:.085em;',
    'backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}',
    '.ss-tel .hd{display:flex;justify-content:space-between;gap:12px;color:#ffd79a;',
    'font-size:9.5px;letter-spacing:.16em;margin-bottom:5px;text-transform:uppercase}',
    '.ss-tel .row{display:flex;justify-content:space-between;gap:14px;min-width:158px}',
    '.ss-tel .k{color:rgba(170,190,210,.62)}',
    '.ss-tel .v{color:#f2f7fb;font-weight:600}',
    '.ss-tools{position:absolute;right:12px;top:12px;display:flex;flex-direction:column;gap:7px;pointer-events:auto}',
    '.ss-ib{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;cursor:pointer;',
    'background:rgba(10,12,18,.6);border:1px solid rgba(190,210,230,.2);color:#dceaf7;',
    'font:600 13px/1 ui-monospace,monospace;backdrop-filter:blur(6px);padding:0}',
    '.ss-ib:hover,.ss-ib:focus-visible{background:rgba(40,50,64,.75);color:#fff;outline:none}',
    '.ss-pad{position:absolute;right:14px;bottom:16px;display:flex;gap:10px;align-items:flex-end;pointer-events:auto}',
    '.ss-btn{border-radius:50%;border:1px solid rgba(200,220,240,.32);cursor:pointer;',
    'background:radial-gradient(circle at 50% 35%,rgba(70,80,96,.6),rgba(12,14,20,.9));',
    'color:#eef6ff;font:600 10px/1.1 ui-monospace,monospace;letter-spacing:.09em;',
    'display:grid;place-items:center;touch-action:none;padding:0}',
    '.ss-btn.jump{width:78px;height:78px}',
    '.ss-btn:active,.ss-btn.on{border-color:rgba(255,214,150,.9);box-shadow:0 0 24px rgba(255,200,120,.4)}',
    '.ss-stick{position:absolute;left:16px;bottom:16px;width:118px;height:118px;border-radius:50%;',
    'border:1px solid rgba(200,220,240,.22);background:rgba(10,12,18,.34);pointer-events:auto;touch-action:none}',
    '.ss-knob{position:absolute;left:50%;top:50%;width:46px;height:46px;margin:-23px 0 0 -23px;border-radius:50%;',
    'background:rgba(210,230,250,.28);border:1px solid rgba(220,235,250,.5)}',
    '.ss-hint{position:absolute;left:12px;bottom:150px;max-width:min(60%,330px);font-size:10.5px;',
    'letter-spacing:.05em;color:rgba(200,215,230,.7)}',
    '.ss-hint b{display:block;color:#f2f7fb;font-size:11.5px;letter-spacing:.1em;text-transform:uppercase;margin-bottom:2px}',
    '.ss-sheet{position:absolute;inset:0;pointer-events:auto;background:rgba(4,6,10,.94);padding:18px;',
    'overflow:auto;font-size:12px;line-height:1.55;color:#cfdcea}',
    '.ss-sheet[hidden]{display:none}',
    '.ss-sheet h3{margin:0 0 6px;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#ffd79a;font-weight:600}',
    '.ss-sheet .blk{margin:0 0 16px;max-width:62ch}',
    '.ss-sheet p{margin:0 0 6px}.ss-sheet code{color:#ffd79a}',
    '.ss-sheet .close{position:absolute;right:14px;top:12px;width:30px;height:30px;border-radius:8px;',
    'background:rgba(40,48,60,.7);border:1px solid rgba(200,220,240,.24);color:#eaf3ff;cursor:pointer;',
    'font:600 14px/1 ui-monospace,monospace}',
    '.ss-sheet ul{margin:4px 0 0;padding-left:16px}.ss-sheet li{margin-bottom:3px}',
    '@media (max-width:620px){.ss-tel{font-size:9.5px;padding:7px 9px}.ss-tel .row{min-width:132px}',
    '.ss-btn.jump{width:66px;height:66px}.ss-hint{display:none}}'
  ].join('');

  function injectStyles() {
    if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = CSS; document.head.appendChild(s);
  }

  /* ---------------------------------------------------------- terrain */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a += 0x6D2B79F5;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function hash2(ix, iz, seed) {
    var h = ix * 374761393 + iz * 668265263 + seed * 1442695040;
    h = (h ^ (h >> 13)) * 1274126177;
    return ((h ^ (h >> 16)) >>> 0) / 4294967296;
  }
  function vnoise(x, z, seed) {
    var ix = Math.floor(x), iz = Math.floor(z);
    var fx = x - ix, fz = z - iz;
    var ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
    var a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
    var c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
    return (a + (b - a) * ux) * (1 - uz) + (c + (d - c) * ux) * uz;
  }
  function fbm(x, z, seed, oct) {
    var s = 0, amp = 0.5, f = 1;
    for (var i = 0; i < oct; i++) { s += amp * vnoise(x * f, z * f, seed + i * 17); f *= 2.03; amp *= 0.5; }
    return s;
  }

  function buildTerrain(size, seg, seed) {
    var n = seg + 1;
    var h = new Float32Array(n * n);
    var rnd = rng(seed);
    var craters = [];
    for (var c = 0; c < 130; c++) {
      var cx = (rnd() - 0.5) * size * 0.95;
      var cz = (rnd() - 0.5) * size * 0.95;
      var r = 3 + Math.pow(rnd(), 2.4) * 34;
      craters.push({ x: cx, z: cz, r: r, d: r * (0.16 + rnd() * 0.12) });
    }
    for (var j = 0; j < n; j++) {
      for (var i = 0; i < n; i++) {
        var x = (i / seg - 0.5) * size;
        var z = (j / seg - 0.5) * size;
        var y = (fbm(x * 0.035, z * 0.035, seed, 4) - 0.5) * 7.0;
        y += (fbm(x * 0.16, z * 0.16, seed + 91, 3) - 0.5) * 1.1;
        for (var k = 0; k < craters.length; k++) {
          var cr = craters[k];
          var dx = x - cr.x, dz = z - cr.z;
          var d = Math.sqrt(dx * dx + dz * dz) / cr.r;
          if (d < 2.2) {
            if (d < 1) y -= cr.d * (1 - d * d) * (1 - d * d);
            y += cr.d * 0.45 * Math.exp(-Math.pow((d - 1) / 0.28, 2));
          }
        }
        h[j * n + i] = y;
      }
    }
    return { h: h, n: n, seg: seg, size: size };
  }
  function heightAt(t, x, z) {
    var half = t.size / 2;
    var fx = (x + half) / t.size * t.seg;
    var fz = (z + half) / t.size * t.seg;
    var i = clamp(Math.floor(fx), 0, t.seg - 1);
    var j = clamp(Math.floor(fz), 0, t.seg - 1);
    var tx = clamp(fx - i, 0, 1), tz = clamp(fz - j, 0, 1);
    var a = t.h[j * t.n + i], b = t.h[j * t.n + i + 1];
    var c = t.h[(j + 1) * t.n + i], d = t.h[(j + 1) * t.n + i + 1];
    return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
  }
  function normalAt(t, x, z) {
    var e = 0.8;
    var hl = heightAt(t, x - e, z), hr = heightAt(t, x + e, z);
    var hd = heightAt(t, x, z - e), hu = heightAt(t, x, z + e);
    return P.vnorm([hl - hr, 2 * e, hd - hu]);
  }

  global.MoonWalk = { G_MOON: G_MOON, EYE: EYE, JUMP_V: JUMP_V, WALK: WALK, RUN: RUN,
    buildTerrain: buildTerrain, heightAt: heightAt, normalAt: normalAt, injectStyles: injectStyles };
})(typeof window !== 'undefined' ? window : globalThis);

(function (global) {
  'use strict';
  var P = global.SpaceSimPhysics, E = global.SpaceSimEngine, M = global.MoonWalk;
  var clamp = E.clamp, vadd = P.vadd, vsub = P.vsub, vmul = P.vmul, vnorm = P.vnorm, vlen = P.vlen;
  var vcross = P.vcross;
  // Standard right-handed view matrix (world -> camera), built directly so the
  // third-person camera always frames the suit regardless of quaternion order.
  function lookAtView(o, eye, tgt, upHint) {
    var f = vnorm(vsub(tgt, eye));
    var r = vnorm(vcross(f, upHint));
    var u = vcross(r, f);
    // column-major view matrix: rows are (right, up, -forward)
    o[0] = r[0]; o[4] = r[1]; o[8] = r[2];
    o[1] = u[0]; o[5] = u[1]; o[9] = u[2];
    o[2] = -f[0]; o[6] = -f[1]; o[10] = -f[2];
    o[3] = 0; o[7] = 0; o[11] = 0;
    o[12] = -(r[0] * eye[0] + r[1] * eye[1] + r[2] * eye[2]);
    o[13] = -(u[0] * eye[0] + u[1] * eye[1] + u[2] * eye[2]);
    o[14] = f[0] * eye[0] + f[1] * eye[1] + f[2] * eye[2];
    o[15] = 1;
    return o;
  }

  function rngLocal(seed) {
    var s = seed >>> 0;
    return function () {
      s = (s * 1664525 + 1013904223) >>> 0;
      return s / 4294967296;
    };
  }

  function m4Ortho(o, l, r, b, t, n, f) {
    P.m4Identity(o);
    o[0] = 2 / (r - l); o[5] = 2 / (t - b); o[10] = -2 / (f - n);
    o[12] = -(r + l) / (r - l); o[13] = -(t + b) / (t - b); o[14] = -(f + n) / (f - n);
    return o;
  }

  var G_MOON = M.G_MOON, EYE = M.EYE, JUMP_V = M.JUMP_V, WALK = M.WALK, RUN = M.RUN;

  var SHADOW_GLSL = [
    'uniform sampler2D uShadow; uniform mat4 uLightVP; uniform float uShadowOn; uniform float uTexel;',
    'float shadowAt(vec3 w){',
    '  vec4 lp = uLightVP * vec4(w, 1.0);',
    '  vec3 sc = lp.xyz / lp.w * 0.5 + 0.5;',
    '  if (sc.x < 0.002 || sc.x > 0.998 || sc.y < 0.002 || sc.y > 0.998 || sc.z > 1.0) return 1.0;',
    '  float bias = 0.0022;',
    '  vec2 tx = vec2(uTexel) * 1.7;',
    '  float s = 0.0;',
    '  vec2 o[8];',
    '  o[0] = vec2(-0.94, -0.40); o[1] = vec2(0.95, -0.77); o[2] = vec2(-0.09, -0.93);',
    '  o[3] = vec2(0.34, 0.29); o[4] = vec2(-0.62, 0.62); o[5] = vec2(0.71, 0.96);',
    '  o[6] = vec2(-0.99, 0.99); o[7] = vec2(0.13, -0.05);',
    '  for (int i = 0; i < 8; i++) {',
    '    float d = texture(uShadow, sc.xy + o[i] * tx).r;',
    '    s += (sc.z - bias <= d) ? 1.0 : 0.0;',
    '  }',
    '  return mix(1.0, s * 0.125, uShadowOn);',
    '}'
  ].join('\n');

  var VS_TERRAIN = [
    '#version 300 es',
    'in vec3 aPos; in vec3 aN;',
    'uniform mat4 uProj, uView;',
    'out vec3 vN; out vec3 vW;',
    'void main(){ vN = aN; vW = aPos; gl_Position = uProj * uView * vec4(aPos, 1.0); }'
  ].join('\n');

  var FS_TERRAIN = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vN; in vec3 vW;',
    'uniform vec3 uSunDir, uEarthDir, uCam;',
    'out vec4 outColor;',
    SHADOW_GLSL,
    'float hash21(vec2 p){',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float vnoise(vec2 p){',
    '  vec2 i = floor(p), f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));',
    '  float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));',
    '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);',
    '}',
    'float grain(vec2 p){',
    '  return vnoise(p * 2.1) * 0.6 + vnoise(p * 6.7) * 0.3 + vnoise(p * 17.0) * 0.1;',
    '}',
    'void main(){',
    '  vec3 n = normalize(vN);',
    '  float camD = distance(vW, uCam);',
    '  float gAmt = 0.22 * (1.0 - smoothstep(3.0, 26.0, camD));',
    '  if (gAmt > 0.001) {',
    '    float e = 0.05;',
    '    vec2 pp = vW.xz;',
    '    float hx = grain(pp + vec2(e, 0.0)) - grain(pp - vec2(e, 0.0));',
    '    float hz = grain(pp + vec2(0.0, e)) - grain(pp - vec2(0.0, e));',
    '    n = normalize(n + vec3(-hx, 0.0, -hz) * gAmt);',
    '  }',
    '  float sh = shadowAt(vW + n * 0.16);',
    '  float l = max(dot(n, uSunDir), 0.0) * sh;',
    '  float mott = 0.94 + 0.06 * sin(vW.x * 1.7) * sin(vW.z * 1.9) + 0.04 * sin(vW.x * 7.0 + vW.z * 5.0)',
    '             + 0.035 * sin(vW.x * 23.0) * sin(vW.z * 19.0)',
    '             + 0.02 * sin(vW.x * 61.0 + vW.z * 47.0);',
    '  vec3 base = vec3(0.585, 0.575, 0.545) * mott;',
    '  vec3 col = base * (0.072 + 1.00 * l) + vec3(0.016, 0.020, 0.030);',
    '  col += vec3(0.055, 0.085, 0.135) * max(dot(n, uEarthDir), 0.0) * 0.55;',
    '  float d = distance(vW, uCam);',
    '  col *= 1.0 - smoothstep(120.0, 340.0, d) * 0.28;',
    '  outColor = vec4(pow(col, vec3(0.88)), 1.0);',
    '}'
  ].join('\n');

  function box(sx, sy, sz, color, ox, oy, oz) {
    var hx = sx / 2, hy = sy / 2, hz = sz / 2;
    var pos = [], nrm = [], col = [];
    var faces = [
      [[1, 0, 0], [[hx, -hy, -hz], [hx, hy, -hz], [hx, hy, hz], [hx, -hy, hz]]],
      [[-1, 0, 0], [[-hx, -hy, hz], [-hx, hy, hz], [-hx, hy, -hz], [-hx, -hy, -hz]]],
      [[0, 1, 0], [[-hx, hy, -hz], [-hx, hy, hz], [hx, hy, hz], [hx, hy, -hz]]],
      [[0, -1, 0], [[-hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz], [hx, -hy, hz]]],
      [[0, 0, 1], [[-hx, -hy, hz], [hx, -hy, hz], [hx, hy, hz], [-hx, hy, hz]]],
      [[0, 0, -1], [[-hx, hy, -hz], [hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz]]]
    ];
    for (var f = 0; f < 6; f++) {
      var n = faces[f][0], q = faces[f][1];
      var order = [0, 1, 2, 0, 2, 3];
      for (var i = 0; i < 6; i++) {
        var v = q[order[i]];
        pos.push(v[0] + (ox || 0), v[1] + (oy || 0), v[2] + (oz || 0));
        nrm.push(n[0], n[1], n[2]);
        col.push(color[0], color[1], color[2]);
      }
    }
    return { pos: pos, nrm: nrm, col: col };
  }
  function mergeBoxes(list) {
    var pos = [], nrm = [], col = [];
    for (var i = 0; i < list.length; i++) {
      pos = pos.concat(list[i].pos); nrm = nrm.concat(list[i].nrm); col = col.concat(list[i].col);
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), count: pos.length / 3 };
  }

  function noiseDir(d) {
    var h = Math.sin(d[0] * 12.9898 + d[1] * 78.233 + d[2] * 37.719) * 43758.5453;
    return h - Math.floor(h);
  }

  // One faceted boulder mesh (unit radius) reused for every rock on the surface.
  function buildRockMesh() {
    var rings = 7, segs = 11, i, j;
    var grid = [];
    for (i = 0; i <= rings; i++) {
      var phi = Math.PI * i / rings;
      var row = [];
      for (j = 0; j <= segs; j++) {
        var th = 2 * Math.PI * j / segs;
        var d = [Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)];
        var r = 0.68 + 0.34 * noiseDir(d) + 0.18 * noiseDir([d[0] * 2.7, d[1] * 2.7, d[2] * 2.7]);
        row.push([d[0] * r, d[1] * r * 0.86, d[2] * r]);
      }
      grid.push(row);
    }
    var pos = [], nrm = [], col = [];
    function tri(a, b, c) {
      var u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      var v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      var n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      var l = Math.hypot(n[0], n[1], n[2]) || 1;
      n = [n[0] / l, n[1] / l, n[2] / l];
      var shade = 0.72 + 0.30 * noiseDir([a[0] * 9.1, a[1] * 9.1, a[2] * 9.1]);
      var cc = [0.30 * shade, 0.295 * shade, 0.28 * shade, 0.06];
      var verts = [a, b, c];
      for (var k = 0; k < 3; k++) {
        pos.push(verts[k][0], verts[k][1], verts[k][2]);
        nrm.push(n[0], n[1], n[2]);
        col.push(cc[0], cc[1], cc[2], cc[3]);
      }
    }
    for (i = 0; i < rings; i++) {
      for (j = 0; j < segs; j++) {
        var p0 = grid[i][j], p1 = grid[i][j + 1], p2 = grid[i + 1][j + 1], p3 = grid[i + 1][j];
        tri(p0, p3, p2);
        tri(p0, p2, p1);
      }
    }
    return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col), count: pos.length / 3 };
  }

  function MoonSim(container, opts) {
    this.opts = opts || {};
    this.container = typeof container === 'string' ? document.querySelector(container) : container;
    M.injectStyles();
    this._buildDom();
    this._initGL();
    this.terrain = M.buildTerrain(420, 200, 7);
    this._initBuffers();
    this.paused = false;
    this.keys = {};
    this.stick = { x: 0, y: 0, active: false };
    this.third = opts.third !== false;
    this.time = 0;
    this.player = { x: 0, z: 0, y: 0, vy: 0, yaw: 0.6, pitch: -0.12, grounded: true, speed: 0 };
    this.player.y = M.heightAt(this.terrain, 0, 0);
    this.stepAcc = 0;
    this.stride = 0;
    this.crouch = 0;
    this.landT = 0;
    this.airBlend = 0;
    this.dust = [];
    for (var i = 0; i < 180; i++) this.dust.push({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, s: 0 });
    this.maxFrames = 0; this.frameCount = 0;
    this._bind();
    this._onResize = this._onResize.bind(this);
    this._tick = this._tick.bind(this);
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(this._onResize);
      this._ro.observe(this.container);
    }
    global.addEventListener('resize', this._onResize);
    this._onResize();
    this.start();
  }

  MoonSim.prototype._buildDom = function () {
    var root = document.createElement('div');
    root.className = 'ss-root';
    root.innerHTML = [
      '<canvas class="ss-canvas"></canvas>',
      '<div class="ss-hud">',
      '<div class="ss-tel">',
      '<div class="hd"><span>MOON · MARE SERENITATIS</span><span data-f="state">STILL</span></div>',
      '<div class="row"><span class="k">GRAV</span><span class="v">1.62 m/s² · 0.166 g</span></div>',
      '<div class="row"><span class="k">SPEED</span><span class="v" data-f="spd">0.00 m/s</span></div>',
      '<div class="row"><span class="k">ALT</span><span class="v" data-f="alt">0.00 m</span></div>',
      '<div class="row"><span class="k">AIR</span><span class="v" data-f="air">3.7 s max</span></div>',
      '</div>',
      '<div class="ss-tools">',
      '<button class="ss-ib" data-act="info" aria-label="Info">?</button>',
      '<button class="ss-ib" data-act="view" aria-label="Toggle third person">◉</button>',
      '</div>',
      '<div class="ss-hint"><b>You are on the Moon</b>Drag to look around. Walk with W A S D or the stick, Space to jump.</div>',
      '<div class="ss-stick" data-stick><div class="ss-knob" data-knob></div></div>',
      '<div class="ss-pad"><button class="ss-btn jump" data-act="jump" aria-label="Jump">JUMP</button></div>',
      '<div class="ss-sheet" hidden>',
      '<button class="close" data-act="info" aria-label="Close">✕</button>',
      '<div class="blk"><h3>Controls</h3><ul>',
      '<li>Drag on the scene to look. Arrow keys also turn.</li>',
      '<li><code>W A S D</code> to walk, <code>Shift</code> to move faster, <code>Space</code> to jump.</li>',
      '<li>On a phone: drag to look, the stick on the left to walk, JUMP on the right.</li>',
      '<li><code>V</code> switches to a third-person view of the suit.</li>',
      '</ul></div>',
      '<div class="blk"><h3>What is modelled</h3><ul>',
      '<li>Lunar surface gravity, 1.62 m/s², one sixth of Earth. Every jump and fall uses it.</li>',
      '<li>Jump impulse 3.0 m/s, so a jump peaks at v²/2g = 2.78 m and lasts 3.7 s in the air.</li>',
      '<li>No atmosphere, so no drag: once you leave the ground only gravity acts on you.</li>',
      '<li>Walking speed 2.4 m/s, running 4.2 m/s, on a real heightfield surface with slopes and craters.</li>',
      '</ul></div>',
      '<div class="blk"><h3>What is staged</h3><p>The suit, the terrain detail and the Earth in the sky are visual: the ground is procedural lunar terrain, not a real map, and the suit is a simple model.</p></div>',
      '</div>',
      '</div>'
    ].join('');
    this.container.appendChild(root);
    this.root = root;
    this.canvas = root.querySelector('canvas');
    this.f = {};
    var nodes = root.querySelectorAll('[data-f]');
    for (var i = 0; i < nodes.length; i++) this.f[nodes[i].getAttribute('data-f')] = nodes[i];
    this.sheet = root.querySelector('.ss-sheet');
  };

  MoonSim.prototype._initGL = function () {
    var gl = this.canvas.getContext('webgl2', { antialias: true, alpha: false, preserveDrawingBuffer: !!this.opts.still });
    this.gl = gl;
    if (!gl) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.GREATER);
    gl.enable(gl.CULL_FACE);
    this.prTerrain = E.program(gl, VS_TERRAIN, FS_TERRAIN);
    this.prFlat = E.program(gl, E.VS_FLAT, E.FS_FLAT);
    this.prSuit = E.program(gl, VS_SUIT, FS_SUIT);
    this.prShadow = E.program(gl, VS_SHADOW, FS_SHADOW);
    this._initShadow();
    this.prStars = E.program(gl, E.VS_STARS, E.FS_STARS);
    this.prBody = E.program(gl, E.VS_BODY, E.FS_BODY);
    this.prGlow = E.program(gl, E.VS_GLOW, E.FS_GLOW);
    this.proj = P.m4(); this.view = P.m4(); this.model = P.m4(); this.tmp = P.m4();
  };

  MoonSim.prototype._initShadow = function () {
    var gl = this.gl;
    if (!gl) return;
    var S = (global.innerWidth && global.innerWidth < 760) ? 1024 : 2048;
    this.shadowSize = S;
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, S, S, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowTex = tex;
    var fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    var ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.shadowFbo = ok ? fbo : null;
    this.lightView = P.m4(); this.lightProj = P.m4(); this.lightVP = P.m4();
  };

  MoonSim.prototype._shadowPass = function () {
    var gl = this.gl;
    if (!this.shadowFbo) return;
    var p = this.player, S = this.shadowSize;
    var eye = [p.x + SUN_DIR[0] * 70, p.y + SUN_DIR[1] * 70, p.z + SUN_DIR[2] * 70];
    lookAtView(this.lightView, eye, [p.x, p.y + 0.6, p.z], [0, 1, 0]);
    m4Ortho(this.lightProj, -7.0, 7.0, -7.0, 7.0, 24, 130);
    P.m4Mul(this.lightVP, this.lightProj, this.lightView);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.viewport(0, 0, S, S);
    gl.depthFunc(gl.LESS);
    gl.clearDepth(1.0);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    var ps = this.prShadow;
    gl.useProgram(ps.p);
    gl.uniformMatrix4fv(ps.u.uLightVP, false, this.lightVP);
    var m4id = P.m4Identity(this.model);
    gl.uniformMatrix4fv(ps.u.uModel, false, m4id);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrVbo);
    gl.enableVertexAttribArray(ps.a.aPos);
    gl.vertexAttribPointer(ps.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrIbo);
    gl.drawElements(gl.TRIANGLES, this.terrCount, gl.UNSIGNED_INT, 0);
    gl.disableVertexAttribArray(ps.a.aPos);
    if (this.suit && this.third && !this.noSuitShadow) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.suitVbo);
      gl.enableVertexAttribArray(ps.a.aPos);
      gl.vertexAttribPointer(ps.a.aPos, 3, gl.FLOAT, false, 0, 0);
      var baseM = this.baseM || (this.baseM = P.m4());
      P.m4Identity(baseM);
      baseM[12] = p.x; baseM[13] = p.y; baseM[14] = p.z;
      for (var i = 0; i < this.suit.parts.length; i++) {
        var part = this.suit.parts[i];
        global.MoonAvatar.m4Mul(this.tmp, baseM, this.suitMats[i]);
        gl.uniformMatrix4fv(ps.u.uModel, false, this.tmp);
        gl.drawArrays(gl.TRIANGLES, part.offset, part.count);
      }
      gl.disableVertexAttribArray(ps.a.aPos);
    }
    if (this.rockVbo) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.rockVbo);
      gl.enableVertexAttribArray(ps.a.aPos);
      gl.vertexAttribPointer(ps.a.aPos, 3, gl.FLOAT, false, 0, 0);
      for (var r = 0; r < this.rocks.length; r++) {
        gl.uniformMatrix4fv(ps.u.uModel, false, this.rocks[r].mat);
        gl.drawArrays(gl.TRIANGLES, 0, this.rockCount);
      }
      gl.disableVertexAttribArray(ps.a.aPos);
    }
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.depthFunc(gl.GREATER);
    gl.clearDepth(0.0);
  };

  MoonSim.prototype._bindShadow = function (pr) {
    var gl = this.gl;
    if (!pr.u.uShadow) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.uniform1i(pr.u.uShadow, 0);
    gl.uniformMatrix4fv(pr.u.uLightVP, false, this.lightVP);
    gl.uniform1f(pr.u.uShadowOn, this.shadowFbo ? 1 : 0);
    if (pr.u.uTexel) gl.uniform1f(pr.u.uTexel, 1.0 / this.shadowSize);
  };

  MoonSim.prototype._initBuffers = function () {
    var gl = this.gl;
    if (!gl) return;
    var t = this.terrain, n = t.n, seg = t.seg;
    var pos = new Float32Array(n * n * 3), nrm = new Float32Array(n * n * 3);
    var i, j;
    for (j = 0; j < n; j++) {
      for (i = 0; i < n; i++) {
        var x = (i / seg - 0.5) * t.size, z = (j / seg - 0.5) * t.size;
        var k = (j * n + i) * 3;
        pos[k] = x; pos[k + 1] = t.h[j * n + i]; pos[k + 2] = z;
        var nl = M.normalAt(t, x, z);
        nrm[k] = nl[0]; nrm[k + 1] = nl[1]; nrm[k + 2] = nl[2];
      }
    }
    var idx = new Uint32Array(seg * seg * 6), p = 0;
    for (j = 0; j < seg; j++) {
      for (i = 0; i < seg; i++) {
        var a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        idx[p++] = a; idx[p++] = c; idx[p++] = b;
        idx[p++] = b; idx[p++] = c; idx[p++] = d;
      }
    }
    this.terrVbo = E.buffer(gl, pos);
    this.terrNbo = E.buffer(gl, nrm);
    this.terrIbo = E.buffer(gl, idx, gl.ELEMENT_ARRAY_BUFFER);
    this.terrCount = idx.length;

    var stars = E.buildStars(9000);
    this.starVbo = E.buffer(gl, stars.dir);
    this.starCbo = E.buffer(gl, stars.col);
    this.starSbo = E.buffer(gl, stars.size);
    this.starCount = stars.count;

    var sph = E.sphereGeometry(64, 32);
    this.sphVbo = E.buffer(gl, sph.pos);
    this.sphIbo = E.buffer(gl, sph.idx, gl.ELEMENT_ARRAY_BUFFER);
    this.sphCount = sph.idx.length;

    this.quadVbo = E.buffer(gl, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]));

    var suit = global.MoonAvatar.buildSuit();
    var glv = mergeBoxes([box(0.11, 0.20, 0.30, [0.80, 0.81, 0.82], 0, 0, 0)]);
    this.gloveVbo = E.buffer(gl, glv.pos);
    this.gloveNbo = E.buffer(gl, glv.nrm);
    this.gloveCbo = E.buffer(gl, glv.col);
    this.gloveCount = glv.count;
    this.suitVbo = E.buffer(gl, suit.pos);
    this.suitNbo = E.buffer(gl, suit.nrm);
    this.suitCbo = E.buffer(gl, suit.col);
    this.suitCount = suit.count;
    this.suit = suit;
    this.suitMats = [];
    for (var si = 0; si < suit.parts.length; si++) this.suitMats.push(P.m4());

    var rock = buildRockMesh();
    this.rockVbo = E.buffer(gl, rock.pos);
    this.rockNbo = E.buffer(gl, rock.nrm);
    this.rockCbo = E.buffer(gl, rock.col);
    this.rockCount = rock.count;
    this.rocks = [];
    var rnd = rngLocal(31);
    for (var ri = 0; ri < 190; ri++) {
      var rx = (rnd() - 0.5) * 360, rz = (rnd() - 0.5) * 360;
      var rs = 0.22 + Math.pow(rnd(), 2.2) * 2.6;
      if (Math.abs(rx) < 6 && Math.abs(rz) < 6) continue;
      var mat = P.m4();
      global.MoonAvatar.m4Compose(mat, [rx, M.heightAt(this.terrain, rx, rz) - rs * 0.30, rz],
        [0, rnd() * 6.28, 0], [rs, rs * (0.7 + rnd() * 0.5), rs]);
      this.rocks.push({ mat: mat });
    }
  };

  var VS_SUIT = [
    '#version 300 es',
    'in vec3 aPos; in vec3 aN; in vec4 aCol;',
    'uniform mat4 uProj, uView, uModel;',
    'out vec3 vN; out vec3 vW; out vec3 vC; out float vSh;',
    'void main(){',
    '  vec4 w = uModel * vec4(aPos, 1.0);',
    '  vW = w.xyz;',
    '  vN = normalize(mat3(uModel) * aN);',
    '  vC = aCol.rgb; vSh = aCol.a;',
    '  gl_Position = uProj * uView * w;',
    '}'
  ].join('\n');

  var FS_SUIT = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vN; in vec3 vW; in vec3 vC; in float vSh;',
    'uniform vec3 uSunDir, uEarthDir, uCam;',
    'out vec4 outColor;',
    SHADOW_GLSL,
    'void main(){',
    '  vec3 n = normalize(vN);',
    '  vec3 V = normalize(uCam - vW);',
    '  float sh = shadowAt(vW + n * 0.11);',
    '  float ndl = max(dot(n, uSunDir), 0.0) * mix(0.35, 1.0, sh);',
    '  vec3 H = normalize(uSunDir + V);',
    '  float spec = pow(max(dot(n, H), 0.0), mix(18.0, 120.0, vSh)) * mix(0.10, 1.35, vSh) * sh;',
    '  float fill = max(dot(n, uEarthDir), 0.0) * 0.22;',
    '  float sky = 0.040 + 0.035 * (1.0 - n.y);',
    '  vec3 col = vC * (sky + fill + 0.94 * ndl) + vec3(1.0, 0.97, 0.92) * spec;',
    '  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0) * 0.10;',
    '  col += vec3(0.75, 0.82, 0.95) * rim;',
    '  outColor = vec4(pow(col, vec3(0.95)), 1.0);',
    '}'
  ].join('\n');

  var VS_SHADOW = [
    '#version 300 es',
    'in vec3 aPos;',
    'uniform mat4 uLightVP, uModel;',
    'void main(){ gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }'
  ].join('\n');

  var FS_SHADOW = [
    '#version 300 es',
    'precision mediump float;',
    'out vec4 outColor;',
    'void main(){ outColor = vec4(1.0); }'
  ].join('\n');

  var SUN_DIR = P.vnorm([0.34, 0.60, -0.72]);
  var EARTH_DIR = P.vnorm([-0.44, 0.17, -0.88]);
  var EARTH_DIST = 3.844e8, EARTH_R = 6.371e6;

  MoonSim.prototype._bind = function () {
    var self = this;
    var canvas = this.canvas;
    var drag = null;
    canvas.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
      e.preventDefault();
    });
    canvas.addEventListener('pointermove', function (e) {
      if (!drag || drag.id !== e.pointerId) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
      self.player.yaw -= dx * 0.0035;
      self.player.pitch = clamp(self.player.pitch - dy * 0.0030, -1.35, 1.25);
    });
    function end(e) { if (drag && drag.id === e.pointerId) drag = null; }
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);

    // touch stick
    var stickEl = this.root.querySelector('[data-stick]');
    var knob = this.root.querySelector('[data-knob]');
    var sid = null;
    function stickMove(e) {
      var r = stickEl.getBoundingClientRect();
      var cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      var dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
      var m = Math.hypot(dx, dy);
      if (m > 1) { dx /= m; dy /= m; }
      self.stick.x = dx; self.stick.y = dy;
      knob.style.transform = 'translate(' + (dx * 34) + 'px,' + (dy * 34) + 'px)';
    }
    stickEl.addEventListener('pointerdown', function (e) {
      sid = e.pointerId; self.stick.active = true;
      try { stickEl.setPointerCapture(e.pointerId); } catch (err) {}
      stickMove(e); e.preventDefault();
    });
    stickEl.addEventListener('pointermove', function (e) { if (sid === e.pointerId) stickMove(e); });
    function stickEnd(e) {
      if (sid !== e.pointerId) return;
      sid = null; self.stick.active = false; self.stick.x = 0; self.stick.y = 0;
      knob.style.transform = 'translate(0,0)';
    }
    stickEl.addEventListener('pointerup', stickEnd);
    stickEl.addEventListener('pointercancel', stickEnd);

    this.root.addEventListener('click', function (e) {
      var t = e.target.closest('[data-act]');
      if (!t) return;
      var act = t.getAttribute('data-act');
      if (act === 'info') self.sheet.hidden = !self.sheet.hidden;
      else if (act === 'view') self.third = !self.third;
      else if (act === 'jump') self._jump();
    });

    this._keyDown = function (e) {
      var k = e.key.toLowerCase();
      self.keys[k] = true;
      if (k === ' ' || k === 'spacebar') { self._jump(); e.preventDefault(); }
      if (k === 'v') self.third = !self.third;
      if (k === 'h' || k === '?') self.sheet.hidden = !self.sheet.hidden;
      if (k.indexOf('arrow') === 0) e.preventDefault();
    };
    this._keyUp = function (e) { self.keys[e.key.toLowerCase()] = false; };
    global.addEventListener('keydown', this._keyDown);
    global.addEventListener('keyup', this._keyUp);
  };

  MoonSim.prototype._jump = function () {
    var p = this.player;
    if (p.grounded) { p.vy = JUMP_V; p.grounded = false; }
  };

  MoonSim.prototype._step = function (dtReal) {
    var p = this.player, t = this.terrain;
    var steps = Math.max(1, Math.ceil(dtReal / (1 / 120)));
    var h = dtReal / steps;
    var k = this.keys;
    var ix = (k['d'] ? 1 : 0) - (k['a'] ? 1 : 0);
    var iz = (k['w'] ? 1 : 0) - (k['s'] ? 1 : 0);
    if (this.stick.active) { ix += this.stick.x; iz -= this.stick.y; }
    var mag = Math.hypot(ix, iz);
    if (mag > 1) { ix /= mag; iz /= mag; }
    var fast = !!(k['shift']);
    var topSpeed = fast ? RUN : WALK;
    var fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    var rx = Math.cos(p.yaw), rz = -Math.sin(p.yaw);
    var wishX = (fx * iz + rx * ix) * topSpeed;
    var wishZ = (fz * iz + rz * ix) * topSpeed;
    var moving = Math.hypot(ix, iz) > 0.05;
    var accel = p.grounded ? 16 : 2.5;
    for (var i = 0; i < steps; i++) {
      p.vy -= G_MOON * h;
      if (p.grounded) {
        p.vx = (p.vx || 0) + clamp(wishX - (p.vx || 0), -accel * h, accel * h);
        p.vz = (p.vz || 0) + clamp(wishZ - (p.vz || 0), -accel * h, accel * h);
        if (!moving) {
          var damp = Math.exp(-9 * h);
          p.vx *= damp; p.vz *= damp;
        }
      } else {
        p.vx = (p.vx || 0) + clamp(wishX - (p.vx || 0), -accel * h, accel * h);
        p.vz = (p.vz || 0) + clamp(wishZ - (p.vz || 0), -accel * h, accel * h);
      }
      p.x += (p.vx || 0) * h;
      p.z += (p.vz || 0) * h;
      p.y += p.vy * h;
      var half = t.size / 2 - 6;
      p.x = clamp(p.x, -half, half); p.z = clamp(p.z, -half, half);
      var gh = M.heightAt(t, p.x, p.z);
      if (p.y <= gh) {
        if (!p.grounded) {
          this.landT = Math.min(1, Math.abs(p.vy) / JUMP_V);
          if (p.vy < -0.5) this._puff(10 + Math.round(40 * this.landT), 0.9 + 0.7 * this.landT);
          this.crouch = Math.max(this.crouch, 0.35 + 0.65 * this.landT);
        }
        p.y = gh; p.vy = 0; p.grounded = true;
      } else if (p.y > gh + 0.05) {
        p.grounded = false;
      }
    }
    p.speed = Math.hypot(p.vx || 0, p.vz || 0);
    if (p.grounded) this.stride += p.speed * dtReal * 3.05;
    this.crouch *= Math.exp(-6.5 * dtReal);
    var airTarget = p.grounded ? 0 : 1;
    this.airBlend += (airTarget - this.airBlend) * Math.min(1, dtReal * 9);
    // footfall dust
    if (p.grounded && p.speed > 0.6) {
      this.stepAcc += p.speed * dtReal;
      if (this.stepAcc > 1.15) { this.stepAcc = 0; this._puff(3, 0.85); }
    }
    // dust update
    for (var d = 0; d < this.dust.length; d++) {
      var q = this.dust[d];
      if (q.life <= 0) continue;
      q.life -= dtReal;
      q.vy -= G_MOON * 0.35 * dtReal;
      q.x += q.vx * dtReal; q.y += q.vy * dtReal; q.z += q.vz * dtReal;
      var gh = M.heightAt(this.terrain, q.x, q.z);
      if (q.y < gh + 0.03) { q.y = gh + 0.03; if (q.vy < 0) q.vy = 0; }
      q.vx *= 0.955; q.vz *= 0.955;
    }
  };

  MoonSim.prototype._puff = function (count, power) {
    var p = this.player;
    power = power || 1;
    for (var i = 0; i < count; i++) {
      for (var j = 0; j < this.dust.length; j++) {
        var q = this.dust[j];
        if (q.life > 0) continue;
        var a = Math.random() * Math.PI * 2;
        var rad = 0.22 + Math.random() * 0.30;
        var s = (0.22 + Math.random() * 0.55) * power;
        q.x = p.x + Math.cos(a) * rad; q.z = p.z + Math.sin(a) * rad;
        q.y = M.heightAt(this.terrain, q.x, q.z) + 0.05 + Math.random() * 0.10 * power;
        q.vx = Math.cos(a) * s; q.vz = Math.sin(a) * s;
        q.vy = (0.18 + Math.random() * 0.45) * power;
        q.life = (0.75 + Math.random() * 0.55) * (0.9 + 0.25 * power);
        q.s = (0.07 + Math.random() * 0.09) * (0.85 + 0.6 * power);
        break;
      }
    }
  };

  MoonSim.prototype._render = function () {
    var gl = this.gl;
    if (!gl) return;
    var w = this.canvas.width, h = this.canvas.height;
    if (!w || !h) return;
    this._shadowPass();
    gl.viewport(0, 0, w, h);
    gl.depthMask(true);
    gl.clearColor(0.0, 0.0, 0.004, 1);
    gl.clearDepth(0.0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var aspect = w / h;
    E.m4PerspectiveRev(this.proj, 68 * Math.PI / 180, aspect, 0.08, 1.0e9);

    var p = this.player;
    var eyeY = p.y + EYE;
    var q = P.qNorm(P.qMul(P.qAxis([0, 1, 0], p.yaw), P.qAxis([1, 0, 0], p.pitch)));
    var camPos = [p.x, eyeY, p.z];
    var thirdView = false;
    if (this.third) {
      var back = P.qRot(q, [0, 0, 1]);
      var camD = 3.15 * (aspect < 1 ? 1.5 : 1.0);
      var cx = p.x + back[0] * camD, cz = p.z + back[2] * camD;
      var cy = p.y + 1.78 * (aspect < 1 ? 1.12 : 1.0);
      var gh2 = M.heightAt(this.terrain, cx, cz) + 0.55;
      if (cy < gh2) cy = gh2;
      camPos = [cx, cy, cz];
      var tgt = [p.x, p.y + 1.02, p.z];
      q = P.qFromBasis(vnorm(vsub(tgt, camPos)), [0, 1, 0]);
      lookAtView(this.view, camPos, tgt, [0, 1, 0]);
      thirdView = true;
    }
    if (!thirdView) P.m4ViewFromQuat(this.view, q, camPos);
    var cam = camPos;
    var i;

    // ---- sky: stars, Earth, sun (depth test off; the ground is drawn after)
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    var pr = this.prStars, u = pr.u;
    gl.useProgram(pr.p);
    P.m4Mul(this.tmp, this.proj, this.view);
    gl.uniformMatrix4fv(u.uProjRot, false, this.tmp);
    gl.uniform1f(u.uScale, this.dpr || 1);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starVbo);
    gl.enableVertexAttribArray(pr.a.aDir);
    gl.vertexAttribPointer(pr.a.aDir, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starCbo);
    gl.enableVertexAttribArray(pr.a.aCol);
    gl.vertexAttribPointer(pr.a.aCol, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starSbo);
    gl.enableVertexAttribArray(pr.a.aSize);
    gl.vertexAttribPointer(pr.a.aSize, 1, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, this.starCount);
    gl.disableVertexAttribArray(pr.a.aSize);

    // Earth
    var pb = this.prBody, ub = pb.u;
    gl.useProgram(pb.p);
    gl.uniformMatrix4fv(ub.uProj, false, this.proj);
    gl.uniformMatrix4fv(ub.uView, false, this.view);
    gl.uniform3fv(ub.uCam, new Float32Array([0, 0, 0]));
    gl.uniform3fv(ub.uSunPos, new Float32Array([SUN_DIR[0] * 1e10, SUN_DIR[1] * 1e10, SUN_DIR[2] * 1e10]));
    gl.uniform1i(ub.uType, 1);
    gl.uniform3fv(ub.uC1, new Float32Array([0.10, 0.30, 0.62]));
    gl.uniform3fv(ub.uC2, new Float32Array([0.20, 0.42, 0.20]));
    gl.uniform3fv(ub.uC3, new Float32Array([0.35, 0.62, 1.0]));
    gl.uniform1f(ub.uSeed, 9.3);
    var em = this.model;
    P.m4Identity(em);
    var eR = EARTH_R * 5.6; // drawn larger than life so it reads on screen
    em[0] = eR; em[5] = eR; em[10] = eR;
    em[12] = EARTH_DIR[0] * EARTH_DIST; em[13] = EARTH_DIR[1] * EARTH_DIST; em[14] = EARTH_DIR[2] * EARTH_DIST;
    gl.uniformMatrix4fv(ub.uModel, false, em);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sphVbo);
    gl.enableVertexAttribArray(pb.a.aPos);
    gl.vertexAttribPointer(pb.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.sphIbo);
    gl.disable(gl.CULL_FACE);
    gl.drawElements(gl.TRIANGLES, this.sphCount, gl.UNSIGNED_SHORT, 0);
    gl.disableVertexAttribArray(pb.a.aPos);

    // sun
    var pg = this.prGlow, ug = pg.u;
    gl.useProgram(pg.p);
    gl.uniformMatrix4fv(ug.uProj, false, this.proj);
    gl.uniformMatrix4fv(ug.uView, false, this.view);
    var right = P.qRot(q, [1, 0, 0]), up = P.qRot(q, [0, 1, 0]);
    gl.uniform3fv(ug.uRight, new Float32Array(right));
    gl.uniform3fv(ug.uUp, new Float32Array(up));
    gl.uniform3fv(ug.uCenter, new Float32Array([SUN_DIR[0] * 2e8, SUN_DIR[1] * 2e8, SUN_DIR[2] * 2e8]));
    gl.uniform1f(ug.uSize, 3.4e6);
    gl.uniform1f(ug.uIntensity, 1.6);
    gl.uniform3fv(ug.uColor, new Float32Array([1.0, 0.96, 0.88]));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.enableVertexAttribArray(pg.a.aQuad);
    gl.vertexAttribPointer(pg.a.aQuad, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(pg.a.aQuad);
    gl.disable(gl.BLEND);

    // ---- ground
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    var pt = this.prTerrain, ut = pt.u;
    gl.useProgram(pt.p);
    gl.enable(gl.CULL_FACE);
    gl.uniformMatrix4fv(ut.uProj, false, this.proj);
    gl.uniformMatrix4fv(ut.uView, false, this.view);
    gl.uniform3fv(ut.uSunDir, new Float32Array(SUN_DIR));
    gl.uniform3fv(ut.uEarthDir, new Float32Array(EARTH_DIR));
    gl.uniform3fv(ut.uCam, new Float32Array(cam));
    this._bindShadow(pt);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrVbo);
    gl.enableVertexAttribArray(pt.a.aPos);
    gl.vertexAttribPointer(pt.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.terrNbo);
    gl.enableVertexAttribArray(pt.a.aN);
    gl.vertexAttribPointer(pt.a.aN, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.terrIbo);
    gl.drawElements(gl.TRIANGLES, this.terrCount, gl.UNSIGNED_INT, 0);
    gl.disableVertexAttribArray(pt.a.aPos);
    gl.disableVertexAttribArray(pt.a.aN);

    // ---- rocks (boulders scattered on the surface, drawn with the suit program so they share light and shadow)
    var pr2 = this.prSuit, ur2 = pr2.u;
    gl.useProgram(pr2.p);
    gl.uniformMatrix4fv(ur2.uProj, false, this.proj);
    gl.uniformMatrix4fv(ur2.uView, false, this.view);
    gl.uniform3fv(ur2.uSunDir, new Float32Array(SUN_DIR));
    gl.uniform3fv(ur2.uEarthDir, new Float32Array(EARTH_DIR));
    gl.uniform3fv(ur2.uCam, new Float32Array(cam));
    this._bindShadow(pr2);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rockVbo);
    gl.enableVertexAttribArray(pr2.a.aPos);
    gl.vertexAttribPointer(pr2.a.aPos, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rockNbo);
    gl.enableVertexAttribArray(pr2.a.aN);
    gl.vertexAttribPointer(pr2.a.aN, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rockCbo);
    gl.enableVertexAttribArray(pr2.a.aCol);
    gl.vertexAttribPointer(pr2.a.aCol, 4, gl.FLOAT, false, 0, 0);
    for (var rk = 0; rk < this.rocks.length; rk++) {
      gl.uniformMatrix4fv(ur2.uModel, false, this.rocks[rk].mat);
      gl.drawArrays(gl.TRIANGLES, 0, this.rockCount);
    }
    gl.disableVertexAttribArray(pr2.a.aPos);
    gl.disableVertexAttribArray(pr2.a.aN);
    gl.disableVertexAttribArray(pr2.a.aCol);

    // ---- suit: articulated astronaut in third person, gloved hands in first person
    var AV = global.MoonAvatar;
    var pf = this.prFlat, uf = pf.u;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    if (this.third) {
      var psu = this.prSuit, us = psu.u;
      gl.useProgram(psu.p);
      gl.uniformMatrix4fv(us.uProj, false, this.proj);
      gl.uniformMatrix4fv(us.uView, false, this.view);
      gl.uniform3fv(us.uSunDir, new Float32Array(SUN_DIR));
      gl.uniform3fv(us.uEarthDir, new Float32Array(EARTH_DIR));
      gl.uniform3fv(us.uCam, new Float32Array(cam));
      this._bindShadow(psu);
      AV.poseSuit(this.suit, {
        yaw: p.yaw + Math.PI,
        phase: this.stride,
        speed: p.speed,
        air: this.airBlend,
        crouch: this.crouch
      }, this.suitMats);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.suitVbo);
      gl.enableVertexAttribArray(psu.a.aPos);
      gl.vertexAttribPointer(psu.a.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.suitNbo);
      gl.enableVertexAttribArray(psu.a.aN);
      gl.vertexAttribPointer(psu.a.aN, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.suitCbo);
      gl.enableVertexAttribArray(psu.a.aCol);
      gl.vertexAttribPointer(psu.a.aCol, 4, gl.FLOAT, false, 0, 0);
      var baseM = this.baseM || (this.baseM = P.m4());
      P.m4Identity(baseM);
      baseM[12] = p.x; baseM[13] = p.y; baseM[14] = p.z;
      for (var pi2 = 0; pi2 < this.suit.parts.length; pi2++) {
        var part2 = this.suit.parts[pi2];
        AV.m4Mul(this.tmp, baseM, this.suitMats[pi2]);
        gl.uniformMatrix4fv(us.uModel, false, this.tmp);
        gl.drawArrays(gl.TRIANGLES, part2.offset, part2.count);
      }
      gl.disableVertexAttribArray(psu.a.aPos);
      gl.disableVertexAttribArray(psu.a.aN);
      gl.disableVertexAttribArray(psu.a.aCol);
    } else {
      gl.useProgram(pf.p);
      gl.uniformMatrix4fv(uf.uProj, false, this.proj);
      gl.uniform3fv(uf.uTint, new Float32Array([1, 1, 1]));
      gl.uniform1f(uf.uAlpha, 1.0);
      P.m4Identity(this.view);
      var bob = Math.sin(this.time * 6.5) * 0.025 * Math.min(1, p.speed / WALK);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gloveVbo);
      gl.enableVertexAttribArray(pf.a.aPos);
      gl.vertexAttribPointer(pf.a.aPos, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gloveNbo);
      gl.enableVertexAttribArray(pf.a.aN);
      gl.vertexAttribPointer(pf.a.aN, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gloveCbo);
      gl.enableVertexAttribArray(pf.a.aCol);
      gl.vertexAttribPointer(pf.a.aCol, 3, gl.FLOAT, false, 0, 0);
      gl.uniformMatrix4fv(uf.uView, false, this.view);
      gl.uniform3fv(uf.uLight, new Float32Array([0.22, 0.62, 0.72]));
      P.m4Identity(this.model);
      this.model[12] = -0.52; this.model[13] = -0.56 + bob; this.model[14] = -1.02;
      gl.uniformMatrix4fv(uf.uModel, false, this.model);
      gl.drawArrays(gl.TRIANGLES, 0, this.gloveCount);
      P.m4Identity(this.model);
      this.model[12] = 0.54; this.model[13] = -0.54 - bob; this.model[14] = -1.04;
      gl.uniformMatrix4fv(uf.uModel, false, this.model);
      gl.drawArrays(gl.TRIANGLES, 0, this.gloveCount);
    }
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(pf.a.aPos);
    gl.disableVertexAttribArray(pf.a.aN);
    gl.disableVertexAttribArray(pf.a.aCol);

    // ---- dust
    var live = 0;
    for (i = 0; i < this.dust.length; i++) if (this.dust[i].life > 0) live++;
    if (live) {
      gl.useProgram(pg.p);
      gl.uniformMatrix4fv(ug.uProj, false, this.proj);
      gl.uniformMatrix4fv(ug.uView, false, this.view);
      gl.uniform3fv(ug.uRight, new Float32Array(right));
      gl.uniform3fv(ug.uUp, new Float32Array(up));
      gl.uniform3fv(ug.uColor, new Float32Array([0.62, 0.60, 0.58]));
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
      gl.depthMask(false);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
      gl.enableVertexAttribArray(pg.a.aQuad);
      gl.vertexAttribPointer(pg.a.aQuad, 2, gl.FLOAT, false, 0, 0);
      for (i = 0; i < this.dust.length; i++) {
        var dq = this.dust[i];
        if (dq.life <= 0) continue;
        gl.uniform3fv(ug.uCenter, new Float32Array([dq.x, dq.y, dq.z]));
        gl.uniform1f(ug.uSize, dq.s * 2.9 * (1.0 + 0.35 * Math.max(0, 1.2 - dq.life)));
        gl.uniform1f(ug.uIntensity, 0.34 * Math.pow(Math.min(1, dq.life), 0.7));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.disableVertexAttribArray(pg.a.aQuad);
    }
  };

  MoonSim.prototype._hud = function () {
    var p = this.player;
    var gh = M.heightAt(this.terrain, p.x, p.z);
    var alt = Math.max(0, p.y - gh);
    this.f.spd.textContent = p.speed.toFixed(2) + ' m/s';
    this.f.alt.textContent = alt.toFixed(2) + ' m';
    var air = p.grounded ? 'on ground' : (p.vy > 0 ? 'rising ' : 'falling ') + Math.abs(p.vy).toFixed(2) + ' m/s';
    this.f.air.textContent = air;
    this.f.state.textContent = !p.grounded ? 'AIRBORNE' : p.speed > 3.0 ? 'RUNNING' : p.speed > 0.15 ? 'WALKING' : 'STILL';
  };

  MoonSim.prototype._onResize = function () {
    var dpr = Math.min(global.devicePixelRatio || 1, 2);
    var w = this.container.clientWidth || 640, h = this.container.clientHeight || 400;
    if (w * h * dpr * dpr > 3.2e6) dpr = Math.max(1, Math.min(dpr, 1.5));
    this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
  };

  MoonSim.prototype._tick = function (now) {
    if (!this.running) return;
    try { this._tickInner(now); } catch (err) {
      if (!this._errShown) {
        this._errShown = true;
        var pre = document.createElement('pre');
        pre.id = 'rerr';
        pre.textContent = 'RERR ' + (err && err.message ? err.message : err) + ' || ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ~ ') : '');
        document.body.appendChild(pre);
      }
      throw err;
    }
  };

  MoonSim.prototype._tickInner = function (now) {
    if (!this.running) return;
    this.frameCount++;
    if (this.maxFrames && this.frameCount >= this.maxFrames) this.paused = true;
    var dt = this.last ? (now - this.last) / 1000 : 0.016;
    this.last = now;
    dt = Math.min(Math.max(dt, 0), 0.05);
    if (!this.paused) { this.time += dt; this._step(dt); }
    this._render();
    this._hud();
    this.raf = global.requestAnimationFrame(this._tick);
  };
  MoonSim.prototype.start = function () {
    if (this.running) return;
    this.running = true; this.last = 0;
    this.raf = global.requestAnimationFrame(this._tick);
  };
  MoonSim.prototype.stop = function () {
    this.running = false;
    if (this.raf) global.cancelAnimationFrame(this.raf);
  };
  MoonSim.prototype.dispose = function () {
    this.stop();
    global.removeEventListener('keydown', this._keyDown);
    global.removeEventListener('keyup', this._keyUp);
    global.removeEventListener('resize', this._onResize);
    if (this._ro) this._ro.disconnect();
    if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
  };

  global.MoonWalkSim = MoonSim;
})(typeof window !== 'undefined' ? window : globalThis);
