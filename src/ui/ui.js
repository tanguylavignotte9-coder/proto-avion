// Interface HTML : HUD, menus, bureau de fret, atelier, carte, commandes
import { AIRPORTS, airportByCode } from '../world/airports-data.js';
import { heightAt, WORLD_HALF } from '../world/heightfield.js';
import { CARGO_TYPES, UPGRADES, REPAIR_COST, cargoType, airportName, upgradePrice, repairCost } from '../game/economy.js';
import { AXIS_ACTIONS, BUTTON_ACTIONS } from '../input/input.js';
import { fmtMoney, fmtTime, headingOf } from '../core/utils.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class UI {
  constructor(game) {
    this.game = game;
    this.modalRender = null;
    this.modalKind = null;
    this.actions = {};
    this.toastList = [];
    this.selectedOffer = null;
    this.mapBase = null;
    $('modalclose').addEventListener('click', () => this.closeModal());
    $('modalbody').addEventListener('click', (e) => {
      const el = e.target.closest('[data-act]');
      if (!el) return;
      const fn = this.actions[el.dataset.act];
      if (fn) fn(el.dataset, el);
    });
    $('modalbody').addEventListener('change', (e) => {
      const el = e.target.closest('[data-change]');
      if (!el) return;
      const fn = this.actions[el.dataset.change];
      if (fn) fn(el.dataset, el);
    });
    $('modalbody').addEventListener('input', (e) => {
      const el = e.target.closest('[data-input]');
      if (!el) return;
      const fn = this.actions[el.dataset.input];
      if (fn) fn(el.dataset, el);
    });
  }

  // ------------------------------------------------------------- général
  setLoading(p, text) {
    $('loadbar').style.width = `${Math.round(p * 100)}%`;
    if (text) $('loadtext').textContent = text;
  }

  hideLoading() { $('loading').classList.add('hidden'); }

  showTitle(hasSave) {
    $('title').classList.remove('hidden');
    $('hud').classList.add('hidden');
    $('btn-continue').classList.toggle('hidden', !hasSave);
  }

  hideTitle() {
    $('title').classList.add('hidden');
    $('hud').classList.remove('hidden');
  }

  toast(text, kind = '') {
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = text;
    $('toasts').appendChild(el);
    while ($('toasts').children.length > 6) $('toasts').firstChild.remove();
    setTimeout(() => el.remove(), kind === 'bad' || kind === 'good' ? 7000 : 4500);
  }

  setPrompt(html) {
    const p = $('prompt');
    if (!html) { p.classList.add('hidden'); return; }
    if (p.innerHTML !== html) p.innerHTML = html;
    p.classList.remove('hidden');
  }

  setWarn(text) {
    const w = $('warn');
    if (!text) { w.classList.add('hidden'); return; }
    w.textContent = text;
    w.classList.remove('hidden');
  }

  setClickHint(v) { $('clickhint').classList.toggle('hidden', !v); }

  get modalOpen() { return !$('modal').classList.contains('hidden'); }

  openModal(kind, title, render) {
    this.modalKind = kind;
    this.modalRender = render;
    $('modaltitle').textContent = title;
    $('modal').classList.remove('hidden');
    this.refreshModal();
    this.game.onModal(true);
  }

  refreshModal() {
    if (!this.modalRender) return;
    const body = $('modalbody');
    const st = body.scrollTop;
    body.innerHTML = this.modalRender();
    body.scrollTop = st;
  }

  closeModal() {
    if (!this.modalOpen) return;
    $('modal').classList.add('hidden');
    this.modalRender = null;
    const k = this.modalKind;
    this.modalKind = null;
    this.game.input.cancelCapture();
    this.game.onModal(false, k);
  }

  // ------------------------------------------------------------- HUD
  updateStatus(g) {
    const m = $('money');
    m.textContent = fmtMoney(g.state.money);
    m.classList.toggle('neg', g.state.money < 0);
    $('location').textContent = g.locationText();
    const jobs = g.state.active.map((c) => {
      const crates = g.cargo.byContract(c.id);
      const onboard = crates.filter((x) => x.state === 'plane').length;
      const delivered = c.delivered || 0;
      let t = '';
      let late = false;
      if (c.deadline) {
        const left = c.deadline - (g.state.time - c.acceptedAt);
        late = left < 0;
        t = late ? ' · <b style="color:#ff6b6b">EN RETARD</b>' : ` · ⏱ ${fmtTime(left)}`;
      }
      return `<div class="job ${late ? 'late' : ''}">N°${c.id} ${esc(c.from)} → <b>${esc(c.to)}</b> · ${delivered}/${c.crates.length} livrées · ${onboard} à bord${t}</div>`;
    });
    const html = jobs.join('');
    if ($('jobs').innerHTML !== html) $('jobs').innerHTML = html;
  }

  updateFlightHUD(show, d) {
    const el = $('flighthud');
    el.classList.toggle('hidden', !show);
    if (!show) return;
    $('h-ias').textContent = Math.round(d.ias);
    $('h-alt').textContent = Math.round(d.altFt);
    $('h-agl').textContent = d.aglFt > 2500 ? '—' : Math.round(d.aglFt);
    $('h-vs').textContent = Math.round(d.vsFpm / 10) * 10;
    $('h-hdg').textContent = String(Math.round(d.hdg) % 360).padStart(3, '0');
    $('h-thr').textContent = Math.round(d.throttle * 100);
    $('h-flaps').textContent = ['0', '1', '2', '3'][Math.round(d.flaps)];
    $('h-fuel').textContent = Math.round(d.fuel);
    $('h-g').textContent = d.g.toFixed(1);
  }

  updateNav(nav, hdg) {
    const el = $('navarrow');
    if (!nav) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.querySelector('.arrow').style.transform = `rotate(${nav.brg - hdg}deg)`;
    $('navtext').textContent = `${nav.code} · ${nav.dist.toFixed(1)} km · ${String(Math.round(nav.brg)).padStart(3, '0')}°`;
  }

  // ------------------------------------------------------------- Bureau de fret
  openCargoOffice(ap) {
    const g = this.game;
    this.selectedOffer = null;
    this.actions = {
      selOffer: (d) => { this.selectedOffer = +d.id; this.refreshModal(); },
      accept: (d) => { g.acceptContract(ap, +d.id); this.selectedOffer = null; this.refreshModal(); },
      abandon: (d) => {
        if (confirm('Abandonner ce contrat ? Une pénalité de 20 % sera appliquée.')) { g.abandonContract(+d.id); this.refreshModal(); }
      },
    };
    this.openModal('cargo', `Bureau de fret — ${ap.name} (${ap.code})`, () => {
      const offers = g.state.offers[ap.code] || [];
      const slots = g.fm.spec.cargoSlots;
      const sel = offers.find((o) => o.id === this.selectedOffer) || offers[0];
      const cards = offers.map((o) => {
        const t = cargoType(o.type);
        const tooBig = o.crates.length > slots;
        return `<div class="card ${sel && sel.id === o.id ? 'sel' : ''}" data-act="selOffer" data-id="${o.id}">
          <div class="top"><span>→ ${esc(airportName(o.to))} <span class="muted">(${o.to})</span></span><span class="pay">${fmtMoney(o.payout)}</span></div>
          <div class="sub">${esc(t.name)} · ${o.crates.length} caisse${o.crates.length > 1 ? 's' : ''} · ${o.totalMass} kg · ${o.dist} km
          ${o.deadline ? '<span class="tag yellow">URGENT</span>' : ''}${t.fragile >= 0.8 ? '<span class="tag red">FRAGILE</span>' : ''}${tooBig ? '<span class="tag red">SOUTE TROP PETITE</span>' : ''}</div>
        </div>`;
      }).join('') || '<div class="muted">Aucun contrat pour le moment. Revenez plus tard.</div>';

      const active = g.state.active.map((c) => {
        const crates = g.cargo.byContract(c.id);
        const here = crates.filter((x) => x.state === 'ground' && g.airports.inCargoZone(ap, x.pos.x, x.pos.z, 3)).length;
        const onboard = crates.filter((x) => x.state === 'plane').length;
        return `<div class="card"><div class="top"><span>N°${c.id} · ${esc(c.from)} → ${esc(c.to)}</span><span class="pay">${fmtMoney(c.payout)}</span></div>
          <div class="sub">${esc(cargoType(c.type).name)} · livrées ${c.delivered || 0}/${c.crates.length} · à bord ${onboard} · dans cette zone ${here}
          <button class="danger" style="float:right;padding:2px 8px;font-size:12px" data-act="abandon" data-id="${c.id}">Abandonner</button></div></div>`;
      }).join('') || '<div class="muted">Aucune livraison en cours.</div>';

      return `<div class="muted" style="margin-bottom:10px">${esc(ap.desc)} Carburant : ${ap.fuelPrice.toFixed(2)} $/L.</div>
      <div class="row">
        <div class="col"><h3 style="margin-top:0">Contrats disponibles</h3><div class="cards">${cards}</div>
          <h3>Livraisons en cours (${g.state.active.length}/${g.maxActive})</h3><div class="cards">${active}</div></div>
        <div class="col">${sel ? this.manifestHTML(sel, ap, true) : ''}
          <p class="muted" style="font-size:13px">Après acceptation, les caisses sont déposées dans la <b>zone de fret verte</b>.
          Portez-les jusqu'à la porte cargo (côté droit de l'avion) et chargez-les avec <b>E</b>.
          À destination, déchargez-les et déposez-les dans la zone de fret verte pour être payé.</p></div>
      </div>`;
    });
  }

  manifestHTML(c, ap, offer) {
    const g = this.game;
    const t = cargoType(c.type);
    const stars = '★'.repeat(Math.max(1, Math.round(t.fragile * 5))) + '☆'.repeat(5 - Math.max(1, Math.round(t.fragile * 5)));
    const rows = c.crates.map((cr, i) => `<tr><td>${String(i + 1).padStart(2, '0')}</td><td>${esc(t.name)}</td><td style="text-align:right">${cr.mass} kg</td></tr>`).join('');
    const slots = g.fm.spec.cargoSlots;
    const tooBig = c.crates.length > slots;
    const full = g.state.active.length >= g.maxActive;
    const est = Math.round((c.dist * 1000) / 55 / 60);
    return `<div class="manifest">
      <h3>MANIFESTE DE FRET N° ${String(c.id).padStart(5, '0')}</h3>
      <div class="fld"><span>Expéditeur</span><b>${esc(c.shipper)}</b></div>
      <div class="fld"><span>Origine</span><b>${esc(airportName(c.from))} (${c.from})</b></div>
      <div class="fld"><span>Destination</span><b>${esc(airportName(c.to))} (${c.to})</b></div>
      <div class="fld"><span>Distance directe</span><b>${c.dist} km · ~${est} min de vol</b></div>
      <div class="fld"><span>Nature</span><b>${esc(t.name)}${t.hazmat ? ' (matière dangereuse)' : ''}</b></div>
      <div class="fld"><span>Fragilité</span><b>${stars}</b></div>
      <table><tr><th>Colis</th><th>Désignation</th><th style="text-align:right">Masse</th></tr>${rows}
      <tr><td></td><td><b>TOTAL ${c.crates.length} colis</b></td><td style="text-align:right"><b>${c.totalMass} kg</b></td></tr></table>
      <div class="fld"><span>Délai de livraison</span><b>${c.deadline ? fmtTime(c.deadline) + ' (−40 % si retard)' : 'Aucun'}</b></div>
      <div class="fld"><span>Rémunération</span><b>${fmtMoney(c.payout)}</b></div>
      <div class="fld"><span>Conditions</span><b>Paiement réduit si colis endommagés</b></div>
      ${offer ? `<div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center">
        <span class="stamp">${t.urgent ? 'URGENT' : 'STANDARD'}</span>
        <button class="primary" data-act="accept" data-id="${c.id}" ${tooBig || full ? 'disabled' : ''}>
          ${tooBig ? `Soute : ${slots} empl. max` : full ? 'Trop de contrats en cours' : 'Signer et accepter'}</button></div>` : ''}
    </div>`;
  }

  // ------------------------------------------------------------- Atelier
  openWorkshop(ap, tab = 'repair') {
    const g = this.game;
    this.wsTab = tab;
    this.actions = {
      tab: (d) => { this.wsTab = d.tab; this.refreshModal(); },
      fuel: (d) => { g.buyFuel(ap, d.amount === 'full' ? Infinity : +d.amount); this.refreshModal(); },
      repair: (d) => { g.repair(d.part); this.refreshModal(); },
      buy: (d) => { g.buyUpgrade(d.id); this.refreshModal(); },
    };
    this.openModal('workshop', `Atelier — ${ap.name}`, () => {
      const near = g.planeNear(ap, 160);
      const fm = g.fm;
      const tabs = ['fuel', 'repair', 'upgrades'].map((t) => `<button class="${this.wsTab === t ? 'active' : ''}" data-act="tab" data-tab="${t}">${{ fuel: 'Carburant', repair: 'Réparations', upgrades: 'Améliorations' }[t]}</button>`).join('');
      let body = '';
      if (!near.ok) body += `<p style="color:#ff9b6b">⚠ ${near.reason}</p>`;
      if (this.wsTab === 'fuel') {
        const missing = fm.spec.fuelCap - fm.fuel;
        body += `<p>Carburant à bord : <b>${Math.round(fm.fuel)} / ${fm.spec.fuelCap} L</b> — prix ici : <b>${ap.fuelPrice.toFixed(2)} $/L</b></p>
          <div class="health"><div style="width:${(fm.fuel / fm.spec.fuelCap) * 100}%"></div></div>
          <p>${[20, 50].map((a) => `<button data-act="fuel" data-amount="${a}" ${!near.ok || missing < 1 ? 'disabled' : ''}>+${a} L (${fmtMoney(Math.min(a, missing) * ap.fuelPrice)})</button>`).join(' ')}
          <button class="primary" data-act="fuel" data-amount="full" ${!near.ok || missing < 1 ? 'disabled' : ''}>Faire le plein (${fmtMoney(missing * ap.fuelPrice)})</button></p>
          <p class="muted">Consommation : environ ${(fm.spec.fuelBurn * 3600).toFixed(0)} L/h plein gaz. Le carburant alourdit l'avion (0,72 kg/L).</p>`;
      } else if (this.wsTab === 'repair') {
        const parts = [['airframe', 'Cellule (structure)'], ['engine', 'Moteur'], ['gear', 'Train d\'atterrissage']];
        body += parts.map(([k, n]) => {
          const h = fm.health[k];
          const cost = Math.round((100 - h) * REPAIR_COST[k]);
          return `<div class="up"><div style="flex:1"><b>${n}</b> — ${Math.round(h)} %<div class="health"><div style="width:${h}%"></div></div></div>
            <button data-act="repair" data-part="${k}" ${!near.ok || h >= 99.5 ? 'disabled' : ''}>Réparer (${fmtMoney(cost)})</button></div>`;
        }).join('');
        body += `<p><button class="primary" data-act="repair" data-part="all" ${!near.ok || repairCost(fm.health) < 1 ? 'disabled' : ''}>Tout réparer (${fmtMoney(repairCost(fm.health))})</button></p>
          <p class="muted">Le moteur s'use en vol (surtout plein gaz). Sous 40 % il perd de la puissance, sous 25 % il a des ratés.
          Les atterrissages durs abîment le train et la cellule, tout comme les facteurs de charge excessifs et la survitesse.</p>`;
      } else {
        body += UPGRADES.map((u) => {
          const lvl = g.state.upgrades[u.id] || 0;
          const price = upgradePrice(u.id, lvl);
          return `<div class="up"><div style="flex:1"><b>${esc(u.name)}</b> <span class="lvl">niveau ${lvl}/${u.prices.length}</span><div class="muted" style="font-size:13px">${esc(u.desc)}</div></div>
            ${price === null ? '<span class="muted">Maximum</span>' : `<button class="primary" data-act="buy" data-id="${u.id}" ${!near.ok || g.state.money < price ? 'disabled' : ''}>Acheter ${fmtMoney(price)}</button>`}</div>`;
        }).join('');
      }
      return `<div class="tabs">${tabs}<span style="flex:1"></span><b style="align-self:center;color:#7dffa8">${fmtMoney(g.state.money)}</b></div>${body}`;
    });
  }

  // ------------------------------------------------------------- Pause / paramètres / commandes
  openPause() {
    const g = this.game;
    this.actions = {
      resume: () => this.closeModal(),
      settings: () => this.openSettings(),
      controls: () => this.openControls(),
      help: () => this.openHelp(),
      save: () => { g.save(); this.toast('Partie sauvegardée', 'good'); },
      title: () => { g.save(); this.closeModal(); g.toTitle(); },
      respawn: () => { if (confirm('Faire remorquer l\'avion jusqu\'à l\'aéroport le plus proche ? (1 000 $)')) { this.closeModal(); g.towToNearest(); } },
    };
    this.openModal('pause', 'Pause', () => `<div class="menu" style="align-items:stretch;max-width:360px;margin:0 auto">
      <button class="big primary" data-act="resume">Reprendre</button>
      <button data-act="help">Aide &amp; touches</button>
      <button data-act="controls">Commandes &amp; HOTAS</button>
      <button data-act="settings">Paramètres</button>
      <button data-act="save">Sauvegarder</button>
      <button data-act="respawn">Remorquage d'urgence (bloqué ?)</button>
      <button data-act="title">Sauvegarder et quitter vers le titre</button></div>`);
  }

  openSettings() {
    const g = this.game;
    const S = g.settings;
    this.actions = {
      set: (d, el) => {
        const v = el.type === 'checkbox' ? el.checked : el.type === 'range' ? +el.value : isNaN(+el.value) ? el.value : +el.value;
        g.setSetting(d.key, v);
      },
    };
    this.openModal('settings', 'Paramètres', () => `
      <div class="setting"><div><b>Mode de pilotage</b><div class="muted" style="font-size:13px">Assisté : coordination automatique, protection décrochage, retour à plat.<br>Normal : compromis arcade/simulation. Réaliste : lacet inverse, effet de couple, abattée au décrochage.</div></div>
        <select data-change="set" data-key="assist">${[[2, 'Assisté'], [1, 'Normal'], [0, 'Réaliste']].map(([v, n]) => `<option value="${v}" ${S.assist === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="setting"><b>Sensibilité de la souris</b><input type="range" min="0.2" max="3" step="0.1" value="${S.sens}" data-change="set" data-key="sens"></div>
      <div class="setting"><b>Inverser l'axe Y de la souris</b><input type="checkbox" ${S.invertY ? 'checked' : ''} data-change="set" data-key="invertY"></div>
      <div class="setting"><b>Champ de vision</b><input type="range" min="55" max="100" step="1" value="${S.fov}" data-change="set" data-key="fov"></div>
      <div class="setting"><b>Distance d'affichage du relief détaillé</b>
        <select data-change="set" data-key="view">${[[0.7, 'Courte (performances)'], [1, 'Moyenne'], [1.5, 'Longue']].map(([v, n]) => `<option value="${v}" ${S.view === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="setting"><b>Ombres</b><input type="checkbox" ${S.shadows ? 'checked' : ''} data-change="set" data-key="shadows"></div>
      <div class="setting"><b>HUD de vol (bandeau du bas)</b><input type="checkbox" ${S.hud ? 'checked' : ''} data-change="set" data-key="hud"></div>
      <p class="muted">Les paramètres sont enregistrés automatiquement.</p>`);
  }

  openHelp() {
    this.actions = {};
    this.openModal('help', 'Aide & touches', () => `<div class="row"><div class="col">
      <h3 style="margin-top:0">À pied</h3><table class="keys">
      <tr><td>Z Q S D / W A S D</td><td>Se déplacer (touches physiques : AZERTY et QWERTY)</td></tr>
      <tr><td>Souris</td><td>Regarder (cliquez dans le jeu pour capturer la souris)</td></tr>
      <tr><td>Maj</td><td>Courir</td></tr><tr><td>Espace</td><td>Sauter</td></tr>
      <tr><td>E</td><td>Interagir : bureau de fret, atelier, prendre / charger / décharger une caisse, monter dans l'avion</td></tr>
      <tr><td>G</td><td>Poser la caisse portée</td></tr>
      <tr><td>M</td><td>Carte</td></tr><tr><td>Échap</td><td>Pause</td></tr></table>
      <h3>Boucle de jeu</h3><ol style="font-size:14px;line-height:1.5">
      <li>Au <b>bureau de fret</b>, lisez les manifestes et acceptez un contrat.</li>
      <li>Les caisses apparaissent dans la <b>zone de fret verte</b>. Portez-les (E) jusqu'à la <b>porte cargo</b> à droite de l'avion et chargez-les (E).</li>
      <li>Montez à bord par la <b>porte pilote</b> (côté gauche), démarrez (I), desserrez le frein (P) et décollez.</li>
      <li>À destination : moteur coupé, sortez (E), déchargez les caisses et déposez-les dans la zone de fret verte.</li>
      <li>Dépensez vos gains à l'<b>atelier</b> (hangar) : carburant, réparations, améliorations.</li></ol>
      </div><div class="col">
      <h3 style="margin-top:0">En vol (clavier)</h3><table class="keys">
      <tr><td>Z / S  ou ↑ ↓</td><td>Piquer / cabrer</td></tr>
      <tr><td>Q / D  ou ← →</td><td>Roulis gauche / droite</td></tr>
      <tr><td>A / E</td><td>Palonnier gauche / droit (direction au sol)</td></tr>
      <tr><td>R / F</td><td>Gaz + / −</td></tr>
      <tr><td>Espace</td><td>Freins</td></tr><tr><td>P</td><td>Frein de parking</td></tr>
      <tr><td>V / B</td><td>Volets sortir / rentrer</td></tr>
      <tr><td>T / G</td><td>Trim cabré / piqué</td></tr>
      <tr><td>I</td><td>Démarrer / couper le moteur</td></tr>
      <tr><td>C</td><td>Vue cockpit / extérieure</td></tr>
      <tr><td>Souris</td><td>Regarder autour (cockpit) / orbiter (vue ext.)</td></tr>
      <tr><td>N</td><td>Recentrer le regard</td></tr>
      <tr><td>K</td><td>Pilote automatique (si installé) — PgPréc/PgSuiv : altitude ±100 ft, Début/Fin : cap ±5°</td></tr>
      <tr><td>J</td><td>Afficher / masquer le HUD</td></tr>
      <tr><td>E (à l'arrêt, moteur coupé)</td><td>Sortir de l'avion</td></tr></table>
      <p class="muted" style="font-size:13px">Les touches sont indiquées en AZERTY ; en QWERTY utilisez les touches à la même position (W A S D, Q E).
      Joysticks, HOTAS, palonniers et manettes se configurent dans <b>Commandes &amp; HOTAS</b>.</p>
      <h3>Conseils de pilotage</h3><ul style="font-size:13px;line-height:1.5">
      <li>Rotation vers 55 kt, montée vers 75-80 kt, croisière 110-120 kt.</li>
      <li>Approche à 65-70 kt volets 2 (20°), arrondi juste avant le sol : visez moins de 600 ft/min au toucher.</li>
      <li>Mont-Aigu est en altitude : l'air y est moins dense, le moteur et les ailes portent moins.</li>
      <li>L'avion surchargé (voyant SURCHARGE) décolle long et monte mal.</li></ul></div></div>`);
  }

  openControls() {
    const g = this.game;
    const inp = g.input;
    this.capturing = null;
    this.actions = {
      bindAxis: (d) => {
        this.capturing = `axis:${d.id}`;
        this.refreshModal();
        inp.startCapture('axis', (b) => { inp.setAxisBinding(d.id, b); this.capturing = null; this.refreshModal(); });
      },
      bindBtn: (d) => {
        this.capturing = `btn:${d.id}`;
        this.refreshModal();
        inp.startCapture('button', (b) => { inp.setButtonBinding(d.id, b); this.capturing = null; this.refreshModal(); });
      },
      clearAxis: (d) => { inp.setAxisBinding(d.id, null); this.refreshModal(); },
      clearBtn: (d) => { inp.setButtonBinding(d.id, null); this.refreshModal(); },
      invert: (d, el) => { const b = inp.bindings.axes[d.id]; if (b) { b.invert = el.checked; inp.saveBindings(); } },
      dz: (d, el) => { const b = inp.bindings.axes[d.id]; if (b) { b.deadzone = +el.value; inp.saveBindings(); } },
      reset: () => { if (confirm('Réinitialiser toutes les assignations ?')) { inp.resetBindings(); this.refreshModal(); } },
      cancel: () => { inp.cancelCapture(); this.capturing = null; this.refreshModal(); },
      refresh: () => this.refreshModal(),
    };
    const shortId = (id) => (id.length > 38 ? id.slice(0, 36) + '…' : id);
    const descB = (b) => {
      if (!b) return '<span class="muted">—</span>';
      const n = b.kind === 'pov' ? `Chapeau (axe ${b.index})` : b.kind === 'axisbtn' ? `Axe ${b.index}${b.sign > 0 ? '+' : '−'}` : b.kind === 'button' ? `Bouton ${b.index}` : `Axe ${b.index}`;
      const present = inp.padById(b.id);
      return `${n} <span class="muted" style="font-size:11px">${esc(shortId(b.id))}${present ? '' : ' (déconnecté)'}</span>`;
    };
    this.openModal('controls', 'Commandes & HOTAS', () => {
      const pads = inp.pads();
      const padsHtml = pads.length
        ? pads.map((p) => `<div class="pad"><b>${esc(p.id)}</b> <span class="muted">(${p.axes.length} axes, ${p.buttons.length} boutons${p.mapping === 'standard' ? ', manette standard' : ''})</span>
            <div class="axes">${p.axes.map((v, i) => `<div>Axe ${i} <div class="meter"><div data-pad="${p.index}" data-axis="${i}" style="left:50%;width:0"></div></div></div>`).join('')}</div>
            <div class="btns" data-padbtns="${p.index}">${p.buttons.map((b, i) => `<span>${i}</span>`).join('')}</div></div>`).join('')
        : '<div class="pad muted">Aucun périphérique détecté. Branchez votre joystick / HOTAS puis <b>appuyez sur un de ses boutons</b> (le navigateur ne les révèle qu\'après une première action). <button data-act="refresh">Actualiser</button></div>';
      const axisRows = AXIS_ACTIONS.map((a) => {
        const b = inp.bindings.axes[a.id];
        const cap = this.capturing === `axis:${a.id}`;
        return `<div class="bind"><div><b>${a.label}</b><div class="muted" style="font-size:11px">${a.hint}</div></div>
          <div>${cap ? '<b style="color:#f1c40f">Bougez l\'axe à assigner…</b> <button data-act="cancel">Annuler</button>' : descB(b)}
          ${b ? `<div class="meter" style="margin-top:3px"><div data-bindaxis="${a.id}" style="left:50%;width:0"></div></div>` : ''}</div>
          <div>${b ? `<label><input type="checkbox" data-change="invert" data-id="${a.id}" ${b.invert ? 'checked' : ''}> Inverser</label><br>
            <label style="font-size:11px">Zone morte <input type="range" min="0" max="0.4" step="0.01" value="${b.deadzone ?? 0.05}" data-change="dz" data-id="${a.id}" style="width:70px"></label>` : ''}</div>
          <div><button data-act="bindAxis" data-id="${a.id}">Assigner</button> ${b ? `<button data-act="clearAxis" data-id="${a.id}">✕</button>` : ''}</div></div>`;
      }).join('');
      const btnRows = BUTTON_ACTIONS.map((a) => {
        const b = inp.bindings.buttons[a.id];
        const cap = this.capturing === `btn:${a.id}`;
        return `<div class="bind"><div><b>${a.label}</b></div>
          <div>${cap ? '<b style="color:#f1c40f">Appuyez sur le bouton…</b> <button data-act="cancel">Annuler</button>' : descB(b)}</div><div></div>
          <div><button data-act="bindBtn" data-id="${a.id}">Assigner</button> ${b ? `<button data-act="clearBtn" data-id="${a.id}">✕</button>` : ''}</div></div>`;
      }).join('');
      return `<p class="muted" style="margin-top:0">Le clavier reste toujours actif en parallèle. Les HOTAS composés de plusieurs périphériques
        (manche, manette des gaz, palonnier) sont gérés : chaque fonction peut venir d'un périphérique différent.
        Des assignations par défaut sont créées au branchement ; ajustez-les ici (inversion, zone morte).</p>
        <h3>Périphériques détectés</h3>${padsHtml}
        <h3>Axes</h3>${axisRows}<h3>Boutons</h3>${btnRows}
        <p><button class="danger" data-act="reset">Réinitialiser les assignations</button></p>`;
    });
  }

  // Animation des jauges de l'écran de commandes
  tickControls() {
    if (this.modalKind !== 'controls') return;
    const inp = this.game.input;
    for (const p of inp.pads()) {
      p.axes.forEach((v, i) => {
        const el = document.querySelector(`[data-pad="${p.index}"][data-axis="${i}"]`);
        if (el) setMeter(el, Math.max(-1, Math.min(1, v)));
      });
      const bt = document.querySelector(`[data-padbtns="${p.index}"]`);
      if (bt) p.buttons.forEach((b, i) => bt.children[i]?.classList.toggle('on', b.pressed));
    }
    for (const a of AXIS_ACTIONS) {
      const el = document.querySelector(`[data-bindaxis="${a.id}"]`);
      if (el) { const v = inp.axisValue(a.id); setMeter(el, v ?? 0); }
    }
  }

  // ------------------------------------------------------------- Accident
  showCrash(reason, cost, lost) {
    this.actions = { ok: () => this.closeModal() };
    this.openModal('crash', 'Accident !', () => `<div style="text-align:center">
      <div style="font-size:48px">💥</div><h2 style="color:#ff6b6b">${esc(reason)}</h2>
      <p>Les secours vous récupèrent et l'épave est remorquée puis remise en état sommaire à l'aéroport le plus proche.</p>
      <p>Frais de récupération : <b style="color:#ff6b6b">−${fmtMoney(cost)}</b></p>
      ${lost.length ? `<p>Cargaisons perdues : ${lost.map((c) => `N°${c.id}`).join(', ')} (contrats annulés, pénalités appliquées)</p>` : ''}
      <button class="big primary" data-act="ok">Continuer</button></div>`);
  }

  // ------------------------------------------------------------- Carte
  buildMapBase() {
    const N = 300;
    const c = document.createElement('canvas');
    c.width = c.height = N;
    const g = c.getContext('2d');
    const img = g.createImageData(N, N);
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const x = -WORLD_HALF + ((i + 0.5) / N) * 2 * WORLD_HALF;
        const z = -WORLD_HALF + ((j + 0.5) / N) * 2 * WORLD_HALF;
        const h = heightAt(x, z);
        const hx = heightAt(x + 100, z) - h;
        const shade = Math.max(0.6, Math.min(1.25, 1 - hx * 0.004));
        let r, gg, b;
        if (h < 0) { const t = Math.min(1, -h / 120); r = 70 - t * 30; gg = 130 - t * 40; b = 185 - t * 40; }
        else if (h < 3) { r = 214; gg = 200; b = 150; }
        else if (h < 300) { r = 110 + h * 0.1; gg = 165 - h * 0.05; b = 90; }
        else if (h < 1200) { const t = (h - 300) / 900; r = 140 + t * 50; gg = 150 - t * 30; b = 95 + t * 25; }
        else { const t = Math.min(1, (h - 1200) / 800); r = 190 + t * 60; gg = 180 + t * 70; b = 170 + t * 80; }
        const o = (j * N + i) * 4;
        img.data[o] = r * shade; img.data[o + 1] = gg * shade; img.data[o + 2] = b * shade; img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    this.mapBase = c;
  }

  toggleMap(show) {
    $('map').classList.toggle('hidden', !show);
  }

  get mapOpen() { return !$('map').classList.contains('hidden'); }

  drawMap() {
    if (!this.mapOpen) return;
    const g0 = this.game;
    const cv = $('mapcanvas');
    const g = cv.getContext('2d');
    const S = cv.width;
    const toPx = (x, z) => [((x + WORLD_HALF) / (2 * WORLD_HALF)) * S, ((z + WORLD_HALF) / (2 * WORLD_HALF)) * S];
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mapBase, 0, 0, S, S);
    // grille 5 km
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.lineWidth = 1;
    for (let k = -20000; k <= 20000; k += 5000) {
      const [a] = toPx(k, 0); const [, b] = toPx(0, k);
      g.beginPath(); g.moveTo(a, 0); g.lineTo(a, S); g.moveTo(0, b); g.lineTo(S, b); g.stroke();
    }
    // routes des contrats
    g.setLineDash([8, 6]);
    for (const c of g0.state.active) {
      const A = airportByCode(c.from), B = airportByCode(c.to);
      const [x1, y1] = toPx(A.x, A.z), [x2, y2] = toPx(B.x, B.z);
      g.strokeStyle = '#ff5cff'; g.lineWidth = 2.5;
      g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    }
    g.setLineDash([]);
    // aéroports
    for (const a of AIRPORTS) {
      const [x, y] = toPx(a.x, a.z);
      g.save();
      g.translate(x, y);
      g.rotate(a.hdgRad);
      g.fillStyle = '#222'; g.fillRect(-3, -(a.length / 2) / (2 * WORLD_HALF) * S - 2, 6, (a.length / (2 * WORLD_HALF)) * S + 4);
      g.restore();
      g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 15px Arial'; g.textAlign = 'left';
      g.shadowColor = '#000'; g.shadowBlur = 4;
      g.fillText(`${a.code}`, x + 12, y - 2);
      g.font = '12px Arial';
      g.fillText(`${a.name} · ${Math.round(a.elev * 3.281)} ft`, x + 12, y + 13);
      g.shadowBlur = 0;
    }
    // avion et joueur
    const drawArrow = (x, z, hdg, col, size) => {
      const [px, py] = toPx(x, z);
      g.save(); g.translate(px, py); g.rotate((hdg * Math.PI) / 180);
      g.fillStyle = col; g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(0, -size); g.lineTo(size * 0.6, size * 0.7); g.lineTo(0, size * 0.35); g.lineTo(-size * 0.6, size * 0.7); g.closePath();
      g.fill(); g.stroke(); g.restore();
    };
    drawArrow(g0.fm.pos.x, g0.fm.pos.z, g0.fm.heading, '#ffcc00', 11);
    if (g0.mode === 'foot') {
      const [px, py] = toPx(g0.walker.pos.x, g0.walker.pos.z);
      g.fillStyle = '#4cff6a'; g.strokeStyle = '#000';
      g.beginPath(); g.arc(px, py, 5, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    // échelle
    g.fillStyle = '#fff'; g.font = '12px Arial';
    const [s0] = toPx(0, 0), [s1] = toPx(5000, 0);
    g.fillRect(20, S - 24, s1 - s0, 4);
    g.fillText('5 km', 20, S - 30);
    // rose
    g.fillText('N ↑', S - 40, 24);
    g.textAlign = 'left';
    g.fillText('Avion ▲ jaune · vous ● vert · routes des contrats en pointillés', 20, 22);
  }
}

function setMeter(el, v) {
  if (v >= 0) { el.style.left = '50%'; el.style.width = `${v * 50}%`; }
  else { el.style.left = `${50 + v * 50}%`; el.style.width = `${-v * 50}%`; }
}

export { headingOf, CARGO_TYPES };
