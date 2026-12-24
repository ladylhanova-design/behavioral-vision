import { distance as dist, mid } from "./core.js";
// Groups are filters on the same timeline. Older archives retain their original scope.
export const groups = [
  {
    id: "attention",
    title: "Признаки возможной сонливости",
    hint: "Движения век и признаки зевоты",
    keys: ["closed", "mouth"],
  },
  {
    id: "posture",
    title: "Изменения позы",
    hint: "Наклоны, неподвижность и падения",
    keys: ["drop", "still", "bend", "fall"],
  },
  {
    id: "activity",
    title: "Двигательная активность",
    hint: "Резкие движения и жестикуляция",
    keys: ["burst", "force", "motion"],
  },
  {
    id: "interaction",
    title: "Взаимодействие людей",
    hint: "Движения рук вблизи другого человека",
    keys: ["reach"],
  },
  {
    id: "actions",
    title: "Повседневные действия",
    hint: "Телефон, жесты у лица и приём пищи",
    keys: ["phone", "gesture", "drink", "eat", "posePhone"],
  },
];
export const scopes = {
  all: groups.flatMap((g) => g.keys),
  desk: ["closed", "mouth"],
  site: ["reach", "burst", "drop", "still", "bend"],
  solo: [
    "phone",
    "gesture",
    "fall",
    "drink",
    "eat",
    "force",
    "motion",
    "posePhone",
  ],
};
export function cameraState(poses, faces) {
  const multiple = poses.length > 1 || faces.length > 1;
  return {
    multiple,
    faceInput: multiple ? [] : faces,
    postureInput: faces.length > 1 && poses.length < 2 ? [] : poses,
  };
}
export function posePoints(a, w, h) {
  return [0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map(
    (j) => ({ x: a[j].x * w, y: a[j].y * h, q: a[j].visibility }),
  );
}
function body(p) {
  const shoulder = mid(p[5], p[6]),
    hip = mid(p[11], p[12]),
    size = dist(shoulder, hip),
    center = mid(shoulder, hip);
  if (size < 28 || ![5, 6, 11, 12].every((i) => p[i].q >= 0.45)) return;
  const tilt =
    (Math.atan2(Math.abs(hip.x - shoulder.x), hip.y - shoulder.y) * 180) /
    Math.PI;
  return { p, shoulder, hip, size, center, tilt };
}
// Only adjacent frames are associated. Refuse ambiguous crossings.
function associate(now, old) {
  if (now.length !== old.length || !now.length) return;
  const cost = (a, b) => dist(a.center, b.center) / a.size;
  let matched = old;
  if (now.length === 2) {
    const direct = cost(now[0], old[0]) + cost(now[1], old[1]),
      reverse = cost(now[0], old[1]) + cost(now[1], old[0]);
    if (Math.abs(direct - reverse) < 0.25) return;
    if (reverse < direct) matched = [old[1], old[0]];
  }
  if (
    now.some(
      (a, i) =>
        cost(a, matched[i]) > 0.85 ||
        Math.abs(matched[i].size / a.size - 1) > 0.38,
    )
  )
    return;
  return matched;
}
function fastReach(a, b, prev, dt) {
  for (const i of [9, 10]) {
    const hand = a.p[i],
      old = prev.p[i];
    if (Math.min(hand.q, old.q) < 0.5) continue;
    const movement =
      Math.hypot(
        hand.x - old.x - a.shoulder.x + prev.shoulder.x,
        hand.y - old.y - a.shoulder.y + prev.shoulder.y,
      ) / a.size;
    if (movement < 0.28 || movement / dt < 2.5) continue;
    const targets = [b.shoulder, b.center];
    if (b.p[0].q > 0.55) targets.push(b.p[0]);
    if (
      targets.some(
        (x) =>
          dist(x, hand) < 0.64 * b.size &&
          dist(x, old) - dist(x, hand) > 0.2 * a.size,
      )
    )
      return true;
  }
  return false;
}
export function makeSite() {
  let old = [],
    last = -1,
    history = [],
    lowered = -Infinity,
    anchor;
  return (poses, t) => {
    const now = poses.map(body).filter(Boolean),
      dt = t - last,
      found = {};
    const matched = dt > 0 && dt <= 0.35 && associate(now, old);
    if (!matched || now.length !== 1 || poses.length !== 1) {
      history = [];
      anchor = null;
      lowered = -Infinity;
    }
    if (now.length === 2 && matched) {
      if (now.some((a, i) => fastReach(a, now[1 - i], matched[i], dt))) {
        found.reach = {
          start: last,
          why: "Кисть быстро приблизилась к голове или корпусу второго участника в кадре",
        };
      }
    }
    if (now.length === 1 && poses.length === 1) {
      const a = now[0];
      history = history.filter((b) => t - b.t <= 1);
      if (a.tilt > 50)
        found.bend = {
          why: "Корпус отклонён от вертикали больше чем на 50° в плоскости кадра",
        };
      const from = history.find(
        (b) =>
          b.tilt < 30 &&
          a.tilt > 55 &&
          a.shoulder.y - b.shoulder.y > 0.75 * b.size &&
          a.hip.y - b.hip.y > 0.2 * b.size,
      );
      if (a.tilt < 50) lowered = -Infinity;
      if (from) lowered = t;
      if (from)
        found.drop = {
          start: from.t,
          why: "Плечи и таз быстро опустились, корпус приблизился к горизонтали",
        };
      if (a.tilt < 65) anchor = null;
      else if (
        !anchor ||
        Math.max(dist(a.shoulder, anchor.shoulder), dist(a.hip, anchor.hip)) >
          0.16 * a.size
      )
        anchor = a;
      else
        found.still = {
          sequence: t - lowered <= 5,
          why:
            t - lowered <= 5
              ? "После быстрого снижения корпуса плечи и таз почти не смещались не менее 3 с"
              : "При наклоне от 65° плечи и таз почти не смещаются в кадре",
        };
      history.push({ ...a, t });
    }
    old = now;
    last = t;
    return {
      people: now.map((a) => a.p),
      person: now.length > 0,
      found,
      pair: now.length === 2,
      detail:
        now.length === 2
          ? "Две позы видны"
          : now.length === 1 && poses.length === 1
            ? "Наклон корпуса · " + Math.round(now[0].tilt) + "°"
            : now.length
              ? "Второй силуэт перекрыт"
              : "Корпус не виден",
    };
  };
}
// All ratios use image pixels. No image, facial geometry or reference value is archived.
export function makeDesk() {
  let lastUsable = -Infinity,
    samples = [],
    base,
    last = -1;
  return (faces, t, w, h) => {
    const dt = t - last;
    last = t;
    if (t - lastUsable > 1.5 || faces.length > 1) base = undefined;
    const empty = (detail) => {
      if (!base) samples = [];
      return { person: false, found: {}, detail };
    };
    if (faces.length !== 1)
      return empty(faces.length ? "В кадре несколько лиц" : "Лицо не видно");
    const p = faces[0].map((a) => ({ x: a.x * w, y: a.y * h }));
    const d = (i, j) => dist(p[i], p[j]),
      span = d(33, 263);
    if (
      span < 80 ||
      Math.min(d(33, 133), d(362, 263)) < 18 ||
      Math.abs(d(1, 33) - d(1, 263)) > 0.22 * span ||
      Math.abs(p[33].y - p[263].y) > 0.25 * span
    )
      return empty("Посмотрите прямо, ближе к камере");
    lastUsable = t;
    const l = (d(159, 145) + d(158, 153)) / (2 * d(33, 133)),
      r = (d(386, 374) + d(385, 380)) / (2 * d(362, 263));
    const markers = [
      33, 133, 159, 145, 362, 263, 386, 374, 13, 14, 61, 291,
    ].map((i) => p[i]);
    const found = {};
    if (!base) {
      if (dt > 0.3 || Math.min(l, r) < 0.13) samples = [];
      if (Math.min(l, r) >= 0.13) samples.push({ t, l, r });
      if (samples.length >= 10 && t - samples[0].t >= 2) {
        const median = (k) =>
          samples.map((x) => x[k]).sort((a, b) => a - b)[
            Math.floor(samples.length / 2)
          ];
        base = [median("l"), median("r")];
        samples = [];
      } else
        return {
          person: false,
          markers,
          found,
          detail: "Калибровка · смотрите прямо, глаза открыты",
        };
    }
    if (l < base[0] * 0.55 && r < base[1] * 0.55)
      found.closed = {
        why: "Раскрытие обоих глаз ниже 55% от исходного уровня не менее 0,8 с",
      };
    if (d(13, 14) > 0.48 * d(61, 291))
      found.mouth = {
        why: "Устойчивое раскрытие рта от 1,5 с. Проверьте, не говорил ли участник",
      };
    return {
      person: true,
      markers,
      found,
      detail:
        "Раскрытие глаз · " +
        Math.round(50 * (l / base[0] + r / base[1])) +
        "% от исходного",
    };
  };
}

// A burst of image motion is a scene-level prompt for review. No action label.
export function makeMotion() {
  let last = -1,
    previous,
    recent = [],
    visible = -Infinity;
  return (gray, t, person) => {
    if (person) visible = t;
    const dt = t - last;
    last = t;
    const old = previous;
    previous = gray;
    if (!old || dt > 0.23 || dt < 0.065) {
      recent = [];
      return;
    }
    let mean = 0,
      changed = 0;
    for (let i = 0; i < gray.length; i++) mean += gray[i] - old[i];
    mean /= gray.length;
    for (let i = 0; i < gray.length; i++)
      if (Math.abs(gray[i] - old[i] - mean) > 24) changed++;
    const ratio = changed / gray.length;
    if (ratio > 0.45 || Math.abs(mean) > 20) {
      recent = [];
      return;
    }
    recent = recent.filter((a) => t - a.t <= 0.401);
    if (ratio >= 0.08 && t - visible <= 0.5) recent.push({ t, start: t - dt });
    if (recent.length >= 3 && recent.at(-1).t === t)
      return {
        start: recent[0].start,
        why: "Заметное движение в кадре при видимом человеке или сразу после потери позы",
      };
  };
}
