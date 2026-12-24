import test from "node:test";
import assert from "node:assert/strict";
import {
  cameraState,
  groups,
  makeDesk,
  makeSite,
  makeMotion,
} from "../src/behavior.js";
import { Session, periods, csvPeriods, csv, kinds } from "../src/core.js";
function pose(x, y = 100, degrees = 0) {
  const p = Array.from({ length: 17 }, () => ({ x, y, q: 1 }));
  for (const i of [11, 12])
    p[i] = {
      x: x + 100 * Math.sin((degrees * Math.PI) / 180),
      y: y + 100 * Math.cos((degrees * Math.PI) / 180),
      q: 1,
    };
  return p;
}
test("a reach needs two visible bodies and tolerates swapped outputs", () => {
  const site = makeSite(),
    a = pose(50),
    b = pose(180);
  site([a, b], 0);
  const c = pose(50);
  c[9].x = 155;
  const r = site([b, c], 0.1);
  assert.equal(r.found.reach.start, 0);
  const s = new Session({ scene: "site", zone: "Площадка" });
  s.step(0.1, r.found, true, true);
  assert.equal(s.events[0].score, null);
  assert.match(csv(s), /Взмах/);
  assert.deepEqual(site([c], 0.2).found, {});
  assert.deepEqual(site([a, b], 0.3).found, {});
  assert.deepEqual(site([b, c], 0.8).found, {});
});
test("rapid descent followed by stillness differs from static bending", () => {
  for (const lowering of [true, false]) {
    const site = makeSite(),
      s = new Session({ scene: "site" });
    for (let i = 0; i < 50; i++) {
      const frac = lowering ? Math.min(1, i / 6) : 1;
      const a = site([pose(100, 100 + 125 * frac, 80 * frac)], i / 10);
      s.step(i / 10, a.found, true);
    }
    assert.equal(s.events.filter((e) => e.k === "drop").length, +lowering);
    assert.equal(s.events.find((e) => e.k === "still").sequence, lowering);
    assert.equal(s.events.find((e) => e.k === "bend").priority, "Обычный");
  }
});
test("global light and motion without a visible person cannot trigger bursts", () => {
  for (const kind of ["motion", "light", "empty"]) {
    const motion = makeMotion();
    let last;
    for (let i = 0; i <= 3; i++)
      last = motion(
        Array.from({ length: 100 }, (_, j) =>
          i % 2 && (kind === "light" || j < 10) ? 90 : 0,
        ),
        i / 10,
        kind !== "empty",
      );
    assert.equal(!!last, kind === "motion");
  }
});
function face(height = 8, mouth = 4) {
  const p = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  for (const [i, x, y = 0] of [
    [33, -60],
    [133, -30],
    [362, 30],
    [263, 60],
    [61, -20],
    [291, 20],
    [14, 0, mouth],
    [159, 0, height],
    [158, 0, height],
    [385, 0, height],
    [386, 0, height],
  ])
    p[i] = { x: 0.5 + x / 500, y: 0.5 + y / 500 };
  return p;
}
test("calibration, interrupted blink, prolonged bilateral narrowing and mouth opening", () => {
  const desk = makeDesk(),
    s = new Session({ scene: "desk" });
  for (let i = 0; i <= 80; i++) {
    const a = desk(
      i === 27 ? [] : [face(i > 21 && i < 42 ? 2 : 8, i > 55 ? 22 : 4)],
      i / 10,
      500,
      500,
    );
    if (i < 20 || i === 27) assert.equal(a.person, false);
    s.step(i / 10, a.found, a.person);
  }
  assert.deepEqual(
    s.events.map((e) => e.k),
    ["closed", "mouth"],
  );
  assert.equal(s.events[0].start, 2.8);
  assert.equal(periods(s)[0].share, null);
  assert.equal(desk([face()], 9, 160, 160).person, false);
  assert.ok(!JSON.stringify(s).includes("markers"));
});
test("measurement gaps and period boundary are counted once", () => {
  const s = new Session({ scene: "desk" });
  for (let i = 0; i <= 311; i++)
    s.step(i / 10, i >= 290 ? { closed: { why: "demo" } } : {}, true);
  s.step(35, {}, false);
  const a = periods(s);
  assert.equal(a.length, 2);
  assert.equal(a[0].seen, 30);
  assert.ok(Math.abs(a[1].seen - 1.1) < 1e-6);
  assert.equal(a[0].events + a[1].events, 1);
  assert.equal(a[0].closed, 1);
  assert.equal(a[1].share, null);
  assert.match(csvPeriods(s), /30;35.00;1.10;1.10;;0/);
});
test("every event is accessible through one filter", () => {
  assert.deepEqual(
    groups.flatMap((g) => g.keys).sort(),
    Object.keys(kinds).sort(),
  );
});
test("two people interrupt face calibration and single-person tracking", () => {
  const desk = makeDesk();
  for (let i = 0; i < 22; i++) desk([face()], i / 10, 500, 500);
  assert.equal(desk([face()], 2.2, 500, 500).person, true);
  assert.equal(desk([face(), face()], 2.3, 500, 500).person, false);
  assert.equal(desk([face()], 2.4, 500, 500).person, false);
  assert.equal(cameraState([pose(5), pose(150)], [face()]).faceInput.length, 0);
  assert.equal(cameraState([pose(5)], [face(), face()]).postureInput.length, 0);
  assert.equal(cameraState([pose(10)], [face()]).multiple, false);
  const s = new Session({ scene: "all", dwell: 0.3, gap: 1.6 });
  for (let i = 0; i < 21; i++)
    s.step(i / 10, i === 10 ? {} : { phone: { score: 0.8 } }, true, i === 10);
  assert.equal(s.events.length, 2);
});
test("observability overlaps without double counting, face share ignores pose-only views", () => {
  const s = new Session({ scene: "all", dwell: 0.3, gap: 1.6 });
  for (let i = 0; i <= 600; i++) {
    const valid = i <= 120;
    const found = {
      ...(i <= 20 && { closed: { why: "eye" } }),
      ...(i >= 40 && i <= 58 && { mouth: { why: "yawn" } }),
      ...(i >= 300 && i <= 326 && { bend: { why: "posture" } }),
    };
    s.step(i / 10, found, true, i >= 140 && i < 190, valid);
  }
  assert.equal(s.observed, 60);
  assert.equal(s.seen, 60);
  assert.equal(s.faceTime, 12);
  assert.equal(s.closedTime, 2);
  const rows = periods(s);
  assert.equal(rows[0].share, 2 / 12);
  assert.equal(rows[0].closures, 1);
  assert.equal(rows[0].yawns, 1);
  assert.equal(rows[1].share, null);
  assert.equal(rows[1].events, 1);
  assert.match(csvPeriods(s), /12.00;2.00;16.7;1;1;2/);
  s.events[1].status = "rejected";
  assert.equal(periods(s)[0].yawns, 0);
  assert.equal(periods(s)[0].events, 1);
});
