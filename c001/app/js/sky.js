/* Sky: 무대 전체 뒤에 깔리는 새벽 하늘 (three.js r128, vendor/three.min.js).
   동트기 전 남색 밤하늘과 호수, 별, 떠다니는 빛가루. 기도 시간에는 사람 수만큼의 등불,
   낭독 소리에 울리는 고리, 아멘 불꽃이 더해지고, 마치면 해가 뜬다.

   Sky.init(el, stage)   하늘을 el 안에 만든다. WebGL 이 안 되면 false (그때는 CSS 그라데이션 하늘이 보인다)
   Sky.setScene(name)    hello · today · rooms · mine · alerts · settings · sermon · wait · read · pray · end
   Sky.setPeople(n)      등불 수
   Sky.anchor(el)        고리와 등불이 모일 자리(화면 요소). null 이면 가운데
   Sky.voiceLoad(id, blob) / Sky.voiceAt(id, sec)   낭독 음성의 크기 곡선을 미리 뽑아 두고, 지금 읽는 곳의 크기로 고리를 울린다
   Sky.voice(v)          0..1 을 바로 넣는다. null 이면 소리 없이 숨 쉬듯 움직인다
   Sky.amen(x, power)    x(0..1, 화면 가로)에서 불꽃이 올라간다
   Sky.frame(dt)         한 장 그린다. 화면이 가려졌거나 움직임 줄이기면 그리지 않는다

   움직임 줄이기(prefers-reduced-motion)면 장면이 바뀔 때 멈춘 한 장만 그린다. */
(function () {
  'use strict';
  var still = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var TAN30 = Math.tan(Math.PI / 6), CAMY = 1.5, CAMZ = 12, D0 = 12, MAXL = 48, RN = 160, ND = 220, NP = 2400;
  // py: 카메라가 올려다보는 높이(클수록 수평선이 아래로), sx: 넓은 화면에서 해가 놓일 가로 자리, yaw: 좁은 화면에서 고개 돌린 각
  var SC = {
    hello:    { dawn: 0.20, glow: 0.90, sun: -0.10, sunI: 0.14, py: 3.7, sx: 0.5 },
    today:    { dawn: 0.07, glow: 0.62, py: 4.8, sx: 0.5 },
    rooms:    { dawn: 0.04, glow: 0.50, py: 5.6, sx: 0.36, yaw: -0.12 },
    mine:     { dawn: 0.12, glow: 0.72, py: 4.4, sx: 0.64, yaw: 0.12 },
    alerts:   { dawn: 0.05, glow: 0.50, py: 6.2, sx: 0.58, yaw: 0.07 },
    settings: { dawn: 0.02, glow: 0.40, py: 6.6, sx: 0.42, yaw: -0.07 },
    sermon:   { dawn: 0.30, glow: 0.95, sun: -0.08, sunI: 0.22, py: 3.9, sx: 0.5, pulse: 1 },
    wait:     { dawn: 0.10, glow: 0.66, py: 4.4, sx: 0.5, lan: 'rise' },
    read:     { dawn: 0.18, glow: 0.80, py: 4.4, sx: 0.5, lan: 'ring', ring: 1 },
    pray:     { dawn: 0.36, glow: 1.00, sun: -0.07, sunI: 0.35, py: 4.4, sx: 0.5, lan: 'orbit', rate: 0.8 },
    end:      { dawn: 1.00, glow: 1.00, sun: 0.13, sunI: 1.0, py: 6.4, sx: 0.74, lan: 'gather', rate: 0.45 }
  };
  var renderer = null, scene, camera, ready = false, lost = false, box = null, stageEl = null, PR = 1, aspect = 1;
  var cur = 'today', S = SC.today, sceneT = 0, T = 0, finaleIdx = 0, nextComet = 5, mT = 0;
  var P = { dawn: 0.05, glow: 0.3, sun: -0.14, sunI: 0, ring: 0, yaw: 0, pitch: 0.27, flash: 0 }, tYaw = 0, tPitch = 0.27;
  var par = { x: 0, y: 0, tx: 0, ty: 0 };
  var skyU, starU, glowScale = { value: 600 };
  var starsObj, dust, dV, dA, lan, L = [], nP = 1, lanLive = false;
  var ringP, ringPos, ringG, ringM, ringLive = false;
  var sp, spV, spL, spM, spS, spI = 0, spLive = false, rockets = [], comets = [];
  var anchorEl = null, AT = { x: 0, y: 0.8, r: 2 }, AC = { x: 0, y: 0.8, r: 2 };
  var vT = null, vS = 0, env = {};
  var CREAM = [1.0, 0.93, 0.80], PAL = [[1.0, 0.72, 0.38], [1.0, 0.86, 0.62], [0.96, 0.62, 0.76], [0.68, 0.72, 1.0], [1.0, 0.55, 0.42]];
  var tg = { x: 0, y: 0, z: 0, a: 0 }, v3 = null, v3b = null;
  var api = { ok: false };

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function sstep(a, b, x) { var t = Math.min(Math.max((x - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
  function hh(d) { return d * TAN30; }
  function hw(d) { return d * TAN30 * aspect; }

  function makePoints(n, parent, order) {
    var g = new THREE.BufferGeometry();
    var o = { n: n, pos: new Float32Array(n * 3), col: new Float32Array(n * 3), size: new Float32Array(n), alpha: new Float32Array(n), g: g };
    g.setAttribute('position', new THREE.BufferAttribute(o.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(o.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(o.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(o.alpha, 1));
    var m = new THREE.ShaderMaterial({
      uniforms: { uScale: glowScale }, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute float aSize; attribute float aAlpha; attribute vec3 aColor; uniform float uScale; varying float vA; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aSize * uScale / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv; vA = aAlpha; vC = aColor; }',
      fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float g = exp(-d * d * 5.0) + smoothstep(0.3, 0.0, d) * 0.6; gl_FragColor = vec4(vC, g * vA); }'
    });
    var p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = order; parent.add(p);
    return o;
  }
  function touch(o) { o.g.attributes.position.needsUpdate = true; o.g.attributes.aAlpha.needsUpdate = true; o.g.attributes.aSize.needsUpdate = true; }

  // ----- 불꽃 입자 -----
  function emit(x, y, z, vx, vy, vz, life, size, c) {
    var k = spI, j = k * 3; spI = (spI + 1) % NP; spLive = true;
    sp.pos[j] = x; sp.pos[j + 1] = y; sp.pos[j + 2] = z; spV[j] = vx; spV[j + 1] = vy; spV[j + 2] = vz;
    spL[k] = life; spM[k] = life; spS[k] = size; sp.col[j] = c[0]; sp.col[j + 1] = c[1]; sp.col[j + 2] = c[2];
  }
  function burst(x, y, z, c, pw) {
    var n, u, a, s, v, b, cnt = Math.round(110 * pw), ringN = Math.round(44 * pw);
    emit(x, y, z, 0, 0, 0, 0.4, 5.5 * pw, CREAM);
    for (n = 0; n < cnt; n++) {
      u = Math.random() * 2 - 1; a = Math.random() * 6.2832; s = Math.sqrt(1 - u * u); v = rnd(1.2, 3.2) * (0.6 + 0.4 * pw);
      emit(x, y, z, Math.cos(a) * s * v, u * v, Math.sin(a) * s * v, rnd(1.2, 2.4), rnd(0.2, 0.42), Math.random() < 0.3 ? CREAM : c);
    }
    var tilt = rnd(0.2, 1.3);
    for (n = 0; n < ringN; n++) { b = 6.2832 * n / ringN; emit(x, y, z, Math.cos(b) * 2.6, Math.sin(b) * 2.6 * Math.cos(tilt), Math.sin(b) * 2.6 * Math.sin(tilt), 1.7, 0.3, CREAM); }
    P.flash = Math.min(1, P.flash + 0.55 * pw);
  }
  // 화면 가로 fx(0..1)의 물가에서 올라가는 불꽃 하나
  function launch(fx, pw) {
    if (fx == null) fx = rnd(0.15, 0.85);
    var nx = fx * 2 - 1, r = { t: 0, d: rnd(0.85, 1.15), c: PAL[(Math.random() * PAL.length) | 0], pw: pw || 1 };
    v3.set(nx * hw(D0) * 0.92, -hh(D0) * 0.96, -D0); camera.localToWorld(v3); r.x0 = v3.x; r.y0 = v3.y; r.z0 = v3.z;
    v3.set((nx * 0.6 + rnd(-0.3, 0.3)) * hw(D0) * 0.9, hh(D0) * rnd(0.12, 0.74), -D0 + rnd(-1.5, 1)); camera.localToWorld(v3); r.x1 = v3.x; r.y1 = v3.y; r.z1 = v3.z;
    rockets.push(r);
  }
  // 별똥별
  function comet() {
    if (!ready || still) return;
    var d = 40, x0 = rnd(-0.9, 0.15) * hw(d), y0 = hh(d) * rnd(0.45, 0.9), c = { t: 0, d: rnd(0.7, 1.0) };
    v3.set(x0, y0, -d); camera.localToWorld(v3); c.x0 = v3.x; c.y0 = v3.y; c.z0 = v3.z;
    v3.set(x0 + hw(d) * rnd(0.6, 1.0), y0 - hh(d) * rnd(0.3, 0.55), -d); camera.localToWorld(v3); c.x1 = v3.x; c.y1 = v3.y; c.z1 = v3.z;
    comets.push(c);
  }

  // ----- 등불: 카메라에 붙은 자리에서 움직인다 -----
  function resetLanterns() {
    for (var i = 0; i < MAXL; i++) { var l = L[i], d = 13 + l.sz * 8; l.x = l.sx * hw(d) * 0.88; l.y = -1.3 * hh(d); l.z = -d; l.a = 0; }
  }
  function lanternTarget(l, i, n) {
    var mode = S.lan, R = AC.r, a, th, rr, k, d;
    if (!mode || i >= n) { tg.x = l.x; tg.y = l.y - 0.02; tg.z = l.z; tg.a = 0; return; }
    if (mode === 'rise') {
      var born = sceneT > Math.min(0.25 + i * 0.14, 3.2);
      d = 13 + l.sz * 8; tg.x = l.sx * hw(d) * 0.88; tg.y = born ? (-0.2 + l.sy * 0.95) * hh(d) : -1.3 * hh(d); tg.z = -d; tg.a = born ? 1 : 0;
    } else if (mode === 'ring') {
      a = 6.2832 * i / n + T * 0.06; rr = R * (n > 14 ? (i % 2 ? 1.0 : 0.8) : 0.92);
      tg.x = AC.x + Math.cos(a) * rr; tg.y = AC.y + Math.sin(a) * rr; tg.z = -D0; tg.a = 1;
    } else {
      th = l.ph + T * l.w; rr = R * (0.55 + 0.75 * l.u);
      tg.x = AC.x + Math.cos(th) * rr; tg.y = AC.y + Math.sin(th) * rr * 0.5 + (l.sy - 0.5) * R * 0.9 + Math.sin(T * 0.6 + l.ph) * 0.3; tg.z = -D0 + Math.sin(th) * rr * 0.6; tg.a = 1;
      if (mode === 'gather') {   // 해 쪽으로 모여 들어간다
        k = sstep(0, 4, sceneT);
        v3b.set(0, CAMY + 16 * Math.max(P.sun, 0.02) * 2 * TAN30, CAMZ - 16); camera.worldToLocal(v3b);
        th = l.ph + T * 1.2; rr = (1 - k) * 0.6;
        tg.x += (v3b.x + Math.cos(th) * rr - tg.x) * k; tg.y += (v3b.y + Math.sin(th) * rr - tg.y) * k; tg.z += (v3b.z - tg.z) * k; tg.a = 1 - sstep(3, 5.5, sceneT);
      }
    }
  }

  function targets() {
    tPitch = Math.atan((S.py - CAMY) / CAMZ);
    tYaw = aspect > 1.15 && S.sx != null ? Math.atan((2 * S.sx - 1) * TAN30 * Math.min(aspect, 2.2)) : (S.yaw || 0);
  }
  function aim() {
    var a = P.yaw + par.x * 0.035, p = P.pitch - par.y * 0.02, cp = Math.cos(p);
    camera.lookAt(-Math.sin(a) * cp * 10, CAMY + Math.sin(p) * 10, CAMZ - Math.cos(a) * cp * 10);
    camera.updateMatrixWorld(true);
    camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
    v3.set(-Math.sin(a) * 1000, CAMY, CAMZ - Math.cos(a) * 1000).project(camera); skyU.uH.value = (v3.y + 1) / 2;
    v3.set(0, CAMY, CAMZ - 1000).project(camera); skyU.uSunX.value = (v3.x + 1) / 2;
  }
  // 고리와 등불이 모일 자리를 화면 요소에서 잰다
  function measure() {
    if (!box) return;
    var W = box.clientWidth, H = box.clientHeight; if (!W || !H) return;
    if (anchorEl && anchorEl.isConnected) {
      var b = box.getBoundingClientRect(), r = anchorEl.getBoundingClientRect();
      if (r.width > 8 && r.height > 8) {
        AT.x = (((r.left + r.width / 2 - b.left) / W) * 2 - 1) * hw(D0); AT.y = (1 - ((r.top + r.height / 2 - b.top) / H) * 2) * hh(D0);
        AT.r = Math.min(r.width, r.height) / H * hh(D0); return;
      }
    }
    AT.x = 0; AT.y = 0.14 * hh(D0); AT.r = Math.min(W, H) * 0.3 / (H / 2) * hh(D0);
  }

  api.init = function (container, stage) {
    if (ready) return true;
    box = container; stageEl = stage || container.parentNode;
    if (stageEl) stageEl.setAttribute('data-sky', cur);
    if (typeof THREE === 'undefined') return false;
    PR = Math.min(window.devicePixelRatio || 1, 2);
    // WebGL 을 먼저 직접 물어본다. 안 되면 조용히 물러나고(콘솔 오류 없이) CSS 하늘을 쓴다
    var cv = document.createElement('canvas'), gl = null, opts = { antialias: PR < 1.5, alpha: false, stencil: false };
    try { gl = cv.getContext('webgl2', opts) || cv.getContext('webgl', opts); } catch (e) { gl = null; }
    if (!gl) return false;
    try { renderer = new THREE.WebGLRenderer({ canvas: cv, context: gl, antialias: PR < 1.5, alpha: false }); } catch (e) { renderer = null; }
    if (!renderer) return false;
    renderer.setPixelRatio(PR);
    box.appendChild(renderer.domElement);
    renderer.domElement.addEventListener('webglcontextlost', function (ev) { ev.preventDefault(); lost = true; if (stageEl) stageEl.classList.remove('gl'); });
    renderer.domElement.addEventListener('webglcontextrestored', function () { lost = false; if (stageEl) stageEl.classList.add('gl'); if (still) api.settle(1); });
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(60, 1, 0.1, 400);
    camera.position.set(0, CAMY, CAMZ); scene.add(camera);
    v3 = new THREE.Vector3(); v3b = new THREE.Vector3();

    // 하늘과 호수: 화면을 덮는 판 하나에 그린다
    skyU = { uTime: { value: 0 }, uDawn: { value: 0 }, uGlow: { value: 0 }, uSun: { value: -0.14 }, uSunI: { value: 0 }, uSunX: { value: 0.5 }, uAspect: { value: 1 }, uH: { value: 0.3 }, uFlash: { value: 0 } };
    var sky = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: skyU, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: [
        'varying vec2 vUv;',
        'uniform float uTime, uDawn, uGlow, uSun, uSunI, uSunX, uAspect, uH, uFlash;',
        'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
        'float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);',
        '  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }',
        'vec3 sky(vec2 p, float disc){',
        '  float t = clamp((p.y - uH) / (1.0 - uH), 0.0, 1.0);',
        '  vec3 top = mix(vec3(0.055,0.071,0.188), vec3(0.085,0.14,0.40), uDawn);',
        '  vec3 mid = mix(vec3(0.145,0.173,0.388), vec3(0.47,0.23,0.45), uDawn);',
        '  vec3 hor = mix(vec3(0.42,0.306,0.486), vec3(1.0,0.74,0.42), uDawn);',
        '  vec3 c = mix(hor, mid, smoothstep(0.0, mix(0.45, 0.36, uDawn), t));',
        '  c = mix(c, top, smoothstep(0.3, 1.0, t));',
        '  c += vec3(0.94,0.63,0.29) * exp(-pow(t * 5.0, 2.0)) * (0.18 + 0.82 * uDawn) * uGlow;',
        '  c += vec3(0.95,0.42,0.36) * exp(-pow((t - 0.2) * 6.0, 2.0)) * 0.30 * uDawn;',
        // 수평선 가까이 길게 누운 구름. 새벽빛을 아래에서 받는다
        '  float cl = noise(vec2(p.x * uAspect * 2.2 + uTime * 0.012, t * 17.0)) * 0.62 + noise(vec2(p.x * uAspect * 5.6 - uTime * 0.02, t * 41.0 + 3.0)) * 0.38;',
        '  float band = smoothstep(0.02, 0.12, t) * (1.0 - smoothstep(0.26, 0.56, t));',
        '  vec3 cc = mix(vec3(0.30,0.24,0.50), vec3(1.0,0.58,0.44), clamp(uDawn * 1.3 + uGlow * 0.12, 0.0, 1.0));',
        '  c = mix(c, cc, smoothstep(0.52, 0.86, cl) * band * (0.26 + 0.34 * uDawn));',
        '  vec2 s = vec2(uSunX, uH + uSun);',
        '  float d = length(vec2((p.x - s.x) * uAspect, p.y - s.y));',
        '  float g = exp(-d * d * 16.0) * uSunI;',
        '  c += vec3(1.0,0.72,0.40) * g;',
        '  c /= max(1.0, max(c.r, max(c.g, c.b)));',                       // 빛이 넘쳐도 누렇게 뜨지 않고 호박색을 지킨다
        '  c = mix(c, vec3(1.0,0.95,0.84), pow(g, 1.7) * 0.92);',           // 해 가까이만 부드럽게 희어진다
        '  c = mix(c, vec3(1.0,0.97,0.90), smoothstep(0.047, 0.038, d) * uSunI * disc);',
        '  return c;',
        '}',
        'void main(){',
        '  vec2 uv = vUv; vec3 col;',
        '  if (uv.y >= uH) { col = sky(uv, 1.0); }',
        '  else {',
        '    float dp = (uH - uv.y) / max(uH, 0.001);',
        '    vec2 q = vec2(uv.x + sin(uv.y * 160.0 + uTime * 1.6) * 0.006 * dp, uH + (uH - uv.y) * 1.35);',
        '    col = sky(q, 0.0) * (0.74 - 0.22 * dp);',
        '    col = mix(col, vec3(0.04,0.05,0.16), (0.16 + 0.30 * dp) * (1.0 - uDawn * 0.6));',
        // 해가 물에 드리우는 빛길
        '    float sx = (uv.x - uSunX) * uAspect;',
        '    float path = exp(-pow(sx * (7.0 - 3.0 * dp), 2.0)) * (0.35 + 0.65 * smoothstep(0.35, 0.8, noise(vec2(uv.x * uAspect * 34.0 + uTime * 0.5, uv.y * 330.0 - uTime * 1.6))));',
        '    col += vec3(1.0,0.80,0.55) * path * uSunI * smoothstep(-0.02, 0.06, uSun) * (0.85 - 0.5 * dp);',
        '    col += vec3(0.94,0.63,0.29) * uFlash * 0.22 * (1.0 - dp);',
        '  }',
        '  col += vec3(0.94,0.63,0.29) * exp(-pow((uv.y - uH) * 220.0, 2.0)) * (0.35 + 0.5 * uFlash) * uGlow;',
        '  col *= 1.0 - 0.28 * pow(length(uv - 0.5) * 1.2, 2.0);',
        '  gl_FragColor = vec4(col, 1.0);',
        '}'
      ].join('\n')
    }));
    sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

    // 별: 카메라를 한 바퀴 두른 띠. 반짝임은 셰이더가 한다
    var i, az, el, R = 150, warm, NS = PR > 1.5 ? 2200 : 3200;
    var sg = new THREE.BufferGeometry(), sPos = new Float32Array(NS * 3), sCol = new Float32Array(NS * 3), sA = new Float32Array(NS * 4);
    for (i = 0; i < NS; i++) {
      az = rnd(0, 6.2832); el = rnd(0.02, 1.2);
      sPos[i * 3] = R * Math.cos(el) * Math.sin(az); sPos[i * 3 + 1] = R * Math.sin(el); sPos[i * 3 + 2] = -R * Math.cos(el) * Math.cos(az);
      warm = Math.random() < 0.25;
      sCol[i * 3] = warm ? 1.0 : 0.82; sCol[i * 3 + 1] = warm ? 0.88 : 0.87; sCol[i * 3 + 2] = warm ? 0.72 : 1.0;
      sA[i * 4] = Math.random() < 0.06 ? rnd(1.6, 2.4) : rnd(0.5, 1.2);          // 크기
      sA[i * 4 + 1] = rnd(0.35, 1.0) * sstep(0.02, 0.2, el);                     // 밝기 (수평선 가까이는 흐리게)
      sA[i * 4 + 2] = rnd(0.6, 2.6); sA[i * 4 + 3] = rnd(0, 6.28);               // 반짝이는 빠르기, 어긋남
    }
    sg.setAttribute('position', new THREE.BufferAttribute(sPos, 3)); sg.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3)); sg.setAttribute('aStar', new THREE.BufferAttribute(sA, 4));
    starU = { uScale: glowScale, uTime: { value: 0 }, uFade: { value: 1 } };
    starsObj = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: starU, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending,
      vertexShader: 'attribute vec4 aStar; attribute vec3 aColor; uniform float uScale, uTime, uFade; varying float vA; varying vec3 vC; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = aStar.x * uScale / max(-mv.z, 0.1); gl_Position = projectionMatrix * mv; vA = aStar.y * (0.62 + 0.38 * sin(uTime * aStar.z + aStar.w)) * uFade; vC = aColor; }',
      fragmentShader: 'varying float vA; varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; if (d > 1.0) discard; float g = exp(-d * d * 5.0) + smoothstep(0.3, 0.0, d) * 0.6; gl_FragColor = vec4(vC, g * vA); }'
    }));
    starsObj.frustumCulled = false; starsObj.renderOrder = 1; starsObj.position.set(0, CAMY, CAMZ); scene.add(starsObj);

    dust = makePoints(ND, scene, 2); dV = new Float32Array(ND); dA = new Float32Array(ND);
    for (i = 0; i < ND; i++) {
      dust.pos[i * 3] = rnd(-9, 9); dust.pos[i * 3 + 1] = rnd(0, 10); dust.pos[i * 3 + 2] = rnd(-9, 7);
      dust.col[i * 3] = 1.0; dust.col[i * 3 + 1] = rnd(0.75, 0.92); dust.col[i * 3 + 2] = rnd(0.5, 0.8);
      dust.size[i] = rnd(0.05, 0.15); dV[i] = rnd(0.12, 0.5); dA[i] = rnd(0.2, 0.7);
    }
    dust.g.attributes.aColor.needsUpdate = true;

    ringP = makePoints(RN + 1, camera, 3); ringPos = new Float32Array(RN * 3);
    ringG = new THREE.BufferGeometry(); ringG.setAttribute('position', new THREE.BufferAttribute(ringPos, 3));
    ringM = new THREE.LineBasicMaterial({ color: 0xF0A04B, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending });
    var ringL = new THREE.LineLoop(ringG, ringM); ringL.frustumCulled = false; ringL.renderOrder = 3; camera.add(ringL);
    for (i = 0; i <= RN; i++) { ringP.col[i * 3] = 1.0; ringP.col[i * 3 + 1] = 0.74 + 0.16 * Math.sin(i * 0.07); ringP.col[i * 3 + 2] = 0.42; }
    ringP.g.attributes.aColor.needsUpdate = true;

    lan = makePoints(MAXL, camera, 4);
    for (i = 0; i < MAXL; i++) {
      L.push({ x: 0, y: -9, z: -14, a: 0, sx: rnd(-1, 1), sy: Math.random(), sz: Math.random(), ph: rnd(0, 6.28), u: Math.random(), w: rnd(0.12, 0.28) * (Math.random() < 0.5 ? -1 : 1) });
      lan.col[i * 3] = 1.0; lan.col[i * 3 + 1] = i ? rnd(0.66, 0.8) : 0.9; lan.col[i * 3 + 2] = i ? rnd(0.34, 0.5) : 0.72;   // 첫 등불(나)은 조금 더 밝다
    }
    lan.g.attributes.aColor.needsUpdate = true;

    sp = makePoints(NP, scene, 5); spV = new Float32Array(NP * 3); spL = new Float32Array(NP); spM = new Float32Array(NP); spS = new Float32Array(NP);

    ready = true; api.ok = true;
    if (stageEl) stageEl.classList.add('gl');
    window.addEventListener('resize', function () { api.resize(); });
    if (!still) window.addEventListener('pointermove', function (ev) { if (ev.pointerType === 'mouse') { par.tx = ev.clientX / window.innerWidth * 2 - 1; par.ty = ev.clientY / window.innerHeight * 2 - 1; } }, { passive: true });
    document.addEventListener('visibilitychange', function () { if (!document.hidden && still) api.settle(1); });
    api.resize(); resetLanterns();
    P.pitch = tPitch; P.yaw = tYaw;
    if (still) api.settle(180);
    return true;
  };

  api.resize = function () {
    if (!ready) return;
    var w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    aspect = w / h; camera.aspect = aspect; camera.updateProjectionMatrix();
    skyU.uAspect.value = aspect; glowScale.value = h * PR / (2 * TAN30);
    targets(); measure();
    if (still) { P.pitch = tPitch; P.yaw = tYaw; AC.x = AT.x; AC.y = AT.y; AC.r = AT.r; api.settle(40); }
  };

  api.setScene = function (k) {
    if (!SC[k]) k = 'today';
    if (k === cur && sceneT > 0) return;
    var prev = S; cur = k; S = SC[k]; sceneT = 0; finaleIdx = 0;
    if (stageEl) stageEl.setAttribute('data-sky', k);
    if (!ready) return;
    targets();
    if (S.lan && !prev.lan && !lanLive) resetLanterns();
    if (!S.lan) { nextComet = rnd(6, 14); comet(); }
    if (still) { P.pitch = tPitch; P.yaw = tYaw; api.settle(k === 'end' ? 260 : 180); }
  };
  api.scene = function () { return cur; };
  api.setPeople = function (n) { n = Math.max(1, Math.min(MAXL, Math.round(n) || 1)); if (n === nP) return; nP = n; if (ready && still) api.settle(60); };
  api.anchor = function (el) { anchorEl = el || null; if (!ready) return; measure(); if (still) { AC.x = AT.x; AC.y = AT.y; AC.r = AT.r; api.settle(60); } };
  api.voice = function (v) { vT = v; };
  // 낭독 음성의 크기 곡선(1/30초마다 하나)을 미리 뽑아 둔다. 소리를 트는 길은 건드리지 않는다
  api.voiceLoad = function (key, blob) {
    if (!key || env[key] || !blob || !blob.arrayBuffer) return;
    var OC = window.OfflineAudioContext || window.webkitOfflineAudioContext; if (!OC) return;
    env[key] = { data: null };
    blob.arrayBuffer().then(function (ab) {
      var oc = new OC(1, 2, 44100);
      return new Promise(function (res, rej) { var p = oc.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
    }).then(function (buf) {
      var ch = buf.getChannelData(0), hop = Math.max(1, Math.floor(buf.sampleRate / 30)), n = Math.ceil(ch.length / hop), out = new Float32Array(n), peak = 0.02, i, j, s, e2, x;
      for (i = 0; i < n; i++) { s = 0; e2 = Math.min(ch.length, (i + 1) * hop); for (j = i * hop; j < e2; j++) { x = ch[j]; s += x * x; } out[i] = Math.sqrt(s / Math.max(1, e2 - i * hop)); if (out[i] > peak) peak = out[i]; }
      for (i = 0; i < n; i++) out[i] = Math.pow(Math.min(1, out[i] / (peak * 0.8)), 0.7);
      env[key] = { data: out, rate: buf.sampleRate / hop };
    }).catch(function () {});
  };
  api.voiceAt = function (key, sec) {
    var e = key && env[key];
    if (!e || !e.data) { vT = null; return; }
    var i = Math.floor(sec * e.rate); vT = i < 0 || i >= e.data.length ? 0 : e.data[i];
  };
  api.level = function () { return vS; };   // 지금 고리를 울리는 소리 크기(0..1). 확인용
  api.amen = function (x, power) { if (!ready || still || lost || rockets.length >= 8) return; launch(x, Math.max(0.45, Math.min(power || 1, 1.3))); };   // 한꺼번에 올라가는 불꽃은 여덟 발까지

  function step(dt) {
    T += dt; sceneT += dt;
    var k = 1 - Math.exp(-dt * (S.rate || 1)), kc = 1 - Math.exp(-dt * 1.5), i, j;
    P.dawn += (S.dawn - P.dawn) * k; P.glow += (S.glow - P.glow) * k;
    P.sun += ((S.sun == null ? -0.14 : S.sun) - P.sun) * k; P.sunI += ((S.sunI || 0) - P.sunI) * k;
    P.ring += ((S.ring || 0) - P.ring) * (1 - Math.exp(-dt * 2.2));
    P.pitch += (tPitch - P.pitch) * kc; P.yaw += (tYaw - P.yaw) * kc; P.flash *= Math.exp(-dt * 2.4);
    par.x += (par.tx - par.x) * (1 - Math.exp(-dt * 3)); par.y += (par.ty - par.y) * (1 - Math.exp(-dt * 3));
    var want = vT == null ? (S.ring ? 0.22 + 0.16 * Math.sin(T * 1.4) : 0) : vT;
    vS += (want - vS) * (1 - Math.exp(-dt * 14));
    aim();
    skyU.uTime.value = T; skyU.uDawn.value = P.dawn; skyU.uGlow.value = P.glow * (1 + (S.pulse ? 0.3 * vS : 0)); skyU.uSun.value = P.sun; skyU.uSunI.value = P.sunI; skyU.uFlash.value = P.flash;
    starU.uTime.value = T; starU.uFade.value = Math.pow(Math.max(1 - P.dawn, 0), 1.5); starsObj.rotation.y = T * 0.004;

    var lift = 1 + P.dawn * 1.6;
    for (i = 0; i < ND; i++) {
      j = i * 3;
      dust.pos[j + 1] += dV[i] * lift * dt; dust.pos[j] += Math.sin(T * 0.5 + i) * 0.05 * dt;
      if (dust.pos[j + 1] > 10) dust.pos[j + 1] = 0;
      dust.alpha[i] = dA[i] * (0.6 + 0.4 * Math.sin(T * 1.3 + i * 1.7)) * (0.55 + 0.45 * P.glow);
    }
    touch(dust);

    mT += dt; if (mT > 0.4) { mT = 0; measure(); }
    AC.x += (AT.x - AC.x) * kc; AC.y += (AT.y - AC.y) * kc; AC.r += (AT.r - AC.r) * kc;

    var n = S.lan ? nP : 0, any = false, ease = 1 - Math.exp(-dt * 1.6), ea = 1 - Math.exp(-dt * 2), l;
    var lsz = S.lan === 'rise' ? 0.95 : Math.max(0.45, Math.min(1.15, AC.r * 0.36)) * (n > 20 ? 0.8 : 1);
    for (i = 0; i < MAXL; i++) {
      l = L[i];
      if (i >= n && l.a < 0.004) { lan.alpha[i] = 0; continue; }
      any = true; lanternTarget(l, i, n);
      l.x += (tg.x - l.x) * ease; l.y += (tg.y - l.y) * ease; l.z += (tg.z - l.z) * ease; l.a += (tg.a - l.a) * ea;
      j = i * 3;
      lan.pos[j] = l.x; lan.pos[j + 1] = l.y + Math.sin(T * 0.9 + l.ph) * 0.12; lan.pos[j + 2] = l.z;
      lan.alpha[i] = l.a * (0.8 + 0.2 * Math.sin(T * 1.7 + l.ph * 2));
      lan.size[i] = lsz * (i ? 1 : 1.3) * (1 + 0.1 * Math.sin(T * 1.1 + l.ph));
    }
    if (any || lanLive) touch(lan);
    lanLive = any;

    // 낭독 고리: 소리가 클수록 크게 일렁인다
    if (P.ring > 0.003 || ringLive) {
      var e = P.ring * (0.2 + 0.8 * vS), RR = AC.r * 0.56, q = RR / 1.9, an, r;
      for (i = 0; i < RN; i++) {
        an = 6.2832 * i / RN;
        r = RR + e * q * (0.28 * Math.sin(i * 0.21 + T * 4) + 0.18 * Math.sin(i * 0.53 - T * 6.3) + 0.05 * Math.sin(i * 1.7 + T * 9));
        j = i * 3;
        ringPos[j] = ringP.pos[j] = AC.x + Math.cos(an) * r; ringPos[j + 1] = ringP.pos[j + 1] = AC.y + Math.sin(an) * r; ringPos[j + 2] = ringP.pos[j + 2] = -D0;
        ringP.alpha[i] = P.ring * (0.35 + 0.65 * vS); ringP.size[i] = (0.14 + 0.1 * vS) * q;
      }
      ringP.pos[RN * 3] = AC.x; ringP.pos[RN * 3 + 1] = AC.y; ringP.pos[RN * 3 + 2] = -D0;
      ringP.alpha[RN] = P.ring * (0.16 + 0.3 * vS); ringP.size[RN] = (4.5 + 2.5 * vS) * q;
      ringG.attributes.position.needsUpdate = true; ringM.opacity = P.ring * 0.9; touch(ringP);
      ringLive = P.ring > 0.003;
    }

    var ro, u, x, y, z;
    for (i = rockets.length - 1; i >= 0; i--) {
      ro = rockets[i]; ro.t += dt;
      u = Math.min(ro.t / ro.d, 1); r = 1 - Math.pow(1 - u, 3);
      x = ro.x0 + (ro.x1 - ro.x0) * r + Math.sin(u * 9) * 0.08; y = ro.y0 + (ro.y1 - ro.y0) * r; z = ro.z0 + (ro.z1 - ro.z0) * r;
      emit(x, y, z, 0, 0, 0, 0.14, 0.8, CREAM);
      emit(x + rnd(-0.06, 0.06), y - rnd(0, 0.2), z, rnd(-0.25, 0.25), rnd(-0.8, -0.4), rnd(-0.25, 0.25), rnd(0.5, 0.9), 0.16, ro.c);
      emit(x + rnd(-0.06, 0.06), y - rnd(0, 0.2), z, rnd(-0.25, 0.25), rnd(-0.8, -0.4), rnd(-0.25, 0.25), rnd(0.5, 0.9), 0.14, ro.c);
      if (u >= 1) { burst(x, y, z, ro.c, ro.pw); rockets.splice(i, 1); }
    }
    for (i = comets.length - 1; i >= 0; i--) {   // 별똥별: 머리 하나와 촘촘한 꼬리
      ro = comets[i]; u = Math.min(ro.t / ro.d, 1); ro.t += dt;
      var u1 = Math.min(ro.t / ro.d, 1), fd, uu;
      for (j = 0; j < 4; j++) {
        uu = u + (u1 - u) * (j + 1) / 4; fd = Math.sin(uu * 3.1416);
        x = ro.x0 + (ro.x1 - ro.x0) * uu; y = ro.y0 + (ro.y1 - ro.y0) * uu; z = ro.z0 + (ro.z1 - ro.z0) * uu;
        emit(x, y, z, rnd(-0.15, 0.15), rnd(-0.15, 0.15), 0, rnd(0.35, 0.6), 0.5 * fd, j % 2 ? PAL[1] : CREAM);
      }
      emit(x, y, z, 0, 0, 0, 0.14, 1.7 * fd, CREAM);
      if (u1 >= 1) comets.splice(i, 1);
    }
    if (spLive) {
      var drag = Math.exp(-dt * 1.1), qq, alive = 0;
      for (i = 0; i < NP; i++) {
        if (spL[i] <= 0) { sp.alpha[i] = 0; continue; }
        alive++; spL[i] -= dt; j = i * 3;
        spV[j] *= drag; spV[j + 1] = spV[j + 1] * drag - 0.22 * dt; spV[j + 2] *= drag;
        sp.pos[j] += spV[j] * dt; sp.pos[j + 1] += spV[j + 1] * dt; sp.pos[j + 2] += spV[j + 2] * dt;
        qq = Math.max(spL[i] / spM[i], 0);
        sp.alpha[i] = Math.pow(qq, 1.3) * (0.75 + 0.25 * Math.sin(T * 30 + i)); sp.size[i] = spS[i] * (0.55 + 0.45 * qq);
      }
      sp.g.attributes.aColor.needsUpdate = true; touch(sp);
      spLive = alive > 0;
    }

    if (!still) {
      if (cur === 'end') {   // 마침: 불꽃 일곱 발이 왼쪽에서 오른쪽으로
        var times = [0.5, 1.1, 1.8, 2.4, 3.1, 3.9, 4.8];
        while (finaleIdx < times.length && sceneT > times[finaleIdx]) { launch(0.12 + 0.76 * finaleIdx / (times.length - 1), 1); finaleIdx++; }
      } else if (!S.lan) { nextComet -= dt; if (nextComet <= 0) { comet(); nextComet = rnd(7, 16); } }
    }
  }
  api.render = function () { if (ready && !lost) renderer.render(scene, camera); };
  api.settle = function (n) { if (!ready) return; for (var s = 0; s < n; s++) step(1 / 30); api.render(); };
  var acc = 0, lastAt = 0, ema = 0.017, slowT = 0;
  api.frame = function (dt) {
    if (!ready || lost || still || document.hidden || !(dt > 0)) return;
    acc += dt; if (acc < 0.0155) return;   // 120Hz 화면에서도 1초에 60장까지만 그린다
    step(Math.min(acc, 0.05)); acc = 0; renderer.render(scene, camera);
    // 버벅이면(2초 넘게 1초에 25장 아래) 픽셀 비율을 한 단계씩 낮춘다. 1 아래로는 내리지 않는다
    var now = performance.now(), real = lastAt ? (now - lastAt) / 1000 : 0.017; lastAt = now;
    if (real < 1) { ema += (real - ema) * 0.06; slowT = ema > 0.04 ? slowT + real : 0; }
    if (slowT > 2 && PR > 1) { PR = Math.max(1, PR - 0.5); renderer.setPixelRatio(PR); api.resize(); slowT = 0; ema = 0.017; }
  };
  window.Sky = api;
})();
