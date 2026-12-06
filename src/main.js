// Proto Avion — point d'entrée et boucle de jeu
import * as THREE from 'three';
import { createSky } from './world/sky.js';
import { Terrain } from './world/terrain.js';
import { Airports } from './world/airports.js';
import { AIRPORTS, airportByCode, nearestAirport, apWorldToLocal, LAYOUT } from './world/airports-data.js';
import { groundHeight, heightAt } from './world/heightfield.js';
import { createAircraftModel, animateAircraft } from './aircraft/model.js';
import { FlightModel, BASE_SPEC, applyUpgrades } from './aircraft/flight.js';
import { InstrumentPanel } from './aircraft/instruments.js';
import { Autopilot } from './aircraft/autopilot.js';
import { Walker } from './player/walker.js';
import { Input } from './input/input.js';
import { CargoManager } from './game/cargo.js';
import {
  generateContract, computePayout, upgradePrice, repairCost, REPAIR_COST, CRASH_COST, START_MONEY,
  setNextId, newId, cargoType, airportName,
} from './game/economy.js';
import { UI } from './ui/ui.js';
import { Audio } from './core/audio.js';
import { clamp, DEG, headingOf, fmtMoney, smoothstep } from './core/utils.js';

const SAVE_KEY = 'protoavion-save-v1';
const SETTINGS_KEY = 'protoavion-settings-v1';
const MS2KT = 1.94384;
const M2FT = 3.28084;

const DEFAULT_SETTINGS = { assist: 1, sens: 1, invertY: false, fov: 72, view: 1, shadows: true, hud: true, volume: 1 };

class Game {
  constructor() {
    this.settings = { ...DEFAULT_SETTINGS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')) };
    this.mode = 'title'; // title | foot | plane
    this.view = 'cockpit';
    this.look = { yaw: 0, pitch: -0.2 };
    this.chase = { yaw: 0, pitch: 0.22, dist: 15 };
    this.carried = null;
    this.maxActive = 5;
    this.paused = false;
    this.saveTimer = 0;
    this.hudVisible = true;
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.lastMsg = {};
  }

  async init() {
    const ui = (this.ui = new UI(this));
    const r = (this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true }));
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.setSize(window.innerWidth, window.innerHeight);
    r.shadowMap.enabled = this.settings.shadows;
    r.shadowMap.type = THREE.PCFShadowMap;
    document.getElementById('app').appendChild(r.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 40000);
    this.camera.rotation.order = 'YXZ';
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      r.setSize(window.innerWidth, window.innerHeight);
    });

    ui.setLoading(0.02, 'Ciel et aéroports…');
    await frame();
    this.sky = createSky(this.scene);
    this.airports = new Airports(this.scene); // enregistre aussi les zones aplanies
    this.terrain = new Terrain(this.scene, { viewScale: this.settings.view });

    // avion
    this.model = createAircraftModel();
    this.scene.add(this.model.root);
    this.panel = new InstrumentPanel();
    this.model.parts.panel.material.map = this.panel.texture;
    this.model.parts.panel.material.needsUpdate = true;
    this.fm = new FlightModel(applyUpgrades(BASE_SPEC, {}));
    this.autopilot = new Autopilot();
    this.walker = new Walker();
    this.cargo = new CargoManager(this.scene);
    this.input = new Input(r.domElement);
    this.audio = new Audio();
    this.input.onLockChange = (locked) => this.onLockChange(locked);
    this.input.onGamepad = (g, on) => ui.toast(on ? `🎮 Connecté : ${g.id.slice(0, 50)}` : `Déconnecté : ${g.id.slice(0, 50)}`, on ? 'good' : 'warn');
    r.domElement.addEventListener('click', () => {
      this.audio.start();
      if (this.mode !== 'title' && !ui.modalOpen) this.input.requestLock();
    });

    // chargement du relief autour de la base
    const base = AIRPORTS.find((a) => a.base);
    const start = new THREE.Vector3(base.x, base.elev, base.z);
    await this.preloadTerrain(start, 'Génération du relief…');
    ui.setLoading(0.95, 'Cartographie…');
    await frame();
    ui.buildMapBase();
    this.cameraTitleT = 0;
    this.fm.placeOnGround(base.parking.x, base.parking.z, base.parking.yaw, groundHeight);
    this.syncModel();
    ui.hideLoading();
    this.bindMenu();
    this.toTitle();
    this.clock = new THREE.Timer();
    this.clock.connect?.(document);
    this.renderer.setAnimationLoop(() => this.loop());
  }

  async preloadTerrain(pos, text) {
    const gen = this.terrain.preload(pos);
    let t0 = performance.now();
    for (const p of gen) {
      if (performance.now() - t0 > 40) {
        this.ui.setLoading(0.05 + p * 0.85, text);
        await frame();
        t0 = performance.now();
      }
    }
  }

  bindMenu() {
    const $ = (id) => document.getElementById(id);
    $('btn-new').onclick = () => {
      if (localStorage.getItem(SAVE_KEY) && !confirm('Écraser la partie sauvegardée ?')) return;
      this.audio.start();
      this.newGame();
    };
    $('btn-continue').onclick = () => {
      this.audio.start();
      this.loadGame();
    };
    $('btn-controls').onclick = () => this.ui.openControls();
    $('btn-settings').onclick = () => this.ui.openSettings();
  }

  toTitle() {
    this.mode = 'title';
    this.input.exitLock();
    this.ui.showTitle(!!localStorage.getItem(SAVE_KEY));
  }

  // ------------------------------------------------------------------ parties
  newGame() {
    const base = AIRPORTS.find((a) => a.base);
    this.state = {
      money: START_MONEY,
      time: 0,
      upgrades: {},
      offers: {},
      offerTimer: {},
      active: [],
      stats: { deliveries: 0, earned: 0, crashes: 0, flightTime: 0 },
      nextId: 1,
    };
    this.cargo.load([], this.model);
    for (const a of AIRPORTS) this.refreshOffers(a, true);
    this.applyUpgrades();
    this.fm.health = { airframe: 100, engine: 100, gear: 100 };
    this.fm.fuel = this.fm.spec.fuelCap * 0.75;
    this.fm.trim = 0;
    this.fm.flapTarget = this.fm.flapPos = 0;
    this.fm.placeOnGround(base.parking.x, base.parking.z, base.parking.yaw, groundHeight);
    this.toFoot(base.spawn.x, base.spawn.z, base.parking.yaw + Math.PI * 0.5);
    this.startPlay();
    this.ui.toast(`Bienvenue à <b>${base.name}</b> ! Rendez-vous au <b>bureau de fret</b> pour choisir une première cargaison. (H : aide)`, 'good');
  }

  loadGame() {
    let d;
    try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { d = null; }
    if (!d || !d.state) { this.newGame(); return; }
    this.state = d.state;
    setNextId(d.state.nextId || 1);
    this.applyUpgrades();
    this.fm.load(d.plane, groundHeight);
    this.syncModel();
    this.cargo.load(d.crates, this.model);
    if (d.mode === 'plane') {
      this.mode = 'plane';
      this.view = 'cockpit';
    } else {
      const p = d.player || {};
      this.toFoot(p.x ?? this.fm.pos.x + 3, p.z ?? this.fm.pos.z, p.yaw ?? 0);
    }
    this.startPlay();
    this.ui.toast('Partie chargée', 'good');
  }

  async startPlay() {
    this.ui.hideTitle();
    if (this.mode === 'title') this.mode = 'foot';
    const p = this.mode === 'plane' ? this.fm.pos : this.walker.pos;
    document.getElementById('loading').classList.remove('hidden');
    await this.preloadTerrain(p.clone(), 'Chargement de la zone…');
    document.getElementById('loading').classList.add('hidden');
    this.input.requestLock();
    this.ui.setClickHint(!this.input.locked);
  }

  save() {
    if (!this.state || this.mode === 'title') return;
    if (this.carried) this.carried.pos.copy(this.walker.pos);
    this.state.nextId = newId();
    const d = {
      v: 1,
      state: this.state,
      plane: this.fm.serialize(),
      crates: this.cargo.serialize(),
      mode: this.mode,
      player: { x: this.walker.pos.x, z: this.walker.pos.z, yaw: this.walker.yaw },
    };
    localStorage.setItem(SAVE_KEY, JSON.stringify(d));
  }

  setSetting(k, v) {
    this.settings[k] = v;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    if (k === 'fov') { this.camera.fov = v; this.camera.updateProjectionMatrix(); }
    if (k === 'view') this.terrain.setViewScale(v);
    if (k === 'shadows') {
      this.renderer.shadowMap.enabled = v;
      this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    }
  }

  applyUpgrades() {
    const fuel = this.fm.fuel;
    this.fm.spec = applyUpgrades(BASE_SPEC, this.state.upgrades);
    this.fm.fuel = Math.min(fuel, this.fm.spec.fuelCap);
    const aero = this.state.upgrades.aero || 0;
    for (const f of this.model.parts.fairings) f.visible = aero > 0;
  }

  // ------------------------------------------------------------------ économie
  refreshOffers(a, initial = false) {
    const list = (this.state.offers[a.code] ||= []);
    if (!initial && list.length > 2) list.splice(Math.floor(Math.random() * list.length), 1);
    while (list.length < 5) list.push(generateContract(a, Math.random, 8));
    list.sort((x, y) => x.crates.length - y.crates.length || y.payout - x.payout);
    this.state.offerTimer[a.code] = this.state.time + 240 + Math.random() * 180;
  }

  acceptContract(ap, id) {
    const list = this.state.offers[ap.code];
    const i = list.findIndex((o) => o.id === id);
    if (i < 0) return;
    if (this.state.active.length >= this.maxActive) return;
    const c = list.splice(i, 1)[0];
    c.status = 'active';
    c.acceptedAt = this.state.time;
    c.delivered = 0;
    c.deliveredCond = [];
    this.state.active.push(c);
    this.cargo.spawnForContract(c, this.airports, ap);
    this.refreshOffers(ap, true);
    this.audio.beep(660, 0.1);
    this.ui.toast(`Contrat N°${c.id} accepté : ${c.crates.length} caisse(s) pour <b>${airportName(c.to)}</b>. Elles vous attendent dans la zone de fret.`, 'good');
    this.save();
  }

  abandonContract(id) {
    const i = this.state.active.findIndex((c) => c.id === id);
    if (i < 0) return;
    const c = this.state.active.splice(i, 1)[0];
    const pen = Math.round(c.payout * 0.2);
    this.state.money -= pen;
    if (this.carried && this.carried.contractId === id) this.carried = null;
    this.cargo.removeContract(id);
    this.updateCargoMass();
    this.ui.toast(`Contrat N°${id} abandonné : pénalité de ${fmtMoney(pen)}`, 'bad');
    this.save();
  }

  deliverCrate(c, ap) {
    const contract = this.state.active.find((k) => k.id === c.contractId);
    if (!contract) { this.cargo.remove(c); return; }
    contract.delivered = (contract.delivered || 0) + 1;
    contract.deliveredCond.push(c.condition);
    this.cargo.remove(c);
    if (this.carried === c) { this.carried = null; this.walker.carryMass = 0; }
    this.audio.beep(990, 0.08);
    if (contract.delivered >= contract.crates.length) {
      const res = computePayout(contract, contract.deliveredCond.map((x) => ({ condition: x })), this.state.time);
      this.state.money += res.total;
      this.state.stats.deliveries++;
      this.state.stats.earned += res.total;
      this.state.active = this.state.active.filter((k) => k !== contract);
      let det = `état ${Math.round(res.cond)} %`;
      if (res.late) det += ', en retard (−40 %)';
      if (res.early) det += ', en avance (+10 %)';
      this.ui.toast(`✅ Contrat N°${contract.id} livré à ${ap.name} : <b>+${fmtMoney(res.total)}</b> (${det})`, 'good');
      this.audio.beep(1320, 0.15);
      this.save();
    } else {
      this.ui.toast(`Caisse livrée (${contract.delivered}/${contract.crates.length}) — contrat N°${contract.id}`);
    }
  }

  updateCargoMass() {
    this.fm.cargoMass = this.cargo.planeMass();
  }

  planeNear(ap, dist) {
    const ws = this.airports.interactables.find((i) => i.ap === ap && i.type === 'workshop');
    const d = Math.hypot(this.fm.pos.x - ws.pos.x, this.fm.pos.z - ws.pos.z);
    if (d > dist) return { ok: false, reason: `Votre avion doit être garé près du hangar ou de la pompe (${Math.round(d)} m actuellement).` };
    if (!this.fm.onGround || this.fm.groundSpeed > 0.5) return { ok: false, reason: 'L\'avion doit être immobilisé au sol.' };
    if (this.fm.engineOn) return { ok: false, reason: 'Coupez le moteur avant toute intervention.' };
    return { ok: true };
  }

  buyFuel(ap, amount) {
    const missing = this.fm.spec.fuelCap - this.fm.fuel;
    let l = Math.min(amount, missing);
    const cost = l * ap.fuelPrice;
    if (cost > this.state.money) l = Math.max(0, this.state.money / ap.fuelPrice);
    if (l <= 0) { this.ui.toast('Fonds insuffisants', 'bad'); return; }
    this.fm.fuel += l;
    this.state.money -= l * ap.fuelPrice;
    this.audio.beep(520, 0.1);
  }

  repair(part) {
    const parts = part === 'all' ? Object.keys(REPAIR_COST) : [part];
    for (const p of parts) {
      const need = 100 - this.fm.health[p];
      if (need <= 0) continue;
      const unit = REPAIR_COST[p];
      const afford = Math.min(need, Math.max(0, this.state.money) / unit);
      if (afford <= 0) { this.ui.toast('Fonds insuffisants', 'bad'); return; }
      this.fm.health[p] += afford;
      this.state.money -= afford * unit;
    }
    this.audio.beep(600, 0.12);
  }

  buyUpgrade(id) {
    const lvl = this.state.upgrades[id] || 0;
    const price = upgradePrice(id, lvl);
    if (price === null || this.state.money < price) return;
    this.state.money -= price;
    this.state.upgrades[id] = lvl + 1;
    this.applyUpgrades();
    this.audio.beep(880, 0.2);
    this.ui.toast(`Amélioration installée !`, 'good');
    this.save();
  }

  // ------------------------------------------------------------------ modes
  toFoot(x, z, yaw) {
    this.mode = 'foot';
    this.walker.place(x, z, yaw);
    this.autopilot.disengage();
  }

  enterPlane() {
    if (this.carried) { this.ui.toast('Posez ou chargez d\'abord la caisse que vous portez.', 'warn'); return; }
    this.mode = 'plane';
    this.view = 'cockpit';
    this.look.yaw = 0;
    this.look.pitch = -0.2;
    this.audio.thud(0.2);
    this.ui.toast('À bord. <b>I</b> : moteur · <b>P</b> : frein de parking · <b>R/F</b> : gaz · <b>C</b> : vue', '');
  }

  exitPlane() {
    const fm = this.fm;
    if (!fm.onGround || fm.groundSpeed > 0.6) { this.ui.toast('Immobilisez l\'avion avant de sortir.', 'warn'); return; }
    if (fm.engineOn) { this.ui.toast('Coupez le moteur (I) avant de sortir.', 'warn'); return; }
    fm.parkingBrake = true;
    const p = this.model.root.localToWorld(this.model.pilotDoor.clone());
    const e = new THREE.Euler().setFromQuaternion(fm.quat, 'YXZ');
    this.toFoot(p.x, p.z, e.y + Math.PI / 2);
    this.audio.thud(0.2);
    this.save();
  }

  onModal(open, kind) {
    // depuis l'écran titre : on masque l'intro pendant que la fenêtre est ouverte
    if (this.mode === 'title') document.getElementById('title').classList.toggle('hidden', open);
    if (open) {
      this.input.exitLock();
      this.ui.setClickHint(false);
    } else if (this.mode !== 'title') {
      this.input.requestLock();
      if (kind === 'crash') this.save();
    }
  }

  onLockChange(locked) {
    if (this.mode === 'title') return;
    this.ui.setClickHint(!locked && !this.ui.modalOpen && !this.ui.mapOpen);
  }

  // ------------------------------------------------------------------ accident
  handleCrash(reason) {
    this.state.stats.crashes++;
    this.autopilot.disengage();
    this.ui.setWarn(null);
    const lost = [];
    const onboard = this.cargo.inPlane();
    const ids = new Set(onboard.map((c) => c.contractId));
    for (const id of ids) {
      const c = this.state.active.find((k) => k.id === id);
      if (c) {
        lost.push(c);
        this.state.money -= Math.round(c.payout * 0.25);
        this.state.active = this.state.active.filter((k) => k !== c);
        this.cargo.removeContract(id);
      }
    }
    this.state.money -= CRASH_COST;
    this.audio.thud(0.6);
    this.crashPending = { reason, lost };
    this.crashTimer = 2.2;
  }

  finishCrash() {
    const { reason, lost } = this.crashPending;
    this.crashPending = null;
    const { airport } = nearestAirport(this.fm.pos.x, this.fm.pos.z);
    this.respawnAt(airport, true);
    this.ui.showCrash(reason, CRASH_COST, lost);
  }

  respawnAt(ap, crashed) {
    const fm = this.fm;
    fm.placeOnGround(ap.parking.x, ap.parking.z, ap.parking.yaw, groundHeight);
    fm.time = 0;
    fm.trim = 0;
    fm.flapTarget = fm.flapPos = 0;
    if (crashed) {
      fm.health.airframe = Math.max(35, Math.min(fm.health.airframe, 35));
      fm.health.engine = Math.max(20, Math.min(fm.health.engine, 50));
      fm.health.gear = Math.max(30, Math.min(fm.health.gear, 50));
      fm.fuel = Math.max(fm.fuel, fm.spec.fuelCap * 0.25);
    }
    this.syncModel();
    this.updateCargoMass();
    this.toFoot(ap.spawn.x, ap.spawn.z, ap.parking.yaw + Math.PI / 2);
  }

  towToNearest() {
    const p = this.mode === 'plane' ? this.fm.pos : this.walker.pos;
    const { airport } = nearestAirport(p.x, p.z);
    this.state.money -= 1000;
    this.respawnAt(airport, false);
    this.ui.toast(`Avion remorqué à ${airport.name} (−1 000 $)`, 'warn');
    this.save();
  }

  // ------------------------------------------------------------------ boucle
  loop() {
    this.clock.update();
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const inp = this.input;
    inp.update(dt);
    this.ui.tickControls();

    if (this.mode === 'title') {
      this.titleCamera(dt);
      this.render(dt);
      inp.endFrame();
      return;
    }

    // touches globales
    if (!this.ui.modalOpen) {
      if (inp.pressed('map')) {
        this.ui.toggleMap(!this.ui.mapOpen);
        this.onLockChange(inp.locked);
      }
      if (inp.keyPressed('KeyH')) this.ui.openHelp();
      if (inp.keyPressed('KeyJ')) this.hudVisible = !this.hudVisible;
      if (inp.keyPressed('Escape') && this.ui.mapOpen) this.ui.toggleMap(false);
    } else if (inp.rawKeyPressed('Escape')) {
      this.ui.closeModal();
    }
    // perte du verrou souris (Échap) => pause
    if (!inp.locked && !this.ui.modalOpen && !this.ui.mapOpen && this.wasLocked && !this.crashPending) this.ui.openPause();
    this.wasLocked = inp.locked;

    const paused = this.ui.modalOpen;
    inp.enabled = !paused;
    if (!paused) {
      this.state.time += dt;
      const modeAtStart = this.mode;
      if (this.mode === 'foot') this.updateFoot(dt);
      this.updatePlane(dt, modeAtStart === 'plane' && this.mode === 'plane');
      this.updateWorldState(dt);
    }
    this.updateCamera(dt);
    this.cargo.update(this.carried, this.camera);
    this.updateHUD(dt);
    this.ui.drawMap();
    this.render(dt);
    inp.endFrame();
  }

  render(dt) {
    const focus = this.mode === 'foot' ? this.walker.pos : this.fm.pos;
    this.sky.update(this.camera.position, focus);
    this.terrain.update(this.camera.position, this.mode === 'title' ? 4 : 5);
    this.renderer.render(this.scene, this.camera);
  }

  titleCamera(dt) {
    this.cameraTitleT += dt * 0.05;
    const p = this.fm.pos;
    const a = this.cameraTitleT;
    this.camera.position.set(p.x + Math.sin(a) * 22, p.y + 5 + Math.sin(a * 0.7) * 2, p.z + Math.cos(a) * 22);
    this.camera.lookAt(p.x, p.y + 0.5, p.z);
    this.camera.near = 0.3;
    this.camera.updateProjectionMatrix();
    this.syncModel();
  }

  syncModel() {
    this.model.cockpit.visible = this.mode === 'plane' && this.view === 'cockpit';
    this.model.root.position.copy(this.fm.pos);
    this.model.root.quaternion.copy(this.fm.quat);
    this.model.root.updateMatrixWorld(true);
  }

  // ------------------------------------------------------------------ à pied
  updateFoot(dt) {
    const inp = this.input;
    const w = this.walker;
    const sens = 0.0022 * this.settings.sens;
    const [px, py] = inp.padLook();
    w.look(inp.mouseDX * sens + px * 2.5 * dt, inp.mouseDY * sens * (this.settings.invertY ? -1 : 1) + py * 2 * dt);
    w.carryMass = this.carried ? this.carried.mass : 0;
    w.update(dt, inp.moveInput(), inp.held('run'), inp.keyPressed('Space'), {
      collide: (pos, r) => {
        this.airports.collideCircle(pos, r);
        this.collidePlane(pos, r);
      },
    });
    this.handleInteractions();
  }

  collidePlane(pos, r) {
    const root = this.model.root;
    const lp = root.worldToLocal(this.tmp.copy(pos));
    if (lp.y > 1.0 || lp.y + 1.8 < -0.75) return;
    const x0 = -0.72, x1 = 0.72, z0 = -3.9, z1 = 5.7;
    if (lp.x < x0 - r || lp.x > x1 + r || lp.z < z0 - r || lp.z > z1 + r) return;
    const cx = clamp(lp.x, x0, x1), cz = clamp(lp.z, z0, z1);
    let dx = lp.x - cx, dz = lp.z - cz;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) {
      if (d >= r) return;
      lp.x = cx + (dx / d) * r;
      lp.z = cz + (dz / d) * r;
    } else {
      lp.x = lp.x < 0 ? x0 - r : x1 + r;
    }
    const wp = root.localToWorld(lp);
    pos.x = wp.x;
    pos.z = wp.z;
  }

  handleInteractions() {
    const inp = this.input;
    const w = this.walker;
    const pos = w.pos;
    const cands = [];
    const add = (d, label, fn, key = 'E') => cands.push({ d, label, fn, key });
    const fm = this.fm;
    const root = this.model.root;
    const pilotDoor = root.localToWorld(this.tmp.copy(this.model.pilotDoor));
    const dPilot = Math.hypot(pilotDoor.x - pos.x, pilotDoor.z - pos.z);
    const cargoDoor = root.localToWorld(this.tmp2.copy(this.model.cargoDoor));
    const dCargo = Math.hypot(cargoDoor.x - pos.x, cargoDoor.z - pos.z);
    const planeStill = fm.onGround && fm.groundSpeed < 0.5;
    const { airport: ap, dist: apDist } = nearestAirport(pos.x, pos.z);

    if (this.carried) {
      const c = this.carried;
      if (dCargo < 2.6 && planeStill) {
        const slot = this.cargo.freeSlot(fm.spec.cargoSlots);
        if (slot >= 0) add(dCargo, `<b>[E]</b> Charger la caisse N°${c.contractId} dans la soute`, () => {
          this.cargo.attachToPlane(c, slot, this.model);
          this.carried = null;
          this.updateCargoMass();
          this.audio.thud(0.25);
          const left = this.cargo.byContract(c.contractId).filter((x) => x.state !== 'plane').length;
          this.ui.toast(`Caisse chargée (${this.cargo.inPlane().length}/${fm.spec.cargoSlots} emplacements)${left ? ` — encore ${left} pour ce contrat` : ''}`);
          if (fm.mass > fm.spec.mtow) this.ui.toast('⚠ Masse maximale au décollage dépassée !', 'warn');
        });
        else add(dCargo, 'Soute pleine', null);
      }
      if (apDist < 1500 && this.airports.inCargoZone(ap, pos.x, pos.z, 1) && c.to === ap.code) {
        add(0.5, `<b>[E]</b> Livrer la caisse N°${c.contractId} à ${ap.name}`, () => this.deliverCrate(c, ap));
      }
      add(5, `<b>[G]</b> Poser la caisse`, () => this.dropCarried(), 'G');
    } else {
      for (const it of this.airports.interactables) {
        const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
        if (d < 3.2) add(d, `<b>[E]</b> ${it.label} — ${it.ap.name}`, () => {
          if (it.type === 'cargo') this.ui.openCargoOffice(it.ap);
          else this.ui.openWorkshop(it.ap, it.tab || 'repair');
        });
      }
      const crate = this.cargo.nearestGround(pos, 2.0);
      if (crate) {
        add(Math.hypot(crate.pos.x - pos.x, crate.pos.z - pos.z) - 0.3,
          `<b>[E]</b> Prendre la caisse N°${crate.contractId} → ${crate.to} (${crate.mass} kg)`, () => {
            crate.state = 'carried';
            this.carried = crate;
            this.audio.thud(0.15);
          });
      }
      if (dPilot < 2.4 && planeStill) add(dPilot, '<b>[E]</b> Monter dans l\'avion', () => this.enterPlane());
      const inPlane = this.cargo.inPlane();
      if (dCargo < 2.6 && planeStill && inPlane.length) {
        // décharge en priorité les caisses destinées à cet aéroport
        const pickC = inPlane.find((c) => apDist < 1500 && c.to === ap.code) || inPlane[inPlane.length - 1];
        add(dCargo + 0.01, `<b>[E]</b> Décharger la caisse N°${pickC.contractId} → ${pickC.to} (${inPlane.length} à bord)`, () => {
          pickC.state = 'carried';
          pickC.slot = -1;
          this.scene.add(pickC.mesh);
          this.carried = pickC;
          this.updateCargoMass();
          this.audio.thud(0.2);
        });
      }
    }
    cands.sort((a, b) => a.d - b.d);
    const best = cands.find((c) => c.key === 'E') || null;
    const gOpt = cands.find((c) => c.key === 'G');
    let html = best ? best.label : '';
    if (gOpt && best !== gOpt) html += (html ? ' &nbsp; ' : '') + gOpt.label;
    if (this.carried && !best) html = `${html}`;
    this.ui.setPrompt(html);
    if (inp.pressed('interact') && best && best.fn) best.fn();
    else if (inp.keyPressed('KeyG') && gOpt) gOpt.fn();
  }

  dropCarried() {
    const c = this.carried;
    if (!c) return;
    const w = this.walker;
    const fx = -Math.sin(w.yaw), fz = -Math.cos(w.yaw);
    c.pos.set(w.pos.x + fx * 1.0, 0, w.pos.z + fz * 1.0);
    c.pos.y = Math.max(groundHeight(c.pos.x, c.pos.z), 0);
    c.yaw = w.yaw;
    c.state = 'ground';
    this.carried = null;
    this.audio.thud(0.15);
    const { airport: ap } = nearestAirport(c.pos.x, c.pos.z);
    if (c.to === ap.code && this.airports.inCargoZone(ap, c.pos.x, c.pos.z, 0.5)) this.deliverCrate(c, ap);
  }

  // ------------------------------------------------------------------ avion
  updatePlane(dt, controlling) {
    const inp = this.input;
    const fm = this.fm;
    const inside = this.mode === 'plane';
    let ctrl = { pitch: 0, roll: 0, yaw: 0, throttle: fm.throttle, brake: 0 };
    if (inside && controlling && !this.crashPending) {
      ctrl = inp.flightControls();
      if (inp.pressed('engine')) {
        if (fm.engineOn || fm.starting > 0) { fm.stopEngine(); this.ui.toast('Moteur coupé'); }
        else { fm.startEngine(); if (fm.starting > 0) this.ui.toast('Démarrage…'); }
      }
      if (inp.pressed('parkingBrake')) {
        fm.parkingBrake = !fm.parkingBrake;
        this.ui.toast(fm.parkingBrake ? 'Frein de parking serré' : 'Frein de parking desserré');
      }
      if (inp.pressed('flapsDown')) fm.flapTarget = Math.min(3, fm.flapTarget + 1);
      if (inp.pressed('flapsUp')) fm.flapTarget = Math.max(0, fm.flapTarget - 1);
      if (inp.held('trimUp')) fm.trim = clamp(fm.trim + dt * 0.35, -1, 1);
      if (inp.held('trimDown')) fm.trim = clamp(fm.trim - dt * 0.35, -1, 1);
      if (inp.pressed('view')) {
        this.view = this.view === 'cockpit' ? 'chase' : 'cockpit';
      }
      if (inp.pressed('lookReset')) { this.look.yaw = 0; this.look.pitch = -0.2; this.chase.yaw = 0; this.chase.pitch = 0.22; }
      if (inp.pressed('autopilot')) {
        if (!this.state.upgrades.autopilot) this.ui.toast('Pilote automatique non installé (atelier)', 'warn');
        else if (this.autopilot.on) { this.autopilot.disengage(); this.audio.beep(440, 0.25); this.ui.toast('Pilote automatique désengagé'); }
        else if (fm.onGround) this.ui.toast('Pilote automatique indisponible au sol', 'warn');
        else {
          this.autopilot.engage(fm, !!this.state.upgrades.gps && !!this.navTarget());
          this.audio.beep(880, 0.1);
          this.ui.toast(`Pilote automatique ${this.autopilot.mode} : ${Math.round(this.autopilot.targetAlt * M2FT)} ft`);
        }
      }
      if (this.autopilot.on) {
        if (inp.keyPressed('PageUp')) this.autopilot.adjustAlt(30.48);
        if (inp.keyPressed('PageDown')) this.autopilot.adjustAlt(-30.48);
        if (inp.keyPressed('Home')) this.autopilot.adjustHdg(-5);
        if (inp.keyPressed('End')) this.autopilot.adjustHdg(5);
        // reprise en main si le pilote agit fortement
        if (Math.abs(ctrl.pitch) > 0.5 || Math.abs(ctrl.roll) > 0.5 || fm.onGround) {
          this.autopilot.disengage();
          this.audio.beep(440, 0.25);
          this.ui.toast('Pilote automatique désengagé');
        } else {
          const nav = this.navTarget();
          const ap = this.autopilot.compute(fm, dt, nav ? nav.brg : null);
          ctrl.pitch = clamp(ctrl.pitch + ap.pitch, -1, 1);
          ctrl.roll = clamp(ctrl.roll + ap.roll, -1, 1);
        }
      }
      if (inp.pressed('interact') && fm.onGround && fm.groundSpeed < 0.6 && !fm.engineOn) this.exitPlane();
      this.ui.setPrompt(fm.onGround && fm.groundSpeed < 0.6 && !fm.engineOn ? '<b>[E]</b> Sortir de l\'avion' : '');
    } else if (!inside) {
      ctrl.brake = 0;
    }
    this.ctrl = ctrl;
    fm.update(dt, ctrl, {
      groundHeight,
      assist: this.settings.assist,
      pointInBuilding: (x, y, z) => this.airports.pointInBuilding(x, y, z),
    });
    // événements
    for (const e of fm.events) this.onFlightEvent(e);
    fm.events.length = 0;
    if (this.crashPending) {
      this.crashTimer -= dt;
      if (this.crashTimer <= 0) this.finishCrash();
    }
    if (inside && !fm.onGround) this.state.stats.flightTime += dt;
    this.syncModel();
    animateAircraft(this.model, fm, ctrl, dt, this.state.time);
  }

  onFlightEvent(e) {
    const now = this.state.time;
    const throttled = (k, s) => {
      if ((this.lastMsg[k] || -1e9) + s > now) return true;
      this.lastMsg[k] = now;
      return false;
    };
    switch (e.type) {
      case 'crash':
        if (this.mode === 'plane') this.handleCrash(e.reason);
        else {
          // l'avion vide s'est abîmé (rare) : on le répare sommairement
          this.fm.crashed = false;
        }
        break;
      case 'hardLanding':
        this.cargo.damageOnboard(15 + e.severity * 60);
        this.audio.thud(0.5);
        this.ui.toast(`Atterrissage dur (${Math.round(e.vs * 196.85)} ft/min) — train et cellule endommagés`, 'bad');
        break;
      case 'touchdown':
        if (this.mode === 'plane' && !throttled('td', 3)) {
          const fpm = Math.round(e.vs * 196.85);
          const q = fpm < 200 ? 'Kiss landing ! 🧈' : fpm < 400 ? 'Bel atterrissage' : 'Atterrissage ferme';
          this.ui.toast(`${q} (${fpm} ft/min)`, fpm < 400 ? 'good' : 'warn');
          if (fpm > 400) this.cargo.damageOnboard((fpm - 400) / 60);
        }
        break;
      case 'scrape':
        this.cargo.damageOnboard(8);
        if (!throttled('scrape', 2)) this.ui.toast(`Choc : ${{ prop: 'hélice', wingtip: 'saumon d\'aile', tail: 'queue', belly: 'ventre', nose: 'nez', fin: 'dérive', stab: 'empennage', top: 'dos' }[e.part] || e.part} !`, 'bad');
        break;
      case 'overstress':
        this.cargo.damageOnboard(0.05);
        if (!throttled('g', 4)) this.ui.toast(`Facteur de charge excessif (${e.g.toFixed(1)} G) — structure endommagée`, 'bad');
        break;
      case 'overspeed':
        if (!throttled('vne', 4)) this.ui.toast('Survitesse ! Réduisez les gaz', 'bad');
        break;
      case 'engineStart':
        this.ui.toast('Moteur démarré', 'good');
        break;
      case 'msg':
        if (!throttled(e.text, 3)) this.ui.toast(e.text, 'warn');
        break;
    }
  }

  navTarget() {
    if (!this.state.upgrades.gps) return null;
    const p = this.fm.pos;
    // destination : contrat dont des caisses sont à bord, sinon premier contrat actif
    const onboard = this.cargo.inPlane();
    let code = onboard.length ? onboard[0].to : null;
    if (!code && this.state.active.length) {
      const c = this.state.active[0];
      const stillAtOrigin = this.cargo.byContract(c.id).some((x) => x.state === 'ground');
      code = stillAtOrigin ? c.from : c.to;
    }
    if (!code) return null;
    const a = airportByCode(code);
    const dist = Math.hypot(a.x - p.x, a.z - p.z) / 1000;
    if (dist < 0.4 && this.fm.onGround) return null;
    return { code, dist, brg: headingOf(a.x - p.x, a.z - p.z) };
  }

  updateWorldState(dt) {
    // renouvellement des offres
    for (const a of AIRPORTS) {
      if (this.state.time > (this.state.offerTimer[a.code] || 0)) this.refreshOffers(a);
    }
    this.saveTimer += dt;
    if (this.saveTimer > 30) {
      this.saveTimer = 0;
      if (!this.crashPending) this.save();
    }
  }

  // ------------------------------------------------------------------ caméra
  updateCamera(dt) {
    const cam = this.camera;
    const inp = this.input;
    const sens = 0.0022 * this.settings.sens * (this.settings.invertY ? -1 : 1);
    if (this.mode === 'foot') {
      this.walker.eye(cam.position);
      cam.quaternion.setFromEuler(new THREE.Euler(this.walker.pitch, this.walker.yaw, 0, 'YXZ'));
      this.setNear(0.1);
      return;
    }
    const fm = this.fm;
    const [lx, ly] = inp.enabled ? inp.lookInput() : [0, 0];
    if (this.view === 'cockpit') {
      if (inp.enabled) {
        this.look.yaw = clamp(this.look.yaw - inp.mouseDX * 0.0022 * this.settings.sens - lx * 2.2 * dt, -2.6, 2.6);
        this.look.pitch = clamp(this.look.pitch - inp.mouseDY * sens - ly * 1.6 * dt, -1.2, 1.3);
      }
      const eye = this.model.root.localToWorld(this.tmp.copy(this.model.eye));
      cam.position.copy(eye);
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(this.look.pitch, this.look.yaw, 0, 'YXZ'));
      cam.quaternion.copy(fm.quat).multiply(q);
      // vibrations : moteur, décrochage, roulage
      const shake = (fm.stalled ? 0.006 : 0) + (fm.onGround ? Math.min(fm.groundSpeed, 30) * 0.00012 : 0) + fm.rpm * 0.0000015;
      if (shake > 0) {
        cam.position.x += (Math.random() - 0.5) * shake;
        cam.position.y += (Math.random() - 0.5) * shake;
      }
      this.setNear(0.05);
    } else {
      if (inp.enabled) {
        this.chase.yaw -= inp.mouseDX * 0.004 * this.settings.sens + lx * 2 * dt;
        this.chase.pitch = clamp(this.chase.pitch + inp.mouseDY * 0.004 * this.settings.sens * (this.settings.invertY ? -1 : 1) + ly * 1.5 * dt, -0.4, 1.3);
        this.chase.dist = clamp(this.chase.dist * (1 + inp.wheel * 0.1), 7, 60);
      }
      const fwd = this.tmp2.set(0, 0, -1).applyQuaternion(fm.quat);
      const planeYaw = Math.atan2(-fwd.x, -fwd.z);
      this.chaseBase = this.chaseBase === undefined ? planeYaw : lerpAngle(this.chaseBase, planeYaw, 1 - Math.exp(-dt * 3));
      const a = this.chaseBase + this.chase.yaw;
      const d = this.chase.dist;
      const tp = fm.pos;
      cam.position.set(tp.x + Math.sin(a) * Math.cos(this.chase.pitch) * d, tp.y + 1.5 + Math.sin(this.chase.pitch) * d, tp.z + Math.cos(a) * Math.cos(this.chase.pitch) * d);
      const gy = Math.max(groundHeight(cam.position.x, cam.position.z), 0) + 1.0;
      if (cam.position.y < gy) cam.position.y = gy;
      cam.lookAt(tp.x, tp.y + 1.2, tp.z);
      this.setNear(0.3);
    }
  }

  setNear(n) {
    if (this.camera.near !== n) {
      this.camera.near = n;
      this.camera.updateProjectionMatrix();
    }
  }

  // ------------------------------------------------------------------ HUD
  locationText() {
    const p = this.mode === 'plane' ? this.fm.pos : this.walker.pos;
    const { airport, dist } = nearestAirport(p.x, p.z);
    if (dist < 1500) return `📍 ${airport.name} (${airport.code})`;
    return `📍 ${(dist / 1000).toFixed(1)} km de ${airport.name}`;
  }

  updateHUD(dt) {
    if (!this.state) return;
    const fm = this.fm;
    const ui = this.ui;
    ui.updateStatus(this);
    const inPlane = this.mode === 'plane';
    document.getElementById('crosshair').classList.toggle('hidden', inPlane || !this.hudVisible);
    document.getElementById('status').classList.toggle('hidden', !this.hudVisible);
    if (!inPlane && this.mode !== 'foot') ui.setPrompt('');
    const nav = this.navTarget();
    const altFt = fm.pos.y * M2FT;
    const agl = Math.max(0, fm.pos.y - 1.3 - Math.max(groundHeight(fm.pos.x, fm.pos.z), 0));
    const d = {
      ias: fm.airspeed * MS2KT,
      altFt,
      aglFt: agl * M2FT,
      vsFpm: fm.vel.y * 196.85,
      hdg: fm.heading,
      throttle: fm.throttle,
      flaps: fm.flapTarget,
      fuel: fm.fuel,
      g: fm.gLoad,
    };
    ui.updateFlightHUD(inPlane && this.hudVisible && this.settings.hud, d);
    ui.updateNav(inPlane && this.hudVisible ? nav : null, fm.heading);
    // alarmes
    let warn = null;
    if (inPlane && !this.crashPending) {
      if (fm.stallWarning) warn = 'DÉCROCHAGE';
      else if (fm.airspeed > fm.spec.vne) warn = 'SURVITESSE';
      else if (!fm.onGround && agl < 60 && fm.vel.y < -6) warn = 'TERRAIN — REDRESSEZ';
    }
    if (this.crashPending) warn = 'CRASH';
    ui.setWarn(warn);
    // tableau de bord
    if (inPlane) {
      const bank = fm.bankAngle;
      this.panel.update(dt, {
        ias: d.ias, pitch: fm.pitchAngle, bank, altFt, hdg: fm.heading, vsFpm: d.vsFpm,
        turnRate: this.turnRate(dt), slip: -Math.sin(fm.beta) * 2,
        rpm: fm.rpm, fuel: fm.fuel, fuelCap: fm.spec.fuelCap, flaps: fm.flapPos, trim: fm.trim,
        park: fm.parkingBrake, engineOn: fm.engineOn, stall: fm.stallWarning,
        ap: this.autopilot.label(), overweight: fm.mass > fm.spec.mtow,
        gps: this.state.upgrades.gps ? (nav ? { ...nav, ete: nav && fm.groundSpeed > 5 ? fmtMin((nav.dist * 1000) / fm.groundSpeed) : '--:--' } : { near: nearestAirport(fm.pos.x, fm.pos.z).airport.code }) : null,
        gs: fm.groundSpeed * MS2KT, bug: this.autopilot.on ? this.autopilot.targetHdg : nav ? nav.brg : null,
        throttle: fm.throttle, cargoKg: fm.cargoMass, health: fm.health,
      });
    }
    this.audio.update({
      rpm: fm.rpm, throttle: fm.throttle, airspeed: inPlane ? fm.airspeed : 0, stall: inPlane && fm.stallWarning,
      inside: inPlane && this.view === 'cockpit',
      volume: inPlane ? 1 : clamp(1 - this.walker.pos.distanceTo(fm.pos) / 200, 0, 1),
    });
  }

  turnRate(dt) {
    const h = this.fm.heading;
    if (this.prevHdg === undefined) this.prevHdg = h;
    let d = h - this.prevHdg;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    this.prevHdg = h;
    const r = dt > 0 ? d / dt : 0;
    this.trSmooth = (this.trSmooth || 0) + (r - (this.trSmooth || 0)) * Math.min(1, dt * 4);
    return this.trSmooth;
  }
}

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function fmtMin(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

function frame() {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

const game = new Game();
window.game = game; // pratique pour déboguer dans la console
game.init().catch((e) => {
  console.error(e);
  document.getElementById('loadtext').textContent = 'Erreur : ' + e.message;
});
