// Modèle 3D de l'avion cargo monomoteur à aile haute (le "Colibri C-2")
// Repère local : avant = -Z, haut = +Y, droite = +X, origine = centre de gravité.
import * as THREE from 'three';

const M = {
  body: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.5, metalness: 0.1 }),
  accent: new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.5, metalness: 0.1 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.7 }),
  metal: new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.35, metalness: 0.7 }),
  tire: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
  window: new THREE.MeshStandardMaterial({ color: 0x223344, roughness: 0.1, metalness: 0.6 }),
  interior: new THREE.MeshStandardMaterial({ color: 0x4a4f55, roughness: 0.9, side: THREE.DoubleSide }),
  interiorDark: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.9, side: THREE.DoubleSide }),
  seat: new THREE.MeshStandardMaterial({ color: 0x5b3a29, roughness: 0.8 }),
  propDisc: new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide }),
  navRed: new THREE.MeshBasicMaterial({ color: 0xff2020 }),
  navGreen: new THREE.MeshBasicMaterial({ color: 0x20ff40 }),
  navWhite: new THREE.MeshBasicMaterial({ color: 0xffffff }),
};

// Fuselage par sections (loft) : [z, largeur, hauteur, centreY]
const SECTIONS = [
  [-3.62, 0.42, 0.42, -0.02],
  [-3.45, 0.86, 0.86, 0.03],
  [-2.6, 1.12, 1.08, -0.04],
  [-2.3, 1.17, 1.12, -0.03],
  [-1.6, 1.26, 1.46, 0.1],
  [0.0, 1.3, 1.5, 0.1],
  [1.8, 1.25, 1.36, 0.12],
  [3.4, 0.66, 0.84, 0.3],
  [5.65, 0.18, 0.36, 0.48],
];

function loft(sections, ring = 20, caps = true) {
  const pos = [];
  const idx = [];
  // profil rectangle arrondi (superellipse)
  const prof = [];
  for (let i = 0; i < ring; i++) {
    const a = (i / ring) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    const e = 0.35; // exposant : <1 = plus carré
    prof.push([Math.sign(c) * Math.pow(Math.abs(c), e), Math.sign(s) * Math.pow(Math.abs(s), e)]);
  }
  for (const [z, w, h, yc] of sections) {
    for (const [px, py] of prof) pos.push(px * w * 0.5, yc + py * h * 0.5, z);
  }
  const ns = sections.length;
  for (let s = 0; s < ns - 1; s++) {
    for (let i = 0; i < ring; i++) {
      const a = s * ring + i;
      const b = s * ring + ((i + 1) % ring);
      const c = (s + 1) * ring + i;
      const d = (s + 1) * ring + ((i + 1) % ring);
      idx.push(a, b, c, b, d, c);
    }
  }
  // capuchons
  if (!caps) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
  const c0 = pos.length / 3;
  pos.push(0, sections[0][3], sections[0][0]);
  const c1 = pos.length / 3;
  const last = sections[ns - 1];
  pos.push(0, last[3], last[0]);
  for (let i = 0; i < ring; i++) {
    idx.push(c0, (i + 1) % ring, i);
    idx.push(c1, (ns - 1) * ring + i, (ns - 1) * ring + ((i + 1) % ring));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function mesh(geo, mat, x = 0, y = 0, z = 0, parent) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  if (parent) parent.add(m);
  return m;
}

function boxM(w, h, d, mat, x, y, z, parent) {
  return mesh(new THREE.BoxGeometry(w, h, d), mat, x, y, z, parent);
}

function buildWing(parent, side, parts) {
  // side = -1 (gauche) ou +1 (droite)
  const span = 5.35;
  const x0 = side < 0 ? -span - 0.2 : 0.2;
  const yW = 0.92;
  const zLE = -1.25;
  const chordMain = 1.22;
  const shape = new THREE.Shape();
  const c = chordMain, t = 0.19;
  shape.moveTo(0, 0);
  shape.bezierCurveTo(0, t * 0.9, c * 0.25, t, c * 0.4, t);
  shape.lineTo(c, t * 0.25);
  shape.lineTo(c, 0);
  shape.bezierCurveTo(c * 0.5, -t * 0.1, 0.05, -t * 0.2, 0, 0);
  const g = new THREE.ExtrudeGeometry(shape, { depth: span, bevelEnabled: false, curveSegments: 6 });
  // shape (x_s, y_s), extrusion z_s in [0, span]. On veut : z = zLE + x_s ; y = y_s ; x = x0 + span - z_s
  // (rotation propre, conserve l'orientation des faces)
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const xs = p.getX(i), ys = p.getY(i), zs = p.getZ(i);
    p.setXYZ(i, x0 + span - zs, yW + ys, zLE + xs);
  }
  g.computeVertexNormals();
  const w = mesh(g, M.body, 0, 0, 0, parent);
  // saumon rouge
  boxM(0.12, 0.2, chordMain + 0.3, M.accent, x0 + (side < 0 ? 0.06 : span - 0.06), yW + 0.08, zLE + (chordMain + 0.3) / 2, parent);
  // gouvernes : volet (intérieur) et aileron (extérieur)
  const hingeZ = zLE + chordMain;
  const make = (xa, xb, name) => {
    const pivot = new THREE.Group();
    pivot.position.set((xa + xb) / 2, yW + 0.05, hingeZ);
    const surf = boxM(Math.abs(xb - xa) - 0.04, 0.06, 0.3, name === 'flap' ? M.body : M.accent, 0, 0, 0.15, pivot);
    surf.castShadow = true;
    parent.add(pivot);
    return pivot;
  };
  const inner = side < 0 ? [-2.7, -0.25] : [0.25, 2.7];
  const outer = side < 0 ? [-5.5, -2.75] : [2.75, 5.5];
  parts[side < 0 ? 'flapL' : 'flapR'] = make(inner[0], inner[1], 'flap');
  parts[side < 0 ? 'aileronL' : 'aileronR'] = make(outer[0], outer[1], 'aileron');
  // feu de navigation
  const nav = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), side < 0 ? M.navRed : M.navGreen);
  nav.position.set(side * 5.62, yW + 0.08, zLE + 0.1);
  parent.add(nav);
  // hauban
  const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 6), M.metal);
  const a = new THREE.Vector3(side * 0.62, -0.42, -0.45);
  const b = new THREE.Vector3(side * 2.7, yW - 0.02, -0.65);
  strut.position.copy(a).add(b).multiplyScalar(0.5);
  strut.scale.y = a.distanceTo(b);
  strut.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  strut.castShadow = true;
  parent.add(strut);
}

export function createAircraftModel() {
  const root = new THREE.Group();
  root.name = 'aircraft';
  const ext = new THREE.Group(); // extérieur
  const cockpit = new THREE.Group(); // intérieur
  root.add(ext, cockpit);
  const parts = {};

  // Fuselage
  const fus = mesh(loft(SECTIONS), M.body, 0, 0, 0, ext);
  fus.name = 'fuselage';
  // Bandes décoratives rouges sur les flancs (rubans)
  for (const side of [-1, 1]) {
    const secs = SECTIONS.slice(1, 7);
    const pos = [];
    const idx = [];
    secs.forEach(([z, w, h, yc], i) => {
      const x = side * (w / 2 + 0.008);
      pos.push(x, yc - h * 0.02, z, x, yc - h * 0.17, z);
      if (i > 0) {
        const a = (i - 1) * 2, b = a + 1, c = i * 2, d = c + 1;
        if (side < 0) idx.push(a, b, c, b, d, c);
        else idx.push(a, c, b, b, c, d);
      }
    });
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sg.setIndex(idx);
    sg.computeVertexNormals();
    mesh(sg, M.accent, 0, 0, 0, ext);
  }
  // Capot moteur rouge
  const cowl = loft([[-3.66, 0.43, 0.43, -0.02], [-3.45, 0.875, 0.875, 0.03], [-2.58, 1.135, 1.095, -0.04]], 20, false);
  mesh(cowl, M.accent, 0, 0, 0, ext);

  // Vitrages extérieurs (ne se voient que de l'extérieur grâce au culling)
  const winMat = M.window;
  const sideWin = (side, z0, z1) => {
    const g = new THREE.PlaneGeometry(z1 - z0, 0.5);
    const m = mesh(g, winMat, side * 0.655, 0.52, (z0 + z1) / 2, ext);
    m.rotation.y = side * Math.PI / 2;
    m.castShadow = false;
  };
  sideWin(-1, -1.35, -0.3); sideWin(1, -1.35, -0.3);
  sideWin(-1, -0.15, 0.45); sideWin(1, -0.15, 0.45);
  const ws = new THREE.PlaneGeometry(0.95, 0.72);
  const wsm = mesh(ws, winMat, 0, 0.685, -1.95, ext);
  wsm.rotation.y = Math.PI;
  wsm.rotation.x = -1.14;
  wsm.castShadow = false;
  // porte cargo (droite)
  const door = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.0), new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.6 }));
  door.position.set(0.654, -0.05, 1.15);
  door.rotation.y = Math.PI / 2;
  ext.add(door);
  const doorFrame = new THREE.Mesh(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1.15, 1.0)), new THREE.LineBasicMaterial({ color: 0x555555 }));
  doorFrame.position.copy(door.position).x += 0.002;
  doorFrame.rotation.y = Math.PI / 2;
  ext.add(doorFrame);
  // immatriculation
  const regC = document.createElement('canvas');
  regC.width = 512; regC.height = 96;
  const rg = regC.getContext('2d');
  rg.fillStyle = '#f2f2ee'; rg.fillRect(0, 0, 512, 96);
  rg.fillStyle = '#1d3557'; rg.font = 'bold 76px Arial'; rg.textAlign = 'center'; rg.textBaseline = 'middle';
  rg.fillText('F-PROT', 256, 52);
  const regT = new THREE.CanvasTexture(regC);
  regT.colorSpace = THREE.SRGBColorSpace;
  for (const side of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.28), new THREE.MeshStandardMaterial({ map: regT, roughness: 0.5 }));
    r.position.set(side * 0.42, 0.42, 3.0);
    // le fuselage se rétrécit : légère inclinaison vers l'arrière
    r.rotation.y = side * (Math.PI / 2 - 0.18);
    ext.add(r);
  }

  // Ailes
  buildWing(ext, -1, parts);
  buildWing(ext, 1, parts);
  // carénage central d'aile (au-dessus de la cabine)
  boxM(0.5, 0.18, 1.2, M.body, 0, 0.96, -0.62, ext);

  // Empennage horizontal
  const stab = boxM(3.6, 0.08, 0.7, M.body, 0, 0.5, 4.85, ext);
  stab.name = 'stab';
  const elevP = new THREE.Group();
  elevP.position.set(0, 0.5, 5.2);
  boxM(3.6, 0.06, 0.42, M.accent, 0, 0, 0.21, elevP);
  ext.add(elevP);
  parts.elevator = elevP;
  // Dérive
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(1.25, 0);
  finShape.lineTo(1.25, 1.45);
  finShape.lineTo(0.75, 1.45);
  finShape.lineTo(0, 0);
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.08, bevelEnabled: false });
  finGeo.translate(0, 0, -0.04);
  finGeo.rotateY(-Math.PI / 2); // profil (x_s -> z)
  const fin = mesh(finGeo, M.accent, 0, 0.55, 4.25, ext);
  fin.name = 'fin';
  const rudP = new THREE.Group();
  rudP.position.set(0, 0.55, 5.5);
  boxM(0.06, 1.5, 0.35, M.accent, 0, 0.75, 0.17, rudP);
  ext.add(rudP);
  parts.rudder = rudP;
  const tailNav = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), M.navWhite);
  tailNav.position.set(0, 0.55, 5.86);
  ext.add(tailNav);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff3010 }));
  beacon.position.set(0, 2.06, 5.15);
  ext.add(beacon);
  parts.beacon = beacon;

  // Hélice
  const prop = new THREE.Group();
  prop.position.set(0, -0.04, -3.68);
  const spinner = mesh(new THREE.ConeGeometry(0.2, 0.42, 14), M.metal, 0, 0, -0.18, prop);
  spinner.rotation.x = -Math.PI / 2;
  const blades = new THREE.Group();
  for (const s of [-1, 1]) {
    const b = boxM(0.12, 0.92, 0.04, M.dark, 0, s * 0.5, 0, blades);
    b.rotation.y = s * 0.25;
    const tip = boxM(0.12, 0.08, 0.042, M.accent, 0, s * 0.92, 0, blades);
    tip.rotation.y = s * 0.25;
  }
  prop.add(blades);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(0.97, 32), M.propDisc);
  disc.visible = false;
  prop.add(disc);
  ext.add(prop);
  parts.prop = prop;
  parts.blades = blades;
  parts.propDisc = disc;

  // Train d'atterrissage fixe (tricycle)
  const wheelGeo = new THREE.CylinderGeometry(0.3, 0.3, 0.18, 16);
  wheelGeo.rotateZ(Math.PI / 2);
  const noseWheelGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.14, 14);
  noseWheelGeo.rotateZ(Math.PI / 2);
  const nose = new THREE.Group();
  nose.position.set(0, -0.5, -2.35);
  const ns = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 6), M.metal);
  ns.position.y = -0.27;
  nose.add(ns);
  const nw = mesh(noseWheelGeo, M.tire, 0, -0.55, 0, nose);
  boxM(0.18, 0.1, 0.55, M.body, 0, -0.33, 0, nose); // carénage
  ext.add(nose);
  parts.noseGear = nose;
  parts.wheels = [nw];
  for (const s of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 1), M.metal);
    const a = new THREE.Vector3(s * 0.5, -0.62, 0.42);
    const b = new THREE.Vector3(s * 1.22, -1.0, 0.45);
    leg.position.copy(a).add(b).multiplyScalar(0.5);
    leg.scale.z = a.distanceTo(b);
    leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.clone().sub(a).normalize());
    leg.castShadow = true;
    ext.add(leg);
    const w = mesh(wheelGeo, M.tire, s * 1.25, -1.0, 0.45, ext);
    const fair = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 8), M.body);
    fair.scale.set(0.45, 0.75, 1.5);
    fair.position.set(s * 1.25, -0.93, 0.45);
    fair.castShadow = true;
    fair.visible = false; // carénages : amélioration aérodynamique
    ext.add(fair);
    parts.wheels.push(w);
    (parts.fairings ||= []).push(fair);
  }
  // pot d'échappement
  boxM(0.08, 0.08, 0.3, M.dark, 0.35, -0.5, -2.8, ext);

  // ----------------- Cockpit -----------------
  const ci = cockpit;
  boxM(1.2, 0.04, 3.8, M.interiorDark, 0, -0.6, 0.1, ci); // plancher
  // parois basses (sous les fenêtres) et soute
  for (const s of [-1, 1]) {
    const lower = boxM(0.03, 0.66, 2.0, M.interior, s * 0.61, -0.27, -0.6, ci);
    lower.castShadow = false;
    boxM(0.03, 1.38, 1.6, M.interior, s * 0.6, 0.1, 1.25, ci).castShadow = false; // soute (sans fenêtre)
    boxM(0.03, 0.4, 0.3, M.interior, s * 0.6, 0.62, 0.6, ci); // entre fenêtres et soute
    // montants
    boxM(0.05, 0.75, 0.06, M.interiorDark, s * 0.6, 0.45, -0.22, ci);
    boxM(0.05, 0.75, 0.06, M.interiorDark, s * 0.6, 0.45, 0.48, ci);
    const pil = boxM(0.03, 0.62, 0.035, M.interiorDark, s * 0.56, 0.52, -1.42, ci);
    pil.rotation.x = 0.55;
    // bas de fenêtre
    boxM(0.06, 0.05, 1.9, M.interiorDark, s * 0.6, 0.08, -0.45, ci);
  }
  boxM(1.22, 0.04, 2.35, M.interior, 0, 0.83, 0.75, ci); // plafond
  boxM(1.22, 0.04, 0.55, M.interiorDark, 0, 0.82, -1.15, ci);
  const topFrame = boxM(1.15, 0.06, 0.06, M.interiorDark, 0, 0.8, -1.2, ci);
  topFrame.castShadow = false;
  boxM(0.025, 0.55, 0.03, M.interiorDark, 0, 0.53, -1.47, ci).rotation.x = 0.55; // montant central
  boxM(1.22, 1.4, 0.04, M.interior, 0, 0.1, 2.05, ci); // cloison arrière
  // tableau de bord
  boxM(1.2, 0.48, 0.32, M.interiorDark, 0, 0.06, -1.62, ci);
  const glare = boxM(1.2, 0.04, 0.2, M.interiorDark, 0, 0.32, -1.5, ci);
  glare.rotation.x = -0.1;
  const panelGeo = new THREE.PlaneGeometry(1.12, 0.42);
  const panel = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  panel.position.set(0, 0.07, -1.455);
  ci.add(panel);
  parts.panel = panel;
  // sièges
  for (const s of [-1, 1]) {
    boxM(0.45, 0.1, 0.48, M.seat, s * 0.3, -0.28, -0.55, ci);
    const back = boxM(0.45, 0.65, 0.08, M.seat, s * 0.3, 0.05, -0.28, ci);
    back.rotation.x = -0.12;
  }
  // manches (yokes)
  parts.yokes = [];
  for (const s of [-1, 1]) {
    const yk = new THREE.Group();
    yk.position.set(s * 0.3, -0.02, -1.38);
    const shaft = boxM(0.04, 0.04, 0.3, M.metal, 0, 0, 0.0, yk);
    shaft.castShadow = false;
    const wheel = new THREE.Group();
    wheel.position.z = 0.15;
    boxM(0.34, 0.04, 0.04, M.dark, 0, 0, 0, wheel);
    boxM(0.04, 0.14, 0.04, M.dark, -0.16, 0.06, 0, wheel);
    boxM(0.04, 0.14, 0.04, M.dark, 0.16, 0.06, 0, wheel);
    yk.add(wheel);
    yk.userData.wheel = wheel;
    ci.add(yk);
    parts.yokes.push(yk);
  }
  // manette des gaz
  const thr = new THREE.Group();
  thr.position.set(0, -0.08, -1.42);
  const knob = boxM(0.04, 0.04, 0.14, M.dark, 0, 0, 0.07, thr);
  boxM(0.06, 0.05, 0.05, M.navWhite, 0, 0, 0.15, thr);
  knob.castShadow = false;
  ci.add(thr);
  parts.throttle = thr;
  // palonniers
  parts.pedals = [];
  for (const s of [-1, 1]) {
    const pd = boxM(0.1, 0.16, 0.03, M.metal, -0.3 + s * 0.1, -0.5, -1.3, ci);
    parts.pedals.push(pd);
  }

  // Emplacements de cargaison (8 max) dans la soute
  const slots = [];
  for (const layer of [0, 1]) {
    for (const zz of [0.75, 1.5]) {
      for (const xx of [-0.27, 0.27]) slots.push(new THREE.Vector3(xx, -0.3 + layer * 0.56, zz));
    }
  }

  root.traverse((o) => {
    if (o.isMesh && o.material === M.propDisc) o.castShadow = false;
  });
  cockpit.traverse((o) => { if (o.isMesh) o.castShadow = false; });

  return {
    root,
    ext,
    cockpit,
    parts,
    eye: new THREE.Vector3(-0.3, 0.65, -0.7),
    cargoSlots: slots,
    pilotDoor: new THREE.Vector3(-1.1, -0.9, -0.7),
    cargoDoor: new THREE.Vector3(1.2, -0.9, 1.15),
  };
}

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);

// Anime les gouvernes et commandes à partir de l'état de vol
export function animateAircraft(model, fm, ctrl, dt, time) {
  const p = model.parts;
  const da = ctrl.roll * 0.35;
  p.aileronL.rotation.x = da;
  p.aileronR.rotation.x = -da;
  p.elevator.rotation.x = -ctrl.pitch * 0.4 - fm.trim * 0.1;
  p.rudder.rotation.y = -ctrl.yaw * 0.4;
  const f = fm.flapPos / 3;
  p.flapL.rotation.x = f * 0.6;
  p.flapR.rotation.x = f * 0.6;
  // hélice
  const rps = fm.rpm / 60;
  p.blades.rotation.z += rps * Math.PI * 2 * dt * (rps > 8 ? 0.13 : 1);
  p.blades.visible = rps < 25;
  p.propDisc.visible = rps > 8;
  // roulette de nez
  p.noseGear.rotation.y = fm.steerAngle;
  // roues qui tournent
  const spin = fm.groundSpeed * dt / 0.3;
  for (const w of p.wheels) w.rotation.x -= spin;
  // manches
  for (const yk of p.yokes) {
    yk.position.z = -1.38 - ctrl.pitch * -0.07;
    yk.userData.wheel.rotation.z = -ctrl.roll * 0.8;
  }
  p.throttle.position.z = -1.42 - fm.throttle * 0.1;
  p.pedals[0].position.z = -1.3 + ctrl.yaw * 0.05;
  p.pedals[1].position.z = -1.3 - ctrl.yaw * 0.05;
  p.beacon.visible = fm.engineOn && Math.sin(time * 6) > 0.6;
}

export { AX, AY, AZ };
