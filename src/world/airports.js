// Construction 3D des aéroports, points d'interaction et collisions des bâtiments
import * as THREE from 'three';
import { AIRPORTS, LAYOUT, apLocalToWorld, apWorldToLocal, registerAirportZones } from './airports-data.js';
import { heightAt, airportInfluence } from './heightfield.js';
import { hash2 } from '../core/noise.js';
import { wrapDeg } from '../core/utils.js';

export function makeTextTexture(lines, opts = {}) {
  const w = opts.w ?? 512, h = opts.h ?? 128;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = opts.bg ?? '#1d3557';
  g.fillRect(0, 0, w, h);
  if (opts.border) {
    g.strokeStyle = opts.border; g.lineWidth = 8; g.strokeRect(4, 4, w - 8, h - 8);
  }
  g.fillStyle = opts.color ?? '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const arr = Array.isArray(lines) ? lines : [lines];
  const fs = opts.size ?? Math.floor(h / (arr.length + 0.6));
  g.font = `bold ${fs}px Arial, sans-serif`;
  arr.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (arr.length - 1) / 2) * fs * 1.1));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function runwayTexture(a) {
  const W = 128, H = 2048;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#3b3d40';
  g.fillRect(0, 0, W, H);
  // grain
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
    g.fillRect(Math.random() * W, Math.random() * H, 2, 2);
  }
  const mPerPx = a.length / H;
  const px = (m) => m / mPerPx;
  g.fillStyle = '#e8e8e8';
  // bords
  g.fillRect(4, 0, 3, H); g.fillRect(W - 7, 0, 3, H);
  // axe
  for (let y = px(120); y < H - px(120); y += px(50)) g.fillRect(W / 2 - 2, y, 4, px(30));
  const drawEnd = (top, num) => {
    g.save();
    if (!top) { g.translate(W, H); g.rotate(Math.PI); }
    // barres de seuil
    for (let i = 0; i < 8; i++) {
      const x = 10 + i * 14 + (i >= 4 ? 4 : 0);
      g.fillRect(x, px(6), 8, px(30));
    }
    // numéro (lu depuis l'approche)
    g.save();
    g.translate(W / 2, px(55));
    g.rotate(Math.PI);
    g.font = `bold ${px(18)}px Arial`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(num, 0, 0);
    g.restore();
    // marques de zone de toucher
    g.fillRect(24, px(150), 14, px(22)); g.fillRect(W - 38, px(150), 14, px(22));
    g.restore();
  };
  const n1 = Math.round(wrapDeg(a.heading) / 10) || 36;
  const n2 = Math.round(wrapDeg(a.heading + 180) / 10) || 36;
  // haut du canvas = extrémité -Z locale (on y atterrit en cap opposé)
  drawEnd(true, String(n2).padStart(2, '0'));
  drawEnd(false, String(n1).padStart(2, '0'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const mats = {
  concrete: new THREE.MeshLambertMaterial({ color: 0x8d8d88 }),
  hangar: new THREE.MeshLambertMaterial({ color: 0x9aa3ad }),
  hangarRoof: new THREE.MeshLambertMaterial({ color: 0x6b2b2b }),
  dark: new THREE.MeshLambertMaterial({ color: 0x23262b }),
  white: new THREE.MeshLambertMaterial({ color: 0xeeeeee }),
  office: new THREE.MeshLambertMaterial({ color: 0xd9c9a3 }),
  roof: new THREE.MeshLambertMaterial({ color: 0x7a3b2a }),
  glass: new THREE.MeshLambertMaterial({ color: 0x5f8fb0, emissive: 0x112233 }),
  red: new THREE.MeshLambertMaterial({ color: 0xc0392b }),
  orange: new THREE.MeshLambertMaterial({ color: 0xff7f1f }),
  yellow: new THREE.MeshLambertMaterial({ color: 0xf1c40f }),
  zone: new THREE.MeshBasicMaterial({ color: 0x2ecc71, transparent: true, opacity: 0.35, depthWrite: false }),
  wood: new THREE.MeshLambertMaterial({ color: 0x8b5a2b }),
};

function box(w, h, d, mat, x, y, z, parent, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function flat(w, d, mat, x, y, z, parent) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(g, mat);
  m.position.set(x, y, z);
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

export class Airports {
  constructor(scene) {
    registerAirportZones();
    this.list = AIRPORTS;
    this.scene = scene;
    this.colliders = []; // {ap, x0, x1, z0, z1, h}
    this.interactables = []; // {type, ap, pos: Vector3, label}
    this.groups = [];
    for (const a of AIRPORTS) this.build(a);
    this.buildVillages();
  }

  addCollider(a, cx, cz, w, d, h) {
    this.colliders.push({ ap: a, x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, h });
  }

  localPos(a, lx, ly, lz) {
    const [x, z] = apLocalToWorld(a, lx, lz);
    return new THREE.Vector3(x, a.elev + ly, z);
  }

  build(a) {
    const L = LAYOUT;
    const g = new THREE.Group();
    g.position.set(a.x, a.elev, a.z);
    g.rotation.y = -a.hdgRad;
    g.name = 'airport-' + a.code;

    // Piste
    const rw = new THREE.Mesh(
      new THREE.PlaneGeometry(L.runwayHalfW * 2, a.length).rotateX(-Math.PI / 2),
      new THREE.MeshLambertMaterial({ map: runwayTexture(a) })
    );
    rw.position.y = 0.06;
    rw.receiveShadow = true;
    g.add(rw);
    // Taxiway + parking
    const ap = L.apron;
    flat(ap.x1 - ap.x0, ap.z1 - ap.z0, mats.concrete, (ap.x0 + ap.x1) / 2, 0.05, (ap.z0 + ap.z1) / 2, g);
    const tx = L.taxi;
    flat(tx.x1 - tx.x0, tx.z1 - tx.z0, mats.concrete, (tx.x0 + tx.x1) / 2, 0.045, 0, g);
    // dalle devant le hangar
    flat(60, 50, mats.concrete, 165, 0.05, 15, g);
    // ligne jaune de roulage
    flat(0.4, 0.4, mats.yellow, 0, 0, 0, g).visible = false;
    const yl = flat(ap.x1 - 20, 0.35, mats.yellow, (ap.x0 + ap.x1) / 2 - 10, 0.07, 0, g);
    yl.receiveShadow = false;

    // Hangar (ouvert côté -X)
    const H = L.hangar;
    const hx0 = H.x - H.w / 2, hx1 = H.x + H.w / 2;
    box(0.6, H.h, H.d, mats.hangar, hx1, H.h / 2, H.z, g);
    box(H.w, H.h, 0.6, mats.hangar, H.x, H.h / 2, H.z - H.d / 2, g);
    box(H.w, H.h, 0.6, mats.hangar, H.x, H.h / 2, H.z + H.d / 2, g);
    box(H.w + 1, 0.6, H.d + 1, mats.hangarRoof, H.x, H.h + 0.3, H.z, g);
    box(1, 2.5, H.d, mats.hangar, hx0, H.h - 1.25, H.z, g); // linteau
    flat(H.w, H.d, mats.concrete, H.x, 0.055, H.z, g);
    this.addCollider(a, hx1, H.z, 0.8, H.d, H.h);
    this.addCollider(a, H.x, H.z - H.d / 2, H.w, 0.8, H.h);
    this.addCollider(a, H.x, H.z + H.d / 2, H.w, 0.8, H.h);
    // enseigne
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 4),
      new THREE.MeshBasicMaterial({ map: makeTextTexture(`${a.name.toUpperCase()}  ${a.code}`, { w: 1024, h: 160, bg: '#1d3557' }) })
    );
    sign.position.set(hx0 - 0.55, H.h - 1.25, H.z);
    sign.rotation.y = -Math.PI / 2;
    g.add(sign);
    // Atelier : établi + panneau
    const bench = box(4, 1, 1.5, mats.wood, hx0 + 6, 0.5, H.z - H.d / 2 + 4, g);
    bench.castShadow = true;
    box(0.8, 1.6, 0.8, mats.red, hx0 + 9, 0.8, H.z - H.d / 2 + 4, g);
    const ws = new THREE.Mesh(
      new THREE.PlaneGeometry(4, 1.4),
      new THREE.MeshBasicMaterial({ map: makeTextTexture(['ATELIER', 'Réparations · Améliorations'], { w: 512, h: 180, bg: '#8e2b1f' }), side: THREE.DoubleSide })
    );
    ws.position.set(hx0 + 6, 3.2, H.z - H.d / 2 + 0.5);
    g.add(ws);
    this.interactables.push({ type: 'workshop', ap: a, pos: this.localPos(a, hx0 + 6, 1, H.z - H.d / 2 + 5.5), label: 'Atelier' });

    // Bureau de fret
    const O = L.office;
    box(O.w, O.h, O.d, mats.office, O.x, O.h / 2, O.z, g);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.hypot(O.w, O.d) / 2 + 1, 3, 4, 1), mats.roof);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1, 1, O.d / O.w);
    roof.position.set(O.x, O.h + 1.5, O.z);
    roof.castShadow = true;
    g.add(roof);
    box(0.2, 2.4, 1.6, mats.dark, O.x - O.w / 2 - 0.05, 1.2, O.z, g, false); // porte
    box(0.2, 1.2, 3, mats.glass, O.x - O.w / 2 - 0.05, 2.6, O.z - 4, g, false);
    box(0.2, 1.2, 3, mats.glass, O.x - O.w / 2 - 0.05, 2.6, O.z + 4, g, false);
    const os = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 1.8),
      new THREE.MeshBasicMaterial({ map: makeTextTexture(['BUREAU DE FRET'], { w: 768, h: 150, bg: '#145a32' }) })
    );
    os.position.set(O.x - O.w / 2 - 0.2, O.h - 0.9, O.z);
    os.rotation.y = -Math.PI / 2;
    g.add(os);
    // comptoir / borne
    box(1.2, 1.1, 2.4, mats.wood, O.x - O.w / 2 - 2.2, 0.55, O.z + 2.5, g);
    this.addCollider(a, O.x, O.z, O.w, O.d, O.h + 3);
    this.interactables.push({ type: 'cargo', ap: a, pos: this.localPos(a, O.x - O.w / 2 - 3.5, 1, O.z + 1), label: 'Bureau de fret' });

    // Zone de fret
    const Z = L.cargoZone;
    const zm = flat(Z.hw * 2, Z.hd * 2, mats.zone, Z.x, 0.08, Z.z, g);
    zm.receiveShadow = false;
    zm.renderOrder = 2;
    const zs = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 1.5),
      new THREE.MeshBasicMaterial({ map: makeTextTexture(['ZONE FRET'], { w: 512, h: 128, bg: '#145a32' }), side: THREE.DoubleSide })
    );
    zs.position.set(Z.x, 3, Z.z - Z.hd - 0.5);
    g.add(zs);
    box(0.15, 3, 0.15, mats.dark, Z.x - 2.8, 1.5, Z.z - Z.hd - 0.5, g);
    box(0.15, 3, 0.15, mats.dark, Z.x + 2.8, 1.5, Z.z - Z.hd - 0.5, g);
    // palettes décoratives
    for (let i = 0; i < 4; i++) box(1.2, 0.15, 1.0, mats.wood, Z.x + Z.hw + 2, 0.08 + i * 0.16, Z.z - 6, g);

    // Tour de contrôle
    const T = L.tower;
    const tw = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, 16, 10), mats.white);
    tw.position.set(T.x, 8, T.z);
    tw.castShadow = true;
    g.add(tw);
    box(6, 3, 6, mats.glass, T.x, 17.5, T.z, g);
    box(6.6, 0.5, 6.6, mats.dark, T.x, 19.2, T.z, g);
    this.addCollider(a, T.x, T.z, 6, 6, 20);

    // Pompe à carburant
    const F = L.fuel;
    box(1.2, 2, 0.8, mats.red, F.x, 1, F.z, g);
    box(3, 0.3, 3, mats.dark, F.x, 3.4, F.z, g);
    box(0.2, 3.4, 0.2, mats.dark, F.x + 1.3, 1.7, F.z + 1.3, g);
    box(0.2, 3.4, 0.2, mats.dark, F.x - 1.3, 1.7, F.z - 1.3, g);
    this.addCollider(a, F.x, F.z, 1.2, 0.8, 2);
    this.interactables.push({ type: 'workshop', ap: a, pos: this.localPos(a, F.x - 1.6, 1, F.z), label: 'Pompe à carburant', tab: 'fuel' });

    // Manche à air
    const ws2 = new THREE.Group();
    box(0.15, 8, 0.15, mats.white, 0, 4, 0, ws2);
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.25, 3, 8, 1, true), mats.orange);
    sock.rotation.z = Math.PI / 2;
    sock.position.set(1.5, 7.6, 0);
    ws2.add(sock);
    ws2.position.set(-40, 0, -a.length / 2 + 200);
    g.add(ws2);

    // Balises de bout de piste
    for (const s of [-1, 1]) {
      for (let i = -3; i <= 3; i++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.4, 0.5), s < 0 ? mats.red : mats.yellow);
        m.position.set(i * 4.5, 0.2, s * (a.length / 2 + 2));
        g.add(m);
      }
    }

    this.scene.add(g);
    this.groups.push(g);
    a.group = g;
    // place de parking : avion face à la piste
    const [px, pz] = apLocalToWorld(a, L.park.x, L.park.z);
    const [fx, fz] = apLocalToWorld(a, L.park.x - 1, L.park.z);
    a.parking = { x: px, z: pz, yaw: Math.atan2(-(fx - px), -(fz - pz)) };
    // point d'apparition à pied, devant le bureau de fret
    const [sx, sz] = apLocalToWorld(a, L.office.x - L.office.w / 2 - 8, L.office.z + 6);
    a.spawn = { x: sx, z: sz };
  }

  // Petits villages autour des aéroports pour se repérer
  buildVillages() {
    const houseGeo = new THREE.BoxGeometry(8, 5, 10);
    houseGeo.translate(0, 2.5, 0);
    const roofGeo = new THREE.ConeGeometry(7.5, 3.5, 4);
    roofGeo.rotateY(Math.PI / 4);
    roofGeo.scale(1, 1, 1.3);
    roofGeo.translate(0, 6.7, 0);
    const pts = [];
    for (const a of this.list) {
      for (let k = 0; k < 60; k++) {
        const ang = hash2(k, a.x | 0, 11) * Math.PI * 2;
        const r = 700 + hash2(k, a.z | 0, 12) * 900;
        const x = a.x + Math.cos(ang) * r;
        const z = a.z + Math.sin(ang) * r;
        const h = heightAt(x, z);
        if (h < 3 || airportInfluence(x, z) > 0.05) continue;
        const sx = heightAt(x + 6, z) - h, sz = heightAt(x, z + 6) - h;
        if (Math.hypot(sx, sz) > 1.5) continue;
        pts.push([x, h, z, hash2(k, 3, 13) * Math.PI]);
      }
    }
    const walls = new THREE.InstancedMesh(houseGeo, mats.office, pts.length);
    const roofs = new THREE.InstancedMesh(roofGeo, mats.roof, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach(([x, y, z, r], i) => {
      m.makeRotationY(r);
      m.setPosition(x, y - 0.5, z);
      walls.setMatrixAt(i, m);
      roofs.setMatrixAt(i, m);
    });
    walls.castShadow = roofs.castShadow = true;
    this.scene.add(walls, roofs);
  }

  // Repousse un cercle (x, z, rayon) hors des bâtiments. y = altitude des pieds.
  collideCircle(pos, radius) {
    for (const c of this.colliders) {
      const a = c.ap;
      if (Math.abs(pos.x - a.x) > 800 || Math.abs(pos.z - a.z) > 800) continue;
      if (pos.y > a.elev + c.h) continue;
      let [lx, lz] = apWorldToLocal(a, pos.x, pos.z);
      const cx = Math.max(c.x0, Math.min(lx, c.x1));
      const cz = Math.max(c.z0, Math.min(lz, c.z1));
      let dx = lx - cx, dz = lz - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= radius * radius) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        lx = cx + (dx / d) * radius;
        lz = cz + (dz / d) * radius;
      } else {
        // centre à l'intérieur : sortie par le côté le plus proche
        const opts = [[lx - c.x0, -1, 0], [c.x1 - lx, 1, 0], [lz - c.z0, 0, -1], [c.z1 - lz, 0, 1]];
        opts.sort((p, q) => p[0] - q[0]);
        const [, ox, oz] = opts[0];
        if (ox) lx = (ox < 0 ? c.x0 : c.x1) + ox * radius;
        if (oz) lz = (oz < 0 ? c.z0 : c.z1) + oz * radius;
      }
      const [wx, wz] = apLocalToWorld(a, lx, lz);
      pos.x = wx;
      pos.z = wz;
    }
  }

  // Le point (monde) est-il dans un bâtiment ? (pour l'avion)
  pointInBuilding(x, y, z) {
    for (const c of this.colliders) {
      const a = c.ap;
      if (Math.abs(x - a.x) > 800 || Math.abs(z - a.z) > 800) continue;
      if (y > a.elev + c.h || y < a.elev - 1) continue;
      const [lx, lz] = apWorldToLocal(a, x, z);
      if (lx > c.x0 && lx < c.x1 && lz > c.z0 && lz < c.z1) return c;
    }
    return null;
  }

  inCargoZone(a, x, z, margin = 0) {
    const [lx, lz] = apWorldToLocal(a, x, z);
    const Z = LAYOUT.cargoZone;
    return Math.abs(lx - Z.x) < Z.hw + margin && Math.abs(lz - Z.z) < Z.hd + margin;
  }

  // Emplacement n° i dans la zone de fret (grille)
  cargoSpot(a, i) {
    const Z = LAYOUT.cargoZone;
    const cols = 8;
    const lx = Z.x - Z.hw + 2 + (i % cols) * 3.4;
    const lz = Z.z - Z.hd + 2 + Math.floor(i / cols) % 7 * 3.2;
    const [x, z] = apLocalToWorld(a, lx, lz);
    return new THREE.Vector3(x, a.elev, z);
  }
}
