// Joueur à pied, vue à la première personne
import * as THREE from 'three';
import { groundHeight } from '../world/heightfield.js';
import { clamp } from '../core/utils.js';

const EYE = 1.68;
const RADIUS = 0.35;

export class Walker {
  constructor() {
    this.pos = new THREE.Vector3(); // position des pieds
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = true;
    this.carryMass = 0;
    this.bob = 0;
  }

  place(x, z, yaw = 0) {
    this.pos.set(x, Math.max(groundHeight(x, z), -1.2), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
  }

  look(dx, dy) {
    this.yaw -= dx;
    this.pitch = clamp(this.pitch - dy, -1.5, 1.5);
  }

  update(dt, move, run, jump, world) {
    const [f, s] = move;
    const heavy = clamp(1 - this.carryMass / 220, 0.45, 1);
    const speed = (run && this.carryMass < 60 ? 8 : 4.2) * heavy;
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // avant = -Z tourné de yaw
    const wx = (-sin * f + cos * s) * speed;
    const wz = (-cos * f - sin * s) * speed;
    const accel = this.onGround ? 14 : 3;
    this.vel.x += (wx - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wz - this.vel.z) * Math.min(1, accel * dt);
    this.vel.y -= 9.81 * dt;
    if (jump && this.onGround && this.carryMass < 30) {
      this.vel.y = 4.6;
      this.onGround = false;
    }
    this.pos.addScaledVector(this.vel, dt);
    // collisions
    if (world.collide) world.collide(this.pos, RADIUS);
    let g = groundHeight(this.pos.x, this.pos.z);
    // eau : on patauge (pas plus profond que 1,2 m)
    g = Math.max(g, -1.2);
    if (world.extraGround) g = Math.max(g, world.extraGround(this.pos) ?? -Infinity);
    if (this.pos.y <= g) {
      this.pos.y = g;
      if (this.vel.y < 0) this.vel.y = 0;
      this.onGround = true;
    } else if (this.pos.y > g + 0.25) {
      this.onGround = false;
    } else if (this.vel.y <= 0) {
      // colle au sol en descente douce
      this.pos.y = g;
      this.onGround = true;
    }
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround) this.bob += hs * dt * 1.8;
  }

  eye(out) {
    const b = Math.sin(this.bob * 2) * 0.03;
    return out.set(this.pos.x, this.pos.y + EYE + b, this.pos.z);
  }
}
