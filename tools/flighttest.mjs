// Banc d'essai du modèle de vol (node tools/flighttest.mjs [assist])
import { FlightModel, BASE_SPEC } from '../src/aircraft/flight.js';

const assist = +(process.argv[2] ?? 1);
const gh = () => 10;
const fm = new FlightModel(BASE_SPEC);
fm.placeOnGround(0, 0, 0, gh);
fm.parkingBrake = false;
fm.engineOn = true;
fm.rpm = 700;
fm.time = 2;
const dt = 1 / 60;
let t = 0;
const log = (tag) => console.log(tag.padEnd(14), `t=${t.toFixed(1)} V=${fm.airspeed.toFixed(1)} alt=${(fm.pos.y - 10).toFixed(1)} vs=${fm.vel.y.toFixed(2)} pitch=${(fm.pitchAngle * 57.3).toFixed(1)} a=${(fm.alpha * 57.3).toFixed(1)} bank=${(fm.bankAngle * 57.3).toFixed(1)} g=${fm.gLoad.toFixed(2)} gnd=${fm.onGround} hdg=${fm.heading.toFixed(0)}`);
const run = (sec, input, every = 1, tag = '') => {
  const n = Math.round(sec / dt);
  for (let i = 0; i < n; i++) {
    fm.update(dt, typeof input === 'function' ? input() : input, { groundHeight: gh, assist });
    t += dt;
    for (const e of fm.events) if (e.type !== 'overstress' && e.type !== 'overspeed') console.log('  EVT', JSON.stringify(e));
    fm.events.length = 0;
    if (every && i % Math.round(every / dt) === 0) log(tag);
  }
};
log('static');
run(1, { pitch: 0, roll: 0, yaw: 0, throttle: 0, brake: 0 }, 0);
log('settled');
let lifted = null;
run(25, () => {
  const p = fm.airspeed > 27 ? 0.6 : 0;
  if (!fm.onGround && lifted === null) { lifted = t; log('LIFTOFF'); }
  return { pitch: fm.onGround ? p : 0.15, roll: 0, yaw: 0, throttle: 1, brake: 0 };
}, 2, 'takeoff');
// montée stabilisée
run(20, () => ({ pitch: (0.1 - fm.pitchAngle) * 3, roll: 0, yaw: 0, throttle: 1, brake: 0 }), 4, 'climb');
// palier : régulation vs
run(40, () => ({ pitch: clampv(-fm.vel.y * 0.15 + (0 - fm.omega.x) * 0.5, -1, 1), roll: 0, yaw: 0, throttle: 0.75, brake: 0 }), 5, 'cruise75%');
// virage 30°
run(20, () => ({ pitch: clampv(-fm.vel.y * 0.15, -1, 1), roll: clampv((30 / 57.3 - fm.bankAngle) * 2, -1, 1), yaw: 0, throttle: 0.75, brake: 0 }), 4, 'turn30');
// mains libres
run(20, { pitch: 0, roll: 0, yaw: 0, throttle: 0.7, brake: 0 }, 4, 'handsoff');
// décrochage : réduction, palier maintenu
run(40, () => ({ pitch: clampv(-fm.vel.y * 0.3 + 0.2, -1, 1), roll: 0, yaw: 0, throttle: 0, brake: 0 }), 3, 'stall');
// gros manche arrière plein gaz
run(6, { pitch: 1, roll: 0, yaw: 0, throttle: 1, brake: 0 }, 1, 'fullpull');
run(10, { pitch: 0, roll: 0, yaw: 0, throttle: 1, brake: 0 }, 2, 'release');
// roulis plein
run(3, { pitch: 0, roll: 1, yaw: 0, throttle: 1, brake: 0 }, 0.5, 'fullroll');
console.log('fuel', fm.fuel.toFixed(1), 'health', fm.health);
function clampv(v, a, b) { return Math.max(a, Math.min(b, v)); }
