// Lifting trolley animation. Units are metres. Everything that moves is a pure
// function of time (see pose()), so the film can be scrubbed in both directions.
{
const T = THREE, $ = id => document.getElementById(id);
const V = (x, y, z) => new T.Vector3(x, y, z);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ease = u => u * u * u * (u * (6 * u - 15) + 10);

/* ---------- layout ---------- */
const BOX = { w: .4, h: .3, d: .3 };
const REACH = .5;                        // mast to centre of load
const PICK = { x: -1.6, y: .5, z: -2 };  // conveyor pick position (y = roller top)
const COLS = [.2, .95], SHELVES = [.38, .92, 1.44], RACK_X = 2, STAND_OFF = .5;
const JOBS = [[0, 1], [1, 1], [0, 2], [1, 2]]; // [column, shelf] per box
const LIFT = .078 * 4; // m/s: the 175PRX lifts at up to 78 mm/s, shown four times faster
const PITCH = .9, OPEN = .3, SHUT = .2;

/* ---------- timeline ---------- */
const segs = [], grabs = [], drops = [];
let cur = { x: PICK.x, z: COLS[0], yaw: Math.PI, h: .5, grip: OPEN }, total = 0;
const step = (dur, to, label) => {
  const next = { ...cur, ...to };
  segs.push({ t: total, dur, a: cur, b: next, label });
  cur = next; total += dur;
};
const half = BOX.h / 2;
JOBS.forEach(([c, s], i) => {
  const n = `Box ${i + 1} of ${JOBS.length}: `, shelf = s === 2 ? 'top' : 'middle', y = SHELVES[s] + half;
  step(.8, { h: PICK.y + half }, n + 'setting gripper height');
  step(2.6, { z: PICK.z + REACH }, n + 'driving up to the conveyor');
  step(.8, { grip: SHUT }, n + 'gripping the box');
  grabs.push(total);
  step(.9, { h: PICK.y + half + .1 }, n + 'lifting it off the rollers');
  step(3, { z: COLS[c] }, n + 'backing away');
  step(2, { yaw: Math.PI / 2, h: .5 }, n + 'turning to the rack');
  step(2.2, { x: STAND_OFF }, n + 'driving to the rack');
  step((y + .07 - .5) / LIFT, { h: y + .07 }, n + `lifting to the ${shelf} shelf`);
  step(1.9, { x: RACK_X - REACH }, n + 'moving in over the shelf');
  step(.7, { h: y }, n + 'setting it down');
  step(.7, { grip: OPEN }, n + 'releasing the box');
  drops.push(total);
  step(1.8, { x: STAND_OFF }, n + 'reversing out');
  step(Math.max(2.4, (y - .5) / LIFT), { x: PICK.x, h: .5 }, n + 'returning and lowering the gripper');
  step(2, { yaw: Math.PI }, n + 'turning to the conveyor');
});
const DUR = total;
const pose = t => {
  t = clamp(t, 0, DUR - 1e-4);
  const s = segs.find(s => t < s.t + s.dur) || segs[segs.length - 1], u = ease((t - s.t) / s.dur), o = { label: s.label };
  for (const k in s.a) o[k] = s.a[k] + (s.b[k] - s.a[k]) * u;
  return o;
};

// Wheel roll, castor angle and walking phase depend on motion history: tabulate once.
const WHEELS = [[-.258, .582, .05], [.258, .582, .05], [-.258, -.251, .075], [.258, -.251, .075]], WALK = .76, STRIDE = .42; // x, z, radius
const HZ = 60, table = [];
{
  let p = pose(0), roll = [0, 0, 0, 0], ang = [0, 0, 0, 0], ph = 0, amp = 0, dx = 0, dz = 1;
  const localV = (p, q, lx, lz) => { // velocity of a trolley-local point, in trolley axes
    const w = (q.yaw - p.yaw) * HZ, vx = (q.x - p.x) * HZ, vz = (q.z - p.z) * HZ, s = Math.sin(p.yaw), c = Math.cos(p.yaw);
    return [vx * c - vz * s + w * lz, vx * s + vz * c - w * lx];
  };
  for (let i = 0; i <= DUR * HZ + 1; i++) {
    const q = pose((i + 1) / HZ);
    WHEELS.forEach(([lx, lz, r], k) => {
      const [a, b] = localV(p, q, lx, lz), sp = Math.hypot(a, b);
      if (sp > .01) {
        let d = Math.atan2(a, b) - ang[k];
        d -= Math.PI * Math.round(d / Math.PI);
        ang[k] += d * Math.min(1, sp * .4);
        roll[k] += (a * Math.sin(ang[k]) + b * Math.cos(ang[k])) / HZ / r;
      }
    });
    const [a, b] = localV(p, q, 0, -WALK), sp = Math.hypot(a, b);
    if (sp > .02) { dx = a / sp; dz = b / sp; }
    amp += (clamp(sp / .35, 0, 1) - amp) * .12;
    ph += sp / HZ / (2 * STRIDE);
    table.push({ roll: [...roll], ang: [...ang], ph, amp, dx, dz });
    p = q;
  }
}

/* ---------- renderer ---------- */
let R;
try { R = new T.WebGLRenderer({ antialias: true }); }
catch (e) { $('step').textContent = 'This animation needs WebGL, which this browser has switched off.'; throw e; }
R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = .92;
R.setPixelRatio(Math.min(devicePixelRatio, 2));
$('stage').append(R.domElement);
R.domElement.setAttribute('role', 'img');
R.domElement.setAttribute('aria-label', 'Operator using a Pronomic Lift&Drive 175PRX to move boxes from a conveyor to a rack');
const S = new T.Scene(); S.background = new T.Color('#dfe3e2'); S.fog = new T.Fog('#dfe3e2', 11, 30);
const cam = new T.PerspectiveCamera(36, 1, .1, 60);

const mat = (color, rough = .6, metal = 0, o = {}) => new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...o });
const M = {
  white: mat('#f1f2ef', .35), graphite: mat('#2b3136', .5, .2), orange: mat('#e8500f', .4), alu: mat('#d9dcdd', .36, .45),
  steel: mat('#8d9599', .38, .9), rubber: mat('#1b1d1f', .85), blue: mat('#23406b', .5, .1), band: mat('#89928f', .95), beam: mat('#ee6a1c', .5, .1),
  wood: mat('#c79a63', .85), wall: mat('#e9e8e2', .95), yellow: mat('#f2b90f', .6),
  green: mat('#35c46a', .4, 0, { emissive: '#1fae55', emissiveIntensity: .9 }),
  machine: mat('#dfe5e6', .5), glass: mat('#24343d', .1, .4), glow: new T.MeshBasicMaterial({ color: '#ffffff', fog: false })
};

{ // soft-box environment for reflections
  const e = new T.Scene(); e.background = new T.Color('#6c7376');
  for (const [x, y, z, w, h, i] of [[0, 5, 0, 7, 2, 4], [-6, 2, 2, 3, 4, 2], [6, 3, 4, 2, 5, 2.5]]) {
    const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(i, i, i), side: T.DoubleSide }));
    m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m);
  }
  const g = new T.PMREMGenerator(R); S.environment = g.fromScene(e, .04).texture; g.dispose();
}
S.add(new T.HemisphereLight('#ffffff', '#8d8779', .25));
const sun = new T.DirectionalLight('#fff0d8', 3.4);
sun.position.set(-3.5, 7.5, 5); sun.target.position.set(0, 0, -.4); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048); sun.shadow.radius = 5; sun.shadow.bias = -.0004; sun.shadow.normalBias = .02;
Object.assign(sun.shadow.camera, { left: -7, right: 6, top: 6, bottom: -6, near: 1, far: 20 });
S.add(sun, sun.target);

/* ---------- mesh helpers ---------- */
const add = (parent, geo, m, x = 0, y = 0, z = 0, shadow = true) => {
  const o = new T.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = shadow; parent.add(o); return o;
};
const rgeo = (w, h, d, r = .012, s = 3) => { // rounded box
  const n = 2 * s + 1, g = new T.BoxGeometry(1, 1, 1, n, n, n).toNonIndexed(), P = g.attributes.position, N = g.attributes.normal, v = V();
  r = Math.min(r, w / 2, h / 2, d / 2);
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i);
    const sg = [Math.sign(v.x), Math.sign(v.y), Math.sign(v.z)];
    v.set(v.x - sg[0] * .5 / n, v.y - sg[1] * .5 / n, v.z - sg[2] * .5 / n).normalize();
    N.setXYZ(i, v.x, v.y, v.z);
    P.setXYZ(i, sg[0] * (w / 2 - r) + v.x * r, sg[1] * (h / 2 - r) + v.y * r, sg[2] * (d / 2 - r) + v.z * r);
  }
  return g;
};
const rbox = (p, w, h, d, m, x, y, z, r) => add(p, rgeo(w, h, d, r), m, x, y, z);
const box = (p, w, h, d, m, x, y, z, sh) => add(p, new T.BoxGeometry(w, h, d), m, x, y, z, sh);
const cyl = (p, r, l, m, x, y, z, axis = 'y', r2 = r) => {
  const o = add(p, new T.CylinderGeometry(r2, r, l, 28), m, x, y, z);
  if (axis === 'x') o.rotation.z = Math.PI / 2; if (axis === 'z') o.rotation.x = Math.PI / 2; return o;
};
const many = (geo, m, list, shadow = true) => {
  const o = new T.InstancedMesh(geo, m, list.length), q = new T.Matrix4();
  list.forEach(([x, y, z], i) => o.setMatrixAt(i, q.makeTranslation(x, y, z)));
  o.castShadow = o.receiveShadow = shadow; S.add(o); return o;
};
const canvasTex = (w, h, draw) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t;
};
let seed = 7; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;

/* ---------- cartons ---------- */
const cardboard = (g, w, h) => {
  g.fillStyle = '#c4935c'; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 700; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '255,225,180' : '90,55,20'},.05)`; g.fillRect(rnd() * w, rnd() * h, 60 * rnd(), 1.5); }
};
const side = canvasTex(512, 384, (g, w, h) => {
  cardboard(g, w, h);
  g.fillStyle = '#d9b17c'; g.fillRect(w / 2 - 32, 0, 64, 80);
  g.fillStyle = '#f7f7f3'; g.fillRect(300, 200, 165, 120);
  g.fillStyle = '#1b1b1b'; for (let x = 315; x < 448;) { const b = 2 + rnd() * 6; g.fillRect(x, 215, b, 58); x += b + 2 + rnd() * 5; }
  g.fillRect(315, 285, 90, 7); g.fillRect(315, 299, 60, 7);
  g.strokeStyle = g.fillStyle = '#5b3a18'; g.lineWidth = 8;
  for (const x of [80, 145]) { g.beginPath(); g.moveTo(x, 310); g.lineTo(x, 235); g.stroke(); g.beginPath(); g.moveTo(x - 22, 242); g.lineTo(x, 210); g.lineTo(x + 22, 242); g.fill(); }
  g.fillRect(50, 318, 125, 7);
});
const topT = canvasTex(512, 384, (g, w, h) => {
  cardboard(g, w, h); g.fillStyle = '#6e4a22'; g.fillRect(0, h / 2 - 1, w, 3); g.fillStyle = 'rgba(228,190,138,.85)'; g.fillRect(0, h / 2 - 32, w, 64);
});
const cs = mat('#fff', .85, 0, { map: side }), ct = mat('#fff', .85, 0, { map: topT });
const cartonGeo = new T.BoxGeometry(BOX.w, BOX.h, BOX.d), cartonMat = [cs, cs, ct, ct, cs, cs];
const carton = (x, y, z, yaw = 0) => { const b = add(S, cartonGeo, cartonMat, x, y, z); b.rotation.y = yaw; return b; };

/* ---------- factory ---------- */
{
  const floorT = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#9da3a2'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h, r = 30 + rnd() * 130, q = g.createRadialGradient(x, y, 0, x, y, r), c = rnd() > .5 ? '255,255,250' : '80,88,90';
      q.addColorStop(0, `rgba(${c},.06)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(x - r, y - r, 2 * r, 2 * r);
    }
    g.strokeStyle = 'rgba(60,66,68,.35)'; g.lineWidth = 2; g.strokeRect(0, 0, w, h);
  });
  floorT.wrapS = floorT.wrapT = T.RepeatWrapping; floorT.repeat.set(6, 6);
  const f = add(S, new T.PlaneGeometry(30, 30), mat('#fff', .42, 0, { map: floorT }), 0, 0, 0); f.rotation.x = -Math.PI / 2; f.castShadow = false;
  const line = (w, d, x, z) => { const l = add(S, new T.PlaneGeometry(w, d), M.yellow, x, .003, z); l.rotation.x = -Math.PI / 2; l.castShadow = false; };
  line(9.5, .08, -1.6, -1.35); line(9.5, .08, -1.6, 2.6); line(.08, 3.87, 3.11, .625);

  // back and left walls; the other two sides stay open for the camera
  box(S, 24, 1.3, .2, M.band, 2, .65, -7.1, false); box(S, 24, 5.4, .2, M.wall, 2, 4, -7.11, false);
  box(S, .2, 1.3, 16, M.band, -7.6, .65, .9, false); box(S, .2, 5.4, 16, M.wall, -7.61, 4, .9, false);
  for (let i = 0; i < 6; i++) { box(S, 2.5, 1.1, .05, M.glow, -5.5 + i * 3.2, 4.3, -6.98, false); box(S, .05, 1.1, .08, M.graphite, -5.5 + i * 3.2, 4.3, -6.96, false); }
  for (let i = 0; i < 6; i++) box(S, .28, 6.5, .28, M.wall, -7.1 + i * 3.2, 3.25, -6.8);
  for (let i = 0; i < 4; i++) { // roof trusses and lamps
    const z = -5.5 + i * 2.6;
    box(S, 24, .12, .12, M.steel, 2, 5.9, z, false); box(S, 24, .08, .08, M.steel, 2, 5.4, z, false);
    for (let k = 0; k < 16; k++) { const d = box(S, .05, .75, .05, M.steel, -7 + k * 1.2, 5.65, z, false); d.rotation.z = k % 2 ? .8 : -.8; }
    for (const x of [-4, 0, 4]) { box(S, 1.5, .08, .22, M.white, x, 5.2, z, false); box(S, 1.4, .02, .16, M.glow, x, 5.15, z, false); }
  }
  // storage racking along the back wall
  const up = [], bm = [], bx = [], pal = [];
  for (let b = 0; b < 4; b++) {
    const x0 = -3.6 + b * 2.6;
    for (const z of [-6.4, -5.5]) { up.push([x0, 1.9, z]); if (b === 3) up.push([x0 + 2.6, 1.9, z]); }
    for (const y of [.12, 1.35, 2.6]) {
      for (const z of [-6.4, -5.5]) bm.push([x0 + 1.3, y, z]);
      for (const px of [.7, 1.9]) {
        pal.push([x0 + px, y + .11, -5.95]);
        const n = rnd() > .15 ? 1 + (rnd() > .35) : 0;
        for (let l = 0; l < n; l++) for (const ox of [-.27, .27]) for (const oz of [-.2, .2]) bx.push([x0 + px + ox, y + .35 + l * .36, -5.95 + oz]);
      }
    }
  }
  many(new T.BoxGeometry(.09, 3.8, .09), M.blue, up); many(new T.BoxGeometry(2.5, .11, .05), M.beam, bm);
  many(new T.BoxGeometry(1.1, .13, .85), M.wood, pal); many(new T.BoxGeometry(.52, .35, .38), [cs, cs, ct, ct, cs, cs], bx);
  // machining cell
  const m = new T.Group(); m.position.set(5.4, 0, -2.6); m.rotation.y = -.5; S.add(m);
  rbox(m, 2.3, 1.9, 1.4, M.machine, 0, 1.05, 0, .06); box(m, 2.3, .12, 1.4, M.graphite, 0, .06, 0); rbox(m, 1, .9, .06, M.glass, -.35, 1.25, .7, .03);
  rbox(m, .42, .6, .1, M.graphite, .72, 1.3, .73, .03); box(m, .3, .2, .02, M.green, .72, 1.42, .785); box(m, 2.3, .16, .02, M.blue, 0, .5, .705);
  cyl(m, .03, .3, M.steel, .9, 2.12, 0); cyl(m, .045, .1, M.green, .9, 2.3, 0); cyl(m, .045, .1, M.yellow, .9, 2.4, 0); cyl(m, .045, .1, M.orange, .9, 2.5, 0);
  // loaded floor pallets
  for (const [px, pz, n] of [[-5.6, .2, 3], [-5.6, 1.7, 2]]) {
    for (const dz of [-.36, 0, .36]) box(S, 1, .1, .1, M.wood, px, .05, pz + dz);
    for (let i = 0; i < 6; i++) box(S, .13, .025, .85, M.wood, px - .43 + i * .172, .113, pz);
    for (let l = 0; l < n; l++) for (const ox of [-.22, .22]) for (const oz of [-.16, .16]) carton(px + ox, .275 + l * .301, pz + oz, rnd() * .04 - .02);
  }
  // guard rail behind the rack
  for (const z of [-1.2, .2, 1.6]) cyl(S, .035, .9, M.yellow, 3.4, .45, z);
  cyl(S, .03, 2.8, M.yellow, 3.4, .88, .2, 'z'); cyl(S, .03, 2.8, M.yellow, 3.4, .48, .2, 'z');
}

/* ---------- conveyor ---------- */
const rollers = [];
{
  const x0 = -7.5, x1 = -1.25, L = x1 - x0, mid = (x0 + x1) / 2;
  for (const s of [-1, 1]) box(S, L, .1, .035, M.steel, mid, PICK.y - .055, PICK.z + s * .25);
  const g = new T.CylinderGeometry(.024, .024, .46, 14).rotateX(Math.PI / 2);
  for (let x = x0 + .05; x < x1; x += .075) rollers.push([x, PICK.y - .024, PICK.z]);
  many(g, M.alu, rollers);
  box(S, .03, .07, .5, M.orange, PICK.x + BOX.w / 2 + .1, PICK.y - .005, PICK.z);
  for (const x of [-6.6, -4.7, -2.75]) { for (const s of [-1, 1]) { box(S, .05, .42, .05, M.graphite, x, .21, PICK.z + s * .24); box(S, .11, .015, .11, M.graphite, x, .008, PICK.z + s * .24); } box(S, .04, .04, .46, M.graphite, x, .2, PICK.z); }
  // end support stands behind the pick zone so the trolley legs pass beneath
  box(S, .05, .42, .05, M.graphite, -1.255, .21, PICK.z - .27);
  // wall opening
  box(S, .1, 1.15, 1.1, M.rubber, -7.47, .8, PICK.z, false); box(S, .14, .1, 1.3, M.yellow, -7.44, 1.4, PICK.z);
  for (const s of [-1, 1]) box(S, .14, 1.4, .1, M.yellow, -7.44, .7, PICK.z + s * .6);
}

/* ---------- destination rack ---------- */
{
  const z0 = COLS[0] - .48, z1 = COLS[1] + .48, L = z1 - z0, mid = (z0 + z1) / 2;
  for (const z of [z0, z1]) {
    for (const x of [RACK_X - .27, RACK_X + .27]) { box(S, .06, 2.15, .05, M.blue, x, 1.075, z); box(S, .12, .015, .1, M.graphite, x, .008, z); }
    for (const [y, r] of [[.65, .8], [1.25, -.8], [1.85, .8]]) { const d = box(S, .03, .72, .02, M.steel, RACK_X, y, z); d.rotation.z = r; }
  }
  for (const y of SHELVES) {
    box(S, .56, .02, L - .05, M.alu, RACK_X, y - .01, mid);
    for (const x of [RACK_X - .28, RACK_X + .28]) box(S, .035, .07, L - .05, M.beam, x, y - .045, mid);
  }
  for (const z of COLS) carton(RACK_X, SHELVES[0] + half, z, Math.PI / 2);
}

/* ---------- Pronomic Lift&Drive 175PRX (faces local +z, column centre at origin) ----------
   Standard version per TD_Lift&Drive_175PRX_EN_231101: height 2000, length 990, width 578 over the castors,
   454 between them, leg height 142, leg tip to tool plate 529. Frame shape measured from the sheet's drawing,
   which shows the low-castor version, raised by the 52 mm the table gives between the two. */
const trolley = new T.Group(); S.add(trolley);
const castors = [], carriage = new T.Group(), arms = []; let coil;
{
  const g = trolley, pro = mat('#2583c6', .38), inox = mat('#c3c6c6', .34, .6), black = mat('#17191b', .55), red = mat('#c8242b', .45), white = mat('#f4f5f3', .5);
  const extrude = (pts, depth, bevel = .003) => new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(...p))), { depth: depth - 2 * bevel, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2 }).translate(0, 0, bevel - depth / 2);
  const sideways = geo => geo.rotateY(-Math.PI / 2); // profile drawn in (z, y), thickness across x
  const tube = (pts, r, m, p = g) => add(p, new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(a => V(...a)), false, 'centripetal'), 90, r, 14), m);
  const decal = (w, h, cw, ch, draw, p, x, y, z) => { const o = add(p, new T.PlaneGeometry(w, h), mat('#fff', .5, 0, { map: canvasTex(cw, ch, draw), transparent: true, polygonOffset: true, polygonOffsetFactor: -2 }), x, y, z); o.castShadow = false; return o; };
  const bolt = (x, y, z, axis = 'x') => cyl(g, .007, .005, M.alu, x, y, z, axis);

  // side frames: leg and raked upright in one piece
  const frame = sideways(extrude([[.026, .068], [.464, .068], [.532, .138], [.127, .138], [-.044, .571], [-.155, .571], [-.155, .527], [-.058, .276], [-.245, .276], [-.245, .206], [-.029, .206]], .04, .004));
  for (const s of [-1, 1]) {
    const x = s * .258;
    add(g, frame, pro, x, 0, 0);
    rbox(g, .056, .01, .095, pro, x, .137, .5655, .004); cyl(g, .01, .003, M.steel, x, .143, .582);
    const hz = decal(.026, .27, 48, 432, (c, w, h) => { c.fillStyle = '#20242a'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd21c'; for (let i = 0; i < 9; i++) if (i !== 4) { c.beginPath(); c.moveTo(4, i * 48 + 26); c.lineTo(w - 4, i * 48 + 8); c.lineTo(w - 4, i * 48 + 26); c.lineTo(4, i * 48 + 44); c.fill(); } c.fillStyle = '#e8ebec'; c.fillRect(0, 194, w, 44); }, g, x, .1425, .33);
    hz.rotation.x = -Math.PI / 2;
    const leaf = decal(.06, .06, 128, 128, (c) => { c.translate(64, 64); c.rotate(-.75); c.fillStyle = '#fff'; c.beginPath(); c.ellipse(0, 0, 54, 34, 0, 0, 7); c.fill(); c.globalCompositeOperation = 'destination-out'; c.lineWidth = 7; c.beginPath(); c.moveTo(-60, 8); c.quadraticCurveTo(0, 14, 40, -14); c.stroke(); }, g, s * .2785, .165, .05);
    leaf.rotation.y = s * Math.PI / 2;
    for (const [z, y] of [[-.055, .552], [-.055, .526], [-.142, .552], [-.142, .526], [.066, .252], [.063, .225], [-.023, .252], [-.023, .225]]) bolt(s * .2785, y, z);
    // rear arm, castor post
    cyl(g, .019, .118, pro, x, .259, -.251); cyl(g, .0205, .01, black, x, .32, -.251);
    tube([[x, .285, -.235], [s * .225, .29, -.225], [s * .13, .355, -.18], [s * .115, .362, -.171]], .006, M.alu);
  }
  cyl(g, .012, .24, red, 0, .362, -.171, 'x'); // foot brake
  // cross members and motor housing
  rbox(g, .476, .049, .095, M.alu, 0, .543, -.097, .006); rbox(g, .476, .048, .125, M.alu, 0, .234, .023, .006);
  rbox(g, .34, .107, .14, inox, -.065, .1635, .003, .006);
  for (const s of [-1, 1]) decal(.055, .055, 128, 128, (c) => { c.fillStyle = '#fff'; c.fillRect(0, 0, 128, 128); c.fillStyle = '#222'; c.fillRect(50, 34, 26, 58); c.strokeStyle = '#d21f26'; c.lineWidth = 13; c.beginPath(); c.arc(64, 64, 48, 0, 7); c.moveTo(30, 30); c.lineTo(98, 98); c.stroke(); }, g, s * .145, .2595, .023).rotation.x = -Math.PI / 2;
  // aluminium column: grooved extrusion, 2000 mm to the top
  const a = .048, b = .0575, q = .013, d = .012, col = [];
  for (const [x, z] of [[-a, -b], [-q, -b], [-q, -b + d], [q, -b + d], [q, -b], [a, -b], [a, -.03], [a - .006, -.024], [a - .006, .024], [a, .03], [a, b], [.038, b], [.038, b - d], [.022, b - d], [.022, b], [-.022, b], [-.022, b - d], [-.038, b - d], [-.038, b], [-a, b], [-a, .03], [-a + .006, .024], [-a + .006, -.024], [-a, -.03]]) col.push([x, -z]);
  const cg = extrude(col, 1.79, .0015).rotateX(-Math.PI / 2); add(g, cg, M.alu, 0, 1.103, 0);
  rbox(g, .098, .006, .117, M.steel, 0, 1.997, 0, .002); for (const x of [-.034, .034]) for (const z of [-.037, .037]) cyl(g, .005, .004, M.graphite, x, 2.001, z);
  for (const x of [-.03, .03]) box(g, .014, 1.72, .002, black, x, 1.12, b - d + .001);
  for (const s of [-1, 1]) {
    const t = decal(.036, .34, 100, 944, (c, w, h) => { c.translate(w / 2, h / 2); c.rotate(Math.PI / 2); c.fillStyle = '#3fae49'; c.font = '600 82px Ubuntu, Barlow, Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Lift&Drive 175PRX', 0, 4, 920); }, g, s * (a - .0045), 1.77, 0);
    t.rotation.y = s * Math.PI / 2;
  }
  // handlebar and hand control
  rbox(g, .062, .12, .02, pro, 0, 1.3, -.066, .004); rbox(g, .05, .045, .05, pro, 0, 1.3, -.09, .006); cyl(g, .017, .03, black, .045, 1.335, -.09, 'x');
  for (const s of [-1, 1]) {
    tube([[0, 1.3, -.1], [s * .06, 1.302, -.105], [s * .13, 1.312, -.12], [s * .195, 1.312, -.14], [s * .23, 1.28, -.165], [s * .25, 1.19, -.228], [s * .252, 1.135, -.266], [s * .232, 1.112, -.275], [s * .19, 1.11, -.275], [s * .08, 1.11, -.275]], .0125, pro);
    cyl(g, .0132, .014, black, s * .077, 1.11, -.275, 'x');
  }
  const rc = new T.Group(); rc.position.set(-.035, 1.245, -.118); rc.rotation.x = .2; g.add(rc); rbox(rc, .042, .15, .026, M.graphite, 0, 0, 0, .008);
  for (const y of [.035, .008]) rbox(rc, .02, .017, .008, M.steel, 0, y, -.014, .003);
  tube([[-.035, 1.17, -.105], [-.03, 1.1, -.13], [.01, 1.03, -.09], [.045, .96, -.075], [.05, .9, -.09]], .004, black);
  // PowerDrive control unit with lithium battery
  const cheek = sideways(extrude([[-.056, .585], [-.15, .585], [-.166, .605], [-.166, .8], [-.15, .895], [-.075, .91], [-.056, .89]], .02, .004));
  for (const s of [-1, 1]) { add(g, cheek, black, s * .124, .008, 0); rbox(g, .008, .07, .05, M.graphite, s * .135, .748, -.115, .003); rbox(g, .008, .06, .05, M.graphite, s * .135, .658, -.115, .003); }
  rbox(g, .232, .22, .1, M.alu, 0, .708, -.11, .008); rbox(g, .232, .018, .075, M.alu, 0, .908, -.105, .004); rbox(g, .232, .1, .08, black, 0, .86, -.1, .01);
  const face = new T.Group(); face.position.set(0, .858, -.1545); face.rotation.set(.16, Math.PI, 0, 'YXZ'); g.add(face);
  rbox(face, .23, .085, .012, black, 0, 0, -.004, .004);
  decal(.19, .07, 760, 280, (c, w, h) => { c.fillStyle = '#17191b'; c.fillRect(0, 0, w, h); c.fillStyle = '#dff3e4'; c.fillRect(270, 60, 220, 150); c.fillStyle = '#16301c'; c.font = '600 60px Barlow, Arial'; c.fillText('24 V', 300, 155); c.fillStyle = '#fff'; c.font = '600 34px Barlow, Arial'; c.fillText('PRONOMIC', 40, 140); for (const [x, y] of [[620, 90], [620, 190], [570, 140], [670, 140]]) { c.beginPath(); c.arc(x, y, 15, 0, 7); c.fill(); } }, face, 0, 0, .0035);
  decal(.07, .05, 280, 200, (c) => { c.fillStyle = '#2583c6'; c.font = '700 130px Barlow, Arial'; c.fillText('Li', 30, 140); }, g, .065, .643, -.1612).rotation.y = Math.PI;
  rbox(g, .1, .1, .03, inox, 0, .56, -.07, .004);

  WHEELS.forEach(([x, z, r], k) => {
    const c = new T.Group(); c.position.set(x, 0, z); g.add(c);
    const w = new T.Group(), rear = k > 1, tr = rear ? -.052 : -.0385, top = rear ? .2 : .134, hw = rear ? .016 : .013; w.position.set(0, r, tr); c.add(w);
    cyl(w, r, hw * 1.7, M.rubber, 0, 0, 0, 'x'); cyl(w, r * .68, hw * 1.85, M.graphite, 0, 0, 0, 'x'); cyl(w, r * .22, hw * 2.4, M.alu, 0, 0, 0, 'x');
    for (let i = 0; i < 5; i++) { const t = i * 1.2566; cyl(w, r * .1, hw * 1.95, M.steel, 0, Math.cos(t) * r * .46, Math.sin(t) * r * .46, 'x'); }
    const f = sideways(extrude([[tr - .011, r - .01], [tr + .011, r - .01], [.024, top - .012], [-.026, top - .012]], .004, .001));
    for (const s of [-1, 1]) add(c, f, M.alu, s * (hw + .005), 0, 0);
    rbox(c, hw * 2 + .016, .006, .052, M.alu, 0, top - .012, 0, .002); cyl(c, .021, .012, M.steel, 0, top - .004, 0);
    castors.push([c, w]);
  });

  // carriage with Squeeze&Turn 110 kg, double arms; its origin is the gripping height
  g.add(carriage);
  rbox(carriage, .05, .287, .026, M.graphite, 0, .02, .071, .004); for (const y of [-.1, -.02, .06, .14]) cyl(carriage, .006, .004, M.alu, 0, y, .085, 'z');
  rbox(carriage, .15, .17, .05, inox, 0, .01, .108, .006); rbox(carriage, .12, .06, .05, black, 0, .125, .11, .008); cyl(carriage, .06, .05, black, 0, 0, .15, 'z'); cyl(carriage, .045, .02, M.steel, 0, 0, .178, 'z');
  rbox(carriage, .7, .1, .062, M.alu, 0, 0, .213, .005); // squeeze column
  for (const y of [-.03, -.01, .01, .03]) box(carriage, .7, .006, .002, M.graphite, 0, y, .2445);
  for (const s of [-1, 1]) {
    rbox(carriage, .03, .116, .078, inox, s * .362, 0, .213, .004);
    const m = new T.Group(); carriage.add(m);
    rbox(m, .075, .11, .014, inox, s * .05, 0, .252, .003); for (const y of [-.038, .038]) cyl(m, .006, .006, M.graphite, s * .05, y, .26, 'z');
    rbox(m, .022, .04, .36, inox, s * .043, 0, .435, .003); rbox(m, .018, .09, .05, inox, s * .026, 0, .5, .003);
    rbox(m, .008, .16, .23, inox, s * .014, 0, .5, .002); rbox(m, .01, .155, .225, M.rubber, s * .005, 0, .5, .003);
    arms.push([m, s]);
  }
  // coiled cable from the column to the turn unit, stretched as the carriage moves
  class Helix extends T.Curve { getPoint(t, o = V()) { const e = Math.min(1, t * 12, (1 - t) * 12); return o.set(Math.cos(t * 176) * .014 * e, t, Math.sin(t * 176) * .014 * e); } }
  coil = add(g, new T.TubeGeometry(new Helix(), 560, .0042, 6), black, .074, 0, .03);
}

/* ---------- operator (skinned human from operator.js) ---------- */
const man = new T.Group(); man.position.z = -WALK; trolley.add(man);
const Q = () => new T.Quaternion(), turnBy = (axis, a) => Q().setFromAxisAngle(axis, a);
const EX = V(1, 0, 0), EY = V(0, 1, 0), EZ = V(0, 0, 1);
const bones = {}, rest = {}, pos = {}, rot = {}, parentOf = {};
{
  const data = window.OPERATOR, list = data.bones.map(b => {
    const o = bones[b.name] = new T.Bone(); rest[b.name] = V(...b.head); parentOf[b.name] = b.parent;
    o.position.copy(rest[b.name]); if (b.parent) { o.position.sub(rest[b.parent]); bones[b.parent].add(o); }
    return o;
  });
  man.add(bones.pelvis); man.updateMatrixWorld(true);
  const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer;
  const image = (key, color = true) => { const t = new T.TextureLoader().load(data.tex[key]); if (color) t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
  const look = (map, rough, o = {}) => new T.MeshStandardMaterial({ map: image(map), roughness: rough, ...o });
  const cut = { alphaTest: .35, side: T.DoubleSide }, soft = { transparent: true, depthWrite: false, side: T.DoubleSide };
  const mats = {
    skin: look('skin', .58), clothes: look('clothes', .9, { normalMap: image('folds', false), normalScale: new T.Vector2(1.3, 1.3), side: T.DoubleSide }), shoes: look('shoes', .5, { side: T.DoubleSide }),
    eyes: look('eyes', .15), brows: look('brows', .8, soft), lashes: look('lashes', .8, soft), hair: look('hair', .75, cut), vest: look('vest', .7, cut)
  };
  const skeleton = new T.Skeleton(list, data.bones.map(b => new T.Matrix4().makeTranslation(...b.head.map(v => -v))));
  for (const [name, p] of Object.entries(data.parts)) {
    const g = new T.BufferGeometry(), i16 = new Int16Array(bytes(p.p)), f = Float32Array.from(i16, v => v / 10000);
    g.setAttribute('position', new T.BufferAttribute(f, 3));
    g.setAttribute('normal', new T.BufferAttribute(new Int8Array(bytes(p.n)), 3, true));
    g.setAttribute('uv', new T.BufferAttribute(new Uint16Array(bytes(p.u)), 2, true));
    g.setAttribute('skinIndex', new T.BufferAttribute(new Uint8Array(bytes(p.j)), 4));
    g.setAttribute('skinWeight', new T.BufferAttribute(new Uint8Array(bytes(p.w)), 4, true));
    g.setIndex(new T.BufferAttribute(new Uint16Array(bytes(p.i)), 1));
    const m = new T.SkinnedMesh(g, mats[name]); m.bind(skeleton, new T.Matrix4()); m.frustumCulled = false;
    m.castShadow = !mats[name].transparent; m.receiveShadow = true; man.add(m);
  }
  // ear defenders, fixed to the head bone
  const h = new T.Group(); h.position.set(0, .002, .008); bones.head.add(h);
  const band = add(h, new T.TorusGeometry(.1, .008, 10, 40, Math.PI), M.graphite, 0, .035, -.008); band.rotation.x = -.12; band.scale.set(.98, 1.45, 1.6);
  for (const s of [-1, 1]) {
    const c = rbox(h, .034, .088, .066, M.graphite, s * .096, 0, 0, .016); c.rotation.z = s * .08;
    rbox(h, .012, .062, .044, M.yellow, s * .115, .001, 0, .006).rotation.z = s * .08; rbox(h, .02, .08, .06, M.rubber, s * .08, -.001, 0, .009);
  }
}
const joint = (a, b, l1, l2, pole) => { // two-bone inverse kinematics
  const d = V().subVectors(b, a), n = Math.min(d.length(), l1 + l2 - .001); d.normalize();
  const x = (l1 * l1 - l2 * l2 + n * n) / (2 * n), p = pole.clone().addScaledVector(d, -pole.dot(d)).normalize();
  return a.clone().addScaledVector(d, x).addScaledVector(p, Math.sqrt(Math.max(0, l1 * l1 - x * x)));
};
const frameQ = (dir, pole) => { const y = dir.clone().normalize(), z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize(); return Q().setFromRotationMatrix(new T.Matrix4().makeBasis(V().crossVectors(y, z), y, z)); };
const swing = (d0, p0, d1, p1) => frameQ(d1, p1).multiply(frameQ(d0, p0).invert()); // rotation taking one direction + pole to another
const sub = (a, b) => V().subVectors(a, b), len = (a, b) => rest[a].distanceTo(rest[b]);
const place = n => { const p = parentOf[n]; return pos[n] = p ? sub(rest[n], rest[p]).applyQuaternion(rot[p]).add(pos[p]) : pos[n]; };
const turn = (n, q) => { rot[n] = q; const p = parentOf[n]; bones[n].quaternion.copy(p ? rot[p].clone().invert().multiply(q) : q); };
const bend = (a, b, c) => { const d = sub(c, a).normalize(), e = sub(b, a); return e.addScaledVector(d, -e.dot(d)).normalize(); };

const SIDES = ['.L', '.R'].map((s, i) => {
  const r = n => rest[n + s], palmDir = sub(r('finger3-1'), r('hand')).normalize(), curl = sub(r('finger3-3'), r('finger3-1'));
  return { s, x: i ? -1 : 1, palmDir, palm: curl.addScaledVector(palmDir, -curl.dot(palmDir)).normalize(), elbow: bend(r('upperarm'), r('forearm'), r('hand')) };
});
for (const S of SIDES) for (const f of '12345') for (const k of '123') { // fingers closed round the handle
  const n = `finger${f}-${k}`, d = k === '3' ? sub(rest[n + S.s], rest[`finger${f}-2` + S.s]) : sub(rest[`finger${f}-${+k + 1}` + S.s], rest[n + S.s]);
  bones[n + S.s].quaternion.copy(turnBy(V().crossVectors(d, S.palm).normalize(), f === '1' ? [.35, .35, .5][k - 1] : [.55, .95, .7][k - 1]));
}

const STANCE = .6, CYCLE = 2 * STRIDE;
const walkPose = (k, p, t) => {
  const c = k.ph * 2 * Math.PI, breathe = Math.sin(t * 1.5) * .006, busy = 1 - k.amp;
  pos.pelvis = V(Math.sin(c + .6) * .014 * k.amp + Math.sin(t * .45) * .008 * busy, rest.pelvis.y - .008 - k.amp * (.034 - Math.cos(2 * c) * .012), rest.pelvis.z - .01);
  bones.pelvis.position.copy(pos.pelvis);
  const tw = Math.cos(c) * .09 * k.amp * k.dz;
  turn('pelvis', Q().setFromEuler(new T.Euler(.03, tw, Math.sin(c) * .025 * k.amp)));
  for (const [n, pitch, yaw] of [['spine', .05, tw * .3], ['chest', .1 + breathe, -tw * .5]]) { place(n); turn(n, Q().setFromEuler(new T.Euler(pitch + k.amp * k.dz * .03, yaw, 0))); }
  // look past the mast at the gripper
  place('neck');
  const lookAt = V(.22, p.h, WALK + REACH), e = sub(lookAt, pos.neck), yaw = Math.atan2(e.x, e.z), pitch = clamp(-Math.atan2(e.y + .12, e.z), -.35, .75) * .75;
  turn('neck', Q().setFromEuler(new T.Euler(pitch * .45 + .05, yaw * .45, 0, 'YXZ'))); place('head'); turn('head', Q().setFromEuler(new T.Euler(pitch, yaw, 0, 'YXZ')));

  for (const S of SIDES) {
    const n = m => m + S.s, u = (((k.ph + (S.x > 0 ? .5 : 0)) % 1) + 1) % 1, reach = CYCLE * STANCE / 2;
    const w = u < STANCE ? 0 : (u - STANCE) / (1 - STANCE), a = (u < STANCE ? reach - CYCLE * u : -reach + 2 * reach * ease(w)) * k.amp;
    // heel lifts as the foot trails, toes lift as it lands
    const late = clamp((u - .38) / (STANCE - .38), 0, 1), dir = k.dz;
    const tip = (u < STANCE ? late * .5 - clamp(1 - u / .1, 0, 1) * .22 : w < .55 ? .5 * (1 - w / .55) : -.22 * (w - .55) / .45) * k.amp * dir;
    const heel = Math.max(0, tip) * .14 + Math.max(0, -tip) * .05;
    const splay = V(S.x * .13, 0, 1), foot = V(S.x * .105 + k.dx * a * .75, rest[n('foot')].y + heel + Math.sin(w * Math.PI) * .05 * k.amp, k.dz * a - .02 + Math.max(0, tip) * .06);
    place(n('thigh'));
    const knee = joint(pos[n('thigh')], foot, len(n('thigh'), n('shin')), len(n('shin'), n('foot')), V(S.x * .12, 0, 1));
    turn(n('thigh'), swing(sub(rest[n('shin')], rest[n('thigh')]), EZ, sub(knee, pos[n('thigh')]), splay));
    place(n('shin')); turn(n('shin'), swing(sub(rest[n('foot')], rest[n('shin')]), EZ, sub(foot, pos[n('shin')]), splay));
    place(n('foot'));
    const flat = sub(rest[n('toe')], rest[n('foot')]).setY(0), level = swing(flat, EY, splay, EY);
    turn(n('foot'), turnBy(EX, tip).multiply(level)); place(n('toe')); turn(n('toe'), turnBy(EX, tip > 0 && !w ? tip * .15 : tip).multiply(level));

    // arms: palms on the handlebar
    place(n('clavicle')); turn(n('clavicle'), rot.chest.clone()); place(n('upperarm'));
    const grip = V(S.x * .165, 1.11, WALK - .275), hd = V(-S.x * .12, -.12, 1).normalize(), up = V(0, 1, .12).normalize();
    const wrist = grip.clone().addScaledVector(hd, -.082).addScaledVector(up, .032);
    const elbow = joint(pos[n('upperarm')], wrist, len(n('upperarm'), n('forearm')), len(n('forearm'), n('hand')), V(S.x * .55, -1, -.35)), pole = bend(pos[n('upperarm')], elbow, wrist);
    turn(n('upperarm'), swing(sub(rest[n('forearm')], rest[n('upperarm')]), S.elbow, sub(elbow, pos[n('upperarm')]), pole)); place(n('forearm'));
    const f0 = sub(rest[n('hand')], rest[n('forearm')]).normalize(), f1 = sub(wrist, pos[n('forearm')]).normalize(), fore = swing(f0, S.elbow, f1, pole), hand = swing(S.palmDir, S.palm, hd, up.clone().negate());
    turn(n('forearm'), fore); place(n('twist'));
    const rolled = Q().setFromUnitVectors(f0.clone().applyQuaternion(hand), f1).multiply(hand); // forearm turning with the hand
    turn(n('twist'), fore.clone().slerp(rolled, .6)); place(n('hand')); turn(n('hand'), hand);
  }
};

/* ---------- moving cartons ---------- */
const moving = Array.from({ length: 8 }, () => carton(0, 0, 0));
const v = V();
const apply = t => {
  const p = pose(t), k = table[clamp(Math.round(t * HZ), 0, table.length - 1)];
  trolley.position.set(p.x, 0, p.z); trolley.rotation.y = p.yaw; carriage.position.y = p.h;
  coil.position.y = Math.min(1.02, p.h + .1); coil.scale.y = Math.max(.09, Math.abs(p.h + .1 - 1.02));
  arms.forEach(([a, s]) => a.position.x = s * p.grip);
  castors.forEach(([c, w], i) => { c.rotation.y = k.ang[i]; w.rotation.x = k.roll[i]; });
  walkPose(k, p, t); trolley.updateMatrixWorld(true);
  const taken = grabs.reduce((n, g) => n + ease(clamp((t - g - 3) / 2.4, 0, 1)), 0); // conveyor indexes once the trolley is clear
  moving.forEach((b, i) => {
    if (i < JOBS.length && t >= drops[i]) { b.position.set(RACK_X, SHELVES[JOBS[i][1]] + half, COLS[JOBS[i][0]]); b.rotation.y = Math.PI / 2; }
    else if (i < JOBS.length && t >= grabs[i]) { b.position.copy(trolley.localToWorld(v.set(0, p.h, REACH))); b.rotation.y = p.yaw; }
    else { b.position.set(PICK.x - PITCH * (i - taken), PICK.y + half, PICK.z); b.rotation.y = Math.PI; }
    b.visible = b.position.x > -7.5;
  });
  return p;
};

/* ---------- camera ---------- */
const VIEWS = {
  Follow: { az: -.42, turn: .95, el: .27, d: 5.6, at: p => V(p.x * .62 + .1, .95, p.z * .5 - .05), drift: .16 },
  Overview: { az: -.12, el: .5, d: 9, at: () => V(-.6, .7, -.4), drift: .08 },
  Lift: { az: .1, turn: 1.45, el: .12, d: 3.4, at: p => V(p.x + Math.sin(p.yaw) * .35, p.h * .55 + .5, p.z + Math.cos(p.yaw) * .35), drift: 0 },
  Rack: { az: .85, el: .24, d: 5, at: () => V(1.5, 1.05, .5), drift: 0 }
};
let view = 'Follow', az = VIEWS.Follow.az, el = VIEWS.Follow.el, dist = VIEWS.Follow.d, goal = { az, el, d: dist }, target = null, touched = false;
const setView = n => { view = n; touched = false; const { az, el, d } = VIEWS[n]; goal = { az, el, d }; for (const b of $('views').children) b.setAttribute('aria-pressed', b.textContent === n); };
$('views').innerHTML = Object.keys(VIEWS).map(n => `<button type="button">${n}</button>`).join('');
$('views').onclick = e => { if (e.target.closest('button')) setView(e.target.textContent); };
setView('Follow');
const ptr = new Map(), cv = R.domElement;
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, e); };
cv.onpointerup = cv.onpointercancel = e => ptr.delete(e.pointerId);
const zoom = f => goal.d = clamp(goal.d * f, 2, 12);
cv.onpointermove = e => {
  const o = ptr.get(e.pointerId); if (!o) return;
  if (ptr.size === 2) { const q = [...ptr.values()].find(a => a.pointerId !== e.pointerId), l = a => Math.hypot(a.clientX - q.clientX, a.clientY - q.clientY); zoom(l(o) / Math.max(1, l(e))); }
  else { if (!touched) goal.az = clamp(az, -1.5, 1.7); touched = true; goal.az = clamp(goal.az - (e.clientX - o.clientX) * .006, -1.5, 1.7); goal.el = clamp(goal.el + (e.clientY - o.clientY) * .005, .03, 1.3); }
  ptr.set(e.pointerId, e);
};
cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(e.deltaY * .001)); }, { passive: false });

/* ---------- playback ---------- */
let t = 0, playing = !matchMedia('(prefers-reduced-motion:reduce)').matches, last = 0, label = '';
const showPlay = () => $('play').textContent = playing ? 'Pause' : 'Play';
const toggle = () => { playing = !playing; showPlay(); };
$('play').onclick = toggle; showPlay();
$('scrub').oninput = e => { t = e.target.value / 1000 * DUR; };
addEventListener('keydown', e => { if (e.code === 'Space' && !/BUTTON|SELECT/.test(e.target.tagName)) { e.preventDefault(); toggle(); } });
const size = () => { const w = innerWidth, h = innerHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
addEventListener('resize', size); size();

const draw = dt => {
  const p = apply(t), w = VIEWS[view], k = 1 - Math.exp(-dt * 4), at = w.at(p);
  target ? target.lerp(at, k) : target = at;
  const sway = touched ? 0 : Math.sin(t / DUR * Math.PI * 4) * w.drift;
  const turn = touched ? 0 : (w.turn || 0) * (p.yaw / (Math.PI / 2) - 1); // swing round so the operator never hides the gripper
  az += (goal.az + sway + turn - az) * k; el += (goal.el - el) * k; dist += (goal.d - dist) * k;
  const d = dist * Math.max(1, 1.25 / cam.aspect);
  cam.position.set(target.x + d * Math.sin(az) * Math.cos(el), Math.max(.15, target.y + d * Math.sin(el)), target.z + d * Math.cos(az) * Math.cos(el));
  cam.lookAt(target);
  $('dip').style.opacity = clamp(1 - Math.min(t, DUR - t) / .5, 0, 1) * (playing ? 1 : 0);
  if (label !== p.label) $('step').textContent = label = p.label;
  $('mm').textContent = Math.round((p.h - half) * 1000).toLocaleString('en') + ' mm';
  if (document.activeElement !== $('scrub') || playing) $('scrub').value = t / DUR * 1000;
  R.render(S, cam);
};
let held = false; // film.shot() holds a still from a free camera
const frame = now => {
  const dt = Math.min(.1, (now - last) / 1000 || 0); last = now;
  if (playing) t = (t + dt * $('speed').value) % DUR;
  if (!held) draw(dt);
  requestAnimationFrame(frame);
};
window.film = { duration: DUR, grabs, drops, seek(s, n) { if (n) held = false; playing = false; showPlay(); t = s; if (n) setView(n); draw(9); },
  shot(s, from, at) { held = true; this.seek(s); cam.position.set(...from); cam.lookAt(...at); R.render(S, cam); } };
$('height').hidden = false;
t = 0; requestAnimationFrame(frame);
}
