import { makeMotion, makeSite } from "../src/behavior.js";
import { Session } from "../src/core.js";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const totals = {};
let count = 0;
for (const file of readdirSync(dir).sort()) {
  const match = /^(non-violent|violent)_cam1_(\d+)\.mp4\.poses\.json$/.exec(
    file,
  );
  if (!match) continue;
  if (
    Number(match[2]) < Number(process.argv[3] || 1) ||
    Number(match[2]) > Number(process.argv[4] || 24)
  )
    continue;
  const key = match[1],
    motion = makeMotion();
  const gray =
    process.argv[5] === "burst"
      ? JSON.parse(readFileSync(join(dir, file + ".gray.json")))
      : null;
  const frames = JSON.parse(readFileSync(join(dir, file)));
  const s = new Session({ scene: "site", zone: "Площадка" }),
    analyze = makeSite();
  frames.forEach((frame, i) => {
    const a = analyze(frame, i / 10);
    if (gray) {
      const burst = motion(gray[i], i / 10, a.person);
      if (burst) a.found.burst = burst;
    }
    s.step(i / 10, a.found, a.person, a.pair);
  });
  const events = s.events.filter((e) => e.k === (process.argv[5] || "reach"));
  const row = (totals[key] ??= {
    clips: 0,
    flagged: 0,
    noPair: 0,
    visible: 0,
    seconds: 0,
  });
  row.clips++;
  row.flagged += Number(!!events.length);
  row.noPair += Number(!s.paired);
  row.visible += s.paired;
  row.seconds += s.time;
  count++;
  console.log(file, s.time, s.paired.toFixed(1), events.length);
}
if (!count) throw Error("No AIRTLab cam1 clips");
console.table(totals);
