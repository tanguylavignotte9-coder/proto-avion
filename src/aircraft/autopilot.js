// Pilote automatique simple : maintien de cap / navigation GPS et maintien d'altitude
import { clamp, DEG } from '../core/utils.js';

function angDiff(a, b) {
  let d = (a - b) % 360;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

export class Autopilot {
  constructor() {
    this.on = false;
    this.mode = 'HDG';
    this.targetHdg = 0;
    this.targetAlt = 0;
    this.iTerm = 0;
  }

  engage(fm, navAvailable) {
    this.on = true;
    this.mode = navAvailable ? 'NAV' : 'HDG';
    this.targetHdg = fm.heading;
    this.targetAlt = Math.round(fm.pos.y / 15) * 15;
    this.iTerm = 0;
  }

  disengage() {
    this.on = false;
  }

  // Molette / touches : ajuste la consigne
  adjustAlt(dm) {
    this.targetAlt += dm;
  }

  adjustHdg(dd) {
    this.mode = 'HDG';
    this.targetHdg = (this.targetHdg + dd + 360) % 360;
  }

  compute(fm, dt, navBearing) {
    if (this.mode === 'NAV' && navBearing !== null && navBearing !== undefined) this.targetHdg = navBearing;
    const err = angDiff(this.targetHdg, fm.heading);
    const desBank = clamp(err * 1.4, -25, 25) * DEG;
    const bank = fm.bankAngle;
    const roll = clamp((desBank - bank) * 2.2 + fm.omega.z * 0.7, -0.6, 0.6);
    const desVs = clamp((this.targetAlt - fm.pos.y) * 0.12, -4, 4);
    const vErr = desVs - fm.vel.y;
    this.iTerm = clamp(this.iTerm + vErr * 0.03 * dt, -0.3, 0.3);
    const pitch = clamp(vErr * 0.08 + this.iTerm - fm.omega.x * 0.8, -0.5, 0.5);
    return { pitch, roll };
  }

  label() {
    if (!this.on) return null;
    return this.mode;
  }
}
