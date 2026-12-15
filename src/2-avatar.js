/*!
 * MoonAvatar — procedural Apollo-style spacesuit: geometry, skeleton and gait.
 * Everything is generated in code; there are no external models, textures or fonts.
 * Units: metres. The suit stands 1.87 m tall with its feet at y = 0.
 */
(function (global) {
  'use strict';
  var P = global.SpaceSimPhysics;

  /* ---------------------------------------------------------------- matrices */
  function m4() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
  function m4Identity(o) {
    o[0] = 1; o[1] = 0; o[2] = 0; o[3] = 0;
    o[4] = 0; o[5] = 1; o[6] = 0; o[7] = 0;
    o[8] = 0; o[9] = 0; o[10] = 1; o[11] = 0;
    o[12] = 0; o[13] = 0; o[14] = 0; o[15] = 1;
    return o;
  }
  function m4Mul(o, a, b) {
    var a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3];
    var a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
    var a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11];
    var a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
    for (var i = 0; i < 4; i++) {
      var b0 = b[i * 4], b1 = b[i * 4 + 1], b2 = b[i * 4 + 2], b3 = b[i * 4 + 3];
      o[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      o[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      o[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      o[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return o;
  }
  function m4Compose(o, t, r, s) {
    var cx = Math.cos(r[0]), sx = Math.sin(r[0]);
    var cy = Math.cos(r[1]), sy = Math.sin(r[1]);
    var cz = Math.cos(r[2]), sz = Math.sin(r[2]);
    // R = Ry * Rx * Rz
    var m00 = cy * cz + sy * sx * sz;
    var m01 = -cy * sz + sy * sx * cz;
    var m02 = sy * cx;
    var m10 = cx * sz;
    var m11 = cx * cz;
    var m12 = -sx;
    var m20 = -sy * cz + cy * sx * sz;
    var m21 = sy * sz + cy * sx * cz;
    var m22 = cy * cx;
    var sxv = s ? s[0] : 1, syv = s ? s[1] : 1, szv = s ? s[2] : 1;
    o[0] = m00 * sxv; o[1] = m01 * sxv; o[2] = m02 * sxv; o[3] = 0;
    o[4] = m10 * syv; o[5] = m11 * syv; o[6] = m12 * syv; o[7] = 0;
    o[8] = m20 * szv; o[9] = m21 * szv; o[10] = m22 * szv; o[11] = 0;
    o[12] = t[0]; o[13] = t[1]; o[14] = t[2]; o[15] = 1;
    return o;
  }

  /* ---------------------------------------------------------------- geometry */
  function pushTri(out, a, b, c, na, nb, nc, col) {
    out.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    out.nrm.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    for (var i = 0; i < 3; i++) out.col.push(col[0], col[1], col[2], col[3]);
  }

  // Rounded box: sphere mapped to a cube with rounded corners (superellipsoid).
  function roundedBox(out, h, e, col, t) {
    var rings = 12, segs = 16, i, j;
    function pt(theta, phi) {
      var sp = Math.sin(phi);
      var dx = sp * Math.cos(theta), dy = Math.cos(phi), dz = sp * Math.sin(theta);
      function f(d, hh) {
        var s = d < 0 ? -1 : 1;
        return hh * s * Math.pow(Math.abs(d), e);
      }
      return [f(dx, h[0]), f(dy, h[1]), f(dz, h[2])];
    }
    function nrmOf(theta, phi) {
      var sp = Math.sin(phi);
      var dx = sp * Math.cos(theta), dy = Math.cos(phi), dz = sp * Math.sin(theta);
      function g(d, hh) {
        var s = d < 0 ? -1 : 1;
        return s * Math.pow(Math.abs(d), e - 1) / hh;
      }
      var n = [g(dx, h[0]), g(dy, h[1]), g(dz, h[2])];
      var l = Math.hypot(n[0], n[1], n[2]) || 1;
      return [n[0] / l, n[1] / l, n[2] / l];
    }
    var grid = [];
    for (i = 0; i <= rings; i++) {
      var phi = Math.PI * i / rings;
      var row = [];
      for (j = 0; j <= segs; j++) {
        var th = 2 * Math.PI * j / segs;
        var p = pt(th, phi), n = nrmOf(th, phi);
        row.push([[p[0] + t[0], p[1] + t[1], p[2] + t[2]], n]);
      }
      grid.push(row);
    }
    for (i = 0; i < rings; i++) {
      for (j = 0; j < segs; j++) {
        var a = grid[i][j], b = grid[i][j + 1], c = grid[i + 1][j + 1], d = grid[i + 1][j];
        pushTri(out, a[0], d[0], c[0], a[1], d[1], c[1], col);
        pushTri(out, a[0], c[0], b[0], a[1], c[1], b[1], col);
      }
    }
  }

  // Capsule along Y, centred at t, radius r, cylinder length len (total = len + 2r).
  function capsule(out, r, len, col, t, squash) {
    var segs = 14, capRings = 4, i, j;
    var half = len / 2;
    var sq = squash || [1, 1, 1];
    var rows = [];
    function ring(y, rad, ny) {
      var row = [];
      for (j = 0; j <= segs; j++) {
        var th = 2 * Math.PI * j / segs;
        var cx = Math.cos(th) * rad, cz = Math.sin(th) * rad;
        row.push([
          [cx * sq[0] + t[0], y + t[1], cz * sq[2] + t[2]],
          [Math.cos(th) * Math.sqrt(Math.max(0, 1 - ny * ny)), ny, Math.sin(th) * Math.sqrt(Math.max(0, 1 - ny * ny))]
        ]);
      }
      return row;
    }
    for (i = 0; i <= capRings; i++) {
      var a = Math.PI / 2 * i / capRings;
      rows.push(ring(half + r * Math.cos(a), r * Math.sin(a), Math.cos(a)));
    }
    for (i = 0; i <= capRings; i++) {
      var a2 = Math.PI / 2 * (1 - i / capRings);
      rows.push(ring(-half - r * Math.cos(a2), r * Math.sin(a2), -Math.cos(a2)));
    }
    for (i = 0; i < rows.length - 1; i++) {
      for (j = 0; j < segs; j++) {
        var p0 = rows[i][j], p1 = rows[i][j + 1], p2 = rows[i + 1][j + 1], p3 = rows[i + 1][j];
        pushTri(out, p0[0], p3[0], p2[0], p0[1], p3[1], p2[1], col);
        pushTri(out, p0[0], p2[0], p1[0], p0[1], p2[1], p1[1], col);
      }
    }
  }

  // Sphere with optional scale, used for helmets, joints and the visor cap.
  function sphere(out, r, col, t, sq, phi0, phi1) {
    var rings = 12, segs = 18, i, j;
    var a0 = phi0 === undefined ? 0 : phi0;
    var a1 = phi1 === undefined ? Math.PI : phi1;
    var s = sq || [1, 1, 1];
    var grid = [];
    for (i = 0; i <= rings; i++) {
      var phi = a0 + (a1 - a0) * i / rings;
      var row = [];
      for (j = 0; j <= segs; j++) {
        var th = 2 * Math.PI * j / segs;
        var dx = Math.sin(phi) * Math.cos(th), dy = Math.cos(phi), dz = Math.sin(phi) * Math.sin(th);
        row.push([
          [dx * r * s[0] + t[0], dy * r * s[1] + t[1], dz * r * s[2] + t[2]],
          [dx, dy, dz]
        ]);
      }
      grid.push(row);
    }
    for (i = 0; i < rings; i++) {
      for (j = 0; j < segs; j++) {
        var p0 = grid[i][j], p1 = grid[i][j + 1], p2 = grid[i + 1][j + 1], p3 = grid[i + 1][j];
        pushTri(out, p0[0], p3[0], p2[0], p0[1], p3[1], p2[1], col);
        pushTri(out, p0[0], p2[0], p1[0], p0[1], p2[1], p1[1], col);
      }
    }
  }

  // Cylinder along Y (rings, hoses, joints).
  function cyl(out, r, len, col, t, segs) {
    segs = segs || 14;
    var half = len / 2, i, j;
    var top = [], bot = [];
    for (j = 0; j <= segs; j++) {
      var th = 2 * Math.PI * j / segs;
      var cx = Math.cos(th) * r, cz = Math.sin(th) * r;
      top.push([[cx + t[0], half + t[1], cz + t[2]], [Math.cos(th), 0, Math.sin(th)]]);
      bot.push([[cx + t[0], -half + t[1], cz + t[2]], [Math.cos(th), 0, Math.sin(th)]]);
    }
    for (j = 0; j < segs; j++) {
      pushTri(out, bot[j][0], top[j][0], top[j + 1][0], bot[j][1], top[j][1], top[j + 1][1], col);
      pushTri(out, bot[j][0], top[j + 1][0], bot[j + 1][0], bot[j][1], top[j + 1][1], bot[j + 1][1], col);
    }
    // caps
    for (j = 0; j < segs; j++) {
      pushTri(out, [t[0], half + t[1], t[2]], top[j][0], top[j + 1][0], [0, 1, 0], [0, 1, 0], [0, 1, 0], col);
      pushTri(out, [t[0], -half + t[1], t[2]], bot[j + 1][0], bot[j][0], [0, -1, 0], [0, -1, 0], [0, -1, 0], col);
    }
  }

  /* ------------------------------------------------------------------- suit */
  var WHITE = [0.80, 0.80, 0.785, 0.10];
  var WHITE2 = [0.70, 0.70, 0.685, 0.08];
  var GREY = [0.44, 0.45, 0.47, 0.26];
  var DARK = [0.30, 0.31, 0.33, 0.35];
  var GOLD = [0.95, 0.66, 0.16, 1.0];
  var RED = [0.72, 0.16, 0.13, 0.20];
  var BLUE = [0.18, 0.34, 0.66, 0.20];

  // Skeleton: each part has a parent, a local offset and a local rotation axis set
  // by the pose function. Offsets are in the parent's space.
  function suitParts() {
    return [
      { key: 'pelvis', parent: null, off: [0, 0.95, 0], rot: [0, 0, 0] },
      { key: 'torso', parent: 'pelvis', off: [0, 0.0, 0], rot: [0, 0, 0] },
      { key: 'pack', parent: 'torso', off: [0, 0.03, -0.26], rot: [0, 0, 0] },
      { key: 'chest', parent: 'torso', off: [0, 0.02, 0.20], rot: [0, 0, 0] },
      { key: 'helmet', parent: 'torso', off: [0, 0.45, 0.02], rot: [0, 0, 0] },
      { key: 'visor', parent: 'helmet', off: [0, 0.0, 0.055], rot: [0, 0, 0] },
      { key: 'armL', parent: 'torso', off: [0.27, 0.24, 0], rot: [0, 0, 0] },
      { key: 'foreL', parent: 'armL', off: [0, -0.30, 0], rot: [0, 0, 0] },
      { key: 'handL', parent: 'foreL', off: [0, -0.29, 0], rot: [0, 0, 0] },
      { key: 'armR', parent: 'torso', off: [-0.27, 0.24, 0], rot: [0, 0, 0] },
      { key: 'foreR', parent: 'armR', off: [0, -0.30, 0], rot: [0, 0, 0] },
      { key: 'handR', parent: 'foreR', off: [0, -0.29, 0], rot: [0, 0, 0] },
      { key: 'thighL', parent: 'pelvis', off: [0.115, -0.03, 0], rot: [0, 0, 0] },
      { key: 'shinL', parent: 'thighL', off: [0, -0.42, 0], rot: [0, 0, 0] },
      { key: 'bootL', parent: 'shinL', off: [0, -0.40, 0], rot: [0, 0, 0] },
      { key: 'thighR', parent: 'pelvis', off: [-0.115, -0.03, 0], rot: [0, 0, 0] },
      { key: 'shinR', parent: 'thighR', off: [0, -0.42, 0], rot: [0, 0, 0] },
      { key: 'bootR', parent: 'shinR', off: [0, -0.40, 0], rot: [0, 0, 0] }
    ];
  }

  // Geometry attached to each joint, in that joint's local space.
  function partGeometry(key, out) {
    if (key === 'torso') {
      roundedBox(out, [0.285, 0.30, 0.20], 0.52, WHITE, [0, 0.02, 0]);
      roundedBox(out, [0.22, 0.06, 0.17], 0.55, WHITE2, [0, -0.26, 0]); // waist band
      roundedBox(out, [0.10, 0.09, 0.02], 0.6, BLUE, [0.15, 0.18, 0.19]); // chest patch
      roundedBox(out, [0.05, 0.05, 0.02], 0.6, RED, [-0.15, 0.18, 0.19]);
      cyl(out, 0.024, 0.34, GREY, [0.185, 0.02, 0.05], 10);   // side hose
      cyl(out, 0.024, 0.34, GREY, [-0.185, 0.02, 0.05], 10);
    } else if (key === 'pack') {
      roundedBox(out, [0.185, 0.27, 0.115], 0.32, GREY, [0, 0.01, 0]);
      roundedBox(out, [0.19, 0.05, 0.11], 0.35, DARK, [0, 0.24, 0.02]);
      cyl(out, 0.011, 0.34, GREY, [0.02, 0.31, -0.06], 8);    // antenna mast
      cyl(out, 0.019, 0.05, DARK, [0.02, 0.49, -0.06], 8);    // antenna tip
      roundedBox(out, [0.05, 0.09, 0.04], 0.4, WHITE2, [-0.15, 0.10, 0.02]); // OPS box
      roundedBox(out, [0.07, 0.10, 0.05], 0.4, DARK, [0, -0.18, -0.10]);
    } else if (key === 'chest') {
      roundedBox(out, [0.11, 0.08, 0.05], 0.4, GREY, [0, 0, 0]);
      cyl(out, 0.022, 0.10, DARK, [0.07, -0.04, 0.02], 8);
    } else if (key === 'helmet') {
      sphere(out, 0.175, WHITE, [0, 0, 0], [1, 1.06, 1]);
      cyl(out, 0.115, 0.07, WHITE2, [0, -0.17, 0], 16);       // neck ring
      roundedBox(out, [0.045, 0.03, 0.03], 0.5, DARK, [0.10, 0.11, 0.10]);
      roundedBox(out, [0.045, 0.03, 0.03], 0.5, DARK, [-0.10, 0.11, 0.10]);
    } else if (key === 'visor') {
      sphere(out, 0.152, GOLD, [0, 0, 0], [1.05, 1.02, 0.92], 0.55, 1.55);
    } else if (key === 'armL' || key === 'armR') {
      sphere(out, 0.085, WHITE, [0, 0, 0]);
      capsule(out, 0.078, 0.15, WHITE, [0, -0.15, 0]);
      roundedBox(out, [0.052, 0.012, 0.052], 0.5, key === 'armL' ? RED : BLUE, [0, -0.235, 0]);
    } else if (key === 'foreL' || key === 'foreR') {
      sphere(out, 0.072, WHITE2, [0, 0, 0]);
      capsule(out, 0.068, 0.16, WHITE, [0, -0.14, 0]);
      cyl(out, 0.076, 0.03, GREY, [0, -0.055, 0], 14);       // wrist ring
    } else if (key === 'handL' || key === 'handR') {
      roundedBox(out, [0.055, 0.075, 0.045], 0.45, WHITE2, [0, -0.05, 0.01]);
      roundedBox(out, [0.022, 0.045, 0.030], 0.5, WHITE2, [0, -0.02, 0.06]);
    } else if (key === 'thighL' || key === 'thighR') {
      sphere(out, 0.098, WHITE, [0, 0, 0]);
      capsule(out, 0.096, 0.22, WHITE, [0, -0.20, 0]);
    } else if (key === 'shinL' || key === 'shinR') {
      sphere(out, 0.088, WHITE2, [0, 0, 0]);
      capsule(out, 0.088, 0.22, WHITE, [0, -0.20, 0]);
      cyl(out, 0.084, 0.035, GREY, [0, -0.05, 0], 14);
    } else if (key === 'bootL' || key === 'bootR') {
      roundedBox(out, [0.092, 0.060, 0.165], 0.40, WHITE2, [0, -0.048, 0.05]);
      roundedBox(out, [0.078, 0.028, 0.145], 0.35, DARK, [0, -0.085, 0.05]);
    } else if (key === 'pelvis') {
      roundedBox(out, [0.20, 0.11, 0.15], 0.45, WHITE2, [0, 0, 0]);
    }
  }

  function buildSuit() {
    var parts = suitParts();
    var out = { pos: [], nrm: [], col: [] };
    for (var i = 0; i < parts.length; i++) {
      var before = out.pos.length / 3;
      partGeometry(parts[i].key, out);
      parts[i].offset = before;
      parts[i].count = out.pos.length / 3 - before;
    }
    return {
      pos: new Float32Array(out.pos),
      nrm: new Float32Array(out.nrm),
      col: new Float32Array(out.col),
      parts: parts,
      count: out.pos.length / 3
    };
  }

  /* ------------------------------------------------------------------- pose */
  // st: { yaw, phase, speed, air (0..1), crouch (0..1), t (seconds) }
  function poseSuit(suit, st, worldOut) {
    var parts = suit.parts;
    var byKey = {};
    var i;
    var phase = st.phase || 0;
    var speed = st.speed || 0;
    var air = st.air || 0;
    var crouch = st.crouch || 0;
    var move = Math.min(1, speed / 2.4);
    var swing = 0.36 * move;
    var s1 = Math.sin(phase), s2 = Math.sin(phase * 2);

    var ang = {
      pelvis: [0, st.yaw || 0, 0],
      torso: [0.07 * move + 0.02, 0, 0.015 * s1 * move],
      pack: [0, 0, 0],
      chest: [0, 0, 0],
      helmet: [-0.06 * move, 0, 0],
      visor: [0, 0, 0],
      armL: [-swing * s1 * 0.85 - 0.06, 0, -0.13],
      foreL: [-0.34 - 0.20 * move, 0, 0],
      handL: [0, 0, 0],
      armR: [swing * s1 * 0.85 - 0.06, 0, 0.13],
      foreR: [-0.34 - 0.20 * move, 0, 0],
      handR: [0, 0, 0],
      thighL: [swing * s1, 0, 0],
      shinL: [-Math.max(0, 0.06 + 0.42 * Math.max(0, -s1)) - 0.28 * crouch, 0, 0],
      bootL: [0.25 * Math.max(0, -s1), 0, 0],
      thighR: [-swing * s1, 0, 0],
      shinR: [-Math.max(0, 0.06 + 0.42 * Math.max(0, s1)) - 0.28 * crouch, 0, 0],
      bootR: [0.25 * Math.max(0, s1), 0, 0]
    };

    // airborne: tuck the legs and raise the arms a little
    if (air > 0.01) {
      ang.thighL[0] = -0.55 * air + 0.20 * air * Math.sin(phase * 1.4);
      ang.thighR[0] = -0.35 * air - 0.20 * air * Math.sin(phase * 1.4);
      ang.shinL[0] = -0.95 * air;
      ang.shinR[0] = -0.70 * air;
      ang.armL[0] = -0.45 * air - 0.12;
      ang.armR[0] = -0.45 * air - 0.12;
      ang.foreL[0] = -0.85 * air - 0.30;
      ang.foreR[0] = -0.85 * air - 0.30;
      ang.bootL[0] = 0.30 * air;
      ang.bootR[0] = 0.25 * air;
    }

    var bob = 0.026 * Math.sin(phase * 2) * move - 0.10 * crouch;
    var pelvisOff = [0, 0.95 + bob, 0];
    if (air > 0.01) pelvisOff[1] += 0.02 * air;

    var local = m4();
    for (i = 0; i < parts.length; i++) {
      var part = parts[i];
      var a = ang[part.key] || [0, 0, 0];
      var off = part.off;
      if (part.key === 'pelvis') off = pelvisOff;
      m4Compose(local, off, a, null);
      if (part.parent === null) {
        m4Mul(worldOut[i], local, IDENT);
      } else {
        m4Mul(worldOut[i], byKey[part.parent], local);
      }
      byKey[part.key] = worldOut[i];
    }
    return worldOut;
  }
  var IDENT = m4Identity(m4());

  global.MoonAvatar = {
    buildSuit: buildSuit,
    poseSuit: poseSuit,
    m4: m4, m4Mul: m4Mul, m4Compose: m4Compose, m4Identity: m4Identity
  };
})(typeof window !== 'undefined' ? window : globalThis);
