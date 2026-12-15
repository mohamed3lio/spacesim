/*!
 * SpaceSim engine — WebGL2 renderer + flight controls + HUD.
 * Requires src/physics.js (window.SpaceSimPhysics).
 */
(function (global) {
  'use strict';
  var P = global.SpaceSimPhysics;
  var BODIES = P.BODIES();
  var vadd = P.vadd, vsub = P.vsub, vmul = P.vmul, vdot = P.vdot, vlen = P.vlen,
      vnorm = P.vnorm, vcross = P.vcross;
  var m4 = P.m4;

  var NEAR_W = 2.0e4;      // world pass near plane, metres (20 km)
  var FAR_W = 1.0e13;      // world pass far plane, metres (67 AU)
  var FOV = 62 * Math.PI / 180;

  /* ------------------------------------------------------------- helpers */
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function m4PerspectiveRev(o, fovy, aspect, near, far) {
    P.m4Perspective(o, fovy, aspect, near, far);
    o[10] = -o[10]; o[14] = -o[14];
    return o;
  }

  /* ------------------------------------------------------------- shaders */
  var NOISE_GLSL = [
    'float hash13(vec3 p){ p = fract(p*0.3183099 + vec3(0.11,0.17,0.13)); p *= 17.0;',
    '  return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }',
    'float vnoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);',
    '  float a = mix(mix(hash13(i+vec3(0,0,0)), hash13(i+vec3(1,0,0)), f.x),',
    '                mix(hash13(i+vec3(0,1,0)), hash13(i+vec3(1,1,0)), f.x), f.y);',
    '  float b = mix(mix(hash13(i+vec3(0,0,1)), hash13(i+vec3(1,0,1)), f.x),',
    '                mix(hash13(i+vec3(0,1,1)), hash13(i+vec3(1,1,1)), f.x), f.y);',
    '  return mix(a,b,f.z); }',
    'float fbm(vec3 p){ float s = 0.0, a = 0.5; for (int i=0;i<4;i++){ s += a*vnoise(p); p *= 2.03; a *= 0.5; } return s; }'
  ].join('\n');

  var VS_STARS = [
    '#version 300 es',
    'in vec3 aDir; in vec3 aCol; in float aSize;',
    'uniform mat4 uProjRot; uniform float uScale;',
    'out vec3 vCol;',
    'void main(){',
    '  vec4 c = uProjRot * vec4(aDir, 0.0);',
    '  gl_Position = vec4(c.xy, 0.0, c.w);',
    '  gl_PointSize = aSize * uScale;',
    '  vCol = aCol;',
    '}'
  ].join('\n');

  var FS_STARS = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vCol; out vec4 outColor;',
    'void main(){',
    '  vec2 d = gl_PointCoord - 0.5;',
    '  float r = length(d) * 2.0;',
    '  float a = smoothstep(1.0, 0.0, r);',
    '  a = pow(a, 1.6);',
    '  outColor = vec4(vCol * a, a);',
    '}'
  ].join('\n');

  var VS_BODY = [
    '#version 300 es',
    'in vec3 aPos;',
    'uniform mat4 uProj, uView, uModel;',
    'out vec3 vN; out vec3 vW; out vec3 vLocal;',
    'void main(){',
    '  vec4 w = uModel * vec4(aPos, 1.0);',
    '  vW = w.xyz;',
    '  vN = normalize(mat3(uModel) * aPos);',
    '  vLocal = aPos;',
    '  gl_Position = uProj * uView * w;',
    '}'
  ].join('\n');

  var FS_BODY = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vN; in vec3 vW; in vec3 vLocal;',
    'uniform vec3 uSunPos; uniform vec3 uCam;',
    'uniform int uType; uniform vec3 uC1, uC2, uC3; uniform float uSeed;',
    'out vec4 outColor;',
    NOISE_GLSL,
    'void main(){',
    '  vec3 n = normalize(vN);',
    '  vec3 dir = normalize(vLocal);',
    '  float ct = 0.9171, st = 0.3987;',
    '  vec3 sd = vec3(dir.x, dir.y * ct - dir.z * st, dir.y * st + dir.z * ct);',
    '  vec3 L = normalize(uSunPos - vW);',
    '  vec3 V = normalize(uCam - vW);',
    '  vec3 albedo;',
    '  if (uType == 3) {', // star
    '    float g = fbm(sd * 7.0 + uSeed);',
    '    float g2 = vnoise(sd * 23.0 - uSeed * 2.0);',
    '    albedo = mix(uC1, uC2, clamp(g * 1.25 + g2 * 0.35, 0.0, 1.0));',
    '    float mu = max(dot(n, V), 0.0);',
    '    albedo *= 1.05 + 0.75 * pow(mu, 0.45);',
    '    outColor = vec4(albedo * 1.35, 1.0);',
    '    return;',
    '  }',
    '  if (uType == 2) {', // gas giant
    '    float lat = sd.z;',
    '    float turb = fbm(vec3(sd.x * 3.4, lat * 9.0, sd.y * 3.4) + uSeed);',
    '    float turb2 = vnoise(vec3(sd.x * 12.0, lat * 26.0, sd.y * 12.0) + uSeed * 1.7);',
    '    float band = sin(lat * 15.0 + turb * 3.4 + turb2 * 0.9);',
    '    float band2 = sin(lat * 41.0 + turb2 * 2.2);',
    '    vec3 base = mix(uC2, uC1, smoothstep(-0.85, 0.85, band));',
    '    base = mix(base, uC3, smoothstep(0.55, 1.0, band2) * 0.35);',
    '    base *= 0.88 + 0.24 * vnoise(sd * 40.0 + uSeed * 3.0);',
    '    albedo = base;',
    '  } else if (uType == 1) {', // earthlike
    '    float cont = fbm(sd * 2.1 + uSeed);',
    '    float detail = vnoise(sd * 9.0 + uSeed * 2.0);',
    '    float land = smoothstep(0.455, 0.500, cont + detail * 0.06);',
    '    vec3 ocean = mix(uC1 * 0.50, uC1 * 1.15, smoothstep(0.20, 0.50, cont));',
    '    vec3 ground = mix(uC2 * 0.62, uC2 * 1.35, smoothstep(0.44, 0.72, cont + detail * 0.25));',
    '    ground = mix(ground, vec3(0.50, 0.42, 0.28), smoothstep(0.55, 0.80, cont + detail * 0.4) * 0.65);',
    '    albedo = mix(ocean, ground, land);',
    '    float ice = smoothstep(0.86, 0.95, abs(sd.z) + detail * 0.05);',
    '    albedo = mix(albedo, vec3(0.92, 0.95, 1.0), ice);',
    '    float cl = fbm(sd * 5.5 + uSeed * 4.0);',
    '    albedo = mix(albedo, vec3(0.94, 0.96, 1.0), smoothstep(0.52, 0.72, cl) * 0.55);',
    '  } else if (uType == 4) {', // venus / thick clouds
    '    float c = fbm(vec3(sd.x * 3.0, sd.z * 7.0, sd.y * 3.0) + uSeed);',
    '    float c2 = vnoise(sd * 13.0 + uSeed * 2.0);',
    '    albedo = mix(uC2, uC1, smoothstep(0.25, 0.85, c + c2 * 0.3));',
    '  } else if (uType == 5) {', // mars
    '    float c = fbm(sd * 3.2 + uSeed);',
    '    float c2 = vnoise(sd * 14.0 - uSeed);',
    '    albedo = mix(uC2, uC1, smoothstep(0.2, 0.8, c + c2 * 0.25));',
    '    albedo *= 0.9 + 0.2 * c2;',
    '    float ice = smoothstep(0.90, 0.97, abs(sd.z));',
    '    albedo = mix(albedo, vec3(0.95, 0.95, 0.97), ice);',
    '  } else {', // rocky / moon
    '    float c = fbm(sd * 4.0 + uSeed);',
    '    float cr = vnoise(sd * 18.0 + uSeed * 3.0);',
    '    float ridged = 1.0 - abs(c * 2.0 - 1.0);',
    '    albedo = mix(uC2, uC1, smoothstep(0.15, 0.85, c * 0.8 + ridged * 0.35));',
    '    albedo *= 0.85 + 0.3 * cr;',
    '  }',
    '  float d = dot(n, L);',
    '  float lit = smoothstep(-0.12, 0.22, d);',
    '  vec3 col = albedo * (lit * 1.06) + albedo * 0.013;',
    '  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.2);',
    '  col += uC3 * rim * lit * 0.55;',
    '  col = pow(col, vec3(0.94));',
    '  outColor = vec4(col, 1.0);',
    '}'
  ].join('\n');

  var VS_LINE = [
    '#version 300 es',
    'in vec3 aPos; in float aA;',
    'uniform mat4 uProj, uView, uModel;',
    'out float vA;',
    'void main(){ vA = aA; gl_Position = uProj * uView * uModel * vec4(aPos, 1.0); }'
  ].join('\n');

  var FS_LINE = [
    '#version 300 es',
    'precision highp float;',
    'in float vA; uniform vec3 uColor; uniform float uAlpha;',
    'out vec4 outColor;',
    'void main(){ float a = vA * uAlpha; outColor = vec4(uColor * a, a); }'
  ].join('\n');

  var VS_GLOW = [
    '#version 300 es',
    'in vec2 aQuad;',
    'uniform mat4 uProj, uView; uniform vec3 uCenter, uRight, uUp; uniform float uSize;',
    'out vec2 vUv;',
    'void main(){',
    '  vec3 w = uCenter + (uRight * aQuad.x + uUp * aQuad.y) * uSize;',
    '  vUv = aQuad;',
    '  gl_Position = uProj * uView * vec4(w, 1.0);',
    '}'
  ].join('\n');

  var FS_GLOW = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 vUv; uniform vec3 uColor; uniform float uIntensity;',
    'out vec4 outColor;',
    'void main(){',
    '  float r = length(vUv);',
    '  float a = pow(max(0.0, 1.0 - r), 3.2);',
    '  float core = pow(max(0.0, 1.0 - r * 3.0), 2.0);',
    '  vec3 c = uColor * (a * 0.55 + core * 0.9) * uIntensity;',
    '  outColor = vec4(c, (a * 0.55 + core * 0.9) * uIntensity);',
    '}'
  ].join('\n');

  var VS_RING = [
    '#version 300 es',
    'in vec3 aPos; in float aR;',
    'uniform mat4 uProj, uView, uModel;',
    'out float vR; out vec3 vN; out vec3 vW;',
    'void main(){',
    '  vec4 w = uModel * vec4(aPos, 1.0);',
    '  vR = aR; vW = w.xyz; vN = normalize(mat3(uModel) * vec3(0.0, 1.0, 0.0));',
    '  gl_Position = uProj * uView * w;',
    '}'
  ].join('\n');

  var FS_RING = [
    '#version 300 es',
    'precision highp float;',
    'in float vR; in vec3 vN; in vec3 vW;',
    'uniform vec3 uColor; uniform vec3 uSunPos; uniform vec3 uCam;',
    'out vec4 outColor;',
    NOISE_GLSL,
    'void main(){',
    '  float r = vR;',
    '  float bands = fbm(vec3(r * 26.0, 0.5, 0.5)) * 0.65 + fbm(vec3(r * 90.0, 1.5, 0.5)) * 0.35;',
    '  float a = smoothstep(0.0, 0.06, r) * smoothstep(1.0, 0.92, r);',
    '  a *= smoothstep(0.32, 0.42, bands) * 0.9 + 0.12;',
    '  a *= 1.0 - smoothstep(0.60, 0.66, r) * smoothstep(0.72, 0.66, r);', // Cassini division
    '  vec3 L = normalize(uSunPos - vW);',
    '  float lit = 0.55 + 0.45 * abs(dot(normalize(vN), L));',
    '  outColor = vec4(uColor * lit, a * 0.85);',
    '}'
  ].join('\n');

  var VS_FLAT = [
    '#version 300 es',
    'in vec3 aPos; in vec3 aN; in vec3 aCol;',
    'uniform mat4 uProj, uView, uModel; uniform vec3 uLight;',
    'out vec3 vC;',
    'void main(){',
    '  vec3 n = normalize(mat3(uModel) * aN);',
    '  float l = max(dot(n, normalize(uLight)), 0.0);',
    '  float fill = max(n.z, 0.0) * 0.30;',
    '  vC = aCol * (0.20 + 1.05 * l + fill);',
    '  gl_Position = uProj * uView * uModel * vec4(aPos, 1.0);',
    '}'
  ].join('\n');

  var FS_FLAT = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 vC; uniform vec3 uTint; uniform float uAlpha;',
    'out vec4 outColor;',
    'void main(){ outColor = vec4(vC * uTint, uAlpha); }'
  ].join('\n');

  /* ------------------------------------------------------------ gl utils */
  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error('shader: ' + gl.getShaderInfoLog(s) + '\n' + src);
    }
    return s;
  }
  function program(gl, vs, fs) {
    var p = gl.createProgram();
    gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(p));
    var o = { p: p, a: {}, u: {} };
    var i, n;
    n = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (i = 0; i < n; i++) { var ai = gl.getActiveAttrib(p, i); o.a[ai.name] = gl.getAttribLocation(p, ai.name); }
    n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (i = 0; i < n; i++) { var ui = gl.getActiveUniform(p, i); o.u[ui.name] = gl.getUniformLocation(p, ui.name); }
    return o;
  }
  function buffer(gl, data, target) {
    var b = gl.createBuffer();
    gl.bindBuffer(target || gl.ARRAY_BUFFER, b);
    gl.bufferData(target || gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return b;
  }

  /* ----------------------------------------------------------- geometry */
  function sphereGeometry(seg, rings) {
    var pos = [], idx = [];
    for (var y = 0; y <= rings; y++) {
      var v = y / rings, phi = v * Math.PI;
      for (var x = 0; x <= seg; x++) {
        var u = x / seg, th = u * Math.PI * 2;
        pos.push(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
      }
    }
    for (y = 0; y < rings; y++) {
      for (x = 0; x < seg; x++) {
        var a = y * (seg + 1) + x, b = a + seg + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    return { pos: new Float32Array(pos), idx: new Uint16Array(idx) };
  }

  function ringGeometry(inner, outer, seg) {
    var pos = [], rr = [], idx = [];
    for (var i = 0; i <= seg; i++) {
      var a = i / seg * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      pos.push(ca * inner, 0, sa * inner); rr.push(0);
      pos.push(ca * outer, 0, sa * outer); rr.push(1);
    }
    for (i = 0; i < seg; i++) {
      var b = i * 2;
      idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    return { pos: new Float32Array(pos), rr: new Float32Array(rr), idx: new Uint16Array(idx) };
  }

  // A small hand-built craft: tapered hull, swept wings, engine bell. Metres, nose at -Z.
  function shipGeometry() {
    var pos = [], nrm = [], col = [];
    function tri(a, b, c, color) {
      var n = vnorm(vcross(vsub(b, a), vsub(c, a)));
      for (var i = 0; i < 3; i++) {
        var p = i === 0 ? a : i === 1 ? b : c;
        pos.push(p[0], p[1], p[2]);
        nrm.push(n[0], n[1], n[2]);
        col.push(color[0], color[1], color[2]);
      }
    }
    function quad(a, b, c, d, color) { tri(a, b, c, color); tri(a, c, d, color); }
    function prism(poly, half, axis, color) {
      // extrude a flat polygon along axis (0=x,1=y,2=z) by +/- half
      var top = [], bot = [];
      for (var i = 0; i < poly.length; i++) {
        var p = poly[i].slice(), q = poly[i].slice();
        p[axis] += half; q[axis] -= half;
        top.push(p); bot.push(q);
      }
      for (i = 0; i < poly.length; i++) {
        var j = (i + 1) % poly.length;
        quad(bot[i], bot[j], top[j], top[i], color);
      }
      for (i = 1; i < poly.length - 1; i++) {
        tri(top[0], top[i], top[i + 1], color);
        tri(bot[0], bot[i + 1], bot[i], color);
      }
    }
    var hull = [0.70, 0.75, 0.84], panel = [0.42, 0.47, 0.56],
        dark = [0.20, 0.22, 0.27], accent = [0.30, 0.88, 1.0],
        glass = [0.08, 0.14, 0.22];
    var nose = [0, 0.05, -8.6], N = 8, i;
    var r1 = [], r2 = [];
    for (i = 0; i < N; i++) {
      var a = i / N * Math.PI * 2 + Math.PI / N;
      r1.push([Math.cos(a) * 0.95, Math.sin(a) * 0.62 + 0.05, 0.9]);
      r2.push([Math.cos(a) * 1.12, Math.sin(a) * 0.70 + 0.05, 3.1]);
    }
    for (i = 0; i < N; i++) {
      var k = (i + 1) % N;
      tri(nose, r1[i], r1[k], i % 2 ? hull : panel);
      quad(r1[i], r2[i], r2[k], r1[k], i % 2 ? hull : panel);
    }
    // engine bell + rear plate
    var b1 = [], b2 = [];
    for (i = 0; i < N; i++) {
      var a2 = i / N * Math.PI * 2 + Math.PI / N;
      b1.push([Math.cos(a2) * 0.72, Math.sin(a2) * 0.52 + 0.05, 3.1]);
      b2.push([Math.cos(a2) * 0.92, Math.sin(a2) * 0.66 + 0.05, 4.5]);
    }
    for (i = 0; i < N; i++) {
      var k2 = (i + 1) % N;
      quad(r2[i], b2[i], b2[k2], r2[k2], dark);
      quad(b1[i], b2[i], b2[k2], b1[k2], [0.30, 0.31, 0.36]);
      tri([0, 0.05, 3.1], b1[k2], b1[i], [0.10, 0.11, 0.13]);
    }
    // swept wings with thickness
    prism([[-1.0, 0, 0.4], [-6.4, -0.35, 3.4], [-6.6, -0.35, 4.1], [-1.1, 0, 2.7]], 0.11, 1, panel);
    prism([[1.0, 0, 0.4], [1.1, 0, 2.7], [6.6, -0.35, 4.1], [6.4, -0.35, 3.4]], 0.11, 1, panel);
    // wing tip accents
    prism([[-6.4, -0.35, 3.4], [-6.6, -0.35, 4.1], [-6.1, -0.35, 4.05], [-5.95, -0.35, 3.45]], 0.13, 1, accent);
    prism([[6.4, -0.35, 3.4], [5.95, -0.35, 3.45], [6.1, -0.35, 4.05], [6.6, -0.35, 4.1]], 0.13, 1, accent);
    // dorsal fins
    prism([[-0.75, 0.55, 1.3], [-0.45, 2.9, 3.2], [-0.42, 0.5, 3.0]], 0.09, 0, dark);
    prism([[0.75, 0.55, 1.3], [0.42, 0.5, 3.0], [0.45, 2.9, 3.2]], 0.09, 0, dark);
    // cockpit glass
    quad([0, 0.72, -4.6], [-0.52, 0.30, -2.4], [-0.60, 0.30, -0.6], [0, 0.76, -0.9], glass);
    quad([0, 0.72, -4.6], [0, 0.76, -0.9], [0.60, 0.30, -0.6], [0.52, 0.30, -2.4], glass);
    // accent stripes down the flanks
    prism([[-0.93, 0.02, -1.2], [-0.99, 0.02, 0.5], [-0.92, 0.30, 0.5], [-0.86, 0.30, -1.2]], 0.02, 0, accent);
    prism([[0.93, 0.02, -1.2], [0.86, 0.30, -1.2], [0.92, 0.30, 0.5], [0.99, 0.02, 0.5]], 0.02, 0, accent);
    return {
      pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col),
      count: pos.length / 3
    };
  }

  function plumeGeometry() {
    var pos = [], nrm = [], col = [], N = 14, i;
    var c1 = [1.0, 0.86, 0.62], c2 = [0.35, 0.75, 1.0];
    for (i = 0; i < N; i++) {
      var a0 = i / N * Math.PI * 2, a1 = (i + 1) / N * Math.PI * 2;
      var r0 = 0.55, r1 = 0.55;
      var p0 = [Math.cos(a0) * r0, Math.sin(a0) * r0, 4.2];
      var p1 = [Math.cos(a1) * r1, Math.sin(a1) * r1, 4.2];
      var tip = [Math.cos((a0 + a1) / 2) * 0.08, Math.sin((a0 + a1) / 2) * 0.08, 12.0];
      var quad = [[p0, p1, tip]];
      for (var k = 0; k < quad.length; k++) {
        var t = quad[k];
        for (var j = 0; j < 3; j++) {
          pos.push(t[j][0], t[j][1], t[j][2]);
          nrm.push(0, 0, 1);
          var cc = j === 2 ? c2 : c1;
          col.push(cc[0], cc[1], cc[2]);
        }
      }
    }
    return {
      pos: new Float32Array(pos), nrm: new Float32Array(nrm), col: new Float32Array(col),
      count: pos.length / 3
    };
  }

  function buildStars(count) {
    var dir = [], col = [], size = [];
    var pole = vnorm([0.32, 0.86, -0.39]);
    var e1 = vnorm(vcross(pole, [0, 0, 1]));
    var e2 = vcross(pole, e1);
    function push(d, s) {
      dir.push(d[0], d[1], d[2]);
      var t = Math.random();
      var r, g, b;
      if (t < 0.12) { r = 0.68; g = 0.78; b = 1.0; }
      else if (t < 0.28) { r = 0.82; g = 0.89; b = 1.0; }
      else if (t < 0.72) { r = 1.0; g = 0.98; b = 0.95; }
      else if (t < 0.9) { r = 1.0; g = 0.88; b = 0.7; }
      else { r = 1.0; g = 0.72; b = 0.5; }
      var lum = 0.55 + Math.random() * 0.45;
      col.push(r * lum, g * lum, b * lum);
      size.push(s);
    }
    for (var i = 0; i < count; i++) {
      var inBand = Math.random() < 0.42;
      var d, s;
      if (inBand) {
        var ang = Math.random() * Math.PI * 2;
        var g1 = (Math.random() + Math.random() + Math.random() - 1.5) * 0.16;
        d = vnorm(vadd(vadd(vmul(e1, Math.cos(ang)), vmul(e2, Math.sin(ang))), vmul(pole, g1)));
        s = 0.9 + Math.pow(Math.random(), 3.0) * 1.6;
      } else {
        var u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
        d = [r * Math.cos(th), u, r * Math.sin(th)];
        s = 0.85 + Math.pow(Math.random(), 3.4) * 2.6;
      }
      push(d, s);
    }
    return { dir: new Float32Array(dir), col: new Float32Array(col), size: new Float32Array(size), count: count };
  }

  global.SpaceSimEngine = {
    clamp: clamp, lerp: lerp, m4PerspectiveRev: m4PerspectiveRev,
    program: program, buffer: buffer,
    sphereGeometry: sphereGeometry, ringGeometry: ringGeometry,
    shipGeometry: shipGeometry, plumeGeometry: plumeGeometry, buildStars: buildStars,
    VS_STARS: VS_STARS, FS_STARS: FS_STARS, VS_BODY: VS_BODY, FS_BODY: FS_BODY,
    VS_LINE: VS_LINE, FS_LINE: FS_LINE, VS_GLOW: VS_GLOW, FS_GLOW: FS_GLOW,
    VS_RING: VS_RING, FS_RING: FS_RING, VS_FLAT: VS_FLAT, FS_FLAT: FS_FLAT,
    NEAR_W: NEAR_W, FAR_W: FAR_W, FOV: FOV
  };
})(typeof window !== 'undefined' ? window : globalThis);
