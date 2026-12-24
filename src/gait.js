import { distance } from "./core.js";
function knee(a, b, c) {
  const cos =
    ((a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y)) /
    Math.max(0.001, distance(a, b) * distance(b, c));
  return Math.acos(Math.min(1, Math.max(-1, cos))) / Math.PI;
}
export function collect(p) {
  if (p.slice(11).some((a) => a.q < 0.28)) return;
  const leg =
    (distance(p[11], p[13]) +
      distance(p[13], p[15]) +
      distance(p[12], p[14]) +
      distance(p[14], p[16])) /
    2;
  if (leg < 30) return;
  const l = knee(p[11], p[13], p[15]),
    r = knee(p[12], p[14], p[16]);
  return [
    l,
    r,
    Math.abs(l - r),
    distance(p[15], p[16]) / leg,
    distance(p[13], p[14]) / leg,
  ];
}
export function features(seq) {
  if (seq.length < 25) return;
  const out = [];
  for (let k = 0; k < 5; k++) {
    const a = seq.map((r) => r[k]),
      avg = a.reduce((s, n) => s + n, 0) / a.length;
    const sd = Math.sqrt(a.reduce((s, n) => s + (n - avg) ** 2, 0) / a.length);
    if (k === 3 && sd < 0.065) return;
    out.push(
      avg,
      sd,
      Math.max(...a) - Math.min(...a),
      a.slice(1).reduce((s, n, i) => s + Math.abs(n - a[i]), 0) /
        (a.length - 1),
    );
  }
  return out;
}
export function nearest(x, base) {
  return base
    .map((b, i) => ({
      i,
      d: Math.sqrt(x.reduce((s, v, j) => s + (v - b[j]) ** 2, 0) / x.length),
    }))
    .sort((a, b) => a.d - b.d);
}
