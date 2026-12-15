/*!
 * SpaceSim — an interactive, physically grounded space flight simulator.
 * Pure WebGL2 + vanilla JS. No dependencies, no build step.
 *
 * Units: metres, seconds, kilograms. G = 6.6743e-11.
 * Planetary orbits: analytic Keplerian motion from J2000 orbital elements.
 * Spacecraft: RK4 integration of Newtonian gravity + continuous thrust.
 */
(function (global, factory) {
  var api = factory();
  global.SpaceSim = api.SpaceSim;
  global.SpaceSimPhysics = api.physics;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var G = 6.6743e-11;
  var AU = 1.495978707e11;
  var DEG = Math.PI / 180;
  var DAY = 86400;

  /* ---------------------------------------------------------------- vec3 */
  function vadd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vsub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vmul(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vdot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vlen(a) { return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
  function vnorm(a) { var l = vlen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function vcross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }
  function vlerp(a, b, t) {
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }

  /* ----------------------------------------------------------- quaternion */
  function qMul(a, b) {
    return [
      a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
      a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
      a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
      a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
    ];
  }
  function qNorm(q) {
    var l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
  function qAxis(axis, ang) {
    var a = vnorm(axis), s = Math.sin(ang / 2);
    return [a[0] * s, a[1] * s, a[2] * s, Math.cos(ang / 2)];
  }
  function qRot(q, v) {
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var ix = w * v[0] + y * v[2] - z * v[1];
    var iy = w * v[1] + z * v[0] - x * v[2];
    var iz = w * v[2] + x * v[1] - y * v[0];
    var iw = -x * v[0] - y * v[1] - z * v[2];
    return [
      ix * w + iw * -x + iy * -z - iz * -y,
      iy * w + iw * -y + iz * -x - ix * -z,
      iz * w + iw * -z + ix * -y - iy * -x
    ];
  }
  function qConj(q) { return [-q[0], -q[1], -q[2], q[3]]; }
  function qSlerp(a, b, t) {
    var d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    var bb = b;
    if (d < 0) { d = -d; bb = [-b[0], -b[1], -b[2], -b[3]]; }
    if (d > 0.9995) {
      return qNorm([
        a[0] + (bb[0] - a[0]) * t, a[1] + (bb[1] - a[1]) * t,
        a[2] + (bb[2] - a[2]) * t, a[3] + (bb[3] - a[3]) * t
      ]);
    }
    var th = Math.acos(d), s = Math.sin(th);
    var wa = Math.sin((1 - t) * th) / s, wb = Math.sin(t * th) / s;
    return qNorm([
      a[0] * wa + bb[0] * wb, a[1] * wa + bb[1] * wb,
      a[2] * wa + bb[2] * wb, a[3] * wa + bb[3] * wb
    ]);
  }
  function qFromBasis(fwd, upHint) {
    var f = vnorm(fwd);
    var r = vcross(f, upHint);
    if (vlen(r) < 1e-6) r = vcross(f, [0, 1, 0.001]);
    r = vnorm(r);
    var u = vcross(r, f);
    var m = [r[0], u[0], -f[0], r[1], u[1], -f[1], r[2], u[2], -f[2]];
    return qFromMat3(m);
  }
  function qFromMat3(m) {
    var tr = m[0] + m[4] + m[8], s;
    if (tr > 0) {
      s = Math.sqrt(tr + 1) * 2;
      return qNorm([(m[5] - m[7]) / s, (m[6] - m[2]) / s, (m[1] - m[3]) / s, 0.25 * s]);
    } else if (m[0] > m[4] && m[0] > m[8]) {
      s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
      return qNorm([0.25 * s, (m[3] + m[1]) / s, (m[6] + m[2]) / s, (m[5] - m[7]) / s]);
    } else if (m[4] > m[8]) {
      s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
      return qNorm([(m[3] + m[1]) / s, 0.25 * s, (m[7] + m[5]) / s, (m[6] - m[2]) / s]);
    }
    s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    return qNorm([(m[6] + m[2]) / s, (m[7] + m[5]) / s, 0.25 * s, (m[1] - m[3]) / s]);
  }

  /* -------------------------------------------------------------- mat4 */
  function m4() { return new Float32Array(16); }
  function m4Identity(o) {
    o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = 1; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = 1; o[11] = 0;
    o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
  }
  function m4Perspective(o, fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
    o[0] = f / aspect; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = f; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = (far + near) * nf; o[11] = -1;
    o[12] = 0; o[13] = 0; o[14] = 2 * far * near * nf; o[15] = 0;
    return o;
  }
  function m4ViewFromQuat(o, q, p) {
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z;
    var wx = w * x, wy = w * y, wz = w * z;
    var r00 = 1 - 2 * (yy + zz), r01 = 2 * (xy - wz), r02 = 2 * (xz + wy);
    var r10 = 2 * (xy + wz), r11 = 1 - 2 * (xx + zz), r12 = 2 * (yz - wx);
    var r20 = 2 * (xz - wy), r21 = 2 * (yz + wx), r22 = 1 - 2 * (xx + yy);
    o[0] = r00; o[1] = r01; o[2] = r02; o[3] = 0;
    o[4] = r10; o[5] = r11; o[6] = r12; o[7] = 0;
    o[8] = r20; o[9] = r21; o[10] = r22; o[11] = 0;
    o[12] = -(r00 * p[0] + r01 * p[1] + r02 * p[2]);
    o[13] = -(r10 * p[0] + r11 * p[1] + r12 * p[2]);
    o[14] = -(r20 * p[0] + r21 * p[1] + r22 * p[2]);
    o[15] = 1;
    return o;
  }
  function m4Quat(o, q) {
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z;
    var wx = w * x, wy = w * y, wz = w * z;
    m4Identity(o);
    o[0] = 1 - 2 * (yy + zz); o[1] = 2 * (xy + wz); o[2] = 2 * (xz - wy);
    o[4] = 2 * (xy - wz); o[5] = 1 - 2 * (xx + zz); o[6] = 2 * (yz + wx);
    o[8] = 2 * (xz + wy); o[9] = 2 * (yz - wx); o[10] = 1 - 2 * (xx + yy);
    return o;
  }
  function m4Mul(o, a, b) {
    for (var c = 0; c < 4; c++) {
      for (var r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
    }
    return o;
  }

  /* ------------------------------------------------------------- bodies */
  var SUN = {
    id: 'sun', name: 'Sun', mass: 1.98892e30, radius: 6.957e8, type: 'star',
    c1: [1.0, 0.93, 0.72], c2: [1.0, 0.62, 0.28], c3: [1.0, 0.85, 0.6], seed: 0.0
  };

  var PLANETS = [
    { id: 'mercury', name: 'Mercury', mass: 3.3011e23, radius: 2.4397e6, type: 'rocky',
      c1: [0.42, 0.39, 0.36], c2: [0.24, 0.22, 0.21], c3: [0.0, 0.0, 0.0], seed: 1.7,
      el: { a: 0.38709927 * AU, e: 0.20563593, i: 7.00497902 * DEG, L: 252.25032350 * DEG, wbar: 77.45779628 * DEG, Om: 48.33076593 * DEG } },
    { id: 'venus', name: 'Venus', mass: 4.8675e24, radius: 6.0518e6, type: 'venus',
      c1: [0.92, 0.84, 0.66], c2: [0.78, 0.63, 0.42], c3: [1.0, 0.86, 0.6], seed: 4.1,
      el: { a: 0.72333566 * AU, e: 0.00677672, i: 3.39467605 * DEG, L: 181.97909950 * DEG, wbar: 131.60246718 * DEG, Om: 76.67984255 * DEG } },
    { id: 'earth', name: 'Earth', mass: 5.97237e24, radius: 6.371e6, type: 'earth',
      c1: [0.10, 0.30, 0.62], c2: [0.20, 0.42, 0.20], c3: [0.35, 0.62, 1.0], seed: 9.3,
      el: { a: 1.00000261 * AU, e: 0.01671123, i: -0.00001531 * DEG, L: 100.46457166 * DEG, wbar: 102.93768193 * DEG, Om: 0.0 } },
    { id: 'mars', name: 'Mars', mass: 6.4171e23, radius: 3.3895e6, type: 'mars',
      c1: [0.62, 0.30, 0.16], c2: [0.40, 0.20, 0.11], c3: [0.85, 0.55, 0.4], seed: 2.6,
      el: { a: 1.52371034 * AU, e: 0.09339410, i: 1.84969142 * DEG, L: -4.55343205 * DEG, wbar: -23.94362959 * DEG, Om: 49.55953891 * DEG } },
    { id: 'jupiter', name: 'Jupiter', mass: 1.8982e27, radius: 6.9911e7, type: 'gas',
      c1: [0.80, 0.72, 0.60], c2: [0.62, 0.44, 0.30], c3: [0.95, 0.85, 0.7], seed: 6.2,
      el: { a: 5.20288700 * AU, e: 0.04838624, i: 1.30439695 * DEG, L: 34.39644051 * DEG, wbar: 14.72847983 * DEG, Om: 100.47390909 * DEG } },
    { id: 'saturn', name: 'Saturn', mass: 5.6834e26, radius: 5.8232e7, type: 'gas', rings: true,
      c1: [0.86, 0.79, 0.62], c2: [0.68, 0.58, 0.42], c3: [0.98, 0.92, 0.78], seed: 12.4,
      el: { a: 9.53667594 * AU, e: 0.05386179, i: 2.48599187 * DEG, L: 49.95424423 * DEG, wbar: 92.59887831 * DEG, Om: 113.66242448 * DEG } }
  ];

  var MOONS = [
    { id: 'moon', name: 'Moon', parent: 'earth', mass: 7.342e22, radius: 1.7374e6, type: 'rocky',
      c1: [0.46, 0.45, 0.43], c2: [0.26, 0.25, 0.24], c3: [0.0, 0.0, 0.0], seed: 3.3,
      el: { a: 3.844e8, e: 0.0549, i: 5.145 * DEG, L: 120.0 * DEG, wbar: 200.0 * DEG, Om: 125.0 * DEG } }
  ];

  function keplerE(M, e) {
    M = M % (2 * Math.PI);
    if (M < 0) M += 2 * Math.PI;
    var E = e < 0.8 ? M : Math.PI;
    for (var k = 0; k < 8; k++) {
      var f = E - e * Math.sin(E) - M;
      var fp = 1 - e * Math.cos(E);
      var d = f / fp;
      E -= d;
      if (Math.abs(d) < 1e-12) break;
    }
    return E;
  }

  function orbitalState(el, t) {
    var a = el.a, e = el.e;
    var n = el.n || Math.sqrt(G * 1.98892e30 / (a * a * a));
    var M = el.M0 + n * t;
    var E = keplerE(M, e);
    var x = a * (Math.cos(E) - e);
    var y = a * Math.sqrt(1 - e * e) * Math.sin(E);
    var w = el.wbar - el.Om;
    var cw = Math.cos(w), sw = Math.sin(w);
    var xp = x * cw - y * sw, yp = x * sw + y * cw;
    var cO = Math.cos(el.Om), sO = Math.sin(el.Om);
    var ci = Math.cos(el.i), si = Math.sin(el.i);
    return [
      xp * cO - yp * ci * sO,
      xp * sO + yp * ci * cO,
      yp * si
    ];
  }

  var BODIES = [];
  function buildBodies() {
    BODIES = [SUN];
    SUN.mu = G * SUN.mass;
    SUN.kind = 'star';
    var i, p;
    for (i = 0; i < PLANETS.length; i++) {
      p = PLANETS[i];
      p.mu = G * p.mass;
      p.kind = 'planet';
      BODIES.push(p);
    }
    for (i = 0; i < MOONS.length; i++) {
      p = MOONS[i];
      p.mu = G * p.mass;
      p.kind = 'moon';
      BODIES.push(p);
    }
    for (i = 0; i < PLANETS.length; i++) {
      var el = PLANETS[i].el;
      el.M0 = el.L - el.wbar;
    }
    for (i = 0; i < MOONS.length; i++) {
      var m = MOONS[i];
      m.el.M0 = m.el.L - m.el.wbar;
      var par = bodyById(m.parent);
      m.el.n = Math.sqrt(G * (par.mass + m.mass) / (m.el.a * m.el.a * m.el.a));
    }
  }
  function bodyById(id) {
    for (var i = 0; i < BODIES.length; i++) if (BODIES[i].id === id) return BODIES[i];
    return null;
  }

  function bodyPos(b, t, out) {
    var p;
    if (b.id === 'sun') { p = [0, 0, 0]; }
    else if (b.parent) {
      var par = bodyById(b.parent);
      p = vadd(bodyPos(par, t), orbitalState(b.el, t));
    } else {
      p = orbitalState(b.el, t);
    }
    if (out) { out[0] = p[0]; out[1] = p[1]; out[2] = p[2]; return out; }
    return p;
  }
  function bodyVel(b, t) {
    var h = 120;
    var a = bodyPos(b, t - h), c = bodyPos(b, t + h);
    return [(c[0] - a[0]) / (2 * h), (c[1] - a[1]) / (2 * h), (c[2] - a[2]) / (2 * h)];
  }

  /* ------------------------------------------------------------ physics */
  var shipTemplate = {
    dryMass: 9000,
    propMass: 11000,
    thrust: 220000,
    isp: 3200
  };

  function gravityAccel(pos, t, out) {
    var ax = 0, ay = 0, az = 0;
    for (var i = 0; i < BODIES.length; i++) {
      var b = BODIES[i];
      var p = bodyPos(b, t);
      var dx = p[0] - pos[0], dy = p[1] - pos[1], dz = p[2] - pos[2];
      var r2 = dx * dx + dy * dy + dz * dz;
      var floor = b.radius * 0.9;
      if (r2 < floor * floor) r2 = floor * floor;
      var r = Math.sqrt(r2);
      var k = b.mu / (r2 * r);
      ax += dx * k; ay += dy * k; az += dz * k;
    }
    out[0] = ax; out[1] = ay; out[2] = az;
    return out;
  }

  function rk4(state, dt, t, thrustAcc) {
    var p = state.p, v = state.v;
    var a1 = gravityAccel(p, t, [0, 0, 0]);
    a1[0] += thrustAcc[0]; a1[1] += thrustAcc[1]; a1[2] += thrustAcc[2];

    var p2 = [p[0] + v[0] * dt / 2, p[1] + v[1] * dt / 2, p[2] + v[2] * dt / 2];
    var v2 = [v[0] + a1[0] * dt / 2, v[1] + a1[1] * dt / 2, v[2] + a1[2] * dt / 2];
    var a2 = gravityAccel(p2, t + dt / 2, [0, 0, 0]);
    a2[0] += thrustAcc[0]; a2[1] += thrustAcc[1]; a2[2] += thrustAcc[2];

    var p3 = [p[0] + v2[0] * dt / 2, p[1] + v2[1] * dt / 2, p[2] + v2[2] * dt / 2];
    var v3 = [v[0] + a2[0] * dt / 2, v[1] + a2[1] * dt / 2, v[2] + a2[2] * dt / 2];
    var a3 = gravityAccel(p3, t + dt / 2, [0, 0, 0]);
    a3[0] += thrustAcc[0]; a3[1] += thrustAcc[1]; a3[2] += thrustAcc[2];

    var p4 = [p[0] + v3[0] * dt, p[1] + v3[1] * dt, p[2] + v3[2] * dt];
    var v4 = [v[0] + a3[0] * dt, v[1] + a3[1] * dt, v[2] + a3[2] * dt];
    var a4 = gravityAccel(p4, t + dt, [0, 0, 0]);
    a4[0] += thrustAcc[0]; a4[1] += thrustAcc[1]; a4[2] += thrustAcc[2];

    state.p = [
      p[0] + dt / 6 * (v[0] + 2 * v2[0] + 2 * v3[0] + v4[0]),
      p[1] + dt / 6 * (v[1] + 2 * v2[1] + 2 * v3[1] + v4[1]),
      p[2] + dt / 6 * (v[2] + 2 * v2[2] + 2 * v3[2] + v4[2])
    ];
    state.v = [
      v[0] + dt / 6 * (a1[0] + 2 * a2[0] + 2 * a3[0] + a4[0]),
      v[1] + dt / 6 * (a1[1] + 2 * a2[1] + 2 * a3[1] + a4[1]),
      v[2] + dt / 6 * (a1[2] + 2 * a2[2] + 2 * a3[2] + a4[2])
    ];
    return state;
  }

  buildBodies();

  return {
    SpaceSim: null,
    physics: {
      G: G, AU: AU, DAY: DAY, DEG: DEG,
      SUN: SUN, PLANETS: PLANETS, MOONS: MOONS, BODIES: function () { return BODIES; },
      buildBodies: buildBodies, bodyById: bodyById,
      bodyPos: bodyPos, bodyVel: bodyVel, orbitalState: orbitalState, keplerE: keplerE,
      gravityAccel: gravityAccel, rk4: rk4, shipTemplate: shipTemplate,
      vadd: vadd, vsub: vsub, vmul: vmul, vdot: vdot, vlen: vlen, vnorm: vnorm,
      vcross: vcross, vlerp: vlerp,
      qMul: qMul, qNorm: qNorm, qAxis: qAxis, qRot: qRot, qConj: qConj, qSlerp: qSlerp,
      qFromBasis: qFromBasis,
      m4: m4, m4Identity: m4Identity, m4Perspective: m4Perspective,
      m4ViewFromQuat: m4ViewFromQuat, m4Quat: m4Quat, m4Mul: m4Mul
    }
  };
});
