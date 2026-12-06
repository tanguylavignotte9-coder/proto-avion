// Gestion du terrain par tuiles avec niveaux de détail (LOD).
// Deux niveaux : super-tuiles de 4096 m (loin) et tuiles de 1024 m (près).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { heightAt, airportInfluence, WORLD_HALF } from './heightfield.js';
import { Simplex2, hash2 } from '../core/noise.js';
import { smoothstep, clamp } from '../core/utils.js';

const SUPER = 4096;
const CHILD = 1024;
const NSUPER = Math.round((2 * WORLD_HALF) / SUPER); // 10
const CPS = SUPER / CHILD; // 4 tuiles par côté de super-tuile

const colNoise = new Simplex2(555);
const forestNoise = new Simplex2(777);

export function forestDensity(x, z, h) {
  if (h < 3 || h > 1500) return 0;
  const f = forestNoise.fbm(x * 0.0006, z * 0.0006, 3);
  return smoothstep(0.0, 0.35, f) * (1 - smoothstep(1100, 1500, h));
}

const tmpC = new THREE.Color();
function terrainColor(h, ny, x, z, out) {
  const n = colNoise.noise(x * 0.002, z * 0.002) * 0.5 + colNoise.noise(x * 0.02, z * 0.02) * 0.15;
  const forest = forestDensity(x, z, h);
  let r, g, b;
  if (h < 2.5) {
    // sable / fond marin
    const t = clamp(-h / 30, 0, 1);
    r = 0.76 - t * 0.35; g = 0.70 - t * 0.3; b = 0.52 - t * 0.12;
  } else {
    // herbe
    r = 0.28 + n * 0.05; g = 0.46 + n * 0.06; b = 0.18;
    // herbes sèches en altitude moyenne
    const dry = smoothstep(250, 700, h + n * 150);
    r += dry * 0.14; g += dry * 0.02; b += dry * 0.04;
    // forêt (assombrit pour lisibilité de loin)
    r -= forest * 0.12; g -= forest * 0.14; b -= forest * 0.06;
    // roche : pente forte ou altitude
    const rock = Math.max(smoothstep(0.8, 0.62, ny), smoothstep(1250, 1650, h + n * 200) * 0.85);
    r = r + (0.56 + n * 0.06 - r) * rock;
    g = g + (0.52 + n * 0.06 - g) * rock;
    b = b + (0.47 + n * 0.05 - b) * rock;
    // neige
    const snow = smoothstep(1650, 1850, h + n * 250) * smoothstep(0.55, 0.75, ny);
    r = r + (0.95 - r) * snow; g = g + (0.96 - g) * snow; b = b + (0.98 - b) * snow;
  }
  out.setRGB(r, g, b, THREE.SRGBColorSpace);
  return out;
}

function buildTileGeometry(x0, z0, size, segs) {
  const d = size / segs;
  const n1 = segs + 1;
  // grille de hauteurs avec bordure d'une case pour les normales
  const gw = segs + 3;
  const H = new Float32Array(gw * gw);
  for (let j = 0; j < gw; j++) {
    for (let i = 0; i < gw; i++) {
      H[j * gw + i] = heightAt(x0 + (i - 1) * d, z0 + (j - 1) * d);
    }
  }
  const skirt = 4 * n1 - 4;
  const vcount = n1 * n1 + skirt;
  const pos = new Float32Array(vcount * 3);
  const nor = new Float32Array(vcount * 3);
  const col = new Float32Array(vcount * 3);
  let v = 0;
  for (let j = 0; j < n1; j++) {
    for (let i = 0; i < n1; i++) {
      const h = H[(j + 1) * gw + (i + 1)];
      const hl = H[(j + 1) * gw + i];
      const hr = H[(j + 1) * gw + i + 2];
      const hd = H[j * gw + i + 1];
      const hu = H[(j + 2) * gw + i + 1];
      let nx = hl - hr, ny = 2 * d, nz = hd - hu;
      const l = Math.hypot(nx, ny, nz);
      nx /= l; ny /= l; nz /= l;
      pos[v * 3] = i * d; pos[v * 3 + 1] = h; pos[v * 3 + 2] = j * d;
      nor[v * 3] = nx; nor[v * 3 + 1] = ny; nor[v * 3 + 2] = nz;
      terrainColor(h, ny, x0 + i * d, z0 + j * d, tmpC);
      col[v * 3] = tmpC.r; col[v * 3 + 1] = tmpC.g; col[v * 3 + 2] = tmpC.b;
      v++;
    }
  }
  const idx = [];
  for (let j = 0; j < segs; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * n1 + i; // (0,0)
      const b = a + 1; // (1,0)
      const c = a + n1; // (0,1)
      const e = c + 1; // (1,1)
      idx.push(a, c, b, b, c, e);
    }
  }
  // Jupes sur le pourtour pour masquer les fissures entre LOD
  const drop = d * 1.5 + 15;
  const ring = [];
  for (let i = 0; i < segs; i++) ring.push(i); // bord z=0
  for (let j = 0; j < segs; j++) ring.push(j * n1 + segs); // bord x=max
  for (let i = segs; i > 0; i--) ring.push(segs * n1 + i); // bord z=max
  for (let j = segs; j > 0; j--) ring.push(j * n1); // bord x=0
  const skirtStart = v;
  for (const r of ring) {
    pos[v * 3] = pos[r * 3]; pos[v * 3 + 1] = pos[r * 3 + 1] - drop; pos[v * 3 + 2] = pos[r * 3 + 2];
    nor[v * 3] = nor[r * 3]; nor[v * 3 + 1] = nor[r * 3 + 1]; nor[v * 3 + 2] = nor[r * 3 + 2];
    col[v * 3] = col[r * 3]; col[v * 3 + 1] = col[r * 3 + 1]; col[v * 3 + 2] = col[r * 3 + 2];
    v++;
  }
  const rl = ring.length;
  for (let k = 0; k < rl; k++) {
    const a = ring[k], b = ring[(k + 1) % rl];
    const as = skirtStart + k, bs = skirtStart + ((k + 1) % rl);
    // double face : on émet les deux sens
    idx.push(a, b, as, b, bs, as, a, as, b, b, as, bs);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(vcount > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

// --- Arbres --------------------------------------------------------------
function makeTreeGeometries() {
  const pine = (() => {
    const trunk = new THREE.CylinderGeometry(0.25, 0.35, 3, 5);
    trunk.translate(0, 1.5, 0);
    const c1 = new THREE.ConeGeometry(2.6, 6, 7);
    c1.translate(0, 5.5, 0);
    const c2 = new THREE.ConeGeometry(1.9, 4.5, 7);
    c2.translate(0, 8.5, 0);
    const paint = (geo, r, g, b) => {
      const n = geo.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; }
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return geo;
    };
    paint(trunk, 0.33, 0.22, 0.13); paint(c1, 0.13, 0.30, 0.14); paint(c2, 0.15, 0.34, 0.16);
    return mergeGeometries([trunk.toNonIndexed(), c1.toNonIndexed(), c2.toNonIndexed()]);
  })();
  const leafy = (() => {
    const trunk = new THREE.CylinderGeometry(0.3, 0.45, 4, 5);
    trunk.translate(0, 2, 0);
    const crown = new THREE.IcosahedronGeometry(3.2, 0);
    crown.scale(1, 0.85, 1);
    crown.translate(0, 6, 0);
    const paint = (geo, r, g, b) => {
      const n = geo.attributes.position.count;
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = r; c[i * 3 + 1] = g; c[i * 3 + 2] = b; }
      geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
      return geo;
    };
    paint(trunk, 0.35, 0.25, 0.15); paint(crown, 0.24, 0.42, 0.15);
    return mergeGeometries([trunk.toNonIndexed(), crown.index ? crown.toNonIndexed() : crown]);
  })();
  return [pine, leafy];
}

const treeMat = new THREE.MeshLambertMaterial({ vertexColors: true });
let treeGeos = null;
const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function buildTrees(cx, cz, x0, z0) {
  if (!treeGeos) treeGeos = makeTreeGeometries();
  const lists = [[], []];
  const N = 900;
  for (let k = 0; k < N; k++) {
    const rx = hash2(cx * 977 + k, cz * 131 - k, 1);
    const rz = hash2(cx * 313 - k, cz * 719 + k, 2);
    const x = x0 + rx * CHILD;
    const z = z0 + rz * CHILD;
    const h = heightAt(x, z);
    const dens = forestDensity(x, z, h);
    if (dens <= 0) continue;
    if (hash2(k, cx * 7 + cz, 3) > dens * 0.9 + 0.02) continue;
    if (airportInfluence(x, z) > 0.02) continue;
    // pente
    const sx = heightAt(x + 4, z) - h;
    const sz = heightAt(x, z + 4) - h;
    if (Math.hypot(sx, sz) > 3.2) continue;
    const type = h > 500 || hash2(k, cz, 4) < 0.55 ? 0 : 1;
    const s = 0.7 + hash2(k, cx, 5) * 0.8;
    lists[type].push([x - x0, h - 0.3, z - z0, s, hash2(k, k, 6) * 6.28]);
  }
  const group = new THREE.Group();
  for (let t = 0; t < 2; t++) {
    const L = lists[t];
    if (!L.length) continue;
    const im = new THREE.InstancedMesh(treeGeos[t], treeMat, L.length);
    for (let i = 0; i < L.length; i++) {
      const [x, y, z, s, r] = L[i];
      tmpQ.setFromAxisAngle(UP, r);
      tmpS.set(s, s * (0.85 + (r % 0.3)), s);
      tmpP.set(x, y, z);
      tmpM.compose(tmpP, tmpQ, tmpS);
      im.setMatrixAt(i, tmpM);
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
    im.castShadow = false;
    group.add(im);
  }
  return group;
}

// -------------------------------------------------------------------------
export class Terrain {
  constructor(scene, opts = {}) {
    this.scene = scene;
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.root = new THREE.Group();
    this.root.name = 'terrain';
    scene.add(this.root);
    this.built = new Map(); // key -> {mesh, segs}
    this.desired = new Map(); // key -> segs
    this.queue = [];
    this.lastCam = new THREE.Vector3(1e9, 0, 1e9);
    this.viewScale = opts.viewScale ?? 1;
    this.treesEnabled = opts.trees ?? true;
  }

  childSegs(dist) {
    const s = this.viewScale;
    if (dist < 900) return 128;
    if (dist < 2200 * s) return 64;
    if (dist < 4500 * s) return 32;
    return 16;
  }

  computeDesired(cam) {
    const D = new Map();
    const nearSuper = 7000 * this.viewScale;
    for (let j = 0; j < NSUPER; j++) {
      for (let i = 0; i < NSUPER; i++) {
        const x0 = -WORLD_HALF + i * SUPER;
        const z0 = -WORLD_HALF + j * SUPER;
        const dist = rectDist(cam.x, cam.z, x0, z0, SUPER);
        if (dist > nearSuper) {
          D.set(`S:${i}:${j}`, dist > 16000 ? 16 : 32);
        } else {
          for (let b = 0; b < CPS; b++) {
            for (let a = 0; a < CPS; a++) {
              const ci = i * CPS + a, cj = j * CPS + b;
              const cx0 = -WORLD_HALF + ci * CHILD;
              const cz0 = -WORLD_HALF + cj * CHILD;
              const cd = rectDist(cam.x, cam.z, cx0, cz0, CHILD);
              D.set(`C:${ci}:${cj}`, this.childSegs(cd));
            }
          }
        }
      }
    }
    this.desired = D;
    // file de construction
    this.queue = [];
    for (const [key, segs] of D) {
      const b = this.built.get(key);
      if (!b || b.segs !== segs) {
        const [t, si, sj] = key.split(':');
        const size = t === 'S' ? SUPER : CHILD;
        const x0 = -WORLD_HALF + +si * size;
        const z0 = -WORLD_HALF + +sj * size;
        const dist = rectDist(cam.x, cam.z, x0, z0, size);
        // priorité : manquant d'abord, puis distance
        this.queue.push({ key, segs, prio: (b ? 1e6 : 0) + dist, t, si: +si, sj: +sj, x0, z0, size });
      }
    }
    this.queue.sort((a, b) => a.prio - b.prio);
  }

  buildOne(job) {
    const geo = buildTileGeometry(job.x0, job.z0, job.size, job.segs);
    const mesh = new THREE.Mesh(geo, this.material);
    mesh.position.set(job.x0, 0, job.z0);
    mesh.receiveShadow = job.segs >= 64;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (job.t === 'C' && job.segs >= 64 && this.treesEnabled) {
      const trees = buildTrees(job.si, job.sj, job.x0, job.z0);
      trees.matrixAutoUpdate = false;
      mesh.add(trees);
    }
    const old = this.built.get(job.key);
    if (old) this.disposeMesh(old.mesh);
    this.root.add(mesh);
    this.built.set(job.key, { mesh, segs: job.segs });
  }

  disposeMesh(mesh) {
    this.root.remove(mesh);
    mesh.geometry.dispose();
    mesh.traverse((o) => {
      if (o.isInstancedMesh) o.dispose();
    });
  }

  cleanup() {
    for (const [key, b] of this.built) {
      if (this.desired.has(key)) continue;
      const [t, si, sj] = key.split(':').map((v, k) => (k ? +v : v));
      let covered = true;
      if (t === 'S') {
        for (let bb = 0; bb < CPS && covered; bb++)
          for (let a = 0; a < CPS; a++)
            if (!this.built.has(`C:${si * CPS + a}:${sj * CPS + bb}`)) { covered = false; break; }
      } else {
        covered = this.built.has(`S:${Math.floor(si / CPS)}:${Math.floor(sj / CPS)}`);
      }
      if (covered) {
        this.disposeMesh(b.mesh);
        this.built.delete(key);
      }
    }
  }

  // budgetMs : temps max de génération par image
  update(cam, budgetMs = 6) {
    if (cam.distanceToSquared(this.lastCam) > 80 * 80 || this.queue.length === 0 && this.needsRecheck) {
      this.lastCam.copy(cam);
      this.computeDesired(cam);
      this.needsRecheck = false;
    }
    const t0 = performance.now();
    let changed = false;
    while (this.queue.length && performance.now() - t0 < budgetMs) {
      this.buildOne(this.queue.shift());
      changed = true;
    }
    if (changed) this.cleanup();
    return this.queue.length;
  }

  // Génère tout de suite tout ce qui est nécessaire (écran de chargement)
  *preload(cam) {
    this.lastCam.copy(cam);
    this.computeDesired(cam);
    const total = this.queue.length;
    while (this.queue.length) {
      this.buildOne(this.queue.shift());
      yield 1 - this.queue.length / total;
    }
    this.cleanup();
  }

  setViewScale(s) {
    this.viewScale = s;
    this.lastCam.set(1e9, 0, 1e9);
  }
}

function rectDist(px, pz, x0, z0, size) {
  const dx = Math.max(x0 - px, 0, px - (x0 + size));
  const dz = Math.max(z0 - pz, 0, pz - (z0 + size));
  return Math.hypot(dx, dz);
}

export const TERRAIN_CONST = { SUPER, CHILD, NSUPER };
