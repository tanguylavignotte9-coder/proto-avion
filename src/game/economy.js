// Économie : contrats de fret, manifestes, réparations, carburant, améliorations
import { AIRPORTS, distanceKm, airportByCode } from '../world/airports-data.js';

export const CARGO_TYPES = [
  { id: 'mail', name: 'Courrier postal', mass: [15, 40], rate: 1.0, fragile: 0.1, urgent: true, color: '#f1c40f' },
  { id: 'med', name: 'Matériel médical', mass: [20, 55], rate: 1.6, fragile: 0.8, urgent: true, color: '#e74c3c' },
  { id: 'parts', name: 'Pièces mécaniques', mass: [70, 150], rate: 0.85, fragile: 0.15, urgent: false, color: '#7f8c8d' },
  { id: 'food', name: 'Denrées fraîches', mass: [35, 80], rate: 1.15, fragile: 0.4, urgent: true, color: '#27ae60' },
  { id: 'tools', name: 'Outillage de chantier', mass: [60, 130], rate: 0.8, fragile: 0.1, urgent: false, color: '#d35400' },
  { id: 'electro', name: 'Électronique', mass: [20, 50], rate: 1.45, fragile: 0.9, urgent: false, color: '#2980b9' },
  { id: 'science', name: 'Échantillons scientifiques', mass: [10, 35], rate: 1.8, fragile: 1.0, urgent: true, color: '#8e44ad' },
  { id: 'fuelcan', name: 'Jerricans de carburant', mass: [80, 140], rate: 1.0, fragile: 0.3, urgent: false, color: '#c0392b', hazmat: true },
];

const SHIPPERS = [
  'Coopérative de Lac-Clair', 'Hôpital de Port-Vallon', 'Pêcheries du Cap', 'Station météo du Mont-Aigu',
  'Garage Dumont & Fils', 'Épicerie de l\'Île', 'Office des Postes', 'Labo. Géologique', 'BTP Vallon',
  'Scierie des Pins', 'Mairie de Plaine-Haute', 'Club Nautique', 'Ferme Bertin', 'Radio Locale 98.3',
];

export const UPGRADES = [
  { id: 'engine', name: 'Moteur préparé', desc: '+13 % de puissance par niveau (consomme un peu plus).', prices: [4500, 9500, 18000] },
  { id: 'aero', name: 'Carénages aérodynamiques', desc: '-12 % de traînée parasite par niveau : plus rapide, plus économe.', prices: [3000, 7500] },
  { id: 'tank', name: 'Réservoirs supplémentaires', desc: '+70 L de carburant par niveau.', prices: [2500, 6000] },
  { id: 'cargo', name: 'Soute étendue', desc: '+2 emplacements de cargaison et +120 kg de masse max par niveau.', prices: [5000, 12000] },
  { id: 'gear', name: 'Train renforcé', desc: 'Tolère des atterrissages plus fermes (+1,4 m/s).', prices: [3500, 8000] },
  { id: 'stol', name: 'Kit ADAC (STOL)', desc: 'Becs et volets améliorés : décollages et atterrissages courts.', prices: [7000] },
  { id: 'gps', name: 'GPS de navigation', desc: 'Écran GPS (cap, distance, temps restant), flèche de navigation dans le HUD et mode NAV du pilote automatique.', prices: [3000] },
  { id: 'autopilot', name: 'Pilote automatique', desc: 'Maintien de cap et d\'altitude (touche K).', prices: [8500] },
];

export const REPAIR_COST = { airframe: 16, engine: 24, gear: 10 }; // $ par %
export const CRASH_COST = 3500;
export const START_MONEY = 2500;

let nextId = 1;
export function setNextId(n) { nextId = Math.max(nextId, n); }
export function newId() { return nextId++; }

function pick(arr, r) { return arr[Math.floor(r() * arr.length) % arr.length]; }

export function generateContract(from, rnd = Math.random, maxSlots = 8) {
  const others = AIRPORTS.filter((a) => a.code !== from.code);
  const to = pick(others, rnd);
  const type = pick(CARGO_TYPES, rnd);
  const dist = distanceKm(from, to);
  // nombre de caisses : la plupart tiennent dans la soute de base
  const r = rnd();
  const n = Math.min(maxSlots, r < 0.35 ? 1 : r < 0.65 ? 2 : r < 0.82 ? 3 : r < 0.92 ? 4 : r < 0.97 ? 6 : 8);
  const crates = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const m = Math.round(type.mass[0] + rnd() * (type.mass[1] - type.mass[0]));
    crates.push({ mass: m });
    total += m;
  }
  let pay = 250 + dist * (38 + total * 0.33) * type.rate;
  if (to.code === 'MTA') pay *= 1.25; // altiport
  if (to.code === 'IBR') pay *= 1.15; // île
  if (type.hazmat) pay *= 1.2;
  pay = Math.round(pay / 10) * 10;
  // délai pour les urgences : temps de vol à ~55 m/s, x2 + marge
  const deadline = type.urgent ? Math.round((dist * 1000) / 55 * 2.0 + 360) : null;
  return {
    id: newId(),
    from: from.code,
    to: to.code,
    type: type.id,
    shipper: pick(SHIPPERS, rnd),
    crates,
    totalMass: total,
    payout: pay,
    deadline,
    dist: Math.round(dist * 10) / 10,
    status: 'offer',
  };
}

export function cargoType(id) {
  return CARGO_TYPES.find((t) => t.id === id);
}

// Paiement final selon l'état des caisses et le respect du délai
export function computePayout(contract, crates, now) {
  const cond = crates.reduce((s, c) => s + c.condition, 0) / Math.max(1, crates.length);
  const condFactor = 0.3 + 0.7 * (cond / 100);
  let timeFactor = 1;
  let late = false;
  let early = false;
  if (contract.deadline) {
    const used = now - contract.acceptedAt;
    if (used > contract.deadline) { timeFactor = 0.6; late = true; }
    else if (used < contract.deadline * 0.6) { timeFactor = 1.1; early = true; }
  }
  const total = Math.round(contract.payout * condFactor * timeFactor);
  return { total, cond, late, early, condFactor, timeFactor };
}

export function upgradePrice(id, level) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u || level >= u.prices.length) return null;
  return u.prices[level];
}

export function repairCost(health) {
  let total = 0;
  for (const k of Object.keys(REPAIR_COST)) total += (100 - health[k]) * REPAIR_COST[k];
  return Math.round(total);
}

export function airportName(code) {
  const a = airportByCode(code);
  return a ? a.name : code;
}
