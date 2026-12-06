// Caisses physiques : posées au sol, portées par le joueur, ou chargées dans la soute
import * as THREE from 'three';
import { groundHeight } from '../world/heightfield.js';
import { cargoType } from './economy.js';

export const CRATE_SIZE = 0.55;
const geo = new THREE.BoxGeometry(CRATE_SIZE, CRATE_SIZE, CRATE_SIZE);
const texCache = new Map();

function crateTexture(c) {
  const key = `${c.contractId}-${c.to}-${c.typeId}`;
  if (texCache.has(key)) return texCache.get(key);
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const g = cv.getContext('2d');
  g.fillStyle = '#b5835a';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#7a5230';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 242, 242);
  g.lineWidth = 6;
  for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(0, i * 64); g.lineTo(256, i * 64); g.stroke(); }
  const t = cargoType(c.typeId);
  g.fillStyle = t ? t.color : '#333';
  g.fillRect(28, 40, 200, 80);
  g.fillStyle = '#fff';
  g.font = 'bold 64px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(c.to, 128, 82);
  g.fillStyle = '#222';
  g.font = 'bold 28px Arial';
  g.fillText(`N° ${c.contractId}`, 128, 160);
  if (t && t.fragile > 0.6) {
    g.fillStyle = '#c0392b';
    g.font = 'bold 26px Arial';
    g.fillText('FRAGILE', 128, 210);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, tex);
  return tex;
}

export class CargoManager {
  constructor(scene) {
    this.scene = scene;
    this.crates = [];
    this.nextId = 1;
  }

  makeMesh(c) {
    const mat = new THREE.MeshLambertMaterial({ map: crateTexture(c) });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData.crate = c;
    c.mesh = m;
    return m;
  }

  // Crée les caisses d'un contrat dans la zone de fret de l'aéroport de départ
  spawnForContract(contract, airports, ap) {
    contract.crates.forEach((cr, k) => {
      const c = {
        id: this.nextId++,
        contractId: contract.id,
        to: contract.to,
        typeId: contract.type,
        mass: cr.mass,
        condition: 100,
        state: 'ground',
        pos: new THREE.Vector3(),
        yaw: Math.random() * 0.4 - 0.2,
        slot: -1,
      };
      this.placeInZone(c, airports, ap);
      this.makeMesh(c);
      this.scene.add(c.mesh);
      this.crates.push(c);
    });
  }

  placeInZone(c, airports, ap) {
    for (let i = 0; i < 56; i++) {
      const p = airports.cargoSpot(ap, i);
      if (!this.crates.some((o) => o !== c && o.state === 'ground' && o.pos.distanceToSquared(p) < 1)) {
        c.pos.copy(p);
        c.pos.y = groundHeight(p.x, p.z);
        return;
      }
    }
    const p = airports.cargoSpot(ap, 0);
    c.pos.set(p.x + Math.random() * 3, p.y, p.z + Math.random() * 3);
  }

  byContract(id) {
    return this.crates.filter((c) => c.contractId === id);
  }

  inPlane() {
    return this.crates.filter((c) => c.state === 'plane');
  }

  planeMass() {
    return this.inPlane().reduce((s, c) => s + c.mass, 0);
  }

  freeSlot(maxSlots) {
    const used = new Set(this.inPlane().map((c) => c.slot));
    for (let i = 0; i < maxSlots; i++) if (!used.has(i)) return i;
    return -1;
  }

  // Caisse au sol la plus proche (rayon r) devant le joueur
  nearestGround(pos, r = 2.2) {
    let best = null, bd = r * r;
    for (const c of this.crates) {
      if (c.state !== 'ground') continue;
      const dx = c.pos.x - pos.x, dz = c.pos.z - pos.z, dy = c.pos.y - pos.y;
      const d = dx * dx + dz * dz;
      if (d < bd && Math.abs(dy) < 2) { bd = d; best = c; }
    }
    return best;
  }

  remove(c) {
    this.crates = this.crates.filter((x) => x !== c);
    if (c.mesh) {
      c.mesh.parent?.remove(c.mesh);
      c.mesh.material.dispose();
    }
  }

  removeContract(id) {
    for (const c of this.byContract(id)) this.remove(c);
  }

  attachToPlane(c, slot, model) {
    c.state = 'plane';
    c.slot = slot;
    model.root.add(c.mesh);
    c.mesh.position.copy(model.cargoSlots[slot]);
    c.mesh.rotation.set(0, 0, 0);
  }

  // Mise à jour visuelle des caisses portées / au sol
  update(carried, camera) {
    for (const c of this.crates) {
      if (c.state === 'ground') {
        if (c.mesh.parent !== this.scene) this.scene.add(c.mesh);
        c.mesh.position.set(c.pos.x, c.pos.y + CRATE_SIZE / 2, c.pos.z);
        c.mesh.rotation.set(0, c.yaw, 0);
      } else if (c.state === 'carried' && c === carried) {
        if (c.mesh.parent !== this.scene) this.scene.add(c.mesh);
        // devant la caméra, en bas
        const fwd = new THREE.Vector3(0, -0.45, -0.85).applyQuaternion(camera.quaternion);
        c.mesh.position.copy(camera.position).add(fwd);
        c.mesh.quaternion.copy(camera.quaternion);
      }
    }
  }

  damageOnboard(amount) {
    for (const c of this.inPlane()) {
      const t = cargoType(c.typeId);
      c.condition = Math.max(0, c.condition - amount * (0.2 + (t ? t.fragile : 0.5)));
    }
  }

  serialize() {
    return this.crates.map((c) => ({
      id: c.id, contractId: c.contractId, to: c.to, typeId: c.typeId, mass: c.mass,
      condition: c.condition, state: c.state === 'carried' ? 'ground' : c.state,
      pos: c.pos.toArray(), yaw: c.yaw, slot: c.slot,
    }));
  }

  load(list, model) {
    for (const c of [...this.crates]) this.remove(c);
    for (const d of list || []) {
      const c = { ...d, pos: new THREE.Vector3().fromArray(d.pos) };
      this.makeMesh(c);
      this.crates.push(c);
      this.nextId = Math.max(this.nextId, c.id + 1);
      if (c.state === 'plane') this.attachToPlane(c, c.slot, model);
      else this.scene.add(c.mesh);
    }
  }
}
