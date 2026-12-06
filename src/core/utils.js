export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const DEG = Math.PI / 180;
export const RAD = 180 / Math.PI;

// Rapproche v de target à la vitesse rate (unités / s)
export function approach(v, target, rate, dt) {
  const d = target - v;
  const s = rate * dt;
  return Math.abs(d) <= s ? target : v + Math.sign(d) * s;
}

export function wrapDeg(a) {
  a %= 360;
  return a < 0 ? a + 360 : a;
}

// Cap compas (0 = nord = -Z, 90 = est = +X) d'un vecteur (x, z)
export function headingOf(x, z) {
  return wrapDeg(Math.atan2(x, -z) * RAD);
}

export function fmtMoney(v) {
  const s = Math.round(v).toLocaleString('fr-FR');
  return `${s} $`;
}

export function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}
