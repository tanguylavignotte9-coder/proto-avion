// Sons procéduraux (Web Audio) : moteur, vent, alarme de décrochage, bips d'interface
export class Audio {
  constructor() {
    this.ctx = null;
    this.ready = false;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(ctx.destination);

    // moteur
    this.engGain = ctx.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = ctx.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 600;
    this.engFilter.Q.value = 2;
    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'square';
    const g2 = ctx.createGain();
    g2.gain.value = 0.35;
    this.osc1.connect(this.engFilter);
    this.osc2.connect(g2).connect(this.engFilter);
    this.engFilter.connect(this.engGain).connect(this.master);
    this.osc1.start();
    this.osc2.start();

    // bruit (vent)
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) { last = last * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = last * 6; }
    this.noise = ctx.createBufferSource();
    this.noise.buffer = buf;
    this.noise.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 500;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.noise.connect(this.windFilter).connect(this.windGain).connect(this.master);
    this.noise.start();

    // klaxon de décrochage
    this.horn = ctx.createOscillator();
    this.horn.type = 'square';
    this.horn.frequency.value = 420;
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    const hf = ctx.createBiquadFilter();
    hf.type = 'lowpass';
    hf.frequency.value = 1500;
    this.horn.connect(hf).connect(this.hornGain).connect(this.master);
    this.horn.start();
    this.ready = true;
  }

  update(s) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    const rpm = s.rpm;
    const f = Math.max(8, (rpm / 60) * 2);
    this.osc1.frequency.setTargetAtTime(f, t, 0.05);
    this.osc2.frequency.setTargetAtTime(f * 2.01, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(250 + rpm * 0.35 + s.throttle * 500, t, 0.1);
    const eg = rpm < 50 ? 0 : (0.05 + 0.13 * Math.min(1, rpm / 2600)) * (s.inside ? 0.8 : 1) * s.volume;
    this.engGain.gain.setTargetAtTime(eg, t, 0.08);
    const v = s.airspeed;
    this.windGain.gain.setTargetAtTime(Math.min(0.5, v * v * 0.00004) * s.volume, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(300 + v * 12, t, 0.2);
    this.hornGain.gain.setTargetAtTime(s.stall ? 0.07 * s.volume : 0, t, 0.03);
  }

  beep(freq = 880, dur = 0.08, vol = 0.12) {
    if (!this.ready) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.frequency.value = freq;
    g.gain.value = vol;
    o.connect(g).connect(this.master);
    const t = this.ctx.currentTime;
    g.gain.setTargetAtTime(0, t + dur * 0.6, dur * 0.2);
    o.start(t);
    o.stop(t + dur + 0.1);
  }

  thud(vol = 0.3) {
    if (!this.ready) return;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, this.ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(40, this.ctx.currentTime + 0.25);
    g.gain.setValueAtTime(vol, this.ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.3);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(this.ctx.currentTime + 0.35);
  }
}
