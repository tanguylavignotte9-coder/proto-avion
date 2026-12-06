// Relief procédural du monde (40 x 40 km) + aplanissement des aéroports.
// Module pur (sans Three.js) : utilisable dans le navigateur et dans Node.
import { Simplex2 } from '../core/noise.js';
import { smoothstep, clamp } from '../core/utils.js';

export const WORLD_HALF = 20480; // le monde couvre [-20480, 20480] en X et Z
export const GRID = 8; // pas de la grille de collision (= maillage le plus fin)

const nA = new Simplex2(1337);
const nB = new Simplex2(7331);
const nC = new Simplex2(4242);
const nD = new Simplex2(9001);

// Îles et reliefs "forcés" pour garantir quelques lieux intéressants
const BUMPS = [
  // x, z, rayon, hauteur
  { x: 17600, z: 15400, r: 1700, h: 380 }, // île du sud-est
];

export function rawHeight(x, z) {
  // Masque continental : océan sur les bords
  const ex = Math.abs(x) / WORLD_HALF;
  const ez = Math.abs(z) / WORLD_HALF;
  const edge = smoothstep(0.62, 0.98, Math.max(ex, ez) + 0.12 * nD.noise(x * 0.00011, z * 0.00011));
  let land = 0.55 + 0.55 * nA.fbm(x * 0.000055, z * 0.000055, 3) - edge * 1.7;

  // Collines douces
  const hills = nB.fbm(x * 0.0004, z * 0.0004, 5) * 0.5 + 0.5;
  // Détail fin
  const detail = nC.fbm(x * 0.003, z * 0.003, 3);

  // Montagnes : crêtes dans certaines régions
  const mMask = smoothstep(-0.25, 0.35, nD.fbm(x * 0.00006 + 3.1, z * 0.00006 - 1.7, 3));
  const ridge = nA.ridged(x * 0.00016 + 11.3, z * 0.00016 - 7.1, 6);
  const mountains = Math.pow(ridge, 1.8) * 2300 * mMask * smoothstep(0.1, 0.7, land);

  // Lacs intérieurs
  const lakeN = nC.fbm(x * 0.00012 - 5.3, z * 0.00012 + 8.8, 3);
  const lake = smoothstep(0.32, 0.45, lakeN) * (1 - mMask * 0.8);

  let h = land * 220 + hills * 160 * smoothstep(-0.05, 0.3, land) + mountains + detail * 6;
  h = h - lake * (h + 40) * smoothstep(-0.1, 0.4, land);

  for (const b of BUMPS) {
    const dx = x - b.x;
    const dz = z - b.z;
    const d2 = (dx * dx + dz * dz) / (b.r * b.r);
    if (d2 < 4) h = Math.max(h, h + b.h * Math.exp(-d2 * 2.2) * (1 + 0.25 * detail));
  }
  return h;
}

// ---------------------------------------------------------------------------
// Aéroports : zones aplanies. Les données sont enregistrées par airports.js
const flatZones = [];

export function registerFlatZone(zone) {
  // zone : { x, z, heading (rad), halfW, halfL (demi-dimensions du rectangle plat), cx, blend, elev }
  zone.cos = Math.cos(zone.heading);
  zone.sin = Math.sin(zone.heading);
  flatZones.push(zone);
}

// Coordonnées locales d'un aéroport (x = travers, z = axe de piste)
export function toLocal(zone, x, z) {
  const dx = x - zone.x;
  const dz = z - zone.z;
  return [dx * zone.cos + dz * zone.sin, -dx * zone.sin + dz * zone.cos];
}

// Poids d'influence [0..1] des aéroports en (x, z)
export function airportInfluence(x, z) {
  let w = 0;
  for (const zn of flatZones) {
    const [lx, lz] = toLocal(zn, x, z);
    const ox = Math.max(0, Math.abs(lx - zn.cx) - zn.halfW);
    const oz = Math.max(0, Math.abs(lz) - zn.halfL);
    const d = Math.hypot(ox, oz);
    if (d < zn.blend) w = Math.max(w, 1 - smoothstep(0, zn.blend, d));
  }
  return w;
}

// Hauteur "réelle" du terrain (aéroports compris)
export function heightAt(x, z) {
  let h = rawHeight(x, z);
  for (const zn of flatZones) {
    const [lx, lz] = toLocal(zn, x, z);
    const ox = Math.max(0, Math.abs(lx - zn.cx) - zn.halfW);
    const oz = Math.max(0, Math.abs(lz) - zn.halfL);
    if (ox > zn.blend || oz > zn.blend) continue;
    const d = Math.hypot(ox, oz);
    if (d < zn.blend) {
      const w = 1 - smoothstep(0, zn.blend, d);
      h = h + (zn.elev - h) * w;
    }
  }
  return h;
}

// Hauteur du sol telle que rendue par le maillage le plus fin (triangles de 8 m).
// Utilisée pour toutes les collisions afin que roues et pieds collent au rendu.
const cache = new Map();
function gridH(ix, iz) {
  const k = ix * 100003 + iz;
  let h = cache.get(k);
  if (h === undefined) {
    h = heightAt(ix * GRID, iz * GRID);
    if (cache.size > 20000) cache.clear();
    cache.set(k, h);
  }
  return h;
}

export function groundHeight(x, z) {
  const gx = x / GRID;
  const gz = z / GRID;
  const ix = Math.floor(gx);
  const iz = Math.floor(gz);
  const fx = gx - ix;
  const fz = gz - iz;
  const h00 = gridH(ix, iz);
  const h10 = gridH(ix + 1, iz);
  const h01 = gridH(ix, iz + 1);
  const h11 = gridH(ix + 1, iz + 1);
  // Même découpage que le maillage : diagonale de (1,0) à (0,1)
  if (fx + fz <= 1) return h00 + (h10 - h00) * fx + (h01 - h00) * fz;
  return h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

export function clearHeightCache() {
  cache.clear();
}

// Normale approchée du sol
export function groundNormal(x, z, out) {
  const e = 2;
  const hx = groundHeight(x + e, z) - groundHeight(x - e, z);
  const hz = groundHeight(x, z + e) - groundHeight(x, z - e);
  const nx = -hx, ny = 2 * e, nz = -hz;
  const l = Math.hypot(nx, ny, nz);
  out.x = nx / l;
  out.y = ny / l;
  out.z = nz / l;
  return out;
}

export function isWater(x, z) {
  return groundHeight(x, z) < 0;
}

export const SEA_LEVEL = 0;
export { clamp };
