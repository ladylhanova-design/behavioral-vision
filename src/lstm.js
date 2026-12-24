// PyTorch gate order: input, forget, cell, output. CSV coordinates are y,x,score.
const dot = (w, x) => {
  let r = 0;
  for (let i = 0; i < x.length; i++) r += x[i] * w[i];
  return r;
};
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
function layer(seq, w, id) {
  const [a, b, u, v] = [
    "weight_ih_l0",
    "weight_hh_l0",
    "bias_ih_l0",
    "bias_hh_l0",
  ].map((k) => w[id + "." + k]);
  const n = b[0].length,
    c = new Float32Array(n);
  let h = new Float32Array(n);
  return seq.map((x) => {
    const g = a.map((row, i) => dot(row, x) + dot(b[i], h) + u[i] + v[i]);
    for (let i = 0; i < n; i++) {
      c[i] = sigmoid(g[i + n]) * c[i] + sigmoid(g[i]) * Math.tanh(g[i + 2 * n]);
      h[i] = sigmoid(g[i + 3 * n]) * Math.tanh(c[i]);
    }
    return h.slice();
  });
}
export function classify(seq, w) {
  const scale =
    seq.reduce((v, p) => v + Math.hypot(p[5].x - p[6].x, p[5].y - p[6].y), 0) /
      seq.length +
    0.0001;
  const clip = (x) => Math.max(-3, Math.min(3, x / scale));
  const X = seq.map((p) =>
    p.flatMap(({ x, y, q }) => [
      clip(y - (p[11].y + p[12].y) / 2),
      clip(x - (p[11].x + p[12].x) / 2),
      q,
    ]),
  );
  const h = layer(layer(X, w, "a"), w, "b").at(-1);
  const dense = (x, k) =>
    w["head." + k + ".weight"].map(
      (row, i) => dot(row, x) + w["head." + k + ".bias"][i],
    );
  const y = dense(
    dense(h, 1).map((z) => Math.max(0, z)),
    3,
  );
  const best = Math.max(...y);
  return {
    i: y.indexOf(best),
    score: 1 / y.reduce((s, z) => s + Math.exp(z - best), 0),
  };
}
