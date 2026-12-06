// Modèle de vol "entre simulation et arcade".
// Forces : portance (avec décrochage), traînée (parasite + induite + effet de sol),
// poussée d'hélice (puissance limitée), gravité, contact sol par ressorts-amortisseurs.
// Moments : gouvernes + stabilité statique + amortissement, appliqués en accélérations angulaires.
// Repère avion : avant = -Z, haut = +Y, droite = +X.
// ω.x > 0 : cabré ; ω.y > 0 : nez à gauche ; ω.z > 0 : roulis à gauche.
import * as THREE from 'three';
import { clamp, smoothstep, DEG, approach } from '../core/utils.js';

const G = 9.81;
const RHO0 = 1.225;
const Q_REF = 0.5 * RHO0 * 50 * 50;

export const BASE_SPEC = {
  emptyMass: 960,
  pilotMass: 80,
  wingArea: 16.2,
  span: 11,
  CL0: 0.28,
  CLa: 4.9, // par radian
  alphaStall: 15.5 * DEG,
  alphaStallNeg: -12 * DEG,
  CD0: 0.034,
  kInduced: 0.055,
  power: 140000, // W (≈190 ch)
  propEff: 0.8,
  staticThrust: 3300, // N
  fuelCap: 140, // L
  fuelBurn: 1.6 / 60, // L/s plein gaz
  gearLimit: 3.0, // m/s vitesse verticale max sans dégâts
  vne: 82, // m/s (≈160 kt)
  gLimit: 4.4,
  cargoSlots: 4,
  mtow: 1750,
  flapCL: 0.55,
  flapCD: 0.055,
  inertia: new THREE.Vector3(1900, 2700, 1500), // tangage, lacet, roulis
  // gouvernes / stabilité (accélérations angulaires, rad/s²)
  authPitch: 5.5,
  authRoll: 4.2,
  authYaw: 1.8,
  kAlpha: 16,
  kBeta: 4.5,
  kDihedral: 1.2,
  dampPitch: 5.5,
  dampRoll: 3.4,
  dampYaw: 2.6,
};

// Points de contact (repère avion)
const WHEELS = [
  { p: new THREE.Vector3(0, -1.3, -2.35), steer: true, brake: false, k: 45000, c: 5500, name: 'nose' },
  { p: new THREE.Vector3(-1.25, -1.3, 0.45), steer: false, brake: true, k: 65000, c: 7500, name: 'left' },
  { p: new THREE.Vector3(1.25, -1.3, 0.45), steer: false, brake: true, k: 65000, c: 7500, name: 'right' },
];
const BODY = [
  { p: new THREE.Vector3(0, -1.0, -3.7), name: 'prop' },
  { p: new THREE.Vector3(0, 0, -3.75), name: 'nose' },
  { p: new THREE.Vector3(0, -0.62, -1.8), name: 'belly' },
  { p: new THREE.Vector3(0, -0.55, 1.5), name: 'belly' },
  { p: new THREE.Vector3(0, 0.3, 5.6), name: 'tail' },
  { p: new THREE.Vector3(0, 2.0, 5.2), name: 'fin' },
  { p: new THREE.Vector3(-1.8, 0.5, 4.9), name: 'stab' },
  { p: new THREE.Vector3(1.8, 0.5, 4.9), name: 'stab' },
  { p: new THREE.Vector3(-5.55, 0.95, -0.6), name: 'wingtip' },
  { p: new THREE.Vector3(5.55, 0.95, -0.6), name: 'wingtip' },
  { p: new THREE.Vector3(0, 1.1, -0.6), name: 'top' },
];
export const BUILDING_PROBES = [BODY[1].p, BODY[4].p, BODY[8].p, BODY[9].p, BODY[5].p];

// temporaires
const vRight = new THREE.Vector3();
const vUp = new THREE.Vector3();
const vFwd = new THREE.Vector3();
const vAir = new THREE.Vector3();
const vDir = new THREE.Vector3();
const vTmp = new THREE.Vector3();
const vTmp2 = new THREE.Vector3();
const F = new THREE.Vector3();
const Faero = new THREE.Vector3();
const TauW = new THREE.Vector3();
const AA = new THREE.Vector3();
const rW = new THREE.Vector3();
const pW = new THREE.Vector3();
const vP = new THREE.Vector3();
const omegaW = new THREE.Vector3();
const fC = new THREE.Vector3();
const fwdFlat = new THREE.Vector3();
const lat = new THREE.Vector3();
const qInv = new THREE.Quaternion();
const dq = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);

export function liftCoefficient(alpha, spec, flapFrac) {
  const aS = spec.alphaStall - flapFrac * 2 * DEG;
  const aN = spec.alphaStallNeg;
  const lin = spec.CL0 + spec.CLa * alpha + flapFrac * spec.flapCL;
  const plate = 1.05 * Math.sin(2 * alpha) + flapFrac * 0.2;
  let t = 0;
  if (alpha > aS) t = smoothstep(aS, aS + 7 * DEG, alpha);
  else if (alpha < aN) t = smoothstep(-aN, -aN + 7 * DEG, -alpha);
  // au décrochage : chute vers la valeur "plaque plane" atténuée
  const linClamped = clamp(lin, spec.CL0 + spec.CLa * aN, spec.CL0 + spec.CLa * aS + flapFrac * spec.flapCL);
  return linClamped + (plate * 0.75 - linClamped) * t;
}

export class FlightModel {
  constructor(spec = BASE_SPEC) {
    this.spec = { ...spec };
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.quat = new THREE.Quaternion();
    this.omega = new THREE.Vector3();
    this.throttle = 0;
    this.rpm = 0;
    this.engineOn = false;
    this.starting = 0;
    this.fuel = spec.fuelCap * 0.8;
    this.flapTarget = 0;
    this.flapPos = 0;
    this.trim = 0;
    this.parkingBrake = true;
    this.health = { airframe: 100, engine: 100, gear: 100 };
    this.cargoMass = 0;
    this.crashed = false;
    this.crashReason = '';
    this.events = [];
    this.wheelContact = WHEELS.map(() => false);
    this.bodyContact = BODY.map(() => false);
    // sorties
    this.airspeed = 0;
    this.alpha = 0;
    this.beta = 0;
    this.gLoad = 1;
    this.onGround = true;
    this.stallWarning = false;
    this.stalled = false;
    this.steerAngle = 0;
    this.groundSpeed = 0;
    this.agl = 0;
    this.misfire = 0;
    this.wingDrop = 1;
    this.time = 0;
    this.lastTouchdownVS = 0;
  }

  get mass() {
    return this.spec.emptyMass + this.spec.pilotMass + this.fuel * 0.72 + this.cargoMass;
  }

  resetAt(x, y, z, yaw) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.quat.setFromAxisAngle(Y, yaw);
    this.crashed = false;
    this.crashReason = '';
    this.wheelContact = WHEELS.map(() => false);
    this.bodyContact = BODY.map(() => false);
    this.rpm = 0;
    this.engineOn = false;
    this.throttle = 0;
    this.parkingBrake = true;
  }

  // Pose l'avion sur ses roues au sol
  placeOnGround(x, z, yaw, groundHeight) {
    const h = Math.max(groundHeight(x, z), 0);
    this.resetAt(x, h + 1.3 - 0.09, z, yaw);
  }

  startEngine() {
    if (this.engineOn || this.starting > 0) return;
    if (this.fuel <= 0) {
      this.events.push({ type: 'msg', text: 'Réservoirs vides !' });
      return;
    }
    if (this.health.engine <= 0) {
      this.events.push({ type: 'msg', text: 'Moteur hors service' });
      return;
    }
    this.starting = 1.4;
  }

  stopEngine() {
    this.engineOn = false;
    this.starting = 0;
  }

  crash(reason) {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.engineOn = false;
    this.events.push({ type: 'crash', reason });
  }

  damage(part, amount) {
    this.health[part] = Math.max(0, this.health[part] - amount);
    if (part === 'airframe' && this.health.airframe <= 0) this.crash('Structure détruite');
  }

  // input : { pitch, roll, yaw (-1..1), throttle (0..1), brake (0..1) }
  // env : { groundHeight(x,z), assist (0 réaliste,1 normal,2 assisté), pointInBuilding?, wind? }
  update(dt, input, env) {
    if (this.crashed) {
      this.rpm = approach(this.rpm, 0, 800, dt);
      return;
    }
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.substep(h, input, env);
    this.updateSystems(dt, input);
  }

  updateSystems(dt, input) {
    const s = this.spec;
    // démarreur
    if (this.starting > 0) {
      this.starting -= dt;
      this.rpm = approach(this.rpm, 350, 400, dt);
      if (this.starting <= 0) {
        this.starting = 0;
        this.engineOn = true;
        this.events.push({ type: 'engineStart' });
      }
    }
    // volets (≈ 2 s par cran)
    this.flapPos = approach(this.flapPos, this.flapTarget, 0.5, dt);
    // carburant & usure
    if (this.engineOn) {
      const pf = this.powerFrac();
      this.fuel -= s.fuelBurn * (0.08 + 0.92 * pf) * dt;
      this.health.engine = Math.max(0, this.health.engine - dt * (0.0015 + 0.008 * pf * pf));
      if (this.fuel <= 0) {
        this.fuel = 0;
        this.engineOn = false;
        this.events.push({ type: 'msg', text: 'Panne sèche ! Moteur arrêté.' });
      }
      if (this.health.engine <= 0) {
        this.engineOn = false;
        this.events.push({ type: 'msg', text: 'Moteur détruit !' });
      }
      // ratés moteur si mal entretenu
      if (this.health.engine < 25 && Math.random() < dt * (25 - this.health.engine) * 0.02) {
        this.misfire = 0.4 + Math.random() * 0.8;
      }
    }
    this.misfire = Math.max(0, this.misfire - dt);
    // contraintes structurelles
    if (!this.onGround && this.gLoad > s.gLimit) {
      this.damage('airframe', (this.gLoad - s.gLimit) * dt * 25);
      this.events.push({ type: 'overstress', g: this.gLoad, cont: true });
    }
    if (this.gLoad < -s.gLimit * 0.5) this.damage('airframe', (-this.gLoad - s.gLimit * 0.5) * dt * 25);
    if (this.airspeed > s.vne) {
      this.damage('airframe', (this.airspeed - s.vne) * dt * 0.8);
      this.events.push({ type: 'overspeed', cont: true });
    }
    this.time += dt;
  }

  powerFrac() {
    if (!this.engineOn) return 0;
    return clamp((this.rpm - 650) / 2050, 0, 1);
  }

  substep(h, input, env) {
    const s = this.spec;
    const m = this.mass;
    const I = s.inertia;
    const assist = env.assist ?? 1;
    const q = this.quat;

    vRight.set(1, 0, 0).applyQuaternion(q);
    vUp.set(0, 1, 0).applyQuaternion(q);
    vFwd.set(0, 0, -1).applyQuaternion(q);

    // ---- moteur
    const thrLever = clamp(input.throttle, 0, 1);
    this.throttle = thrLever;
    const targetRpm = this.engineOn ? (this.misfire > 0 ? 900 : 700 + 2000 * thrLever) : this.starting > 0 ? 350 : 0;
    this.rpm = approach(this.rpm, targetRpm + (this.engineOn ? this.airspeed * 4 : 0), this.engineOn ? 1500 : 500, h);
    const pf = this.powerFrac();
    const rho = RHO0 * Math.exp(-Math.max(0, this.pos.y) / 9000);
    const sigma = rho / RHO0;
    const engHealth = this.health.engine < 40 ? 0.55 + 0.45 * (this.health.engine / 40) : 1;

    // ---- aérodynamique
    vAir.copy(this.vel);
    if (env.wind) vAir.sub(env.wind);
    const V = vAir.length();
    this.airspeed = V;
    F.set(0, 0, 0);
    Faero.set(0, 0, 0);
    AA.set(0, 0, 0);
    const u = vAir.dot(vFwd);
    const w = vAir.dot(vUp);
    const sv = vAir.dot(vRight);
    let alpha = 0, beta = 0;
    const qd = 0.5 * rho * V * V;
    const flapFrac = this.flapPos / 3;
    if (V > 0.5) {
      alpha = Math.atan2(-w, u);
      beta = Math.atan2(sv, Math.hypot(u, w));
      vDir.copy(vAir).multiplyScalar(1 / V);
      const CL = liftCoefficient(alpha, s, flapFrac) * (this.stalled ? 1 : 1);
      // effet de sol
      const hb = clamp(this.agl / s.span, 0.02, 10);
      const ge = (16 * hb * hb) / (1 + 16 * hb * hb);
      const stallDrag = smoothstep(s.alphaStall, s.alphaStall + 15 * DEG, Math.abs(alpha)) * 0.6;
      const CD = s.CD0 + s.kInduced * CL * CL * ge + flapFrac * s.flapCD + Math.abs(Math.sin(beta)) * 0.25 + stallDrag
        + (1 - this.health.airframe / 100) * 0.01;
      const L = qd * s.wingArea * CL;
      const D = qd * s.wingArea * CD;
      // direction de portance ⟂ vitesse dans le plan de symétrie
      vTmp.crossVectors(vRight, vDir);
      const lLen = vTmp.length();
      if (lLen > 1e-3) Faero.addScaledVector(vTmp, L / lLen);
      Faero.addScaledVector(vDir, -D);
      // force latérale (fuselage + dérive)
      Faero.addScaledVector(vRight, -qd * s.wingArea * 0.55 * Math.sin(beta));
    }
    this.alpha = alpha;
    this.beta = beta;

    // poussée
    const thrust = pf * Math.min(s.staticThrust, (s.power * s.propEff) / Math.max(u, 1)) * sigma * engHealth;
    Faero.addScaledVector(vFwd, thrust);
    F.add(Faero);
    // facteur de charge (sans gravité ni sol)
    this.gLoad = Faero.dot(vUp) / (m * G);
    F.y -= m * G;

    // ---- moments aérodynamiques
    const qn = qd / Q_REF;
    const prop = pf * 0.45 * (1 - smoothstep(20, 50, V)); // souffle d'hélice sur l'empennage
    const qc = Math.min(qn, 2.0);
    const qTail = Math.min(qn + prop, 2.0);
    const dqv = Math.sqrt(qn);
    const om = this.omega;

    // décrochage
    const aS = s.alphaStall - flapFrac * 2 * DEG;
    const stallDepth = smoothstep(aS - 0.5 * DEG, aS + 5 * DEG, alpha);
    const wasStalled = this.stalled;
    this.stalled = stallDepth > 0.3 && V > 8 && !this.onGround;
    if (this.stalled && !wasStalled) this.wingDrop = Math.random() < 0.5 ? -1 : 1;
    this.stallWarning = !this.onGround && V > 8 && alpha > aS - 4 * DEG;

    let pitchIn = clamp(input.pitch, -1, 1);
    let rollIn = clamp(input.roll, -1, 1);
    let yawIn = clamp(input.yaw, -1, 1);
    // Mode assisté : protection décrochage
    if (assist >= 2 && !this.onGround && pitchIn > 0) {
      pitchIn *= 1 - smoothstep(aS - 5 * DEG, aS - 1 * DEG, alpha);
    }

    const alphaTrim = 0.035 + this.trim * 0.1 - flapFrac * 0.02;
    AA.x = s.authPitch * pitchIn * qTail - s.kAlpha * (alpha - alphaTrim) * qn * (1 - stallDepth * 0.5) - s.dampPitch * om.x * dqv;
    AA.z = -s.authRoll * rollIn * qc * (1 - stallDepth * 0.6) + s.kDihedral * beta * qn - s.dampRoll * om.z * dqv;
    const kB = s.kBeta + (assist >= 2 ? 7 : assist === 1 ? 2.5 : 0);
    AA.y = -s.authYaw * yawIn * qTail - kB * beta * qn - s.dampYaw * om.y * dqv;
    // stabilité spirale artificielle (modes aidés) : l'avion revient doucement à plat
    if (assist > 0 && Math.abs(rollIn) < 0.05) {
      const bank = Math.atan2(-vRight.y, vUp.y);
      AA.z += bank * (assist >= 2 ? 1.6 : 0.35) * Math.min(qn, 1.5);
    }
    // lacet inverse (réaliste)
    if (assist === 0) AA.y += 0.35 * rollIn * qc;
    // effet de couple / souffle hélicoïdal : tire à gauche à forte puissance et basse vitesse
    AA.y += pf * (assist === 0 ? 0.35 : assist === 1 ? 0.12 : 0) * (1 - smoothstep(10, 45, V));
    // abattée sur une aile au décrochage
    if (assist < 2) AA.z += this.wingDrop * stallDepth * (assist === 0 ? 2.5 : 1.2) * Math.min(qn + 0.3, 1.5);

    // ---- contacts au sol
    TauW.set(0, 0, 0);
    omegaW.copy(om).applyQuaternion(q);
    const gh = env.groundHeight;
    let onGround = false;
    let minAgl = Infinity;
    this.steerAngle = (-yawIn * 28 * DEG) * (1 - smoothstep(5, 35, Math.abs(u)) * 0.75);
    const brake = Math.max(clamp(input.brake, 0, 1), this.parkingBrake ? 1 : 0);
    fwdFlat.set(vFwd.x, 0, vFwd.z);
    if (fwdFlat.lengthSq() < 1e-6) fwdFlat.set(0, 0, -1);
    fwdFlat.normalize();
    const gearFactor = 0.4 + 0.6 * (this.health.gear / 100);

    for (let i = 0; i < WHEELS.length; i++) {
      const wh = WHEELS[i];
      rW.copy(wh.p).applyQuaternion(q);
      pW.copy(this.pos).add(rW);
      const g0 = gh(pW.x, pW.z);
      const ground = Math.max(g0, 0);
      const pen = ground - pW.y;
      minAgl = Math.min(minAgl, -pen);
      if (pen <= 0) {
        this.wheelContact[i] = false;
        continue;
      }
      vP.crossVectors(omegaW, rW).add(this.vel);
      if (g0 < 0) {
        this.crash('Amerrissage forcé');
        return;
      }
      if (!this.wheelContact[i]) {
        this.wheelContact[i] = true;
        const vs = -vP.y;
        this.onTouchdown(vs, wh.name);
        if (this.crashed) return;
      }
      onGround = true;
      const N = Math.max(0, wh.k * Math.min(pen, 0.4) - wh.c * vP.y);
      // axes de la roue
      let fx = fwdFlat.x, fz = fwdFlat.z;
      if (wh.steer) {
        const c = Math.cos(this.steerAngle), sn = Math.sin(this.steerAngle);
        // rotation autour de +Y
        const nx = fx * c + fz * sn;
        const nz = -fx * sn + fz * c;
        fx = nx; fz = nz;
      }
      lat.set(-fz, 0, fx);
      const vl = vP.x * fx + vP.z * fz;
      const vs2 = vP.dot(lat);
      const mu = 0.02 + (wh.brake ? 0.7 * brake * gearFactor : 0);
      const Fl = -clamp(vl / 0.4, -1, 1) * mu * N;
      const Fs = -clamp(vs2 / 0.2, -1, 1) * 0.9 * N;
      fC.set(fx * Fl + lat.x * Fs, N, fz * Fl + lat.z * Fs);
      F.add(fC);
      vTmp2.crossVectors(rW, fC);
      TauW.add(vTmp2);
    }

    for (let i = 0; i < BODY.length; i++) {
      const b = BODY[i];
      rW.copy(b.p).applyQuaternion(q);
      pW.copy(this.pos).add(rW);
      const g0 = gh(pW.x, pW.z);
      const ground = Math.max(g0, 0);
      const pen = ground - pW.y;
      minAgl = Math.min(minAgl, -pen);
      if (pen <= 0) {
        this.bodyContact[i] = false;
        continue;
      }
      vP.crossVectors(omegaW, rW).add(this.vel);
      const speed = vP.length();
      if (g0 < 0) {
        this.crash('Amerrissage forcé');
        return;
      }
      if (!this.bodyContact[i]) {
        this.bodyContact[i] = true;
        const impact = Math.max(0, -vP.y);
        if (speed > 20 || impact > 7) {
          this.crash(b.name === 'wingtip' ? 'L\'aile a touché le sol' : 'Impact avec le relief');
          return;
        }
        if (b.name === 'prop' && this.rpm > 100) {
          this.damage('engine', 45);
          this.stopEngine();
          this.events.push({ type: 'msg', text: 'L\'hélice a touché le sol ! Moteur endommagé.' });
        }
        this.damage('airframe', 3 + impact * 6);
        this.events.push({ type: 'scrape', part: b.name });
      } else {
        this.damage('airframe', speed * 0.6 * h);
      }
      const N = Math.max(0, 160000 * Math.min(pen, 0.4) - 14000 * vP.y);
      vTmp.set(vP.x, 0, vP.z);
      const hs = vTmp.length();
      fC.set(0, N, 0);
      if (hs > 1e-3) fC.addScaledVector(vTmp, (-0.55 * N * clamp(hs / 0.5, 0, 1)) / hs);
      F.add(fC);
      vTmp2.crossVectors(rW, fC);
      TauW.add(vTmp2);
    }
    this.onGround = onGround;
    this.agl = Math.max(0, minAgl);

    // collision bâtiments
    if (env.pointInBuilding) {
      for (const p of BUILDING_PROBES) {
        rW.copy(p).applyQuaternion(q);
        pW.copy(this.pos).add(rW);
        if (env.pointInBuilding(pW.x, pW.y, pW.z)) {
          const sp = this.vel.length();
          if (sp > 6) {
            this.crash('Collision avec un bâtiment');
            return;
          }
          this.vel.multiplyScalar(-0.3);
          this.damage('airframe', 2 + sp * 2);
          this.events.push({ type: 'msg', text: 'Choc contre un bâtiment !' });
          break;
        }
      }
    }

    // ---- intégration
    this.vel.addScaledVector(F, h / m);
    this.pos.addScaledVector(this.vel, h);
    qInv.copy(q).invert();
    TauW.applyQuaternion(qInv); // couple en repère avion
    om.x += (AA.x + TauW.x / I.x) * h;
    om.y += (AA.y + TauW.y / I.y) * h;
    om.z += (AA.z + TauW.z / I.z) * h;
    // amortissement au sol (frottements divers) et limite de sécurité
    if (onGround) om.multiplyScalar(1 - 1.5 * h);
    om.clampLength(0, 6);
    const ang = om.length() * h;
    if (ang > 1e-9) {
      vTmp.copy(om).normalize();
      dq.setFromAxisAngle(vTmp, ang);
      q.multiply(dq).normalize();
    }
    this.groundSpeed = Math.hypot(this.vel.x, this.vel.z);
    // à l'arrêt complet au sol : on fige les micro-dérives
    if (onGround && this.groundSpeed < 0.05 && brake > 0.5 && pf < 0.15) {
      this.vel.x *= 0.5;
      this.vel.z *= 0.5;
    }
  }

  onTouchdown(vs, wheel) {
    if (this.time < 1.5) return; // pose initiale
    const lim = this.spec.gearLimit;
    if (wheel !== 'nose' && vs > 0.4) this.lastTouchdownVS = vs;
    if (vs > lim * 2.3) {
      this.crash('Atterrissage beaucoup trop dur (train arraché)');
      return;
    }
    if (vs > lim) {
      const sev = (vs - lim) / lim;
      this.damage('gear', 15 + sev * 60);
      this.damage('airframe', 4 + sev * 25);
      this.events.push({ type: 'hardLanding', vs, severity: sev });
    } else if (vs > 0.4 && wheel !== 'nose') {
      this.events.push({ type: 'touchdown', vs });
    }
    if (this.health.gear <= 0) this.crash('Train d\'atterrissage effondré');
  }

  // Taux de montée (m/s)
  get verticalSpeed() {
    return this.vel.y;
  }

  get heading() {
    vFwd.set(0, 0, -1).applyQuaternion(this.quat);
    let h = Math.atan2(vFwd.x, -vFwd.z) / DEG;
    if (h < 0) h += 360;
    return h;
  }

  // assiette (rad) et inclinaison (rad, >0 = aile droite basse)
  get pitchAngle() {
    vFwd.set(0, 0, -1).applyQuaternion(this.quat);
    return Math.asin(clamp(vFwd.y, -1, 1));
  }

  get bankAngle() {
    vRight.set(1, 0, 0).applyQuaternion(this.quat);
    vUp.set(0, 1, 0).applyQuaternion(this.quat);
    return Math.atan2(-vRight.y, vUp.y);
  }

  serialize() {
    return {
      pos: this.pos.toArray(),
      quat: this.quat.toArray(),
      fuel: this.fuel,
      health: { ...this.health },
      trim: this.trim,
      flapTarget: this.flapTarget,
      vel: this.vel.toArray(),
      omega: this.omega.toArray(),
      airborne: !this.onGround,
      engineOn: this.engineOn,
      throttle: this.throttle,
    };
  }

  load(d, groundHeight) {
    if (!d) return;
    this.pos.fromArray(d.pos);
    this.quat.fromArray(d.quat);
    this.fuel = d.fuel;
    Object.assign(this.health, d.health);
    this.trim = d.trim || 0;
    this.flapTarget = d.flapTarget || 0;
    this.flapPos = this.flapTarget;
    if (d.airborne && d.vel) {
      // reprise en vol
      this.vel.fromArray(d.vel);
      this.omega.set(0, 0, 0);
      this.engineOn = !!d.engineOn && this.fuel > 0;
      this.rpm = this.engineOn ? 2000 : 0;
      this.parkingBrake = false;
      this.onGround = false;
      return;
    }
    // repose au sol proprement
    const e = new THREE.Euler().setFromQuaternion(this.quat, 'YXZ');
    this.placeOnGround(this.pos.x, this.pos.z, e.y, groundHeight);
  }
}

export function applyUpgrades(base, up) {
  const s = { ...base, inertia: base.inertia.clone() };
  const lv = (id) => up[id] || 0;
  s.power *= 1 + 0.13 * lv('engine');
  s.staticThrust *= 1 + 0.13 * lv('engine');
  s.fuelBurn *= 1 + 0.08 * lv('engine');
  s.CD0 *= Math.pow(0.88, lv('aero'));
  s.fuelCap += 70 * lv('tank');
  s.cargoSlots = 4 + 2 * lv('cargo');
  s.mtow += 120 * lv('cargo');
  s.gearLimit += 1.4 * lv('gear');
  if (lv('stol')) {
    s.flapCL += 0.3;
    s.alphaStall += 2 * DEG;
    s.CL0 += 0.05;
  }
  return s;
}
