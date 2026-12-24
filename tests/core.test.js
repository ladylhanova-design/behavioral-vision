import test from "node:test";
import assert from "node:assert/strict";
import { Session, stats, signals, csv } from "../src/core.js";
import { features, nearest } from "../src/gait.js";
const config = { gap: 1.6, dwell: 0.65, zone: "Зона ограничения" };
const hit = { phone: { score: 0.8, why: "test" } };
test("short, intermittent and sustained signals", () => {
  const s = new Session(config);
  for (let i = 0; i < 100; i++)
    s.step(
      i / 10,
      i < 4 || (i >= 20 && i < 50) || (i >= 58 && i < 70) || i >= 90 ? hit : {},
      true,
    );
  assert.equal(stats(s, "phone").count, 2);
  assert.equal(s.events[0].start, 2);
  assert.equal(s.events[0].end, 6.9);
  assert.equal(s.events[0].priority, "Обычный");
  assert.equal(stats(s, "phone").freq, null);
  s.step(120, {}, false);
  assert.equal(stats(s, "phone").freq, 60);
  s.events[0].status = "rejected";
  assert.equal(stats(s, "phone").count, 1);
  assert.match(csv(s), /Отклонено/);
});
test("hand alone cannot confirm a phone", () => {
  const p = Array.from({ length: 17 }, () => ({ x: 1, y: 1, q: 0.95 }));
  assert.ok(signals(p, [], null, 0.85).gesture);
  assert.ok(!signals(p, [], null, 0.85).phone);
  assert.ok(!signals(p, [{ x: 350, y: 60, w: 25, h: 50 }], null, 0.85).phone);
  assert.ok(
    signals(p, [{ x: 2, y: 6, w: 25, h: 50, score: 0.6 }], null, 0.85).phone,
  );
});
test("gait quality and ranking", () => {
  assert.equal(features([]), undefined);
  assert.equal(features(Array(36).fill([0, 0, 0, 0, 0])), undefined);
  assert.equal(
    nearest(
      [0, 0],
      [
        [1, 1],
        [0, 0],
      ],
    )[0].i,
    1,
  );
});
test("gesture bridges occlusion but cannot create or prolong a phone event alone", () => {
  const s = new Session(config),
    gesture = { gesture: { score: 0.65, why: "test" } };
  for (let j = 0; j <= 120; j++)
    s.step(
      j / 10,
      { ...gesture, ...(j < 16 || (j >= 90 && j <= 106) ? hit : {}) },
      true,
    );
  assert.equal(s.baseCount, 2);
  assert.equal(stats(s, "phone").count, 1);
  assert.equal(s.events.find((e) => e.k === "phone").end, 10.6);
  for (let j = 121; j <= 160; j++) s.step(j / 10, j < 145 ? {} : hit, true);
  assert.equal(stats(s, "phone").count, 2);
});
test("unseen phone expires even when the hand remains up", () => {
  const s = new Session(config);
  for (let j = 0; j < 175; j++)
    s.step(
      j / 10,
      { gesture: hit.phone, ...(j < 11 || j > 148 ? hit : {}) },
      true,
    );
  assert.equal(stats(s, "phone").count, 2);
});
