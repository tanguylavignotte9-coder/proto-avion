// Données des aéroports (module pur, sans Three.js)
import { rawHeight, registerFlatZone } from './heightfield.js';
import { DEG } from '../core/utils.js';

// heading : cap de décollage depuis le seuil "+Z local" (degrés, 0 = nord)
export const AIRPORTS = [
  { code: 'PVL', name: 'Port-Vallon', x: -7168, z: 0, heading: 90, length: 1600, base: true, fuelPrice: 2.4,
    desc: 'Base principale. Aéroport régional bien équipé.' },
  { code: 'MTA', name: 'Mont-Aigu', x: -1024, z: -9216, heading: 30, length: 800, elev: 1380, fuelPrice: 3.6,
    desc: 'Altiport perché dans le massif. Piste courte, air raréfié.' },
  { code: 'LCL', name: 'Lac-Clair', x: 5120, z: 3072, heading: 150, length: 1200, fuelPrice: 2.7,
    desc: 'Village lacustre au centre de l\'île.' },
  { code: 'IBR', name: 'Île-Brune', x: 17613, z: 15360, heading: 120, length: 900, elev: 70, fuelPrice: 3.4,
    desc: 'Petite île au sud-est, accessible uniquement par les airs.' },
  { code: 'CPN', name: 'Cap-Nord', x: 10240, z: -13312, heading: 80, length: 1300, fuelPrice: 2.9,
    desc: 'Port de pêche sur la côte nord.' },
  { code: 'PLH', name: 'Plaine-Haute', x: 12288, z: -2048, heading: 0, length: 1400, fuelPrice: 2.6,
    desc: 'Plaine agricole de l\'est.' },
  { code: 'BDP', name: 'Baie-des-Pins', x: -11264, z: 13312, heading: 60, length: 1100, fuelPrice: 2.8,
    desc: 'Station balnéaire du sud-ouest, entourée de forêts.' },
];

// Disposition locale (mètres) : piste le long de Z centrée en 0, aire de trafic côté +X
export const LAYOUT = {
  runwayHalfW: 15,
  apron: { x0: 25, x1: 150, z0: -95, z1: 95 },
  taxi: { x0: 14, x1: 26, z0: -18, z1: 18 },
  hangar: { x: 200, z: 15, w: 40, d: 46, h: 13 }, // ouverture côté -X
  office: { x: 175, z: -70, w: 16, d: 12, h: 6 },
  tower: { x: 180, z: 75 },
  cargoZone: { x: 128, z: -72, hw: 14, hd: 12 },
  fuel: { x: 135, z: 55 },
  park: { x: 85, z: 10 },
  flatX0: -70,
  flatX1: 255,
};

let registered = false;
export function registerAirportZones() {
  if (registered) return AIRPORTS;
  registered = true;
  for (const a of AIRPORTS) {
    if (a.elev === undefined) a.elev = Math.max(15, Math.round(rawHeight(a.x, a.z)));
    a.hdgRad = a.heading * DEG;
    a.zone = {
      x: a.x,
      z: a.z,
      heading: a.hdgRad,
      cx: (LAYOUT.flatX0 + LAYOUT.flatX1) / 2,
      halfW: (LAYOUT.flatX1 - LAYOUT.flatX0) / 2,
      halfL: a.length / 2 + 90,
      blend: 500,
      elev: a.elev,
    };
    registerFlatZone(a.zone);
  }
  return AIRPORTS;
}

// Local (lx, lz) -> monde (x, z)
export function apLocalToWorld(a, lx, lz) {
  const c = Math.cos(a.hdgRad);
  const s = Math.sin(a.hdgRad);
  return [a.x + lx * c - lz * s, a.z + lx * s + lz * c];
}

export function apWorldToLocal(a, x, z) {
  const c = Math.cos(a.hdgRad);
  const s = Math.sin(a.hdgRad);
  const dx = x - a.x;
  const dz = z - a.z;
  return [dx * c + dz * s, -dx * s + dz * c];
}

export function distanceKm(a, b) {
  return Math.hypot(a.x - b.x, a.z - b.z) / 1000;
}

export function nearestAirport(x, z) {
  let best = null, bd = Infinity;
  for (const a of AIRPORTS) {
    const d = Math.hypot(a.x - x, a.z - z);
    if (d < bd) { bd = d; best = a; }
  }
  return { airport: best, dist: bd };
}

export function airportByCode(code) {
  return AIRPORTS.find((a) => a.code === code);
}
