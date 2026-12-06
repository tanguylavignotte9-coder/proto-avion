// Entrées : clavier (codes physiques -> fonctionne en AZERTY et QWERTY), souris,
// manettes / HOTAS via l'API Gamepad avec assignation configurable (sauvegardée).
import { clamp, approach } from '../core/utils.js';

const STORAGE = 'protoavion-bindings-v1';

export const AXIS_ACTIONS = [
  { id: 'pitch', label: 'Tangage (profondeur)', hint: 'Tirer = cabrer' },
  { id: 'roll', label: 'Roulis (ailerons)', hint: 'Droite = incliner à droite' },
  { id: 'yaw', label: 'Lacet (palonnier)', hint: 'Droite = nez à droite' },
  { id: 'throttle', label: 'Manette des gaz', hint: 'Plein avant = plein gaz' },
  { id: 'brakeAxis', label: 'Freins (axe)', hint: 'Pédales de frein' },
  { id: 'lookX', label: 'Regard horizontal', hint: 'Axe ou chapeau' },
  { id: 'lookY', label: 'Regard vertical', hint: 'Axe ou chapeau' },
];

export const BUTTON_ACTIONS = [
  { id: 'brake', label: 'Freins' },
  { id: 'parkingBrake', label: 'Frein de parking' },
  { id: 'flapsDown', label: 'Volets : sortir' },
  { id: 'flapsUp', label: 'Volets : rentrer' },
  { id: 'trimUp', label: 'Trim cabré' },
  { id: 'trimDown', label: 'Trim piqué' },
  { id: 'throttleUp', label: 'Gaz +' },
  { id: 'throttleDown', label: 'Gaz -' },
  { id: 'engine', label: 'Démarrer / couper moteur' },
  { id: 'view', label: 'Changer de vue' },
  { id: 'interact', label: 'Interagir / sortir' },
  { id: 'autopilot', label: 'Pilote automatique' },
  { id: 'map', label: 'Carte' },
  { id: 'lookReset', label: 'Recentrer le regard' },
  { id: 'hatLook', label: 'Chapeau : regard (POV)' },
];

// Clavier : codes physiques
const KEYS = {
  brake: ['Space'],
  parkingBrake: ['KeyP'],
  flapsDown: ['KeyV'],
  flapsUp: ['KeyB'],
  trimUp: ['KeyT'],
  trimDown: ['KeyG'],
  engine: ['KeyI'],
  view: ['KeyC'],
  interact: ['KeyE'],
  autopilot: ['KeyK'],
  map: ['KeyM'],
  help: ['KeyH'],
  hud: ['KeyJ'],
  lookReset: ['KeyN'],
  drop: ['KeyG'],
  run: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
};

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.keyEdges = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
    this.locked = false;
    this.bindings = this.loadBindings();
    this.prevButtons = new Map(); // "id|index" -> pressed
    this.edgeButtons = new Set();
    this.gp = []; // manettes connectées
    this.capture = null;
    this.kb = { pitch: 0, roll: 0, yaw: 0 };
    this.throttle = 0;
    this.lastThrottleAxis = null;
    this.enabled = true;

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (!this.keys.has(e.code)) this.keyEdges.add(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX;
      this.mouseDY += e.movementY;
    });
    document.addEventListener('wheel', (e) => { if (this.locked) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.dom;
      if (this.onLockChange) this.onLockChange(this.locked);
    });
    window.addEventListener('gamepadconnected', (e) => {
      this.ensureDefaults(e.gamepad);
      if (this.onGamepad) this.onGamepad(e.gamepad, true);
    });
    window.addEventListener('gamepaddisconnected', (e) => {
      if (this.onGamepad) this.onGamepad(e.gamepad, false);
    });
  }

  requestLock() {
    if (!this.locked) {
      const p = this.dom.requestPointerLock?.();
      if (p && p.catch) p.catch(() => {});
    }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  // ---------------- liaisons manettes
  loadBindings() {
    try {
      const d = JSON.parse(localStorage.getItem(STORAGE));
      if (d && d.axes && d.buttons) return d;
    } catch (e) { /* ignore */ }
    return { axes: {}, buttons: {}, known: [] };
  }

  saveBindings() {
    localStorage.setItem(STORAGE, JSON.stringify(this.bindings));
  }

  resetBindings() {
    this.bindings = { axes: {}, buttons: {}, known: [] };
    for (const g of navigator.getGamepads ? navigator.getGamepads() : []) if (g) this.ensureDefaults(g);
    this.saveBindings();
  }

  // Assignation automatique raisonnable pour un nouveau périphérique
  ensureDefaults(g) {
    const B = this.bindings;
    if (B.known.includes(g.id)) return;
    B.known.push(g.id);
    const id = g.id;
    const setA = (a, index, extra = {}) => { if (!B.axes[a] && index < g.axes.length) B.axes[a] = { id, index, invert: false, deadzone: 0.05, ...extra }; };
    const setB = (b, index) => { if (!B.buttons[b] && index < g.buttons.length) B.buttons[b] = { id, kind: 'button', index }; };
    if (g.mapping === 'standard') {
      // manette type Xbox / PlayStation
      setA('roll', 0, { deadzone: 0.12 });
      setA('pitch', 1, { deadzone: 0.12 });
      setA('yaw', 2, { deadzone: 0.15 });
      setA('lookY', 3, { deadzone: 0.2 });
      setB('throttleUp', 7);
      setB('throttleDown', 6);
      setB('brake', 0);
      setB('view', 3);
      setB('interact', 2);
      setB('engine', 9);
      setB('map', 8);
      setB('flapsDown', 13);
      setB('flapsUp', 12);
      setB('trimUp', 4);
      setB('trimDown', 5);
      setB('parkingBrake', 1);
      setB('lookReset', 11);
    } else {
      // joystick / HOTAS : convention la plus courante
      const lower = id.toLowerCase();
      const isThrottleOnly = /throttle|twcs|tqs/.test(lower) && !/stick|hotas x|x52|x56|t\.16000|t16000m fcs/.test(lower);
      const isPedals = /pedal|rudder|tfrp|crosswind/.test(lower);
      if (isPedals) {
        setA('yaw', g.axes.length >= 3 ? 2 : 0);
      } else if (isThrottleOnly) {
        setA('throttle', 2 < g.axes.length ? 2 : 0, { invert: true, deadzone: 0.01 });
      } else {
        setA('roll', 0);
        setA('pitch', 1);
        if (g.axes.length > 2) setA('throttle', 2, { invert: true, deadzone: 0.01 });
        if (g.axes.length > 5) setA('yaw', 5);
        else if (g.axes.length > 3) setA('yaw', 3);
        if (g.axes.length > 9) B.buttons.hatLook ||= { id, kind: 'pov', index: 9 };
        setB('brake', 0);
        setB('view', 1);
        setB('interact', 2);
        setB('flapsDown', 3);
        setB('flapsUp', 4);
        setB('engine', 5);
      }
    }
    this.saveBindings();
  }

  setAxisBinding(action, b) {
    if (b) this.bindings.axes[action] = b;
    else delete this.bindings.axes[action];
    this.saveBindings();
  }

  setButtonBinding(action, b) {
    if (b) this.bindings.buttons[action] = b;
    else delete this.bindings.buttons[action];
    this.saveBindings();
  }

  // Capture du prochain mouvement d'axe / bouton (pour l'écran de configuration)
  startCapture(kind, cb) {
    const base = new Map();
    for (const g of this.pads()) base.set(g.id, { axes: [...g.axes], buttons: g.buttons.map((b) => b.pressed) });
    this.capture = { kind, cb, base, t: performance.now() };
  }

  cancelCapture() {
    this.capture = null;
  }

  pollCapture() {
    const c = this.capture;
    if (!c) return;
    if (performance.now() - c.t < 250) return;
    for (const g of this.pads()) {
      const b0 = c.base.get(g.id);
      if (!b0) { c.base.set(g.id, { axes: [...g.axes], buttons: g.buttons.map((b) => b.pressed) }); continue; }
      for (let i = 0; i < g.axes.length; i++) {
        const v = g.axes[i], v0 = b0.axes[i];
        if (Math.abs(v - v0) > 0.5) {
          const isPov = Math.abs(v0) > 1.05 || Math.abs(v) > 1.05;
          if (c.kind === 'axis' && !isPov) {
            this.capture = null;
            c.cb({ id: g.id, index: i, invert: false, deadzone: 0.05 });
            return;
          }
          if (c.kind === 'button' && isPov) {
            this.capture = null;
            c.cb({ id: g.id, kind: 'pov', index: i });
            return;
          }
          if (c.kind === 'button' && !isPov) {
            // un axe utilisé comme bouton (ex : gâchette analogique)
            this.capture = null;
            c.cb({ id: g.id, kind: 'axisbtn', index: i, sign: Math.sign(v - v0) });
            return;
          }
        }
      }
      if (c.kind === 'button') {
        for (let i = 0; i < g.buttons.length; i++) {
          if (g.buttons[i].pressed && !b0.buttons[i]) {
            this.capture = null;
            c.cb({ id: g.id, kind: 'button', index: i });
            return;
          }
        }
      }
    }
  }

  pads() {
    const list = navigator.getGamepads ? navigator.getGamepads() : [];
    const out = [];
    for (const g of list) if (g && g.connected !== false) out.push(g);
    return out;
  }

  padById(id) {
    for (const g of this.gp) if (g.id === id) return g;
    return null;
  }

  rawAxis(b) {
    if (!b) return null;
    const g = this.padById(b.id);
    if (!g || b.index >= g.axes.length) return null;
    let v = g.axes[b.index];
    if (b.invert) v = -v;
    return v;
  }

  axisValue(name) {
    const b = this.bindings.axes[name];
    let v = this.rawAxis(b);
    if (v === null) return null;
    const dz = b.deadzone ?? 0.05;
    if (Math.abs(v) < dz) return 0;
    return Math.sign(v) * (Math.abs(v) - dz) / (1 - dz);
  }

  buttonState(b) {
    if (!b) return false;
    const g = this.padById(b.id);
    if (!g) return false;
    if (b.kind === 'button') return !!g.buttons[b.index]?.pressed;
    if (b.kind === 'axisbtn') {
      const v = g.axes[b.index] ?? 0;
      return b.sign > 0 ? v > 0.5 : v < -0.5;
    }
    return false;
  }

  povDir(b) {
    // décodage chapeau (Chrome/Windows : valeurs discrètes -1..1, neutre ≈ 1.28)
    if (!b) return [0, 0];
    const g = this.padById(b.id);
    if (!g) return [0, 0];
    const v = g.axes[b.index];
    if (v === undefined || v > 1.05 || v < -1.05) return [0, 0];
    const k = Math.round((v + 1) / (2 / 7)) % 8;
    const dirs = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    return dirs[k];
  }

  // ---------------- boucle
  update(dt) {
    this.gp = this.pads();
    this.pollCapture();
    // fronts montants des boutons de manette
    this.edgeButtons.clear();
    for (const [action, b] of Object.entries(this.bindings.buttons)) {
      if (b.kind === 'pov') continue;
      const p = this.buttonState(b);
      const key = action;
      if (p && !this.prevButtons.get(key)) this.edgeButtons.add(action);
      this.prevButtons.set(key, p);
    }
    // axes clavier lissés
    const k = this.keys;
    const kp = (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    const kr = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    this.kb.pitch = approach(this.kb.pitch, kp, kp ? 2.2 : 4, dt);
    this.kb.roll = approach(this.kb.roll, kr, kr ? 3 : 5, dt);
    this.kb.yaw = approach(this.kb.yaw, ky, ky ? 3 : 5, dt);
    // manette des gaz
    let thrDelta = 0;
    if (k.has('KeyR') || this.held('throttleUp')) thrDelta += 1;
    if (k.has('KeyF') || this.held('throttleDown')) thrDelta -= 1;
    if (thrDelta) this.throttle = clamp(this.throttle + thrDelta * 0.45 * dt, 0, 1);
    const ta = this.axisValue('throttle');
    if (ta !== null) {
      const t01 = clamp((ta + 1) / 2, 0, 1);
      // l'axe prend la main dès qu'il bouge
      if (this.lastThrottleAxis === null || Math.abs(t01 - this.lastThrottleAxis) > 0.01) {
        this.throttle = t01;
        this.lastThrottleAxis = t01;
      }
    }
  }

  endFrame() {
    this.keyEdges.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }

  // --------------- API de jeu
  pressed(action) {
    if (!this.enabled) return false;
    const ks = KEYS[action];
    if (ks && ks.some((c) => this.keyEdges.has(c))) return true;
    return this.edgeButtons.has(action);
  }

  held(action) {
    if (!this.enabled) return false;
    const ks = KEYS[action];
    if (ks && ks.some((c) => this.keys.has(c))) return true;
    return this.buttonState(this.bindings.buttons[action]);
  }

  keyPressed(code) {
    return this.enabled && this.keyEdges.has(code);
  }

  // Front montant indépendant de l'état pause (Échap, etc.)
  rawKeyPressed(code) {
    return this.keyEdges.has(code);
  }

  keyHeld(code) {
    return this.enabled && this.keys.has(code);
  }

  flightControls() {
    const ax = (name, kbv) => {
      const v = this.axisValue(name);
      if (v === null) return kbv;
      return Math.abs(kbv) > 0.01 ? clamp(v + kbv, -1, 1) : v;
    };
    let brake = this.held('brake') ? 1 : 0;
    const ba = this.axisValue('brakeAxis');
    if (ba !== null) brake = Math.max(brake, clamp((ba + 1) / 2, 0, 1));
    if (!this.enabled) return { pitch: 0, roll: 0, yaw: 0, throttle: this.throttle, brake: 0 };
    return {
      pitch: ax('pitch', this.kb.pitch),
      roll: ax('roll', this.kb.roll),
      yaw: ax('yaw', this.kb.yaw),
      throttle: this.throttle,
      brake,
    };
  }

  // Regard via manette (axes ou chapeau)
  lookInput() {
    let x = this.axisValue('lookX') ?? 0;
    let y = this.axisValue('lookY') ?? 0;
    const pov = this.povDir(this.bindings.buttons.hatLook);
    x += pov[0];
    y += pov[1];
    return [x, y];
  }

  moveInput() {
    const k = this.keys;
    let f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    // manette standard : stick gauche
    for (const g of this.gp) {
      if (g.mapping === 'standard') {
        if (Math.abs(g.axes[1]) > 0.15) f -= g.axes[1];
        if (Math.abs(g.axes[0]) > 0.15) s += g.axes[0];
      }
    }
    if (!this.enabled) return [0, 0];
    return [clamp(f, -1, 1), clamp(s, -1, 1)];
  }

  padLook() {
    // stick droit d'une manette standard pour regarder à pied
    for (const g of this.gp) {
      if (g.mapping === 'standard') {
        const x = Math.abs(g.axes[2]) > 0.15 ? g.axes[2] : 0;
        const y = Math.abs(g.axes[3]) > 0.15 ? g.axes[3] : 0;
        return [x, y];
      }
    }
    return [0, 0];
  }
}
