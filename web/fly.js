/* MetaMining immersive claim space: multi-journal 3D compare + flythrough.
   three.js (vendored, offline), no build step. Data from /api/journals,
   /api/journal_file and /api/journal; seeded demo cloud when unreachable. */

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

/* ============ config ============ */

var SCALE = 0.16;          /* PCA unit (0..100) -> world */
var ELEV = 6.0;            /* metric elevation span */
var MAX_LAYERS = 6;        /* overlay cap: one palette color each */
var LIVE_MS = 5000;        /* live layer refresh */
var PALETTE = ['#2dd4bf', '#fbbf24', '#38bdf8', '#fb7185', '#a3e635', '#fb923c'];
var GOLD_HEX = 0xffd34d;
var REDUCED = window.matchMedia &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ============ helpers ============ */

function $(id) { return document.getElementById(id); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function num(v, d) { return (typeof v === 'number' && isFinite(v)) ? v : d; }
function esc(s) {
  /* split/join, not /.../g: a quote inside a regex literal blinds the
     static string scanner in tests/test_web.mojo */
  return String(s == null ? '' : s)
    .split('&').join('&amp;')
    .split('<').join('&lt;')
    .split('>').join('&gt;')
    .split('"').join('&quot;');
}
function mulberry32(seed) {
  var a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* Same-origin auth: reuse the dashboard's saved server token (--auth-token
   mode) so the immersive view works on protected servers too. */
var saw401 = false;
function apiToken() {
  try { return localStorage.getItem('mm_token') || ''; } catch (e) { return ''; }
}
function fetchJson(url, ms) {
  var ctl = new AbortController();
  var to = setTimeout(function () { ctl.abort(); }, ms || 8000);
  var headers = { 'Accept': 'application/json' };
  var t = apiToken();
  if (t) headers['X-MM-Token'] = t;
  return fetch(url, { signal: ctl.signal, headers: headers })
    .then(function (r) {
      clearTimeout(to);
      if (r.status === 401) saw401 = true;
      if (!r.ok) throw new Error('HTTP ' + r.status + ' for ' + url);
      return r.json();
    })
    .catch(function (e) { clearTimeout(to); throw e; });
}

/* ============ fatal errors -> readable overlay, never a black page ============ */

var errBox = $('err'), errText = $('err-text');
function showErr(msg) {
  errBox.hidden = false;
  errText.textContent = String(msg || 'unknown error');
}
window.addEventListener('error', function (ev) {
  showErr(ev.message || ev.error || 'script error');
});
window.addEventListener('unhandledrejection', function (ev) {
  showErr((ev.reason && (ev.reason.message || ev.reason)) || 'load failure');
});

/* ============ renderer / scene / camera ============ */

var canvas = $('scene');
var renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
} catch (e) {
  showErr('WebGL unavailable: ' + (e.message || e));
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

var scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e13);
scene.fog = new THREE.FogExp2(0x0b0e13, 0.016);

var camera = new THREE.PerspectiveCamera(
  55, window.innerWidth / window.innerHeight, 0.1, 400);
var HOME_POS = new THREE.Vector3(11.5, 9.0, 13.5);
var HOME_TGT = new THREE.Vector3(0, 2.2, 0);
camera.position.copy(HOME_POS);

var orbit = new OrbitControls(camera, canvas);
orbit.target.copy(HOME_TGT);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxDistance = 90;
orbit.minDistance = 1.2;
orbit.maxPolarAngle = Math.PI * 0.52;
orbit.update();

/* ============ lights ============ */

scene.add(new THREE.HemisphereLight(0x9fd8e8, 0x0a0f14, 0.75));
var key = new THREE.DirectionalLight(0xfff2dd, 1.6);
key.position.set(12, 20, 8);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -14; key.shadow.camera.right = 14;
key.shadow.camera.top = 14; key.shadow.camera.bottom = -14;
key.shadow.camera.far = 60;
key.shadow.bias = -0.0005;
scene.add(key);
var rim = new THREE.DirectionalLight(0x4cc2a8, 0.5);
rim.position.set(-10, 6, -12);
scene.add(rim);

/* ============ floor: grid + radial fade disc + contour rings ============ */

var gridGroup = new THREE.Group();
scene.add(gridGroup);
(function buildFloor() {
  var grid = new THREE.GridHelper(40, 40, 0x2a6f61, 0x1a2b33);
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  gridGroup.add(grid);

  var cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  var g = cv.getContext('2d');
  var grad = g.createRadialGradient(128, 128, 10, 128, 128, 128);
  grad.addColorStop(0, 'rgba(20,30,38,0.95)');
  grad.addColorStop(0.55, 'rgba(14,20,27,0.75)');
  grad.addColorStop(1, 'rgba(11,14,19,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);
  var tex = new THREE.CanvasTexture(cv);
  var disc = new THREE.Mesh(
    new THREE.CircleGeometry(21, 64),
    new THREE.MeshStandardMaterial({
      map: tex, transparent: true, roughness: 0.95, metalness: 0
    }));
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = -0.02;
  disc.receiveShadow = true;
  gridGroup.add(disc);

  var ringMat = new THREE.MeshBasicMaterial({
    color: 0x4cc2a8, transparent: true, opacity: 0.16, side: THREE.DoubleSide
  });
  [6, 10.5, 15].forEach(function (r) {
    var ring = new THREE.Mesh(new THREE.RingGeometry(r, r + 0.07, 96), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.005;
    gridGroup.add(ring);
  });
})();

/* ============ stars (far dome) + dust (moving layer) ============ */

function softSprite(inner, outer) {
  var cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  var g = cv.getContext('2d');
  var grad = g.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  var t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

(function buildStars() {
  var rnd = mulberry32(1234);
  var n = 650, pos = new Float32Array(n * 3);
  for (var i = 0; i < n; i++) {
    var th = rnd() * Math.PI * 2, ph = rnd() * Math.PI * 0.42 + 0.06;
    var r = 150 + rnd() * 120;
    pos[i * 3] = r * Math.cos(th) * Math.cos(ph);
    pos[i * 3 + 1] = r * Math.sin(ph) + 4;
    pos[i * 3 + 2] = r * Math.sin(th) * Math.cos(ph);
  }
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  var mat = new THREE.PointsMaterial({
    color: 0xbdd7e2, size: 1.6, sizeAttenuation: false,
    map: softSprite('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
    transparent: true, opacity: 0.75, depthWrite: false, fog: false
  });
  scene.add(new THREE.Points(geo, mat));
})();

var dustGroup = new THREE.Group();
scene.add(dustGroup);
var dustPts = null, dustBase = null;
(function buildDust() {
  var rnd = mulberry32(777);
  var n = 420, pos = new Float32Array(n * 3);
  for (var i = 0; i < n; i++) {
    pos[i * 3] = (rnd() - 0.5) * 36;
    pos[i * 3 + 1] = rnd() * 12 + 0.3;
    pos[i * 3 + 2] = (rnd() - 0.5) * 36;
  }
  var geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  dustBase = pos.slice();
  var mat = new THREE.PointsMaterial({
    color: 0x4cc2a8, size: 0.14,
    map: softSprite('rgba(255,255,255,0.9)', 'rgba(255,255,255,0)'),
    transparent: true, opacity: 0.5, depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  dustPts = new THREE.Points(geo, mat);
  dustGroup.add(dustPts);
})();

/* ============ state ============ */

var layers = [];          /* loaded journal layers, palette order */
var rosterMeta = [];      /* /api/journals rows */
var metric = 'novelty';
var showTrails = true, showGold = true;
var soloId = null;        /* layer id soloed, or null */
var stepFrac = 1;         /* timeline: fraction of max step visible */
var playing = false, playSpeed = 1;
var playCut = -1, playStage = -1;   /* last applied replay tick */
var selected = null;      /* {layer, rec} */
var liveOn = false, liveTimer = 0;
var serverUp = false;
var maxStepAll = 1;

var dataGroup = new THREE.Group();
scene.add(dataGroup);

/* selection marker: ring + vertical beam */
var selGroup = new THREE.Group();
selGroup.visible = false;
scene.add(selGroup);
(function () {
  var ring = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.36, 40),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide
    }));
  ring.rotation.x = -Math.PI / 2;
  selGroup.add(ring);
  var beamGeo = new THREE.BufferGeometry().setFromPoints(
    [new THREE.Vector3(0, -0.4, 0), new THREE.Vector3(0, 2.2, 0)]);
  selGroup.add(new THREE.Line(beamGeo, new THREE.LineBasicMaterial({
    color: 0xffffff, transparent: true, opacity: 0.5
  })));
})();

/* tour path ribbon */
var tourLine = null;
function setTourLine(points) {
  if (tourLine) { scene.remove(tourLine); tourLine.geometry.dispose(); tourLine = null; }
  if (!points || points.length < 2) return;
  var geo = new THREE.BufferGeometry().setFromPoints(points);
  tourLine = new THREE.Line(geo, new THREE.LineDashedMaterial({
    color: 0xd9a13b, dashSize: 0.5, gapSize: 0.3, transparent: true, opacity: 0.8
  }));
  tourLine.computeLineDistances();
  scene.add(tourLine);
}

/* ============ data: normalize, demo fallback ============ */

function normEntry(e) {
  return {
    x: num(e.x, 50), y: num(e.y, 50), z: num(e.z, 50),
    nov: num(e.novelty, 0), coh: num(e.coherence, 5),
    gold: !!e.gold, branch: num(e.branch, 0) | 0, step: num(e.step, 0) | 0,
    text: String(e.text || ''), dens: 0
  };
}

/* Seeded stand-in clouds used only when the server is unreachable, so the
   page still opens as a live world (badged "demo"). Deterministic. */
function demoCloud(seed, n, cx, cy, model) {
  var rnd = mulberry32(seed);
  var out = [];
  var branches = 4;
  for (var i = 0; i < n; i++) {
    var b = i % branches;
    var t = Math.floor(i / branches) / Math.max(1, (n / branches) - 1);
    var ang = (b / branches) * Math.PI * 2 + seed;
    var r = 8 + t * 30 + rnd() * 6;
    var nov = clamp(0.15 + t * 0.7 + (rnd() - 0.5) * 0.2, 0, 1);
    out.push({
      x: clamp(cx + Math.cos(ang) * r + (rnd() - 0.5) * 8, 2, 98),
      y: clamp(cy + Math.sin(ang) * r * 0.8 + (rnd() - 0.5) * 8, 2, 98),
      z: 20 + rnd() * 60,
      nov: nov, coh: 4 + rnd() * 5,
      gold: nov > 0.82 && rnd() > 0.4,
      branch: b, step: 1 + Math.floor(t * 40), text: '', dens: 0
    });
  }
  return { model: model, entries: out };
}
function demoLayers() {
  return [
    { id: 'demo-a', label: 'demo · lattice memory', data: demoCloud(11, 220, 42, 52, 'sim-a') },
    { id: 'demo-b', label: 'demo · swarm quorum', data: demoCloud(87, 180, 58, 44, 'sim-b') }
  ];
}

/* Gaussian KDE over a layer for the density metric (shared kernel). */
function ensureDensity(layer) {
  var key = MM_KDE.keyOf(layer.entries);
  if (layer.densKey === key) return;
  layer.densKey = MM_KDE.paint(layer.entries, 48, 5, true, 'dens');
}

function elevOf(rec) {
  if (metric === 'pca_z') return clamp(rec.z / 100, 0, 1);
  if (metric === 'coherence') return clamp((rec.coh - 1) / 9, 0, 1);
  if (metric === 'density') return clamp(rec.dens, 0, 1);
  return clamp(rec.nov, 0, 1);
}
function worldOf(rec) {
  return new THREE.Vector3(
    (rec.x - 50) * SCALE, 0.3 + elevOf(rec) * ELEV, (rec.y - 50) * SCALE);
}

/* ============ layers: instanced points + gold + trails ============ */

var dummyM = new THREE.Matrix4();
var dummyQ = new THREE.Quaternion();
var dummyS = new THREE.Vector3(1, 1, 1);
var dummyZ = new THREE.Vector3(0, 0, 0);
var tmpColor = new THREE.Color();

function layerById(id) {
  for (var i = 0; i < layers.length; i++) if (layers[i].id === id) return layers[i];
  return null;
}
function layerVisible(l) {
  if (!l.on) return false;
  if (soloId && l.id !== soloId) return false;
  return true;
}

function buildLayerMeshes(l) {
  if (l.group) {
    dataGroup.remove(l.group);
    l.group.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }
  var g = new THREE.Group();
  l.group = g;
  dataGroup.add(g);
  var recs = l.entries;
  var base = new THREE.Color(l.color);

  /* normal points */
  var idx = [];
  for (var i = 0; i < recs.length; i++) if (!recs[i].gold) idx.push(i);
  var pg = new THREE.SphereGeometry(0.09, 12, 10);
  var pm = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.15 });
  var pts = new THREE.InstancedMesh(pg, pm, Math.max(1, idx.length));
  pts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  pts.castShadow = true;
  for (var k = 0; k < idx.length; k++) {
    var r = recs[idx[k]];
    tmpColor.copy(base).multiplyScalar(0.45 + 0.75 * clamp(r.nov, 0, 1));
    pts.setColorAt(k, tmpColor);
  }
  if (pts.instanceColor) pts.instanceColor.needsUpdate = true;
  pts.count = idx.length;
  pts.userData.recIdx = idx;
  g.add(pts);
  l.points = pts;

  /* gold strikes: emissive octahedra */
  var gidx = [];
  for (var j = 0; j < recs.length; j++) if (recs[j].gold) gidx.push(j);
  var gg = new THREE.OctahedronGeometry(0.17);
  var gm = new THREE.MeshStandardMaterial({
    color: 0x3a2703, emissive: GOLD_HEX, emissiveIntensity: 1.4, roughness: 0.3
  });
  var gold = new THREE.InstancedMesh(gg, gm, Math.max(1, gidx.length));
  gold.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  gold.count = gidx.length;
  gold.userData.recIdx = gidx;
  g.add(gold);
  l.goldMesh = gold;

  /* invisible hit-proxy: fattened spheres over every entry so click-select
     works at real camera distances (visible dots are ~0.09 units);
     touch pointers get an even fatter target */
  var touchHit = (navigator.maxTouchPoints || 0) > 0 || ('ontouchstart' in window);
  var hg = new THREE.SphereGeometry(touchHit ? 0.7 : 0.55, 8, 6);
  var hm = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0, depthWrite: false
  });
  var proxy = new THREE.InstancedMesh(hg, hm, Math.max(1, recs.length));
  proxy.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  proxy.count = recs.length;
  proxy.frustumCulled = false;
  proxy.renderOrder = -1;
  var all = [];
  for (var q = 0; q < recs.length; q++) all.push(q);
  proxy.userData.recIdx = all;
  g.add(proxy);
  l.proxy = proxy;

  /* branch trails */
  l.trailGroup = new THREE.Group();
  g.add(l.trailGroup);
  var byBranch = {};
  for (var m = 0; m < recs.length; m++) {
    var b = recs[m].branch;
    (byBranch[b] = byBranch[b] || []).push(recs[m]);
  }
  Object.keys(byBranch).forEach(function (bk) {
    var arr = byBranch[bk].slice().sort(function (a, b2) { return a.step - b2.step; });
    if (arr.length < 2) return;
    var verts = new Float32Array(arr.length * 3);
    var tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(verts, 3).setUsage(THREE.DynamicDrawUsage));
    var line = new THREE.Line(tg, new THREE.LineBasicMaterial({
      color: new THREE.Color(l.color).multiplyScalar(0.8), transparent: true, opacity: 0.35,
      blending: THREE.AdditiveBlending, depthWrite: false
    }));
    line.userData.recs = arr;
    l.trailGroup.add(line);
  });

  l.stats = calcStats(l);
  layoutLayer(l);
  applyTimeline();
}

function layoutLayer(l) {
  morph = null;   /* layouts invalidate a running morph */
  var i, r, p;
  var idx = l.points.userData.recIdx;
  for (i = 0; i < idx.length; i++) {
    r = l.entries[idx[i]];
    p = worldOf(r);
    r._w = p;
    dummyM.compose(p, dummyQ, dummyS);
    l.points.setMatrixAt(i, dummyM);
  }
  l.points.instanceMatrix.needsUpdate = true;
  var gidx = l.goldMesh.userData.recIdx;
  for (i = 0; i < gidx.length; i++) {
    r = l.entries[gidx[i]];
    p = worldOf(r);
    r._w = p;
    dummyM.compose(p, dummyQ, dummyS);
    l.goldMesh.setMatrixAt(i, dummyM);
  }
  l.goldMesh.instanceMatrix.needsUpdate = true;
  for (i = 0; i < l.entries.length; i++) {
    r = l.entries[i];
    dummyM.compose(r._w || worldOf(r), dummyQ, dummyS);
    l.proxy.setMatrixAt(i, dummyM);
  }
  l.proxy.instanceMatrix.needsUpdate = true;
  l.trailGroup.children.forEach(function (line) {
    var attr = line.geometry.getAttribute('position');
    var arr = line.userData.recs;
    for (var k = 0; k < arr.length; k++) {
      var q = worldOf(arr[k]);
      attr.setXYZ(k, q.x, q.y, q.z);
    }
    attr.needsUpdate = true;
    line.geometry.computeBoundingSphere();
  });
  if (selected && selected.layer === l) selGroup.position.copy(selected.rec._w || worldOf(selected.rec));
}

function calcStats(l) {
  var n = l.entries.length, g = 0, sn = 0, sc = 0;
  var cx = 0, cy = 0;
  for (var i = 0; i < n; i++) {
    var r = l.entries[i];
    if (r.gold) g++;
    sn += r.nov; sc += r.coh; cx += r.x; cy += r.y;
  }
  return {
    n: n, gold: g,
    nov: n ? sn / n : 0, coh: n ? sc / n : 0,
    cx: n ? cx / n : 50, cy: n ? cy / n : 50
  };
}

function refreshVisibility() {
  layers.forEach(function (l) {
    var v = layerVisible(l);
    l.group.visible = v;
    l.goldMesh.visible = showGold;
    l.trailGroup.visible = showTrails;
  });
  applyTimeline();
  renderCompare();
  updateHud();
  updateBadge();
  updateTourButtons();
  refreshShapeLayerOptions();
  if (shapeLayerId && !shapeLayer()) {
    shapeLayerId = '';
    shapeCache = null;
    renderShapeFromCache();
  } else if (shapeCache) {
    var sl = shapeLayer();
    shapeGroup.visible = !sl || layerVisible(sl);
  }
  rebuildFlow();   /* terrain cache auto-invalidates via its key */
  updateProbeButton();
  if (labelGroup.visible) rebuildLabels();
}

function addLayer(id, label, model, color, entries) {
  var l = layerById(id);
  if (l) {
    l.entries = entries;
    l.densKey = -1;
  } else {
    l = { id: id, label: label, model: model, color: color, entries: entries, on: true, densKey: -1 };
    layers.push(l);
  }
  if (metric === 'density') ensureDensity(l);
  buildLayerMeshes(l);
  var ms = 1;
  layers.forEach(function (k) {
    k.entries.forEach(function (r) { if (r.step > ms) ms = r.step; });
  });
  maxStepAll = ms;
  refreshVisibility();
  return l;
}

function removeLayer(id) {
  for (var i = 0; i < layers.length; i++) {
    if (layers[i].id === id) {
      dataGroup.remove(layers[i].group);
      layers.splice(i, 1);
      break;
    }
  }
  if (soloId === id) soloId = null;
  if (selected && selected.layer.id === id) clearSelection();
  refreshVisibility();
}

/* ============ timeline filter (zero-scale hides, no realloc) ============ */

function stepCutoff() { return Math.round(maxStepAll * stepFrac); }

function applyTimeline() {
  var cut = stepCutoff();
  layers.forEach(function (l) {
    if (!l.points) return;
    var idx = l.points.userData.recIdx, i, r;
    var vis = layerVisible(l);
    for (i = 0; i < idx.length; i++) {
      r = l.entries[idx[i]];
      var on = vis && r.step <= cut;
      dummyM.compose(r._w || worldOf(r), dummyQ, on ? dummyS : dummyZ);
      l.points.setMatrixAt(i, dummyM);
    }
    l.points.instanceMatrix.needsUpdate = true;
    var gidx = l.goldMesh.userData.recIdx;
    for (i = 0; i < gidx.length; i++) {
      r = l.entries[gidx[i]];
      var gon = vis && showGold && r.step <= cut;
      dummyM.compose(r._w || worldOf(r), dummyQ, gon ? dummyS : dummyZ);
      l.goldMesh.setMatrixAt(i, dummyM);
    }
    l.goldMesh.instanceMatrix.needsUpdate = true;
    for (i = 0; i < l.entries.length; i++) {
      r = l.entries[i];
      var hon = vis && r.step <= cut && (!r.gold || showGold);
      dummyM.compose(r._w || worldOf(r), dummyQ, hon ? dummyS : dummyZ);
      l.proxy.setMatrixAt(i, dummyM);
    }
    l.proxy.instanceMatrix.needsUpdate = true;
    /* trails: collapse future vertices onto the last visible one */
    l.trailGroup.children.forEach(function (line) {
      var attr = line.geometry.getAttribute('position');
      var arr = line.userData.recs;
      var lx = 0, ly = -10, lz = 0, seen = false;
      for (var k = 0; k < arr.length; k++) {
        if (arr[k].step <= cut && vis) {
          var q = worldOf(arr[k]);
          lx = q.x; ly = q.y; lz = q.z; seen = true;
        }
        attr.setXYZ(k, seen ? lx : 0, seen ? ly : -10, seen ? lz : 0);
      }
      attr.needsUpdate = true;
      line.visible = showTrails && seen;
    });
  });
  if (terGroup.visible) terSetStage(Math.round(stepFrac * (TER_STAGES - 1)));
  var sr = $('step-read');
  if (sr) sr.textContent = (stepFrac >= 1 ? 'step ∞ (≤' + maxStepAll + ')' : 'step ≤ ' + cut + ' / ' + maxStepAll);
  updateHud();
  updateTourButtons();
}

/* ============ HUD / badge / compare ============ */

var hudEl = $('hud'), badgeEl = $('src-badge');
var fpsEMA = 60;

function visibleCounts() {
  var cut = stepCutoff(), pts = 0, gold = 0;
  layers.forEach(function (l) {
    if (!layerVisible(l)) return;
    for (var i = 0; i < l.entries.length; i++) {
      var r = l.entries[i];
      if (r.step > cut) continue;
      pts++;
      if (r.gold && showGold) gold++;
    }
  });
  return { pts: pts, gold: gold };
}
function updateHud() {
  if (!hudEl) return;
  var c = visibleCounts();
  var mode = tour ? 'tour' : (flyMode ? 'fly' : 'orbit');
  hudEl.innerHTML = 'pts <b>' + c.pts + '</b> · gold <b>' + c.gold +
    '</b> · layers <b>' + layers.filter(layerVisible).length + '/' + layers.length +
    '</b> · ' + mode + ' · ' + Math.round(fpsEMA) + 'fps';
}
function updateBadge() {
  if (!badgeEl) return;
  badgeEl.classList.remove('live', 'demo');
  if (saw401 && !serverUp) {
    badgeEl.textContent = 'locked: set Server token on the dashboard';
    badgeEl.classList.add('demo');
  } else if (!serverUp && layers.length) {
    badgeEl.textContent = 'demo data';
    badgeEl.classList.add('demo');
  } else if (layerById('live')) {
    badgeEl.textContent = 'live + archive';
    badgeEl.classList.add('live');
  } else if (serverUp) {
    badgeEl.textContent = layers.length + ' journal' + (layers.length === 1 ? '' : 's');
  } else {
    badgeEl.textContent = 'connecting…';
  }
}

function shortLabel(s) {
  s = String(s || '?');
  return s.length > 18 ? s.slice(0, 17) + '…' : s;
}
function renderCompare() {
  var tb = $('compare-body');
  if (!tb) return;
  /* compare shows what is on screen: visible layers only, journal names
     first (models repeat across runs, e.g. sim/sim/sim) */
  var vis = layers.filter(layerVisible);
  if (!vis.length) {
    tb.innerHTML = '<tr><td colspan="5" style="color:var(--dim)">all layers hidden</td></tr>';
    $('pairwise').innerHTML = '';
    return;
  }
  var html = '';
  vis.forEach(function (l) {
    var s = l.stats || calcStats(l);
    html += '<tr><td title="' + esc(l.model || '') + '"><span class="sw" style="background:' + l.color + '"></span>' +
      esc(shortLabel(l.label)) + '</td><td>' + s.n + '</td><td>' + s.gold +
      '</td><td>' + s.nov.toFixed(2) + '</td><td>' + s.coh.toFixed(1) + '</td></tr>';
  });
  tb.innerHTML = html;
  /* pairwise compare: centroid gap + novelty delta across visible layers */
  var pw = '';
  var pairs = 0;
  for (var i = 0; i < vis.length && pairs < 6; i++) {
    for (var j = i + 1; j < vis.length && pairs < 6; j++) {
      var a = vis[i].stats, b = vis[j].stats;
      var d = Math.hypot(a.cx - b.cx, a.cy - b.cy);
      var dn = (b.nov - a.nov);
      pw += '<div>Δ ' + esc(shortLabel(vis[i].label)) + ' ↔ ' + esc(shortLabel(vis[j].label)) +
        ': gap ' + d.toFixed(1) + ' · nov ' + (dn >= 0 ? '+' : '') + dn.toFixed(2) + '</div>';
      pairs++;
    }
  }
  $('pairwise').innerHTML = pw;
}

/* ============ roster UI ============ */

var rosterList = $('roster-list');

function shortConcept(meta) {
  var c = meta.starting_concept || meta.filename || '?';
  return c.length > 30 ? c.slice(0, 29) + '…' : c;
}

function rosterFocusKey() {
  var ae = document.activeElement;
  if (!ae || !ae.getAttribute) return null;
  var attrs = ['data-file', 'data-demo', 'data-solo'];
  for (var i = 0; i < attrs.length; i++) {
    var v = ae.getAttribute(attrs[i]);
    if (v !== null) return { attr: attrs[i], val: v };
  }
  if (ae.getAttribute('data-live') !== null) return { attr: 'data-live', val: '' };
  return null;
}
function rosterRestoreFocus(key) {
  if (!key) return;
  var sel = key.attr === 'data-live' ? 'input[data-live]' :
    '[' + key.attr + '="' + key.val.split('"').join('') + '"]';
  var again = rosterList.querySelector(sel);
  if (again && again.focus) { try { again.focus({ preventScroll: true }); } catch (e) {} }
}
function renderRoster() {
  if (!rosterList) return;
  var keepScroll = rosterList.scrollTop;
  var focusKey = rosterFocusKey();
  if (!serverUp && !layers.length) {
    rosterList.innerHTML = '<div class="empty">Contacting server…</div>';
    return;
  }
  if (!serverUp) {
    /* demo mode: rows for the stand-in clouds, fully toggleable */
    var dhtml = '<div class="empty">Server unreachable — demo clouds.</div>';
    layers.forEach(function (l) {
      dhtml += '<div class="jrow' + (l.on ? '' : ' off') + '">' +
        '<input type="checkbox" data-demo="' + esc(l.id) + '" ' + (l.on ? 'checked' : '') +
        ' aria-label="Toggle ' + esc(l.id) + '">' +
        '<span class="chip" style="background:' + l.color + '"></span>' +
        '<span class="meta"><span class="t">' + esc(l.label) + '</span>' +
        '<span class="s">' + esc(l.model) + ' · ' + l.entries.length + ' pts</span></span>' +
        '<button class="solo' + (soloId === l.id ? ' on' : '') + '" data-solo="' + esc(l.id) + '">solo</button>' +
        '</div>';
    });
    rosterList.innerHTML = dhtml;
    rosterList.scrollTop = keepScroll;
    rosterRestoreFocus(focusKey);
    rosterList.querySelectorAll('input[data-demo]').forEach(function (cb) {
      cb.addEventListener('change', function () {
        var l = layerById(cb.getAttribute('data-demo'));
        if (l) { l.on = cb.checked; renderRoster(); refreshVisibility(); }
      });
    });
    rosterList.querySelectorAll('button[data-solo]').forEach(function (b) {
      b.addEventListener('click', function () {
        var id = b.getAttribute('data-solo');
        soloId = (soloId === id) ? null : id;
        renderRoster();
        refreshVisibility();
      });
    });
    return;
  }
  if (!rosterMeta.length && !liveOn) {
    rosterList.innerHTML = '<div class="empty">No journals in archive.</div>';
    return;
  }
  var html = '';
  /* live row first */
  var live = layerById('live');
  html += '<div class="jrow' + (live && !live.on ? ' off' : '') + '">' +
    '<input type="checkbox" data-live="1" ' + (live && live.on ? 'checked' : '') +
    ' aria-label="Toggle live run">' +
    '<span class="chip" style="background:' + (live ? live.color : '#4cc2a8') + '"></span>' +
    '<span class="meta"><span class="t">● live run' + (live ? ' · ' + live.entries.length + ' pts' : '') +
    '</span><span class="s">auto pull, 5s refresh</span></span>' +
    (live ? '<button class="solo' + (soloId === 'live' ? ' on' : '') + '" data-solo="live">solo</button>' : '') +
    '</div>';
  var fq = '';
  try { fq = ($('roster-filter').value || '').toLowerCase(); } catch (e) {}
  var shown = rosterMeta.filter(function (m) {
    if (!fq) return true;
    return ((m.starting_concept || '') + ' ' + (m.model || '') + ' ' + (m.filename || ''))
      .toLowerCase().indexOf(fq) >= 0;
  });
  var more = shown.length > 24 ? '<div class="empty">' + (shown.length - 24) + ' more match — refine the filter.</div>' : '';
  shown.slice(0, 24).forEach(function (m, i) {
    var l = layerById(m.filename);
    var color = l ? l.color : PALETTE[i % PALETTE.length];
    var atCap = !l && layers.filter(function (k) { return k.id !== 'live'; }).length >= MAX_LAYERS;
    html += '<div class="jrow' + (l && !l.on ? ' off' : '') + '">' +
      '<input type="checkbox" data-file="' + esc(m.filename) + '" ' +
      (l && l.on ? 'checked' : '') + (atCap ? ' disabled title="overlay cap: 6"' : '') +
      ' aria-label="Toggle ' + esc(m.filename) + '">' +
      '<span class="chip" style="background:' + color + '"></span>' +
      '<span class="meta"><span class="t">' + esc(shortConcept(m)) + '</span>' +
      '<span class="s">' + esc(m.model || 'sim') + ' · ' + (m.step_count || 0) + ' steps</span></span>' +
      (l ? '<button class="solo' + (soloId === l.id ? ' on' : '') + '" data-solo="' + esc(l.id) + '">solo</button>' : '') +
      '</div>';
  });
  rosterList.innerHTML = html + more;
  rosterList.scrollTop = keepScroll;
  rosterRestoreFocus(focusKey);
  rosterList.querySelectorAll('input[data-file]').forEach(function (cb) {
    cb.addEventListener('change', function () { toggleJournal(cb.getAttribute('data-file'), cb.checked); });
  });
  var lv = rosterList.querySelector('input[data-live]');
  if (lv) lv.addEventListener('change', function () { setLive(lv.checked); });
  rosterList.querySelectorAll('button[data-solo]').forEach(function (b) {
    b.addEventListener('click', function () {
      var id = b.getAttribute('data-solo');
      soloId = (soloId === id) ? null : id;
      renderRoster();
      refreshVisibility();
    });
  });
}

function nextColor() {
  var used = {};
  layers.forEach(function (l) { used[l.color] = true; });
  for (var i = 0; i < PALETTE.length; i++) {
    if (!used[PALETTE[i]]) return PALETTE[i];
  }
  return PALETTE[layers.length % PALETTE.length];
}

function toggleJournal(filename, on) {
  var l = layerById(filename);
  if (l) {
    /* uncheck unloads (refetch is cheap and local), so layer counts and
       the overlay cap always mean what is on screen */
    if (on) { l.on = true; renderRoster(); refreshVisibility(); }
    else removeLayer(filename);
    renderRoster();
    return;
  }
  if (!on) return;
  var meta = null;
  rosterMeta.forEach(function (m) { if (m.filename === filename) meta = m; });
  fetchJson('/api/journal_file?name=' + encodeURIComponent(filename), 15000)
    .then(function (doc) {
      var entries = (doc.entries || []).map(normEntry);
      addLayer(filename, shortConcept(meta || {}), doc.model || (meta && meta.model) || 'sim',
        nextColor(), entries);
      renderRoster();
      tryFocusPending();
    })
    .catch(function (e) { showErr('load ' + filename + ': ' + (e.message || e)); });
}

function setLive(on) {
  liveOn = on;
  if (liveTimer) { clearInterval(liveTimer); liveTimer = 0; }
  if (!on) {
    if (layerById('live')) removeLayer('live');
    renderRoster();
    return;
  }
  var pull = function () {
    fetchJson('/api/journal', 12000).then(function (doc) {
      var entries = (doc.entries || []).map(normEntry);
      if (!entries.length) return;
      var l = layerById('live');
      var prev = {};
      if (l) l.entries.forEach(function (r) { prev[r.branch + ':' + r.step] = true; });
      addLayer('live', 'live run', doc.model || 'live', l ? l.color : nextColor(), entries);
      renderRoster();
      if (probeWatch) {
        var r2 = probeWatch.r * probeWatch.r, fresh = [];
        entries.forEach(function (r) {
          if (prev[r.branch + ':' + r.step]) return;
          var dx = r.x - probeWatch.x, dy = r.y - probeWatch.y;
          if (dx * dx + dy * dy <= r2) fresh.push(r);
        });
        if (fresh.length) probeStrike(fresh);
      }
    }).catch(function () { /* keep last live frame; badge shows archive */ });
  };
  pull();
  liveTimer = setInterval(pull, LIVE_MS);
  renderRoster();
}

/* ============ selection / picking ============ */

var raycaster = new THREE.Raycaster();
var pointerNDC = new THREE.Vector2();
var downXY = null;

function pickAt(cx, cy) {
  var r = canvas.getBoundingClientRect();
  pointerNDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointerNDC, camera);
  var targets = [];
  layers.forEach(function (l) {
    if (!layerVisible(l) || !l.proxy) return;
    targets.push(l.proxy);
  });
  if (!targets.length) return null;
  var hits = raycaster.intersectObjects(targets, false);
  if (!hits.length) return null;
  var h = hits[0];
  for (var i = 0; i < layers.length; i++) {
    var l = layers[i];
    if (h.object === l.points || h.object === l.goldMesh || h.object === l.proxy) {
      var recIdx = h.object.userData.recIdx[h.instanceId || 0];
      return { layer: l, rec: l.entries[recIdx] };
    }
  }
  return null;
}

function showSelection(sel) {
  selected = sel;
  var card = $('detail');
  if (!sel) {
    card.hidden = true;
    selGroup.visible = false;
    return;
  }
  selGroup.visible = true;
  selGroup.position.copy(sel.rec._w || worldOf(sel.rec));
  $('d-journal').textContent = sel.layer.label + ' (' + sel.layer.model + ')';
  $('d-bs').textContent = 'b' + sel.rec.branch + ' · s' + sel.rec.step;
  $('d-nov').textContent = sel.rec.nov.toFixed(3);
  $('d-coh').textContent = sel.rec.coh.toFixed(1);
  $('d-gold').innerHTML = sel.rec.gold ? '<span class="goldtag">★ gold</span>' : '—';
  $('d-text').textContent = sel.rec.text || '(no claim text in this journal)';
  card.hidden = false;
  card.classList.remove('shut');
}
function clearSelection() { showSelection(null); }

var probeLongTimer = 0, probeLongFired = false, probeLongXY = null;
function probeLongCancel() {
  if (probeLongTimer) { clearTimeout(probeLongTimer); probeLongTimer = 0; }
  probeLongXY = null;
}
canvas.addEventListener('pointerdown', function (ev) {
  downXY = [ev.clientX, ev.clientY];
  /* long-press plants a probe: the touch equivalent of alt+click */
  probeLongFired = false;
  probeLongXY = [ev.clientX, ev.clientY];
  probeLongTimer = setTimeout(function () {
    probeLongTimer = 0;
    if (!probeLongXY) return;
    probeLongFired = true;
    placeProbeAt(probeLongXY[0], probeLongXY[1]);
  }, 600);
});
canvas.addEventListener('pointermove', function (ev) {
  if (!probeLongXY) return;
  var dx = ev.clientX - probeLongXY[0], dy = ev.clientY - probeLongXY[1];
  if (dx * dx + dy * dy > 100) probeLongCancel();
});
canvas.addEventListener('pointercancel', probeLongCancel);
canvas.addEventListener('pointerup', function (ev) {
  if (!downXY) { probeLongCancel(); return; }
  var dx = ev.clientX - downXY[0], dy = ev.clientY - downXY[1];
  downXY = null;
  probeLongCancel();
  if (probeLongFired) { probeLongFired = false; return; }
  if (dx * dx + dy * dy > 36) return;   /* was a drag, not a tap */
  if (ev.altKey) { placeProbeAt(ev.clientX, ev.clientY); return; }
  if (flyMode) return;                   /* fly uses drag-look; no tap select */
  var sh = shapePickAt(ev.clientX, ev.clientY);
  if (sh) {
    if (sh.kind === 'loop') selectShapeStop('loop', sh.i);
    else selectShapeStop('void');
    return;
  }
  var sel = pickAt(ev.clientX, ev.clientY);
  /* touch double-tap plants a probe; mouse keeps dblclick-to-fly.
     window is generous: event dispatch can lag under render load */
  if (ev.pointerType === 'touch') {
    var now = performance.now();
    if (lastTap && now - lastTap.t < 700) {
      var tdx = ev.clientX - lastTap.x, tdy = ev.clientY - lastTap.y;
      if (tdx * tdx + tdy * tdy < 625) {
        lastTap = null;
        placeProbeAt(ev.clientX, ev.clientY);
        return;
      }
    }
    lastTap = { t: now, x: ev.clientX, y: ev.clientY };
  }
  if (measureMode && sel) measureTap(sel);
  showSelection(sel);
});
var lastTap = null;
var lastProbePlant = 0;
canvas.addEventListener('dblclick', function (ev) {
  if (performance.now() - lastProbePlant < 500) return;   /* just planted: no fly */
  var sel = pickAt(ev.clientX, ev.clientY);
  if (sel) { showSelection(sel); flyTo(sel.rec._w || worldOf(sel.rec)); }
});
$('detail-close').addEventListener('click', clearSelection);
$('d-flyto').addEventListener('click', function () {
  if (selected) flyTo(selected.rec._w || worldOf(selected.rec));
});
$('d-dash').addEventListener('click', function () {
  if (!selected) return;
  var u = '/?finding=' + selected.rec.branch + ':' + selected.rec.step;
  if (/\.json$/i.test(selected.layer.id || '')) {
    u = '/?journal=' + encodeURIComponent(selected.layer.id) +
      '&finding=' + selected.rec.branch + ':' + selected.rec.step;
  }
  window.open(u, '_blank', 'noopener');
});

/* ============ camera: orbit / fly / fly-to tween ============ */

var flyMode = false;
var flyYaw = 0, flyPitch = -0.3, flySpeed = 4.5;
var keysDown = {};
var tweens = [];

function setFly(on) {
  if (tour) stopTour();
  flyMode = on;
  orbit.enabled = !on;
  $('btn-fly').classList.toggle('on', on);
  $('btn-orbit').classList.toggle('on', !on);
  $('btn-mode').textContent = on ? 'Fly: on' : 'Fly: off';
  $('btn-mode').classList.toggle('on', on);
  if (on) {
    var e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    flyYaw = e.y; flyPitch = e.x;
  } else {
    orbit.target.copy(HOME_TGT);
    orbit.update();
  }
  updateHud();
}

function flyTo(target) {
  stopTour();
  var fromP = camera.position.clone();
  var dir = camera.position.clone().sub(target);
  if (dir.length() < 0.001) dir.set(1, 0.6, 1);
  dir.normalize();
  var toP = target.clone().add(dir.multiplyScalar(4.5)).add(new THREE.Vector3(0, 1.6, 0));
  var fromT = orbit.target.clone();
  tweens.push({ t: 0, dur: 1.2, fromP: fromP, toP: toP, fromT: fromT, toT: target.clone() });
  if (flyMode) setFly(false);
}

function stepTweens(dt) {
  if (!tweens.length) return;
  var tw = tweens[0];
  tw.t += dt / tw.dur;
  var k = clamp(tw.t, 0, 1);
  var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  camera.position.lerpVectors(tw.fromP, tw.toP, e);
  orbit.target.lerpVectors(tw.fromT, tw.toT, e);
  orbit.update();
  if (k >= 1) tweens.shift();
}

/* fly-mode drag look (works with pointer capture + touch) */
var lookDrag = null;
canvas.addEventListener('pointerdown', function (ev) {
  if (!flyMode) return;
  lookDrag = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  canvas.setPointerCapture(ev.pointerId);
});
canvas.addEventListener('pointermove', function (ev) {
  if (!lookDrag || ev.pointerId !== lookDrag.id) return;
  var dx = ev.clientX - lookDrag.x, dy = ev.clientY - lookDrag.y;
  lookDrag.x = ev.clientX; lookDrag.y = ev.clientY;
  if (Math.abs(dx) > 200 || Math.abs(dy) > 200) return;  /* bogus spike guard */
  flyYaw -= dx * 0.002;
  flyPitch = clamp(flyPitch - dy * 0.002, -1.45, 1.45);
  camera.quaternion.setFromEuler(new THREE.Euler(flyPitch, flyYaw, 0, 'YXZ'));
});
window.addEventListener('pointerup', function () { lookDrag = null; });
canvas.addEventListener('wheel', function (ev) {
  if (!flyMode || tour) return;
  flySpeed = clamp(flySpeed * (ev.deltaY > 0 ? 0.87 : 1.15), 1, 40);
  ev.preventDefault();
}, { passive: false });

function stepFly(dt) {
  var boost = (keysDown['ShiftLeft'] || keysDown['ShiftRight']) ? 4 : 1;
  var v = flySpeed * boost * dt;
  var fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  var right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  var mv = new THREE.Vector3();
  if (keysDown['KeyW'] || keysDown['ArrowUp']) mv.add(fwd);
  if (keysDown['KeyS'] || keysDown['ArrowDown']) mv.sub(fwd);
  if (keysDown['KeyD'] || keysDown['ArrowRight']) mv.add(right);
  if (keysDown['KeyA'] || keysDown['ArrowLeft']) mv.sub(right);
  if (keysDown['KeyE']) mv.y += 1;
  if (keysDown['KeyQ']) mv.y -= 1;
  if (mv.lengthSq() > 0) {
    mv.normalize().multiplyScalar(v);
    camera.position.add(mv);
    camera.position.y = clamp(camera.position.y, 0.2, 80);
  }
}

/* ============ guided tours ============ */

var tour = null;   /* {curve, len, t, dur, label, stops} */
var tourRead = $('tour-read');

function tourCounts() {
  var cut = stepCutoff(), gold = 0, branches = {};
  layers.forEach(function (l) {
    if (!layerVisible(l)) return;
    l.entries.forEach(function (r) {
      if (r.step > cut) return;
      if (r.gold) gold++;
      branches[l.id + ':' + r.branch] = true;
    });
  });
  return { gold: gold, fronts: Object.keys(branches).length };
}
function updateTourButtons() {
  if (tour) return;   /* mid-tour: leave Stop reachable, starts queued after */
  var c = tourCounts();
  var g = $('btn-tour-gold'), f = $('btn-tour-front');
  g.disabled = c.gold < 2;
  f.disabled = c.fronts < 2;
  g.title = c.gold < 2 ? 'Gold run needs 2+ visible gold strikes' : 'Cinematic flight through every gold strike';
  f.title = c.fronts < 2 ? 'Frontiers needs 2+ visible branches' : 'Visit each branch frontier';
  var d = $('btn-tour-doc');
  var hasEnt = layers.some(function (l) { return layerVisible(l) && l.entries.length; });
  d.disabled = !hasEnt;
  d.title = hasEnt
    ? 'Auto-directed narrated flight: survey, gold, loop, void, summit'
    : 'Documentary needs a visible journal';
}

function collectWaypoints(kind) {
  var pts = [];
  var cut = stepCutoff();
  layers.forEach(function (l) {
    if (!layerVisible(l)) return;
    if (kind === 'gold') {
      l.entries.forEach(function (r) {
        if (r.gold && r.step <= cut) pts.push({ w: r._w || worldOf(r), step: r.step });
      });
    } else {
      var byB = {};
      l.entries.forEach(function (r) {
        if (r.step > cut) return;
        if (!byB[r.branch] || r.step > byB[r.branch].step) byB[r.branch] = r;
      });
      Object.keys(byB).forEach(function (b) {
        pts.push({ w: byB[b]._w || worldOf(byB[b]), step: byB[b].step });
      });
    }
  });
  pts.sort(function (a, b) { return a.step - b.step; });
  /* viewpoint per stop: above the point and pushed outward from the cloud
     core, so the camera looks across the strike, never up into the void */
  return pts.slice(0, 40).map(function (p) {
    var out = new THREE.Vector3(p.w.x, 0, p.w.z);
    if (out.length() < 0.5) out.set(1, 0, 0.4);
    out.normalize().multiplyScalar(3.0);
    var view = p.w.clone().add(new THREE.Vector3(out.x, 2.6, out.z));
    view.y = Math.max(view.y, terClearance(view.x, view.z) + 1.5);
    return {
      view: view,
      gaze: p.w.clone().add(new THREE.Vector3(0, 0.5, 0))
    };
  });
}

function startTour(kind) {
  stopTour();
  stopDoc();
  if (flyMode) setFly(false);
  var wps = collectWaypoints(kind);
  if (wps.length < 2) {
    tourRead.textContent = kind === 'gold' ? 'no gold in view' : 'need 2+ frontiers';
    setTimeout(function () { if (!tour) tourRead.textContent = ''; }, 2500);
    return;
  }
  /* glide through the viewpoints while gazing at each stop in turn */
  startPathTour(
    wps.map(function (s) { return s.view; }),
    wps.map(function (s) { return s.gaze; }),
    kind === 'gold' ? 'gold' : 'frontier', 2.0);
}

function stopTour() {
  if (!tour) return;
  tour = null;
  setTourLine(null);
  tourRead.textContent = '';
  stopDoc();   /* after the early return: beat chaining bypasses stopTour */
  $('btn-tour-stop').disabled = true;
  if (!flyMode) {
    orbit.target.copy(HOME_TGT);
    orbit.enabled = true;
    orbit.update();
  }
  updateHud();
  updateTourButtons();
}

var tourPos = new THREE.Vector3(), tourLook = new THREE.Vector3();
function stepTour(dt) {
  if (!tour) return;
  tour.t += dt / tour.dur;
  var k = clamp(tour.t, 0, 1);
  tour.curve.getPointAt(k, tourPos);
  camera.position.copy(tourPos);
  if (terGroup.visible && terShown) {
    /* backstop: curve sag between lifted viewpoints can still dip into rock */
    var floor = terClearance(tourPos.x, tourPos.z) + 0.8;
    if (camera.position.y < floor) camera.position.y = floor;
  }
  var idx = Math.min(tour.n, Math.floor(k * tour.n) + 1);
  var want = tour.stops[Math.min(tour.n - 1, Math.floor(k * tour.n))];
  tour.gaze.lerp(want, 1 - Math.exp(-3 * dt));
  camera.lookAt(tour.gaze);
  tourLook.copy(tour.gaze);
  tourRead.textContent = docActive
    ? ('act ' + (docIdx + 1) + '/' + docBeats.length + ' · ' + idx + '/' + tour.n)
    : (tour.label + ' ' + idx + '/' + tour.n);
  if (k >= 1) {
    if (docActive) {
      /* chain the next act: bypass stopTour so the doc survives */
      tour = null;
      setTourLine(null);
      docNext();
    } else {
      stopTour();
      orbit.target.copy(tourLook);
      orbit.update();
    }
  }
}

/* ============ terrain: KDE mountains + contours + gold halos ============ */

var TER_N = 64;            /* grid cells per side over map 0..100 */
var TER_STAGES = 12;       /* timeline growth stages */
var TER_H = 2.4;           /* max mountain height */
var terGroup = new THREE.Group();
terGroup.visible = false;
scene.add(terGroup);
var terMesh = null, terContourLines = null;
var terStageGrids = {};    /* stageIdx -> normalized Float32Array */
var terStageKey = '';
var terShown = null;       /* displayed grid (blend source) */
var terTarget = null;      /* blend destination */
var terBlend = 1;
var terFullMax = 1;
var terHaloMat = new THREE.MeshBasicMaterial({
  color: 0xffd34d, transparent: true, opacity: 0.3,
  blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
});
var TER_RAMP = [
  [0.0, new THREE.Color(0x0d1b22)], [0.35, new THREE.Color(0x1f6f5f)],
  [0.65, new THREE.Color(0xc9a86a)], [1.0, new THREE.Color(0xffe9b8)]
];
function terColor(h, out) {
  for (var i = 1; i < TER_RAMP.length; i++) {
    if (h <= TER_RAMP[i][0]) {
      var t = (h - TER_RAMP[i - 1][0]) / (TER_RAMP[i][0] - TER_RAMP[i - 1][0]);
      out.copy(TER_RAMP[i - 1][1]).lerp(TER_RAMP[i][1], clamp(t, 0, 1));
      return out;
    }
  }
  return out.copy(TER_RAMP[TER_RAMP.length - 1][1]);
}

function terCacheKey() {
  var parts = [];
  layers.forEach(function (l) {
    if (layerVisible(l)) parts.push(l.id + ':' + l.entries.length);
  });
  return parts.join('|') + '#' + maxStepAll;
}

function terComputeStage(stage) {
  var cut = Math.round(maxStepAll * (stage + 1) / TER_STAGES);
  var pts = [];
  layers.forEach(function (l) {
    if (!layerVisible(l)) return;
    for (var i = 0; i < l.entries.length; i++) pts.push(l.entries[i]);
  });
  return new Float32Array(MM_KDE.splat(pts, TER_N + 1, 5, false, cut));
}

function terGridFor(stage) {
  var key = terCacheKey();
  if (key !== terStageKey) { terStageGrids = {}; terStageKey = key; terFullMax = 1; }
  if (!terStageGrids[TER_STAGES - 1]) {
    var full = terComputeStage(TER_STAGES - 1);
    var mx = 0;
    for (var i = 0; i < full.length; i++) if (full[i] > mx) mx = full[i];
    terFullMax = Math.max(mx, 1e-6);
    terStageGrids[TER_STAGES - 1] = full;
  }
  if (!terStageGrids[stage]) terStageGrids[stage] = terComputeStage(stage);
  return terStageGrids[stage];
}

function terHeightAt(gx, gy) {
  if (!terShown) return 0;
  var n = TER_N + 1;
  gx = clamp(gx, 0, TER_N - 0.001); gy = clamp(gy, 0, TER_N - 0.001);
  var ix = Math.floor(gx), iy = Math.floor(gy);
  var fx = gx - ix, fy = gy - iy;
  var a = terShown[iy * n + ix] / terFullMax, b = terShown[iy * n + ix + 1] / terFullMax;
  var c = terShown[(iy + 1) * n + ix] / terFullMax, d = terShown[(iy + 1) * n + ix + 1] / terFullMax;
  return clamp((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy, 0, 1) * TER_H;
}

/* world (x,z) -> terrain surface height; 0 when terrain is off */
function terClearance(x, z) {
  if (!terGroup.visible || !terShown) return 0;
  return terHeightAt((x / 16 + 0.5) * TER_N, (0.5 + z / 16) * TER_N);
}

/* lift every viewpoint above the mountainside so tours never clip rock */
function liftViews(views, margin) {
  if (!terGroup.visible || !terShown) return views;
  var m = margin || 1.5;
  views.forEach(function (v) {
    v.y = Math.max(v.y, terClearance(v.x, v.z) + m);
  });
  return views;
}

function terBuildMesh() {
  var geo = new THREE.PlaneGeometry(16, 16, TER_N, TER_N);
  geo.rotateX(-Math.PI / 2);
  var count = geo.getAttribute('position').count;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  var mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 });
  terMesh = new THREE.Mesh(geo, mat);
  terMesh.position.y = 0.02;
  terMesh.receiveShadow = true;
  terMesh.frustumCulled = false;
  terGroup.add(terMesh);
}

var terTmpC = new THREE.Color();
function terPaintGrid(grid) {
  if (!terMesh) terBuildMesh();
  var pos = terMesh.geometry.getAttribute('position');
  var col = terMesh.geometry.getAttribute('color');
  var n = TER_N + 1;
  for (var iy = 0; iy < n; iy++) {
    for (var ix = 0; ix < n; ix++) {
      /* PlaneGeometry rows run y=-8..+8; after rotateX(-90deg) row iy sits
         at world z=(.5-iy/TER_N)*16, so vertex (ix,iy) samples the flipped
         grid row (TER_N-iy) to match the cloud's (x-50)*S mapping. */
      var vi = iy * n + ix;
      var h = clamp(grid[(TER_N - iy) * n + ix] / terFullMax, 0, 1);
      pos.setY(vi, 0.02 + h * TER_H);
      terColor(h, terTmpC);
      col.setXYZ(vi, terTmpC.r, terTmpC.g, terTmpC.b);
    }
  }
  pos.needsUpdate = true;
  col.needsUpdate = true;
  terMesh.geometry.computeVertexNormals();
}

/* marching squares iso-contours, lifted just off the surface */
function terBuildContours(grid) {
  if (terContourLines) {
    terGroup.remove(terContourLines);
    terContourLines.geometry.dispose();
    terContourLines.material.dispose();
    terContourLines = null;
  }
  var levels = [0.12, 0.25, 0.4, 0.55, 0.7, 0.85];
  var n = TER_N + 1, verts = [];
  function gx(ix, iy) { return clamp(grid[iy * n + ix] / terFullMax, 0, 1); }
  function wx(ix) { return (ix / TER_N - 0.5) * 16; }
  function wz(iy) { return (iy / TER_N - 0.5) * 16; }
  levels.forEach(function (lv) {
    for (var iy = 0; iy < TER_N; iy++) {
      for (var ix = 0; ix < TER_N; ix++) {
        var a = gx(ix, iy) - lv, b = gx(ix + 1, iy) - lv;
        var c = gx(ix + 1, iy + 1) - lv, d = gx(ix, iy + 1) - lv;
        var code = (a > 0 ? 8 : 0) | (b > 0 ? 4 : 0) | (c > 0 ? 2 : 0) | (d > 0 ? 1 : 0);
        if (code === 0 || code === 15) continue;
        var x0 = wx(ix), x1 = wx(ix + 1), z0 = wz(iy), z1 = wz(iy + 1);
        function edge(p, q, xap, zap, xbp, zbp) {
          var t = p / (p - q);
          return [xap + (xbp - xap) * t, zap + (zbp - zap) * t];
        }
        var T = edge(a, b, x0, z0, x1, z0), R = edge(b, c, x1, z0, x1, z1);
        var B = edge(d, c, x0, z1, x1, z1), L = edge(a, d, x0, z0, x0, z1);
        function seg(p, q) {
          verts.push(p[0], lv * TER_H + 0.06, p[1], q[0], lv * TER_H + 0.06, q[1]);
        }
        switch (code) {
          case 1: case 14: seg(L, B); break;
          case 2: case 13: seg(B, R); break;
          case 3: case 12: seg(L, R); break;
          case 4: case 11: seg(T, R); break;
          case 5: seg(T, L); seg(B, R); break;
          case 6: case 9: seg(T, B); break;
          case 7: case 8: seg(T, L); break;
          case 10: seg(T, R); seg(L, B); break;
        }
      }
    }
  });
  if (!verts.length) return;
  var cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts), 3));
  terContourLines = new THREE.LineSegments(cg, new THREE.LineBasicMaterial({
    color: 0xd9c08a, transparent: true, opacity: 0.45
  }));
  terContourLines.frustumCulled = false;
  terGroup.add(terContourLines);
}

function terBuildHalos(cut) {
  terGroup.children.slice().forEach(function (o) {
    if (o.userData.halo) {
      terGroup.remove(o);
      o.geometry.dispose();
    }
  });
  if (!terShown) return;
  layers.forEach(function (l) {
    if (!layerVisible(l)) return;
    l.entries.forEach(function (r) {
      if (!r.gold || r.step > cut) return;
      var gx = (r.x / 100) * TER_N, gy = (r.y / 100) * TER_N;
      var m = new THREE.Mesh(new THREE.CircleGeometry(0.5, 24), terHaloMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((r.x - 50) * SCALE, terHeightAt(gx, gy) + 0.09, (r.y - 50) * SCALE);
      m.userData.halo = true;
      terGroup.add(m);
    });
  });
}

var terStage = -1;
function terSetStage(stage, force) {
  stage = clamp(stage, 0, TER_STAGES - 1);
  if (stage === terStage && !force) return;
  terStage = stage;
  var grid = terGridFor(stage);
  if (!terShown) {
    terShown = grid.slice();
    terPaintGrid(terShown);
    terBuildContours(grid);
  } else {
    terTarget = grid;
    terBlend = 0;
    terBuildContours(grid);
  }
  terBuildHalos(Math.round(maxStepAll * (stage + 1) / TER_STAGES));
}

function terStepBlend(dt) {
  if (!terTarget || terBlend >= 1) return;
  terBlend = Math.min(1, terBlend + dt * 2.5);
  var n = terShown.length;
  for (var i = 0; i < n; i++) {
    terShown[i] += (terTarget[i] - terShown[i]) * Math.min(1, dt * 4);
  }
  if (terBlend >= 1) terShown.set(terTarget);
  terPaintGrid(terShown);
}

/* ============ flow: exploration currents along branch trails ============ */

var FLOW_MAX = 1600;
var flowGroup = new THREE.Group();
scene.add(flowGroup);
var flowAttr = null;
var flowParts = [];   /* {pts:[Vector3], recs:[rec], u, speed} */
(function buildFlowPoints() {
  var geo = new THREE.BufferGeometry();
  var arr = new Float32Array(FLOW_MAX * 3);
  for (var i = 0; i < FLOW_MAX; i++) arr[i * 3 + 1] = -10;
  flowAttr = new THREE.BufferAttribute(arr, 3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', flowAttr);
  var mat = new THREE.PointsMaterial({
    color: 0xffe6b0, size: 0.13,
    map: softSprite('rgba(255,255,255,1)', 'rgba(255,255,255,0)'),
    transparent: true, opacity: 0.85, depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  var pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  flowGroup.add(pts);
})();

var flowRnd = mulberry32(4242);
function rebuildFlow() {
  flowParts = [];
  var trails = [];
  layers.forEach(function (l) {
    if (!layerVisible(l) || !l.trailGroup) return;
    l.trailGroup.children.forEach(function (line) {
      var recs = line.userData.recs;
      if (recs && recs.length >= 2) trails.push(recs);
    });
  });
  var segs = 0;
  trails.forEach(function (r) { segs += r.length - 1; });
  if (!segs) return;
  trails.forEach(function (recs) {
    var k = Math.max(1, Math.round(FLOW_MAX * (recs.length - 1) / segs));
    var pts = recs.map(function (r) { return (r._w || worldOf(r)).clone(); });
    for (var i = 0; i < k && flowParts.length < FLOW_MAX; i++) {
      flowParts.push({ pts: pts, recs: recs, u: flowRnd(), speed: 1 / (4 + flowRnd() * 3) });
    }
  });
}

var flowV = new THREE.Vector3();
function stepFlow(dt) {
  if (!flowGroup.visible || !flowParts.length) return;
  var cut = stepCutoff();
  var n = flowAttr.count;
  for (var i = 0; i < n; i++) {
    var p = flowParts[i];
    if (!p) { flowAttr.setY(i, -10); continue; }
    p.u += dt * p.speed;
    if (p.u >= 1) p.u -= 1;
    var last = p.pts.length - 1;
    var f = p.u * last, ix = Math.floor(f), fr = f - ix;
    if (ix >= last) { ix = last - 1; fr = 1; }
    if (p.recs[ix].step > cut) { flowAttr.setY(i, -10); continue; }
    flowV.copy(p.pts[ix]).lerp(p.pts[ix + 1], fr);
    flowAttr.setXYZ(i, flowV.x, flowV.y + 0.05, flowV.z);
  }
  flowAttr.needsUpdate = true;
}

/* ============ shape: loops / void / basins draped over the space ============ */

var shapeGroup = new THREE.Group();
scene.add(shapeGroup);
var shapeLayerId = '';
var shapeCache = null;   /* {loops, px, py, bi, si, void:{x,y,r}|null, merge:{basin}|null, label} */
var shapeRings = [];     /* {mesh, center} per loop */
var shapeVoidMesh = null;
var shapeBeacons = [];
var shapeBasinsOn = false;
var LOOP_PALETTE = [0xffd34d, 0xff7ab8, 0x7af2ff, 0xb6ff7a, 0xff9a5a, 0x7dd3fc];
var BASIN_PALETTE = ['#f43f5e', '#2dd4bf', '#fbbf24', '#38bdf8', '#a3e635', '#fb923c'];
var shapeNote = $('shape-note');

function shapeSay(msg) { if (shapeNote) shapeNote.textContent = msg; }

function shapeLayer() { return shapeLayerId ? layerById(shapeLayerId) : null; }

function shapeWorld(x, y, nov) {
  return new THREE.Vector3(
    (x - 50) * SCALE,
    0.3 + elevOf({ nov: num(nov, 0.5), z: 50, coh: 5, dens: 0.5 }) * ELEV,
    (y - 50) * SCALE);
}

function entryKeyMap(l) {
  var m = {};
  if (!l) return m;
  l.entries.forEach(function (r) { m[r.branch + ':' + r.step] = r; });
  return m;
}

function clearShapeMeshes() {
  shapeRings = [];
  shapeVoidMesh = null;
  shapeBeacons = [];
  while (shapeGroup.children.length) {
    var o = shapeGroup.children.pop();
    shapeGroup.remove(o);
    o.traverse(function (c) {
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    });
  }
}

function buildRings(l, keymap, c) {
  var show = $('shape-loops').checked;
  (c.loops || []).forEach(function (members, li) {
    if (!members || members.length < 3) return;
    /* member sample idx -> layer entry (exact) or pseudo point */
    var pts = [];
    members.forEach(function (mi) {
      if (mi < 0 || mi >= c.px.length) return;
      var rec = keymap ? keymap[c.bi[mi] + ':' + c.si[mi]] : null;
      pts.push(rec ? (rec._w || worldOf(rec)).clone() : shapeWorld(c.px[mi], c.py[mi], (c.pnov || [])[mi]));
    });
    if (pts.length < 3) return;
    pts.forEach(function (p) { p.y += 0.35; });
    var center = new THREE.Vector3();
    pts.forEach(function (p) { center.add(p); });
    center.multiplyScalar(1 / pts.length);
    var curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.6);
    var geo = new THREE.TubeGeometry(curve, Math.max(24, pts.length * 8), 0.07, 8, true);
    var mat = new THREE.MeshStandardMaterial({
      color: 0x201a08, emissive: LOOP_PALETTE[li % LOOP_PALETTE.length],
      emissiveIntensity: 1.6, roughness: 0.4
    });
    var tube = new THREE.Mesh(geo, mat);
    tube.userData.shapeLoop = li;
    tube.visible = show;
    shapeGroup.add(tube);
    shapeRings.push({ mesh: tube, center: center, members: pts });
  });
}

function buildVoidMesh(c) {
  if (!c.void) return;
  var show = $('shape-void').checked;
  var v = c.void;
  var center = new THREE.Vector3((v.x - 50) * SCALE, 2.6, (v.y - 50) * SCALE);
  var r = Math.max(0.8, v.r * SCALE);
  var g = new THREE.Group();
  var wire = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 16),
    new THREE.MeshBasicMaterial({ color: 0x4cc2a8, wireframe: true, transparent: true, opacity: 0.5 }));
  wire.userData.shapeVoid = true;
  g.add(wire);
  var shell = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 16),
    new THREE.MeshBasicMaterial({
      color: 0x4cc2a8, transparent: true, opacity: 0.07, depthWrite: false
    }));
  shell.userData.shapeVoid = true;
  g.add(shell);
  g.position.copy(center);
  g.visible = show;
  shapeGroup.add(g);
  shapeVoidMesh = { group: g, center: center, r: r };
}

function nearestSampleBasin(l, c, r) {
  var best = 0, bd = Infinity;
  for (var i = 0; i < c.px.length; i++) {
    var dx = c.px[i] - r.x, dy = c.py[i] - r.y;
    var d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return (c.merge && c.merge.basin) ? c.merge.basin[best] : 0;
}

function restorePointColors(l) {
  if (!l || !l.points) return;
  var base = new THREE.Color(l.color);
  var idx = l.points.userData.recIdx;
  for (var k = 0; k < idx.length; k++) {
    tmpColor.copy(base).multiplyScalar(0.45 + 0.75 * clamp(l.entries[idx[k]].nov, 0, 1));
    l.points.setColorAt(k, tmpColor);
  }
  if (l.points.instanceColor) l.points.instanceColor.needsUpdate = true;
}

function applyBasinTint(l, c, on) {
  shapeBasinsOn = on;
  if (!l || !l.points) return;
  if (!on || !c || !c.merge) { restorePointColors(l); return; }
  var basins = {};
  c.merge.basin.forEach(function (b) { basins[b] = true; });
  var ids = Object.keys(basins);
  var colormap = {};
  ids.forEach(function (id, k) { colormap[id] = new THREE.Color(BASIN_PALETTE[k % BASIN_PALETTE.length]); });
  var idx = l.points.userData.recIdx;
  for (var k = 0; k < idx.length; k++) {
    var b = nearestSampleBasin(l, c, l.entries[idx[k]]);
    l.points.setColorAt(k, colormap[b] || tmpColor.set(0x888888));
  }
  if (l.points.instanceColor) l.points.instanceColor.needsUpdate = true;
}

function buildBeacons(l, keymap, c) {
  if (!c.merge || !shapeBasinsOn) return;
  var seen = {};
  c.merge.basin.forEach(function (b) { seen[b] = true; });
  Object.keys(seen).forEach(function (bk, k) {
    var pk = parseInt(bk, 10);
    if (pk < 0 || pk >= c.px.length) return;
    var rec = keymap ? keymap[c.bi[pk] + ':' + c.si[pk]] : null;
    var p = rec ? (rec._w || worldOf(rec)).clone() : shapeWorld(c.px[pk], c.py[pk], 0.8);
    var col = new THREE.Color(BASIN_PALETTE[k % BASIN_PALETTE.length]);
    var beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.16, 4.2, 10, 1, true),
      new THREE.MeshBasicMaterial({
        color: col, transparent: true, opacity: 0.4,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
      }));
    beam.position.set(p.x, p.y + 2.0, p.z);
    shapeGroup.add(beam);
    var cap = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.22),
      new THREE.MeshStandardMaterial({ color: 0x111111, emissive: col, emissiveIntensity: 1.6 }));
    cap.position.set(p.x, p.y + 4.2, p.z);
    shapeGroup.add(cap);
    shapeBeacons.push(beam, cap);
  });
}

function renderShapeFromCache() {
  clearShapeMeshes();
  var c = shapeCache;
  if (!c) { fillShapePicker(); return; }
  var l = shapeLayer();
  var keymap = l ? entryKeyMap(l) : null;
  if (c.kind === 'handoff') keymap = null;
  buildRings(l, keymap, c);
  buildVoidMesh(c);
  if (l && shapeBasinsOn) {
    applyBasinTint(l, c, true);
    buildBeacons(l, keymap, c);
  }
  var nl = shapeRings.length;
  var parts = [];
  if (nl) parts.push(nl + ' loop' + (nl === 1 ? '' : 's'));
  if (c.void) parts.push('void r=' + c.void.r.toFixed(1));
  if (c.merge) {
    var nb = {};
    c.merge.basin.forEach(function (b) { nb[b] = true; });
    var nbn = Object.keys(nb).length;
    parts.push(nbn + ' basin' + (nbn === 1 ? '' : 's'));
  }
  shapeSay(parts.length ? (c.label + ': ' + parts.join(' · ')) : (c.label + ': no loops, void, or basins'));
  var vis = !l || layerVisible(l);
  shapeGroup.visible = vis;
  fillShapePicker();
}

function fillShapePicker() {
  var sel = $('shape-pick');
  if (!sel) return;
  var html = '<option value="">—</option>';
  shapeRings.forEach(function (r, i) {
    html += '<option value="loop:' + i + '">Loop ' + (i + 1) + '</option>';
  });
  if (shapeCache && shapeCache.void) html += '<option value="void">Void chamber</option>';
  sel.innerHTML = html;
  /* auto-pick the first stop so Fly there works immediately; the button
     stays disabled while no stop is picked (never a dead click) */
  if (!sel.value && sel.options.length > 1) sel.value = sel.options[1].value;
  if (sel.value === 'void') selectShapeStopSilent('void');
  else if (sel.value.indexOf('loop:') === 0) selectShapeStopSilent('loop', parseInt(sel.value.slice(5), 10));
  $('shape-fly').disabled = !sel.value;
  updateProbeButton();
}

function selectShapeStopSilent(kind, i) {
  if (kind === 'loop') {
    shapeRings.forEach(function (q, k) {
      q.mesh.material.emissiveIntensity = (k === i) ? 2.6 : 1.6;
    });
  }
}

function shapeLayerSig() { return layers.map(function (l) { return l.id; }).join(','); }
var shapeSigSeen = null;
function refreshShapeLayerOptions() {
  var sel = $('shape-layer');
  if (!sel) return;
  var sig = shapeLayerSig();
  if (sig === shapeSigSeen) return;
  shapeSigSeen = sig;
  var html = '<option value="">— none —</option>';
  layers.forEach(function (l) {
    html += '<option value="' + esc(l.id) + '"' + (l.id === shapeLayerId ? ' selected' : '') + '>' +
      esc(shortLabel(l.label)) + '</option>';
  });
  sel.innerHTML = html;
}

function demoShapeFor(l) {
  /* deterministic stand-in topology for offline demo layers */
  var seed = 0;
  for (var i = 0; i < l.id.length; i++) seed = (seed * 31 + l.id.charCodeAt(i)) >>> 0;
  var rnd = mulberry32(seed);
  var cx = 0, cy = 0;
  l.entries.forEach(function (r) { cx += r.x; cy += r.y; });
  cx /= Math.max(1, l.entries.length); cy /= Math.max(1, l.entries.length);
  var ring = [];
  for (var k = 0; k < 9; k++) {
    var a = (k / 9) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * 14, cy + Math.sin(a) * 11, 0.4 + rnd() * 0.4]);
  }
  return {
    kind: 'demo', label: l.label, loops: [ring.map(function (p, i) { return i; })],
    px: ring.map(function (p) { return p[0]; }),
    py: ring.map(function (p) { return p[1]; }),
    pnov: ring.map(function (p) { return p[2]; }),
    bi: [], si: [],
    void: { x: cx + 22, y: cy - 14, r: 9 },
    merge: null
  };
}

function loadShapeForSelected() {
  var l = shapeLayer();
  if (shapeBasinsOn && (!l || l.id !== loadShapeForSelected._tinted)) {
    var prev = loadShapeForSelected._tinted && layerById(loadShapeForSelected._tinted);
    if (prev) restorePointColors(prev);
  }
  loadShapeForSelected._tinted = l ? l.id : null;
  if (!l) {
    shapeCache = null;
    renderShapeFromCache();
    shapeSay('Pick a layer to drape its topology over the space.');
    return;
  }
  if (l.id.indexOf('demo-') === 0 || !serverUp) {
    shapeCache = l.id.indexOf('demo-') === 0 ? demoShapeFor(l) : null;
    if (!shapeCache) { shapeSay('Server unreachable — shape needs the archive.'); renderShapeFromCache(); return; }
    renderShapeFromCache();
    return;
  }
  shapeSay('Loading shape for ' + shortLabel(l.label) + '…');
  var isLive = l.id === 'live';
  var base = isLive ? null : '/api/topo_file?name=' + encodeURIComponent(l.id);
  var pLoops = isLive
    ? fetchJson('/api/topo_loops?max=6', 20000)
    : fetchJson(base + '&view=loops&max=6', 20000);
  var pMerge = isLive
    ? fetchJson('/api/topo_merge', 20000)
    : fetchJson(base + '&view=merge', 20000);
  Promise.all([pLoops, pMerge]).then(function (pair) {
    if (shapeLayerId !== l.id) return;   /* selection moved on */
    var dl = pair[0], dm = pair[1];
    var c = {
      kind: 'layer', label: shortLabel(l.label),
      loops: dl.loops || [], bi: dl.bi || [], si: dl.si || [],
      px: dl.px || [], py: dl.py || [],
      void: dl.has_void ? { x: num(dl.void_x, 50), y: num(dl.void_y, 50), r: num(dl.void_r, 8) } : null,
      merge: dm && dm.basin ? { basin: dm.basin } : null
    };
    /* live endpoints carry no px/py: resolve sample coords from entries */
    if (isLive) {
      var km = entryKeyMap(l);
      c.px = []; c.py = [];
      for (var i = 0; i < c.bi.length; i++) {
        var rec = km[c.bi[i] + ':' + c.si[i]];
        c.px.push(rec ? rec.x : 50);
        c.py.push(rec ? rec.y : 50);
      }
    }
    shapeCache = c;
    renderShapeFromCache();
  }).catch(function (e) {
    if (shapeLayerId !== l.id) return;
    shapeCache = null;
    renderShapeFromCache();
    shapeSay('Shape failed: ' + (e.message || e));
  });
}

/* ---- shape picking: tap a ring or the void shell ---- */

var shapeRay = new THREE.Raycaster();
function shapePickAt(cx, cy) {
  if (!shapeGroup.visible || !shapeGroup.children.length) return null;
  var r = canvas.getBoundingClientRect();
  pointerNDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  shapeRay.setFromCamera(pointerNDC, camera);
  var hits = shapeRay.intersectObjects(shapeGroup.children, true);
  /* rings win over the void shell: chambers are huge and overlap ring edges */
  for (var i = 0; i < hits.length; i++) {
    var o = hits[i].object;
    if (typeof o.userData.shapeLoop === 'number') return { kind: 'loop', i: o.userData.shapeLoop };
  }
  for (var j = 0; j < hits.length; j++) {
    if (hits[j].object.userData.shapeVoid) return { kind: 'void' };
  }
  return null;
}

function selectShapeStop(kind, i) {
  var sel = $('shape-pick');
  if (kind === 'loop') {
    sel.value = 'loop:' + i;
    $('shape-fly').disabled = false;
    var r = shapeRings[i];
    shapeSay('Loop ' + (i + 1) + ' · ' + (r ? r.members.length : 0) + ' members — Fly there to thread it.');
    shapeRings.forEach(function (q, k) {
      q.mesh.material.emissiveIntensity = (k === i) ? 2.6 : 1.6;
    });
  } else {
    sel.value = 'void';
    $('shape-fly').disabled = false;
    shapeSay('Void chamber · r=' + (shapeCache && shapeCache.void ? shapeCache.void.r.toFixed(1) : '?') + ' — Fly there to dive in.');
  }
}

/* ---- shape tours: thread a loop, dive the void ---- */

function startPathTour(views, gazes, label, per) {
  stopTour();
  stopTimelapse();
  if (flyMode) setFly(false);
  if (!views || views.length < 2) return false;
  var lifted = [camera.position.clone()].concat(views);
  var curve = new THREE.CatmullRomCurve3(lifted, false, 'centripetal', 0.4);
  tour = {
    curve: curve, t: 0,
    dur: Math.max(8, views.length * (REDUCED ? per * 1.6 : per)),
    n: views.length, label: label,
    stops: gazes, gaze: gazes[0].clone()
  };
  orbit.enabled = false;
  setTourLine(liftViews(curve.getPoints(160), 0.4));
  $('btn-tour-stop').disabled = false;
  updateHud();
  return true;
}

function loopOrbitViews(r) {
  var rad = 0;
  r.members.forEach(function (p) { rad += p.distanceTo(r.center); });
  rad /= Math.max(1, r.members.length);
  /* Orbit the ring's center at 2x its radius, descending slightly: the
     tube always stays inside the orbit, so the path can never cross it
     (per-member viewpoints sighted along the tube on elongated rings). */
  var R = Math.max(rad * 2.2, 4.5), H = Math.max(rad * 1.4, 3.2);
  var views = [], gazes = [];
  var NV = 6;
  for (var k = 0; k < NV; k++) {
    var a = (k / NV) * Math.PI * 2 + 0.5;
    views.push(new THREE.Vector3(
      r.center.x + Math.cos(a) * R, r.center.y + H - k * 0.25, r.center.z + Math.sin(a) * R));
    gazes.push(r.center.clone());
  }
  /* finale: cross over the hole gazing down through it, then pull away —
     threading feel with no plane crossing and no tube clip */
  views.push(r.center.clone().add(new THREE.Vector3(0, rad + 2.2, 0)));
  gazes.push(r.center.clone());
  var out2 = new THREE.Vector3(r.center.x, 0, r.center.z);
  if (out2.length() < 0.5) out2.set(1, 0, 0.4);
  out2.normalize().multiplyScalar(Math.max(6, rad * 2.4));
  views.push(r.center.clone().add(new THREE.Vector3(out2.x, rad + 3.0, out2.z)));
  gazes.push(r.center.clone());
  return { views: liftViews(views, 2.6), gazes: gazes };
}

function voidDiveViews(c, r) {
  var views = [], gazes = [];
  for (var k = 0; k < 5; k++) {
    var a = (k / 5) * Math.PI * 2 + 0.6;
    views.push(new THREE.Vector3(
      c.x + Math.cos(a) * r * 1.7, c.y + 3.2 - k * 0.9, c.z + Math.sin(a) * r * 1.7));
    gazes.push(c.clone());
  }
  views.push(c.clone().add(new THREE.Vector3(0, -0.5, 0)));
  gazes.push(c.clone());
  return { views: liftViews(views), gazes: gazes };
}

function flyLoop(i) {
  var r = shapeRings[i];
  if (!r) return;
  stopDoc();
  var v = loopOrbitViews(r);
  selectShapeStop('loop', i);
  startPathTour(v.views, v.gazes, 'loop', 1.8);
}

function flyVoid() {
  if (!shapeCache || !shapeCache.void || !shapeVoidMesh) return;
  stopDoc();
  var v = voidDiveViews(shapeVoidMesh.center, shapeVoidMesh.r);
  selectShapeStop('void');
  startPathTour(v.views, v.gazes, 'void', 2.0);
}

function flyShapePick() {
  var v = $('shape-pick').value;
  if (v === 'void') flyVoid();
  else if (v.indexOf('loop:') === 0) flyLoop(parseInt(v.slice(5), 10));
}

/* ============ probe: steer a live branch into the void ============ */
/* Alt+click plants a target anywhere on the ground (or the terrain
   surface); Probe it teleports the nearest branch to the nearest
   claim text — the same /api/control teleport the dashboard shape
   lab uses. With no planted target the picked shape stop is the aim
   (void chamber or loop centroid). */

var probeGroup = new THREE.Group();
scene.add(probeGroup);
var probeHistGroup = new THREE.Group();
scene.add(probeHistGroup);
var probeTarget = null;   /* {x, y, label} in map coords */
var probeSeq = 0;
var probeHistory = [];    /* demoted live probes, oldest-first */
var PROBE_HIST_MAX = 5;
var probeBeamMat = null;
var probeBeamMesh = null;
var probeCapMesh = null;
var probeWatch = null;    /* {x, y, r, hits, label} live-strike watch */
var probeFlash = 0;
var PROBE_HEX = 0xff5fd2;

function postControl(obj) {
  var headers = { 'Content-Type': 'application/json', 'Accept': 'application/json' };
  var t = apiToken();
  if (t) headers['X-MM-Token'] = t;
  return fetch('/api/control', { method: 'POST', headers: headers, body: JSON.stringify(obj) })
    .then(function (r) {
      if (r.status === 401) saw401 = true;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
}

function probeStopTarget() {
  var v = $('shape-pick').value;
  if (!v) return null;
  if (v === 'void') {
    if (!shapeCache || !shapeCache.void) return null;
    return { x: shapeCache.void.x, y: shapeCache.void.y, label: 'void chamber' };
  }
  var r = shapeRings[parseInt(v.slice(5), 10)];
  if (!r) return null;
  return {
    x: clamp(r.center.x / SCALE + 50, 0, 100),
    y: clamp(r.center.z / SCALE + 50, 0, 100),
    label: 'loop centroid'
  };
}

function probeAim() { return probeTarget || probeStopTarget(); }

/* live workers answer to live branch ids, so prefer the live layer;
   archive branches usually overlap 0..n badly or not at all */
function nearestProbeBranch(mx, my) {
  var live = layerById('live');
  var pool = (live && layerVisible(live) && live.entries.length)
    ? live.entries : visibleEntries();
  var best = null, bd = Infinity;
  pool.forEach(function (r) {
    var dx = r.x - mx, dy = r.y - my, dd = dx * dx + dy * dy;
    if (dd < bd) { bd = dd; best = r; }
  });
  return best;
}

function clearProbeMeshes() {
  while (probeGroup.children.length) {
    var o = probeGroup.children.pop();
    probeGroup.remove(o);
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  }
  probeBeamMat = null;
  probeBeamMesh = null;
  probeCapMesh = null;
  probeFlash = 0;
}

function probeNumSprite(n) {
  var cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  var g = cv.getContext('2d');
  g.font = 'bold 40px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 7;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(String(n), 32, 34);
  g.fillStyle = '#ff8fdc';
  g.fillText(String(n), 32, 34);
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false
  }));
  sp.scale.set(0.9, 0.9, 1);
  return sp;
}

/* the active beacon steps aside into a numbered history mini */
function demoteProbe() {
  if (!probeWatch || !probeTarget) return;
  var e = {
    x: probeTarget.x, y: probeTarget.y, label: probeWatch.label,
    num: probeWatch.num, bid: probeWatch.bid, hits: probeWatch.hits, meshes: []
  };
  var wx = (e.x - 50) * SCALE, wz = (e.y - 50) * SCALE;
  var surf = (terGroup.visible && terShown) ? terClearance(wx, wz) : 0;
  var cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.13),
    new THREE.MeshStandardMaterial({ color: 0x111111, emissive: PROBE_HEX, emissiveIntensity: 1.0 }));
  cap.position.set(wx, surf + 1.0, wz);
  var ring = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.26, 32),
    new THREE.MeshBasicMaterial({ color: PROBE_HEX, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(wx, surf + 0.06, wz);
  var tag = probeNumSprite(e.num);
  tag.position.set(wx, surf + 1.7, wz);
  [cap, ring, tag].forEach(function (o) { probeHistGroup.add(o); e.meshes.push(o); });
  probeHistory.push(e);
  while (probeHistory.length > PROBE_HIST_MAX) {
    var old = probeHistory.shift();
    old.meshes.forEach(function (o) {
      probeHistGroup.remove(o);
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  }
}

function clearProbeHistory() {
  probeHistory.forEach(function (e) {
    e.meshes.forEach(function (o) {
      probeHistGroup.remove(o);
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
  });
  probeHistory = [];
}

function drawProbeMarker(mx, my, label, keepWatch) {
  if (!keepWatch && probeWatch && probeTarget && (probeTarget.x !== mx || probeTarget.y !== my)) demoteProbe();
  clearProbeMeshes();
  probeTarget = { x: mx, y: my, label: label };
  var wx = (mx - 50) * SCALE, wz = (my - 50) * SCALE;
  var surf = (terGroup.visible && terShown) ? terClearance(wx, wz) : 0;
  probeBeamMat = new THREE.MeshBasicMaterial({
    color: PROBE_HEX, transparent: true, opacity: 0.45,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
  });
  var beam = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.14, 3.6, 10, 1, true), probeBeamMat);
  beam.position.set(wx, surf + 1.8, wz);
  probeGroup.add(beam);
  probeBeamMesh = beam;
  probeCapMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.2),
    new THREE.MeshStandardMaterial({ color: 0x111111, emissive: PROBE_HEX, emissiveIntensity: 1.8 }));
  probeCapMesh.position.set(wx, surf + 3.7, wz);
  probeGroup.add(probeCapMesh);
  var ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.42, 40),
    new THREE.MeshBasicMaterial({ color: PROBE_HEX, transparent: true, opacity: 0.7, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(wx, surf + 0.06, wz);
  probeGroup.add(ring);
  if (keepWatch && probeWatch) {
    probeWatch.x = mx;
    probeWatch.y = my;
    drawWatchRing(mx, my, probeWatch.r);
  }
  updateProbeButton();
}

function clearProbeMarker() {
  if (!probeTarget && probeHistory.length) {
    clearProbeHistory();
    shapeSay('probe history cleared');
    return;
  }
  clearProbeMeshes();
  probeTarget = null;
  probeWatch = null;
  updateProbeButton();
}

/* thin ground ring showing the live watch radius; lives in probeGroup
   so any redraw (next fire, new target, Esc) takes it with the beacon */
function drawWatchRing(mx, my, r) {
  var wr = r * SCALE;
  var ring = new THREE.Mesh(new THREE.RingGeometry(Math.max(0.05, wr - 0.09), wr + 0.09, 72),
    new THREE.MeshBasicMaterial({
      color: PROBE_HEX, transparent: true, opacity: 0.4,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
    }));
  ring.rotation.x = -Math.PI / 2;
  var wx = (mx - 50) * SCALE, wz = (my - 50) * SCALE;
  var surf = (terGroup.visible && terShown) ? terClearance(wx, wz) : 0;
  ring.position.set(wx, surf + 0.05, wz);
  probeGroup.add(ring);
}

function stepProbe(dt) {
  if (!probeBeamMat) return;
  var t = clock.elapsedTime;
  if (probeFlash > 0) probeFlash = Math.max(0, probeFlash - dt * 1.4);
  probeBeamMat.opacity = 0.35 + 0.18 * Math.sin(t * 3.2) + probeFlash * 0.4;
  var s = 1 + probeFlash * 1.6;
  if (probeBeamMesh) probeBeamMesh.scale.set(s, 1, s);
  if (probeCapMesh) {
    probeCapMesh.rotation.y = t * 1.5;
    probeCapMesh.scale.set(s, s, s);
  }
}

/* live findings just landed inside the watch radius: flash + count */
function probeStrike(fresh) {
  if (!probeWatch) return;
  probeWatch.hits += fresh.length;
  probeFlash = 1;
  var gold = fresh.some(function (r) { return r.gold; });
  fresh.forEach(function (r) {
    var dx = r.x - probeWatch.x, dy = r.y - probeWatch.y;
    feedStrike(r, Math.sqrt(dx * dx + dy * dy));
  });
  shapeSay('probe struck' + (gold ? ' GOLD' : '') + ': +' + fresh.length + ' near ' +
    probeWatch.label + ' (' + probeWatch.hits + ' total)');
  updateProbeButton();
}

function updateProbeButton() {
  var b = $('shape-probe'), w = $('probe-where'), s = $('shape-suggest');
  if (!b) return;
  var aim = probeAim();
  var n = visibleEntries().length;
  b.disabled = !aim || !n;
  if (s) s.disabled = !n;
  b.title = aim
    ? ('Steer the nearest branch into ' + aim.label + ' (' + aim.x.toFixed(1) + ', ' + aim.y.toFixed(1) + ')')
    : 'Pick a shape stop or alt+click the map to place a probe';
  if (w) w.textContent = aim
    ? ('(' + aim.x.toFixed(1) + ', ' + aim.y.toFixed(1) + ') ' + aim.label +
      (probeWatch && probeWatch.hits ? ' · ' + probeWatch.hits + ' struck' : ''))
    : 'alt+click map to place';
}

function fireProbe() {
  var aim = probeAim();
  if (!aim) { shapeSay('pick a shape stop or alt+click the map to place a probe'); return; }
  drawProbeMarker(aim.x, aim.y, aim.label);
  probeWatch = null;   /* re-armed below on a live fire */
  var rec = nearestProbeBranch(aim.x, aim.y);
  if (!rec) { shapeSay('no visible findings — load a journal first'); return; }
  if (!rec.text) { shapeSay('nearest claim has no text — nothing to teleport to'); return; }
  var snip = rec.text.length > 60 ? rec.text.slice(0, 60) + '…' : rec.text;
  shapeSay('probe b' + rec.branch + ' → "' + snip + '" …');
  fetchJson('/api/state', 8000).then(function (st) {
    if (!st || !st.running) {
      probeWatch = null;
      shapeSay('no live run — probe parked at (' + aim.x.toFixed(1) + ', ' + aim.y.toFixed(1) +
        '); start a run on the dashboard, then Probe it again');
      updateProbeButton();
      return;
    }
    return postControl({ action: 'teleport', bid: rec.branch, target: rec.text }).then(function () {
      var r = (aim.label === 'void chamber' && shapeCache && shapeCache.void)
        ? shapeCache.void.r : 8;
      probeWatch = { x: aim.x, y: aim.y, r: r, hits: 0, label: aim.label, bid: rec.branch, num: ++probeSeq };
      drawWatchRing(aim.x, aim.y, r);
      shapeSay('probe #' + probeWatch.num + ': branch ' + rec.branch + ' teleported toward ' + aim.label +
        ' (' + aim.x.toFixed(1) + ', ' + aim.y.toFixed(1) + ') — watch it dig');
      updateProbeButton();
    });
  }).catch(function (e) {
    shapeSay('probe failed: ' + (e && e.message ? e.message : e));
  });
}

/* sparsest surveyed gap: coarsest empty cell inside the dug bbox */
function suggestProbe() {
  var ents = visibleEntries();
  if (!ents.length) { shapeSay('no visible findings — load a journal first'); return; }
  var x0 = 100, x1 = 0, y0 = 100, y1 = 0;
  ents.forEach(function (r) {
    if (r.x < x0) x0 = r.x;
    if (r.x > x1) x1 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.y > y1) y1 = r.y;
  });
  var N = 14, counts = {}, k;
  for (k = 0; k < N * N; k++) counts[k] = 0;
  ents.forEach(function (r) {
    var gx = Math.min(N - 1, Math.floor(((r.x - x0) / Math.max(1e-6, x1 - x0)) * N));
    var gy = Math.min(N - 1, Math.floor(((r.y - y0) / Math.max(1e-6, y1 - y0)) * N));
    counts[gy * N + gx]++;
  });
  var best = Infinity, cands = [];
  for (k = 0; k < N * N; k++) {
    if (counts[k] < best) { best = counts[k]; cands = [k]; }
    else if (counts[k] === best) cands.push(k);
  }
  var pick = cands[(Math.random() * cands.length) | 0];
  var mx = x0 + ((pick % N) + 0.5) / N * (x1 - x0);
  var my = y0 + (((pick / N) | 0) + 0.5) / N * (y1 - y0);
  drawProbeMarker(mx, my, 'suggested gap');   /* demotes the live probe first */
  probeWatch = null;
  updateProbeButton();
  shapeSay(best === 0
    ? 'probe parked in an undug cell (' + mx.toFixed(1) + ', ' + my.toFixed(1) + ') — Probe it steers the nearest branch in'
    : 'thinnest ground holds ' + best + ' — probe parked at (' + mx.toFixed(1) + ', ' + my.toFixed(1) + ')');
}

var probeRay = new THREE.Raycaster();
var probePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
var probeHit = new THREE.Vector3();
function placeProbeAt(cx, cy) {
  var r = canvas.getBoundingClientRect();
  pointerNDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  probeRay.setFromCamera(pointerNDC, camera);
  var pt = null;
  if (terGroup.visible && terMesh) {
    var hits = probeRay.intersectObject(terMesh, false);
    if (hits.length) pt = hits[0].point;
  }
  if (!pt && probeRay.ray.intersectPlane(probePlane, probeHit)) pt = probeHit;
  if (!pt) { shapeSay('no ground under the cursor — aim at the map'); return; }
  var mx = clamp(pt.x / SCALE + 50, 0, 100), my = clamp(pt.z / SCALE + 50, 0, 100);
  lastProbePlant = performance.now();
  drawProbeMarker(mx, my, 'hand-placed');   /* demotes the live probe first */
  probeWatch = null;   /* new ground has no watch until fired */
  updateProbeButton();
  shapeSay('probe parked at (' + mx.toFixed(1) + ', ' + my.toFixed(1) + ') — Probe it steers the nearest branch in');
}

/* drag the beacon itself to retarget: the watch follows, no refire */
var probeDrag = null;
function probeHitTest(cx, cy) {
  if (!probeTarget || (!probeBeamMesh && !probeCapMesh)) return false;
  var r = canvas.getBoundingClientRect();
  pointerNDC.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
  probeRay.setFromCamera(pointerNDC, camera);
  var objs = [];
  if (probeBeamMesh) objs.push(probeBeamMesh);
  if (probeCapMesh) objs.push(probeCapMesh);
  return probeRay.intersectObjects(objs, false).length > 0;
}
canvas.addEventListener('pointerdown', function (ev) {
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  if (probeHitTest(ev.clientX, ev.clientY)) {
    probeDrag = true;
    probeLongCancel();
    orbit.enabled = false;
  }
});
canvas.addEventListener('pointermove', function (ev) {
  if (!probeDrag || !probeTarget) return;
  var r = canvas.getBoundingClientRect();
  pointerNDC.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
  probeRay.setFromCamera(pointerNDC, camera);
  if (probeRay.ray.intersectPlane(probePlane, probeHit)) {
    var mx = clamp(probeHit.x / SCALE + 50, 0, 100);
    var my = clamp(probeHit.z / SCALE + 50, 0, 100);
    drawProbeMarker(mx, my, probeTarget.label, true);
  }
});
window.addEventListener('pointerup', function () {
  if (!probeDrag) return;
  probeDrag = null;
  if (!flyMode) { orbit.enabled = true; orbit.update(); }
  updateProbeButton();
  if (probeTarget) shapeSay('probe moved to (' + probeTarget.x.toFixed(1) + ', ' +
    probeTarget.y.toFixed(1) + ')' + (probeWatch ? ' — watch follows' : ''));
});

/* ---- dashboard handoff: mm_flyto {v, kind, label, members, void} ---- */

/* ---- deep links: ?journal=a&journal=b&finding=branch:step ---- */

var pendingFinding = null;   /* {branch, step, journal, fb} awaiting its layer */
function parseFindingRef(s) {
  var m = /^(-?\d+)[:,/](\d+)$/.exec(String(s || ''));
  return m ? { branch: parseInt(m[1], 10), step: parseInt(m[2], 10) } : null;
}
function queryParams() {
  var q = { journals: [], finding: null };
  try {
    var sp = new URLSearchParams(location.search);
    q.journals = sp.getAll('journal').filter(function (s) { return !!s; }).slice(0, MAX_LAYERS);
    q.finding = parseFindingRef(sp.get('finding'));
  } catch (e) {}
  return q;
}
function findEntry(branch, step, journalId) {
  var fallback = null;
  for (var i = 0; i < layers.length; i++) {
    var l = layers[i];
    for (var j = 0; j < l.entries.length; j++) {
      var r = l.entries[j];
      if (r.branch === branch && r.step === step) {
        if (!journalId || l.id === journalId) return { layer: l, rec: r };
        if (!fallback) fallback = { layer: l, rec: r };
      }
    }
  }
  return fallback;
}
/* Focus a finding once its layer is loaded. fb carries dashboard map
   coords so the camera still flies somewhere sensible when the exact
   entry is absent; a bare ref stays pending across later loads. */
function tryFocusPending() {
  if (!pendingFinding || !layers.length) return;
  var pf = pendingFinding;
  var hit = findEntry(pf.branch, pf.step, pf.journal || null);
  if (hit) {
    pendingFinding = null;
    if (!hit.layer.on) { hit.layer.on = true; renderRoster(); refreshVisibility(); }
    showSelection(hit);
    flyTo(hit.rec._w || worldOf(hit.rec));
    return;
  }
  if (pf.fb) {
    pendingFinding = null;
    flyTo(worldOf({ x: pf.fb.x, y: pf.fb.y, nov: pf.fb.nov, coh: 5, z: 50, dens: 0 }));
    viewFlash('finding not in loaded layers — showing its map position');
    return;
  }
  if (!pf._warned) { pf._warned = true; viewFlash('finding b' + pf.branch + ' s' + pf.step + ' not in loaded layers yet'); }
}

var handoffActive = false;
function autoShapeFirst() {
  /* drape the first layer's topology unasked: the rings in 3D are the
     affordance, and the panel sits below a long roster */
  if (handoffActive || shapeLayerId || !layers.length) return;
  shapeLayerId = layers[0].id;
  var sel = $('shape-layer');
  if (sel) sel.value = shapeLayerId;
  loadShapeForSelected();
}
function consumeFlyHandoff() {
  var raw = null;
  try { raw = localStorage.getItem('mm_flyto'); } catch (e) { return; }
  if (!raw) return;
  var h = null;
  try { h = JSON.parse(raw); } catch (e) { return; }
  try { localStorage.removeItem('mm_flyto'); } catch (e) {}
  if (!h || h.v !== 1) return;
  if (h.kind === 'finding') {
    if (typeof h.branch !== 'number' || typeof h.step !== 'number') return;
    handoffActive = true;
    stopTour();
    pendingFinding = {
      branch: h.branch, step: h.step, journal: h.journal || null,
      fb: (h.x !== undefined) ? { x: num(h.x, 50), y: num(h.y, 50), nov: num(h.novelty, 0.5) } : null
    };
    tryFocusPending();
    return;
  }
  handoffActive = true;
  stopTour();
  shapeLayerId = '';
  var sel = $('shape-layer');
  if (sel) sel.value = '';
  if (shapeBasinsOn) {
    shapeBasinsOn = false;
    var bc = $('shape-basins');
    if (bc) bc.checked = false;
  }
  var members = h.members || [];
  var c = {
    kind: 'handoff', label: h.label || 'shape lab',
    loops: [], px: [], py: [], pnov: [], bi: [], si: [],
    void: h.void || null, merge: null
  };
  if (h.kind === 'loop' && members.length >= 3) {
    var idx = [];
    members.forEach(function (m, i) {
      c.px.push(num(m[0], 50)); c.py.push(num(m[1], 50)); c.pnov.push(num(m[2], 0.5));
      idx.push(i);
    });
    c.loops.push(idx);
  }
  shapeCache = c;
  renderShapeFromCache();
  setTimeout(function () {
    if (h.kind === 'void') flyVoid();
    else flyLoop(0);
  }, 600);
}

/* ============ run controls: start/pause/stop from 3D ============ */

var runState = 'idle';   /* run | pause | idle */
function paintRun() {
  var d = $('run-dot');
  if (!d) return;
  d.textContent = runState === 'run' ? '● live'
    : (runState === 'pause' ? 'II paused' : '○ idle');
  d.style.color = runState === 'run' ? 'var(--teal)'
    : (runState === 'pause' ? 'var(--gold)' : 'var(--dim)');
  var p = $('btn-run-pause');
  p.textContent = runState === 'pause' ? '▶' : 'II';
  p.title = runState === 'pause' ? 'Resume run' : 'Pause run';
}
function pollRun() {
  if (!serverUp) return;
  fetchJson('/api/state', 8000).then(function (st) {
    runState = (!st || !st.running) ? 'idle' : (st.paused ? 'pause' : 'run');
    paintRun();
  }).catch(function () { /* keep last state */ });
}
function runCtl(action) {
  postControl({ action: action }).then(function () {
    setTimeout(pollRun, 600);
  }).catch(function () {
    var d = $('run-dot');
    if (d) { d.textContent = 'err'; d.style.color = 'var(--bad)'; }
  });
}

/* ============ strike feed: probe landings you can revisit ============ */

var strikeFeed = [];
function feedStrike(rec, dist) {
  strikeFeed.unshift({
    t: new Date(), b: rec.branch, s: rec.step, d: dist, gold: !!rec.gold,
    w: (rec._w || worldOf(rec)).clone()
  });
  if (strikeFeed.length > 6) strikeFeed.pop();
  renderStrikeFeed();
}
function renderStrikeFeed() {
  var el = $('strike-feed');
  if (!el) return;
  if (!strikeFeed.length) { el.innerHTML = '<div class="empty">no strikes yet</div>'; return; }
  el.innerHTML = strikeFeed.map(function (e, i) {
    return '<div class="srow" data-i="' + i + '" title="Fly to this landing">' +
      e.t.toLocaleTimeString() + ' · b' + e.b + '·s' + e.s + ' · Δ' + e.d.toFixed(1) +
      (e.gold ? ' <span class="goldtag">★</span>' : '') + '</div>';
  }).join('');
  el.querySelectorAll('.srow').forEach(function (row) {
    row.addEventListener('click', function () {
      var e = strikeFeed[parseInt(row.getAttribute('data-i'), 10)];
      if (e) flyTo(e.w);
    });
  });
}

/* ============ saved views: named cameras + share links ============ */

var savedViews = [];
try { savedViews = JSON.parse(localStorage.getItem('mm_views') || '[]'); } catch (e) { savedViews = []; }
function storeViews() {
  try { localStorage.setItem('mm_views', JSON.stringify(savedViews)); } catch (e) {}
}
function refreshViewPicker() {
  var sel = $('view-pick');
  if (!sel) return;
  var html = '<option value="">—</option>';
  savedViews.forEach(function (v, i) {
    html += '<option value="' + i + '">' + esc(v.name) + '</option>';
  });
  sel.innerHTML = html;
}
function viewFlash(msg) {
  tourRead.textContent = msg;
  setTimeout(function () { if (!tour) tourRead.textContent = ''; }, 2200);
}
function saveView() {
  var v = {
    name: 'View ' + (savedViews.length + 1),
    p: camera.position.toArray().map(function (n) { return +n.toFixed(2); }),
    t: orbit.target.toArray().map(function (n) { return +n.toFixed(2); })
  };
  savedViews.push(v);
  storeViews();
  refreshViewPicker();
  $('view-pick').value = String(savedViews.length - 1);
  viewFlash('saved ' + v.name);
}
function jumpView(i) {
  var v = savedViews[i];
  if (!v) return;
  stopTour();
  if (flyMode) setFly(false);
  tweens.length = 0;
  tweens.push({
    t: 0, dur: 1.2,
    fromP: camera.position.clone(), toP: new THREE.Vector3().fromArray(v.p),
    fromT: orbit.target.clone(), toT: new THREE.Vector3().fromArray(v.t)
  });
}
function viewHash() {
  var raw = JSON.stringify([
    camera.position.toArray().map(function (n) { return +n.toFixed(2); }),
    orbit.target.toArray().map(function (n) { return +n.toFixed(2); })
  ]);
  return '#v=' + btoa(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function shareView() {
  var h = viewHash();
  try { history.replaceState(null, '', h); } catch (e) {}
  try {
    if (navigator.clipboard) navigator.clipboard.writeText(location.href).catch(function () {});
  } catch (e) {}
  viewFlash('link in address bar');
}
function consumeViewHash() {
  var m = (location.hash || '').match(/^#v=([A-Za-z0-9\-_]+)$/);
  if (!m) return;
  try {
    var pair = JSON.parse(atob(m[1].replace(/-/g, '+').replace(/_/g, '/')));
    camera.position.fromArray(pair[0]);
    orbit.target.fromArray(pair[1]);
    orbit.update();
  } catch (e) { /* malformed hash: ignore */ }
}

/* ============ morph: tween one journal out of another's shape ============ */
/* Each point of the 2nd visible layer flies in from its nearest
   neighbor in the 1st: the divergence between runs, made visible. */

var morph = null;   /* {b, anchors, t, aname, bname} */
function morphSay(msg) { var el = $('morph-read'); if (el) el.textContent = msg; }
function startMorph() {
  var vis = layers.filter(layerVisible);
  if (vis.length < 2) { morphSay('need 2+ visible journals'); return; }
  var A = vis[0], B = vis[1];
  if (!A.entries.length || !B.entries.length) { morphSay('empty layer'); return; }
  var anchors = B.entries.map(function (r) {
    var best = A.entries[0], bd = Infinity;
    for (var i = 0; i < A.entries.length; i++) {
      var q = A.entries[i];
      var dx = q.x - r.x, dy = q.y - r.y, dd = dx * dx + dy * dy;
      if (dd < bd) { bd = dd; best = q; }
    }
    return (best._w || worldOf(best)).clone();
  });
  morph = { b: B, anchors: anchors, t: 0, aname: shortLabel(A.label), bname: shortLabel(B.label) };
  morphSay(A && B ? (morph.aname + ' → ' + morph.bname + ' …') : '');
}
var morphV = new THREE.Vector3();
function stepMorph(dt) {
  if (!morph) return;
  morph.t += dt / 3.2;
  var k = clamp(morph.t, 0, 1);
  k = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
  var B = morph.b, cut = stepCutoff(), vis = layerVisible(B), i, r;
  var idx = B.points.userData.recIdx;
  for (i = 0; i < idx.length; i++) {
    r = B.entries[idx[i]];
    morphV.lerpVectors(morph.anchors[idx[i]], r._w || worldOf(r), k);
    dummyM.compose(morphV, dummyQ, (vis && r.step <= cut) ? dummyS : dummyZ);
    B.points.setMatrixAt(i, dummyM);
  }
  B.points.instanceMatrix.needsUpdate = true;
  var gidx = B.goldMesh.userData.recIdx;
  for (i = 0; i < gidx.length; i++) {
    r = B.entries[gidx[i]];
    morphV.lerpVectors(morph.anchors[gidx[i]], r._w || worldOf(r), k);
    dummyM.compose(morphV, dummyQ, (vis && showGold && r.step <= cut) ? dummyS : dummyZ);
    B.goldMesh.setMatrixAt(i, dummyM);
  }
  B.goldMesh.instanceMatrix.needsUpdate = true;
  if (morph.t >= 1) {
    morphSay(morph.aname + ' → ' + morph.bname + ' ✓');
    morph = null;
    applyTimeline();
  }
}

/* ============ measure: tap two findings, read the gap ============ */

var measureMode = false;
var measurePts = [];
var measureGroup = new THREE.Group();
scene.add(measureGroup);
function measureSay(msg) { var el = $('measure-read'); if (el) el.textContent = msg; }
function setMeasure(on) {
  measureMode = on;
  measurePts = [];
  $('btn-measure').classList.toggle('on', on);
  if (on) measureSay('tap two findings…');
}
function clearMeasure() {
  measurePts = [];
  while (measureGroup.children.length) {
    var o = measureGroup.children.pop();
    measureGroup.remove(o);
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  }
  if (measureMode) setMeasure(false);
  else measureSay('');
}
function measureTap(sel) {
  measurePts.push(sel.rec);
  if (measurePts.length < 2) {
    var r = sel.rec;
    measureSay('b' + r.branch + '·s' + r.step + ' — tap second…');
    return;
  }
  var a = measurePts[0], b = measurePts[1];
  measurePts = [];
  setMeasure(false);
  var dx = a.x - b.x, dy = a.y - b.y;
  var gap = Math.sqrt(dx * dx + dy * dy);
  var dn = b.nov - a.nov;
  measureSay('b' + a.branch + '·s' + a.step + ' ↔ b' + b.branch + '·s' + b.step +
    ' · gap ' + gap.toFixed(1) + ' · Δnov ' + (dn >= 0 ? '+' : '') + dn.toFixed(2));
  while (measureGroup.children.length) {
    var o = measureGroup.children.pop();
    measureGroup.remove(o);
    if (o.geometry) o.geometry.dispose();
    if (o.material) o.material.dispose();
  }
  var geo = new THREE.BufferGeometry().setFromPoints([a._w || worldOf(a), b._w || worldOf(b)]);
  var line = new THREE.Line(geo, new THREE.LineDashedMaterial({
    color: 0xd9a13b, dashSize: 0.4, gapSize: 0.25, transparent: true, opacity: 0.9
  }));
  line.computeLineDistances();
  measureGroup.add(line);
}

/* ============ cluster labels: floating tags on dense ground ============ */

var labelGroup = new THREE.Group();
labelGroup.visible = false;
scene.add(labelGroup);
function labelSprite(text) {
  var cv = document.createElement('canvas');
  cv.width = 128; cv.height = 48;
  var g = cv.getContext('2d');
  g.font = 'bold 26px monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.85)';
  g.strokeText(text, 64, 26);
  g.fillStyle = '#cfe3ea';
  g.fillText(text, 64, 26);
  var sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false
  }));
  sp.scale.set(1.9, 0.72, 1);
  return sp;
}
function rebuildLabels() {
  while (labelGroup.children.length) {
    var o = labelGroup.children.pop();
    labelGroup.remove(o);
    if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
  }
  var cut = stepCutoff();
  var ents = visibleEntries().filter(function (r) { return r.step <= cut; });
  if (!ents.length) return;
  var x0 = 100, x1 = 0, y0 = 100, y1 = 0;
  ents.forEach(function (r) {
    if (r.x < x0) x0 = r.x;
    if (r.x > x1) x1 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.y > y1) y1 = r.y;
  });
  var N = 8, cells = {};
  ents.forEach(function (r) {
    var gx = Math.min(N - 1, Math.floor(((r.x - x0) / Math.max(1e-6, x1 - x0)) * N));
    var gy = Math.min(N - 1, Math.floor(((r.y - y0) / Math.max(1e-6, y1 - y0)) * N));
    var c = cells[gx + ':' + gy] || (cells[gx + ':' + gy] = { n: 0, sx: 0, sz: 0, top: 0 });
    c.n++;
    c.sx += (r.x - 50) * SCALE; c.sz += (r.y - 50) * SCALE;
    var wy = (r._w || worldOf(r)).y;
    if (wy > c.top) c.top = wy;
  });
  var list = Object.keys(cells).map(function (k) { return cells[k]; })
    .filter(function (c) { return c.n >= 4; })
    .sort(function (a, b) { return b.n - a.n; })
    .slice(0, 6);
  list.forEach(function (c, i) {
    var sp = labelSprite(c.n + ' pts');
    sp.position.set(c.sx / c.n, c.top + 0.9 + (i % 3) * 0.25, c.sz / c.n);
    labelGroup.add(sp);
  });
}

/* ============ documentary: auto-directed narrated flight ============ */
/* Five acts: survey the dig, tour the gold, thread a loop, dive the
   void, summit the peak. Beats chain through the shared path-tour
   engine; captions narrate each act. */

var docActive = false;
var docBeats = [];
var docIdx = -1;
var docToken = 0;   /* invalidates a pending docShapeFor callback on stop */
var docLastGaze = new THREE.Vector3();
var docCap = $('doc-cap');

function docShow(i) {
  var b = docBeats[i];
  $('doc-act').textContent = 'act ' + (i + 1) + ' / ' + docBeats.length;
  $('doc-title').textContent = b.title;
  $('doc-body').textContent = b.body;
  docCap.classList.add('show');
}

function stopDoc() {
  docActive = false;
  docBeats = [];
  docIdx = -1;
  docToken++;
  if (docCap) docCap.classList.remove('show');
}

function docFinish() {
  /* natural ending: land orbit control on the last gaze, no jump home */
  tour = null;
  setTourLine(null);
  tourRead.textContent = '';
  $('btn-tour-stop').disabled = true;
  orbit.enabled = true;
  orbit.target.copy(docLastGaze);
  orbit.update();
  stopDoc();
}

function docNext() {
  docIdx++;
  if (docIdx >= docBeats.length) { docFinish(); return; }
  var b = docBeats[docIdx];
  docLastGaze.copy(b.gazes[b.gazes.length - 1]);
  docShow(docIdx);
  startPathTour(b.views, b.gazes, 'doc', b.per || 2.0);
}

function visibleEntries() {
  var out = [];
  layers.forEach(function (l) {
    if (layerVisible(l)) out = out.concat(l.entries);
  });
  return out;
}

/* act 1: wide establishing orbit over the whole dig */
function docBeatSurvey() {
  var ents = visibleEntries();
  if (!ents.length) return null;
  var c = new THREE.Vector3();
  ents.forEach(function (r) { c.add(r._w); });
  c.multiplyScalar(1 / ents.length);
  var R = 0;
  ents.forEach(function (r) { R = Math.max(R, r._w.distanceTo(c)); });
  R = Math.min(Math.max(R * 1.5, 10), 19);
  var views = [], gazes = [];
  for (var k = 0; k < 5; k++) {
    var a = (k / 5) * Math.PI * 2;
    views.push(new THREE.Vector3(
      c.x + Math.cos(a) * R, c.y + 10 - k * 0.8, c.z + Math.sin(a) * R));
    gazes.push(c.clone());
  }
  var nl = layers.filter(layerVisible).length;
  return {
    views: liftViews(views), gazes: gazes, per: 2.2,
    title: 'The dig site',
    body: ents.length + ' ideas across ' + nl + ' journal' + (nl > 1 ? 's' : '') +
      ', one shared landscape of thought.'
  };
}

/* act 2: the gold veins, wherever they lie */
function docBeatGold() {
  var wps = collectWaypoints('gold');
  if (!wps.length) return null;
  return {
    views: wps.map(function (w) { return w.view; }),
    gazes: wps.map(function (w) { return w.gaze; }),
    per: 2.0,
    title: 'Gold veins',
    body: wps.length + ' breakthrough' + (wps.length > 1 ? 's' : '') +
      ' glinting in the rock — the moments that mattered most.'
  };
}

/* acts 3-4 need shape data; render silently if another layer has it */
function docShapeFor(cb) {
  if (shapeCache && (shapeCache.loops.length || shapeCache.void) && shapeLayerId) {
    cb(); return;
  }
  var cands = layers.filter(function (l) {
    return layerVisible(l) && l.id.indexOf('demo-') !== 0;
  });
  (function next(i) {
    if (i >= cands.length || i >= 4) { cb(); return; }
    var l = cands[i];
    var url = l.id === 'live'
      ? '/api/topo_loops?max=6'
      : '/api/topo_file?name=' + encodeURIComponent(l.id) + '&view=loops&max=6';
    fetchJson(url, 20000).then(function (dl) {
      var hasVoid = !!(dl && dl.has_void);
      if (dl && ((dl.loops && dl.loops.length) || hasVoid)) {
        /* same cache build as loadShapeForSelected, minus the merge view */
        shapeLayerId = l.id;
        var sel = $('shape-layer');
        if (sel) sel.value = shapeLayerId;
        var c = {
          kind: 'layer', label: shortLabel(l.label),
          loops: dl.loops || [], bi: dl.bi || [], si: dl.si || [],
          px: dl.px || [], py: dl.py || [],
          void: hasVoid
            ? { x: num(dl.void_x, 50), y: num(dl.void_y, 50), r: num(dl.void_r, 8) }
            : null,
          merge: null
        };
        if (l.id === 'live') {
          var km = entryKeyMap(l);
          c.px = []; c.py = [];
          for (var k = 0; k < c.bi.length; k++) {
            var rec = km[c.bi[k] + ':' + c.si[k]];
            c.px.push(rec ? rec.x : 50);
            c.py.push(rec ? rec.y : 50);
          }
        }
        shapeCache = c;
        renderShapeFromCache();
        refreshVisibility();
        cb();
      } else next(i + 1);
    }).catch(function () { next(i + 1); });
  })(0);
}

function docBeatLoop() {
  if (!shapeRings.length) return null;
  var v = loopOrbitViews(shapeRings[0]);
  return {
    views: v.views, gazes: v.gazes, per: 1.8,
    title: 'The loop',
    body: 'A closed ring of reasoning — the mind circled this ground until it held.'
  };
}

function docBeatVoid() {
  if (!shapeCache || !shapeCache.void || !shapeVoidMesh) return null;
  var v = voidDiveViews(shapeVoidMesh.center, shapeVoidMesh.r);
  return {
    views: v.views, gazes: v.gazes, per: 2.0,
    title: 'The void',
    body: 'An empty chamber no branch ever entered — the question nobody asked.'
  };
}

/* act 5: the highest-novelty summit */
function docBeatPeak() {
  var ents = visibleEntries();
  if (!ents.length) return null;
  var best = ents[0];
  ents.forEach(function (r) { if (r.nov > best.nov) best = r; });
  var p = best._w, views = [], gazes = [];
  for (var k = 0; k < 4; k++) {
    var a = (k / 4) * Math.PI * 2 + 1.1;
    views.push(new THREE.Vector3(
      p.x + Math.cos(a) * 4.5, p.y + 2.6 - k * 0.3, p.z + Math.sin(a) * 4.5));
    gazes.push(p.clone());
  }
  views.push(new THREE.Vector3(p.x, p.y + 1.6, p.z + 7.5));
  gazes.push(p.clone());
  return {
    views: liftViews(views), gazes: gazes, per: 2.2,
    title: 'The summit',
    body: 'The single most novel idea — novelty ' + best.nov.toFixed(2) +
      ' at step ' + best.step + '.'
  };
}

function startDoc() {
  stopTour();
  stopDoc();
  if (flyMode) setFly(false);
  var beats = [];
  [docBeatSurvey(), docBeatGold()].forEach(function (b) { if (b) beats.push(b); });
  var tok = docToken;
  docShapeFor(function () {
    if (tok !== docToken) return;   /* stopped / restarted while fetching */
    [docBeatLoop(), docBeatVoid(), docBeatPeak()].forEach(function (b) { if (b) beats.push(b); });
    if (!beats.length) {
      tourRead.textContent = 'nothing to film yet — load a journal first';
      return;
    }
    docBeats = beats;
    docIdx = -1;
    docActive = true;
    $('btn-tour-stop').disabled = false;
    docNext();
  });
}

/* ============ deck + panel wiring ============ */

$('btn-orbit').addEventListener('click', function () { setFly(false); });
$('btn-fly').addEventListener('click', function () { setFly(true); });
$('btn-mode').addEventListener('click', function () { setFly(!flyMode); });
$('btn-reset').addEventListener('click', function () {
  stopTour();
  tweens.length = 0;
  if (flyMode) setFly(false);
  camera.position.copy(HOME_POS);
  orbit.target.copy(HOME_TGT);
  orbit.update();
});
$('btn-tour-gold').addEventListener('click', function () { startTour('gold'); });
$('btn-tour-front').addEventListener('click', function () { startTour('front'); });
$('btn-tour-doc').addEventListener('click', startDoc);
$('btn-tour-stop').addEventListener('click', function () { stopTour(); stopTimelapse(); });
$('btn-help').addEventListener('click', function () { $('help').hidden = false; });
$('btn-help-close').addEventListener('click', function () { $('help').hidden = true; });

$('metric').addEventListener('change', function (ev) {
  metric = ev.target.value;
  if (metric === 'density') layers.forEach(ensureDensity);
  layers.forEach(layoutLayer);
  applyTimeline();
  rebuildFlow();
  if (labelGroup.visible) rebuildLabels();
  if (shapeCache) renderShapeFromCache();
});
$('tgl-trails').addEventListener('change', function (ev) {
  showTrails = ev.target.checked; refreshVisibility();
});
$('tgl-gold').addEventListener('change', function (ev) {
  showGold = ev.target.checked; refreshVisibility();
});
$('tgl-grid').addEventListener('change', function (ev) {
  gridGroup.visible = ev.target.checked;
});
$('tgl-dust').addEventListener('change', function (ev) {
  dustGroup.visible = ev.target.checked;
});
$('tgl-terrain').addEventListener('change', function (ev) {
  terGroup.visible = ev.target.checked;
  if (ev.target.checked) terSetStage(Math.round(stepFrac * (TER_STAGES - 1)), true);
});
$('tgl-flow').addEventListener('change', function (ev) {
  flowGroup.visible = ev.target.checked;
});
$('tgl-labels').addEventListener('change', function (ev) {
  labelGroup.visible = ev.target.checked;
  if (ev.target.checked) rebuildLabels();
});

$('shape-layer').addEventListener('change', function (ev) {
  shapeLayerId = ev.target.value;
  handoffActive = false;
  loadShapeForSelected();
});
$('shape-loops').addEventListener('change', function () {
  var on = $('shape-loops').checked;
  shapeRings.forEach(function (r) { r.mesh.visible = on; });
});
$('shape-void').addEventListener('change', function () {
  if (shapeVoidMesh) shapeVoidMesh.group.visible = $('shape-void').checked;
});
$('shape-basins').addEventListener('change', function (ev) {
  var on = ev.target.checked;
  var l = shapeLayer();
  if (on && shapeCache && l) {
    applyBasinTint(l, shapeCache, true);
    buildBeacons(l, entryKeyMap(l), shapeCache);
  } else {
    shapeBasinsOn = false;
    if (l) restorePointColors(l);
    shapeBeacons.forEach(function (b) {
      shapeGroup.remove(b);
      b.traverse(function (c) {
        if (c.geometry) c.geometry.dispose();
        if (c.material) c.material.dispose();
      });
    });
    shapeBeacons = [];
  }
});
$('shape-pick').addEventListener('change', function (ev) {
  var v = ev.target.value;
  $('shape-fly').disabled = !v;
  if (v === 'void') selectShapeStop('void');
  else if (v.indexOf('loop:') === 0) selectShapeStop('loop', parseInt(v.slice(5), 10));
  updateProbeButton();
});
$('shape-fly').addEventListener('click', flyShapePick);
$('shape-probe').addEventListener('click', fireProbe);
$('shape-suggest').addEventListener('click', suggestProbe);
$('btn-morph').addEventListener('click', startMorph);
$('btn-measure').addEventListener('click', function () { setMeasure(!measureMode); });
window.addEventListener('storage', function (ev) {
  if (ev.key === 'mm_flyto') consumeFlyHandoff();
});
$('roster-filter').addEventListener('input', function () {
  rosterList.scrollTop = 0;
  renderRoster();
});

var scrub = $('scrub');
scrub.addEventListener('input', function () {
  stopTimelapse();
  stepFrac = scrub.value / 100;
  applyTimeline();
});
scrub.addEventListener('change', function () {
  if (labelGroup.visible) rebuildLabels();
});
function setPlaying(on) {
  playing = on;
  $('btn-play').textContent = on ? '⏸' : '▶';
}

/* timelapse: replay history with a slow cinematic orbit */
var timelapse = false;
function startTimelapse() {
  stopTour();
  stopDoc();
  if (flyMode) setFly(false);
  stepFrac = 0;
  scrub.value = 0;
  applyTimeline();
  setPlaying(true);
  orbit.autoRotate = true;
  orbit.autoRotateSpeed = 0.7;
  timelapse = true;
  $('btn-timelapse').classList.add('on');
  $('btn-tour-stop').disabled = false;
}
function stopTimelapse() {
  if (!timelapse) return;
  timelapse = false;
  setPlaying(false);
  orbit.autoRotate = false;
  $('btn-timelapse').classList.remove('on');
  $('btn-tour-stop').disabled = !tour;
}
$('btn-play').addEventListener('click', function () {
  stopTimelapse();
  if (!playing && stepFrac >= 1) { stepFrac = 0; scrub.value = 0; }
  setPlaying(!playing);
});
$('btn-timelapse').addEventListener('click', function () {
  if (timelapse) stopTimelapse();
  else startTimelapse();
});
$('speed').addEventListener('change', function (ev) {
  playSpeed = parseFloat(ev.target.value) || 1;
});
$('btn-run-start').addEventListener('click', function () { runCtl('start'); });
$('btn-run-pause').addEventListener('click', function () {
  runCtl(runState === 'pause' ? 'resume' : 'pause');
});
$('btn-run-stop').addEventListener('click', function () { runCtl('stop'); });
paintRun();
setInterval(pollRun, 5000);
setTimeout(pollRun, 9000);
$('btn-view-save').addEventListener('click', saveView);
$('btn-view-share').addEventListener('click', shareView);
$('view-pick').addEventListener('change', function (ev) {
  if (ev.target.value !== '') jumpView(parseInt(ev.target.value, 10));
});
refreshViewPicker();

window.addEventListener('keydown', function (ev) {
  /* The page has no text fields, so flight keys work from anywhere; only
     Space yields to a focused control (checkbox, button, select, slider)
     so keyboard activation keeps its native meaning. */
  keysDown[ev.code] = true;
  var tag0 = ev.target && ev.target.tagName;
  if (ev.code === 'KeyF' && tag0 !== 'SELECT') setFly(!flyMode);
  else if (ev.code === 'KeyH' && tag0 !== 'SELECT') document.body.classList.toggle('present');
  else if (ev.code === 'Escape') { stopTour(); stopTimelapse(); clearSelection(); clearProbeMarker(); clearMeasure(); $('help').hidden = true; }
  else if (ev.code === 'Space') {
    var tag = ev.target && ev.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    ev.preventDefault();
    if (!playing && stepFrac >= 1) { stepFrac = 0; scrub.value = 0; }
    setPlaying(!playing);
  }
});
window.addEventListener('keyup', function (ev) { keysDown[ev.code] = false; });
window.addEventListener('blur', function () { keysDown = {}; });

/* mobile sheets */
$('btn-journals').addEventListener('click', function () {
  $('roster').classList.toggle('shut');
});
$('btn-info').addEventListener('click', function () {
  var d = $('detail');
  if (d.hidden) return;
  d.classList.toggle('shut');
});
if (window.innerWidth <= 760) $('roster').classList.add('shut');

window.addEventListener('resize', function () {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

/* ============ main loop ============ */

var clock = new THREE.Clock();
var dustAttr = dustPts.geometry.getAttribute('position');
var hudTick = 0;

function animate() {
  requestAnimationFrame(animate);
  var dt = Math.min(clock.getDelta(), 0.1);
  if (dt > 0) fpsEMA += ((1 / dt) - fpsEMA) * 0.05;

  if (!REDUCED && dustGroup.visible) {
    var t = clock.elapsedTime;
    for (var i = 0; i < dustAttr.count; i++) {
      dustAttr.array[i * 3] = dustBase[i * 3] + Math.sin(t * 0.12 + i) * 0.6;
      dustAttr.array[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(t * 0.2 + i * 1.7) * 0.4;
    }
    dustAttr.needsUpdate = true;
  }

  if (playing) {
    stepFrac += (dt * playSpeed) / 24;   /* full sweep in 24s at 1x */
    if (stepFrac >= 1) { stepFrac = 1; setPlaying(false); stopTimelapse(); }
    scrub.value = Math.round(stepFrac * 100);
    /* matrices only move on cutoff/stage ticks, not every frame */
    var pc = stepCutoff(), ps = Math.round(stepFrac * (TER_STAGES - 1));
    if (pc !== playCut || ps !== playStage) {
      playCut = pc;
      playStage = ps;
      applyTimeline();
    }
  }

  stepTweens(dt);
  stepTour(dt);
  terStepBlend(dt);
  stepFlow(dt);
  stepProbe(dt);
  stepMorph(dt);
  if (flyMode && !tour) stepFly(dt);
  if (orbit.enabled) orbit.update();
  selGroup.rotation.y += dt * 0.8;

  hudTick += dt;
  if (hudTick > 0.5) { hudTick = 0; updateHud(); }
  renderer.render(scene, camera);
}

/* ============ boot: roster, autoload, demo fallback ============ */

function bootDemo() {
  serverUp = false;
  demoLayers().forEach(function (d, i) {
    addLayer(d.id, d.label, d.data.model, PALETTE[i % PALETTE.length], d.data.entries);
  });
  renderRoster();
  autoShapeFirst();
}

function boot() {
  animate();   /* world is live from the first frame: grid, dust, stars */
  consumeViewHash();
  setTimeout(consumeFlyHandoff, 1200);
  var qp = queryParams();
  fetchJson('/api/journals', 8000).then(function (doc) {
    serverUp = true;
    rosterMeta = (doc.journals || []).filter(function (m) { return m.ok !== false; });
    renderRoster();
    /* deep links name their journals; otherwise autoload the two newest
       substantial journals so compare is instant (tiny 1-2 finding
       journals would open an empty-looking world) */
    var wanted;
    if (qp.journals.length) {
      wanted = qp.journals.map(function (fn) {
        var meta = null;
        rosterMeta.forEach(function (m) { if (m.filename === fn) meta = m; });
        return { filename: fn, meta: meta };
      });
    } else {
      var fresh = rosterMeta.filter(function (m) { return (m.step_count || 0) >= 10; }).slice(0, 2);
      if (!fresh.length) fresh = rosterMeta.slice(0, 2);
      wanted = fresh.map(function (m) { return { filename: m.filename, meta: m }; });
    }
    if (!wanted.length) { updateBadge(); return; }
    var chain = Promise.resolve();
    wanted.forEach(function (w) {
      chain = chain.then(function () {
        return fetchJson('/api/journal_file?name=' + encodeURIComponent(w.filename), 15000)
          .then(function (d) {
            addLayer(w.filename, shortConcept(w.meta || {}), d.model || (w.meta && w.meta.model) || 'sim',
              nextColor(), (d.entries || []).map(normEntry));
          })
          .catch(function () { /* skip unreadable journal */ });
      });
    });
    chain.then(function () {
      renderRoster();
      autoShapeFirst();
      if (qp.journals.length && !layers.length) viewFlash('none of the linked journals loaded');
      if (qp.finding && !pendingFinding) {
        pendingFinding = {
          branch: qp.finding.branch, step: qp.finding.step,
          journal: qp.journals[0] || null, fb: null
        };
      }
      tryFocusPending();
    });
  }).catch(function () {
    bootDemo();
  });
}

boot();




