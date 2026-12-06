// Tableau de bord dessiné sur canvas (texture du panneau du cockpit)
import * as THREE from 'three';

const W = 1024, H = 384;
const R = 72;

export class InstrumentPanel {
  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = W;
    this.canvas.height = H;
    this.g = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.acc = 0;
  }

  update(dt, s) {
    this.acc += dt;
    if (this.acc < 1 / 20) return;
    this.acc = 0;
    this.draw(s);
    this.texture.needsUpdate = true;
  }

  bezel(x, y, label, top = false) {
    const g = this.g;
    g.fillStyle = '#0b0c0e';
    g.beginPath(); g.arc(x, y, R + 6, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#555'; g.lineWidth = 3;
    g.beginPath(); g.arc(x, y, R + 5, 0, Math.PI * 2); g.stroke();
    g.fillStyle = '#16181b';
    g.beginPath(); g.arc(x, y, R, 0, Math.PI * 2); g.fill();
    if (label) {
      g.fillStyle = '#aaa'; g.font = '13px Arial'; g.textAlign = 'center';
      g.fillText(label, x, top ? y - R * 0.38 : y + R * 0.55);
    }
  }

  needle(x, y, ang, len, w = 4, col = '#fff') {
    const g = this.g;
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(-w / 2, 8); g.lineTo(0, -len); g.lineTo(w / 2, 8); g.closePath();
    g.fill();
    g.restore();
    g.fillStyle = '#333'; g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
  }

  ticks(x, y, a0, a1, n, major, labels) {
    const g = this.g;
    g.strokeStyle = '#ddd';
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      const big = i % major === 0;
      g.lineWidth = big ? 3 : 1.5;
      const r0 = R - (big ? 14 : 8);
      g.beginPath();
      g.moveTo(x + Math.sin(a) * r0, y - Math.cos(a) * r0);
      g.lineTo(x + Math.sin(a) * (R - 2), y - Math.cos(a) * (R - 2));
      g.stroke();
      if (big && labels) {
        const t = labels(i);
        if (t !== null) {
          g.fillStyle = '#fff'; g.font = 'bold 14px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
          g.fillText(t, x + Math.sin(a) * (R - 26), y - Math.cos(a) * (R - 26));
        }
      }
    }
  }

  arc(x, y, a0, a1, col, r = R - 4, w = 6) {
    const g = this.g;
    g.strokeStyle = col; g.lineWidth = w;
    g.beginPath(); g.arc(x, y, r, a0 - Math.PI / 2, a1 - Math.PI / 2); g.stroke();
  }

  draw(s) {
    const g = this.g;
    g.fillStyle = '#26292e';
    g.fillRect(0, 0, W, H);
    // rivets / panneau
    g.fillStyle = '#1e2125';
    g.fillRect(8, 8, 520, H - 16);
    g.fillRect(540, 8, 476, H - 16);

    const c1 = 95, c2 = 270, c3 = 445, r1 = 100, r2 = 285;
    // --- Anémomètre (kt)
    {
      const x = c1, y = r1;
      this.bezel(x, y, 'NŒUDS');
      const a = (kt) => (Math.min(kt, 200) / 200) * Math.PI * 1.75 - Math.PI * 0.05;
      this.arc(x, y, a(45), a(85), '#eee', R - 12, 4);
      this.arc(x, y, a(53), a(130), '#2ecc40');
      this.arc(x, y, a(130), a(159), '#f1c40f');
      this.arc(x, y, a(159), a(162), '#e74c3c', R - 4, 8);
      this.ticks(x, y, a(0), a(200), 20, 2, (i) => (i % 4 === 0 ? String(i * 10) : null));
      this.needle(x, y, a(s.ias), R - 10);
    }
    // --- Horizon artificiel
    {
      const x = c2, y = r1;
      this.bezel(x, y);
      g.save();
      g.beginPath(); g.arc(x, y, R - 2, 0, Math.PI * 2); g.clip();
      g.translate(x, y);
      g.rotate(-s.bank);
      const pp = (s.pitch * 180 / Math.PI) * 2.6;
      g.fillStyle = '#3d7fc4'; g.fillRect(-150, -300 + pp, 300, 300);
      g.fillStyle = '#7a5230'; g.fillRect(-150, pp, 300, 300);
      g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(-150, pp); g.lineTo(150, pp); g.stroke();
      g.font = '11px Arial'; g.fillStyle = '#fff'; g.textAlign = 'left';
      for (let d = -30; d <= 30; d += 5) {
        if (!d) continue;
        const yy = pp - d * 2.6;
        const w = d % 10 === 0 ? 28 : 14;
        g.beginPath(); g.moveTo(-w, yy); g.lineTo(w, yy); g.stroke();
        if (d % 10 === 0) g.fillText(String(Math.abs(d)), w + 4, yy + 4);
      }
      g.restore();
      // repère d'inclinaison
      g.save();
      g.translate(x, y);
      g.strokeStyle = '#fff'; g.lineWidth = 2;
      for (const b of [-60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60]) {
        const a = (b * Math.PI) / 180;
        g.beginPath();
        g.moveTo(Math.sin(a) * (R - 14), -Math.cos(a) * (R - 14));
        g.lineTo(Math.sin(a) * (R - 3), -Math.cos(a) * (R - 3));
        g.stroke();
      }
      g.rotate(-s.bank);
      g.fillStyle = '#f39c12';
      g.beginPath(); g.moveTo(0, -R + 15); g.lineTo(-6, -R + 25); g.lineTo(6, -R + 25); g.fill();
      g.restore();
      // maquette avion
      g.strokeStyle = '#f39c12'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(x - 40, y); g.lineTo(x - 14, y); g.lineTo(x - 6, y + 8); g.moveTo(x + 40, y); g.lineTo(x + 14, y); g.lineTo(x + 6, y + 8); g.stroke();
      g.fillStyle = '#f39c12'; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    }
    // --- Altimètre (ft)
    {
      const x = c3, y = r1;
      this.bezel(x, y, 'ALT ft', true);
      const ft = s.altFt;
      this.ticks(x, y, 0, Math.PI * 2 * 0.98, 50, 5, (i) => (i < 50 ? String(i / 5) : null));
      g.fillStyle = '#000'; g.fillRect(x - 30, y + 10, 60, 20);
      g.fillStyle = '#fff'; g.font = 'bold 15px monospace'; g.textAlign = 'center';
      g.fillText(String(Math.round(ft / 10) * 10).padStart(5, ' '), x, y + 25);
      this.needle(x, y, ((ft % 10000) / 10000) * Math.PI * 2, R * 0.5, 7);
      this.needle(x, y, ((ft % 1000) / 1000) * Math.PI * 2, R - 10, 4);
    }
    // --- Indicateur de virage / bille
    {
      const x = c1, y = r2;
      this.bezel(x, y, 'VIRAGE');
      g.save();
      g.translate(x, y);
      // repères taux standard (3°/s)
      for (const a of [-1, 1]) {
        g.save(); g.rotate(a * 0.35);
        g.fillStyle = '#fff'; g.fillRect(a * 52, -2, a * 14, 4);
        g.restore();
      }
      g.fillStyle = '#fff'; g.fillRect(-66, -2, 12, 4); g.fillRect(54, -2, 12, 4);
      const tr = Math.max(-1.6, Math.min(1.6, s.turnRate / 3)) * 0.35;
      g.rotate(tr);
      g.fillStyle = '#fff';
      g.fillRect(-48, -3, 96, 6);
      g.beginPath(); g.arc(0, 0, 8, 0, Math.PI * 2); g.fill();
      g.fillRect(-2, -16, 4, 14);
      g.restore();
      // bille
      g.fillStyle = '#0a0a0a';
      g.fillRect(x - 40, y + 24, 80, 16);
      g.strokeStyle = '#999'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - 10, y + 24); g.lineTo(x - 10, y + 40); g.moveTo(x + 10, y + 24); g.lineTo(x + 10, y + 40); g.stroke();
      const bx = Math.max(-32, Math.min(32, s.slip * 120));
      g.fillStyle = '#eee'; g.beginPath(); g.arc(x + bx, y + 32, 7, 0, Math.PI * 2); g.fill();
    }
    // --- Conservateur de cap
    {
      const x = c2, y = r2;
      this.bezel(x, y);
      g.save();
      g.translate(x, y);
      g.rotate((-s.hdg * Math.PI) / 180);
      g.strokeStyle = '#ddd'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let d = 0; d < 360; d += 5) {
        const a = (d * Math.PI) / 180;
        const big = d % 30 === 0;
        g.lineWidth = d % 10 === 0 ? 2 : 1;
        g.beginPath();
        g.moveTo(Math.sin(a) * (R - (big ? 14 : d % 10 === 0 ? 10 : 6)), -Math.cos(a) * (R - (big ? 14 : d % 10 === 0 ? 10 : 6)));
        g.lineTo(Math.sin(a) * (R - 2), -Math.cos(a) * (R - 2));
        g.stroke();
        if (big) {
          g.save();
          g.rotate(a);
          g.font = 'bold 14px Arial';
          const lab = { 0: 'N', 90: 'E', 180: 'S', 270: 'O' }[d] ?? String(d / 10);
          g.fillStyle = lab.length === 1 && isNaN(+lab) ? '#f39c12' : '#fff';
          g.fillText(lab, 0, -R + 26);
          g.restore();
        }
      }
      if (s.bug !== null && s.bug !== undefined) {
        g.save();
        g.rotate((s.bug * Math.PI) / 180);
        g.fillStyle = '#ff40ff';
        g.fillRect(-6, -R + 1, 12, 8);
        g.restore();
      }
      g.restore();
      g.fillStyle = '#f39c12';
      g.beginPath(); g.moveTo(x, y - 22); g.lineTo(x - 12, y + 16); g.lineTo(x, y + 8); g.lineTo(x + 12, y + 16); g.fill();
      g.beginPath(); g.moveTo(x, y - R + 2); g.lineTo(x - 6, y - R - 8); g.lineTo(x + 6, y - R - 8); g.fill();
    }
    // --- Variomètre (x100 ft/min)
    {
      const x = c3, y = r2;
      this.bezel(x, y, 'x1000 ft/min');
      const a = (fpm) => -Math.PI / 2 + (Math.max(-2000, Math.min(2000, fpm)) / 2000) * Math.PI * 0.9;
      this.ticks(x, y, a(-2000), a(2000), 20, 5, (i) => String(Math.abs(i - 10) / 5));
      this.needle(x, y, a(s.vsFpm), R - 10);
      g.fillStyle = '#aaa'; g.font = '11px Arial'; g.textAlign = 'center';
      g.fillText('MONTÉE', x - 30, y - 24);
      g.fillText('DESC.', x - 30, y + 34);
    }

    // --- Moteur : tours
    {
      const x = 620, y = r1;
      this.bezel(x, y, 'RPM x100');
      const a = (rpm) => -Math.PI * 0.75 + (Math.min(rpm, 3000) / 3000) * Math.PI * 1.5;
      this.arc(x, y, a(2100), a(2700), '#2ecc40');
      this.arc(x, y, a(2700), a(2800), '#e74c3c', R - 4, 8);
      this.ticks(x, y, a(0), a(3000), 30, 5, (i) => String(i));
      this.needle(x, y, a(s.rpm), R - 10);
    }
    // --- Carburant + gaz
    {
      const x = 620, y = r2;
      this.bezel(x, y, 'CARBURANT');
      const a = (f) => -Math.PI * 0.6 + f * Math.PI * 1.2;
      this.arc(x, y, a(0), a(0.12), '#e74c3c');
      this.ticks(x, y, a(0), a(1), 8, 2, (i) => (i === 0 ? 'V' : i === 4 ? '½' : i === 8 ? 'P' : null));
      this.needle(x, y, a(s.fuel / s.fuelCap), R - 10);
      g.fillStyle = '#fff'; g.font = 'bold 14px monospace'; g.textAlign = 'center';
      g.fillText(`${Math.round(s.fuel)} L`, x, y + 24);
    }

    // --- Écran GPS
    {
      const x0 = 720, y0 = 24, w = 284, h = 160;
      g.fillStyle = '#050805'; g.fillRect(x0, y0, w, h);
      g.strokeStyle = '#444'; g.lineWidth = 4; g.strokeRect(x0, y0, w, h);
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      if (s.gps) {
        g.fillStyle = '#4cff6a'; g.font = 'bold 18px monospace';
        g.fillText('GPS', x0 + 10, y0 + 26);
        g.font = 'bold 22px monospace';
        if (s.gps.code) {
          g.fillText(`→ ${s.gps.code}`, x0 + 10, y0 + 58);
          g.font = 'bold 20px monospace';
          g.fillText(`DIST ${s.gps.dist.toFixed(1)} km`, x0 + 10, y0 + 88);
          g.fillText(`CAP  ${String(Math.round(s.gps.brg)).padStart(3, '0')}°`, x0 + 10, y0 + 114);
          g.fillText(`ETE  ${s.gps.ete}`, x0 + 10, y0 + 140);
          // flèche relative
          g.save();
          g.translate(x0 + 235, y0 + 95);
          g.rotate(((s.gps.brg - s.hdg) * Math.PI) / 180);
          g.fillStyle = '#ff40ff';
          g.beginPath(); g.moveTo(0, -34); g.lineTo(-14, 6); g.lineTo(-5, 2); g.lineTo(-5, 30); g.lineTo(5, 30); g.lineTo(5, 2); g.lineTo(14, 6); g.fill();
          g.restore();
        } else {
          g.font = '16px monospace';
          g.fillText('Aucune destination', x0 + 10, y0 + 62);
          g.fillText(`Proche: ${s.gps.near}`, x0 + 10, y0 + 90);
        }
        g.fillStyle = '#4cff6a'; g.font = '14px monospace';
        g.fillText(`GS ${Math.round(s.gs)} kt`, x0 + 170, y0 + 26);
      } else {
        g.fillStyle = '#244'; g.font = 'bold 18px monospace';
        g.fillText('GPS NON INSTALLÉ', x0 + 50, y0 + 88);
      }
    }
    // --- Voyants
    {
      const lights = [
        ['DÉCROCH.', s.stall, '#ff3b30'],
        ['FREIN PARK', s.park, '#ffcc00'],
        ['MOTEUR', !s.engineOn, '#ff3b30'],
        ['CARB BAS', s.fuel < s.fuelCap * 0.12, '#ffcc00'],
        ['SURCHARGE', s.overweight, '#ff3b30'],
        [s.ap ? `AP ${s.ap}` : 'AP', !!s.ap, '#4cff6a'],
      ];
      lights.forEach(([lab, on, col], i) => {
        const x = 720 + (i % 3) * 96, y = 198 + Math.floor(i / 3) * 40;
        g.fillStyle = on ? col : '#2a2a2a';
        g.fillRect(x, y, 90, 32);
        g.fillStyle = on ? '#000' : '#666';
        g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(lab, x + 45, y + 17);
      });
      // volets / trim / gaz
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#ddd'; g.font = 'bold 14px Arial';
      g.fillText(`VOLETS ${['0', '10°', '20°', '30°'][Math.round(s.flaps)]}`, 722, 302);
      g.fillText('TRIM', 722, 330);
      g.fillStyle = '#111'; g.fillRect(770, 320, 80, 12);
      g.fillStyle = '#f39c12'; g.fillRect(808 + s.trim * 38, 318, 5, 16);
      g.fillStyle = '#ddd';
      g.fillText(`GAZ ${Math.round(s.throttle * 100)}%`, 722, 360);
      g.fillText(`FRET ${Math.round(s.cargoKg)} kg`, 870, 302);
      g.fillText(`MOT ${Math.round(s.health.engine)}%`, 870, 330);
      g.fillText(`CELL ${Math.round(s.health.airframe)}%`, 870, 360);
    }
  }
}
