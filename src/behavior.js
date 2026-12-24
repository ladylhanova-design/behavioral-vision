import { distance as dist, mid } from "./core.js";
// Filters share one observation stream. No scene selection or person identity.
export const groups = [
  {
    id: "risk",
    title: "Падение или неподвижность",
    hint: "Резкий наклон или длительная пауза",
    keys: ["drop", "fall", "still"],
  },
  {
    id: "interaction",
    title: "Возможный конфликт",
    hint: "Сближение и резкие взмахи рук",
    keys: ["conflict"],
  },
  {
    id: "attention",
    title: "Признаки утомления",
    hint: "Долгое прикрытие век или зевота",
    keys: ["closed", "mouth"],
  },
  {
    id: "activity",
    title: "Резкие движения",
    hint: "Взмахи, рывки и всплески активности",
    keys: ["burst", "reach", "force", "motion"],
  },
  {
    id: "device",
    title: "Телефон у руки",
    hint: "Телефон виден рядом с кистью",
    keys: ["phone"],
  },
  {
    id: "actions",
    title: "Другие действия",
    hint: "Наклоны, жесты и приём пищи",
    keys: ["bend", "gesture", "drink", "eat", "posePhone"],
  },
];
export const keys = groups.flatMap((g) => g.keys);

// Short-lived spatial association. Only unambiguous mutual neighbours inherit history.
export function makeTracks(prefix, limit = 0.35) {
  let old = [],
    next = 0,
    last = -Infinity;
  return (now, t) => {
    if (t - last > limit || t <= last) old = [];
    last = t;
    const nearest = (a, list) => {
      const candidates = list
        .map((b) => ({ b, cost: dist(a.center, b.center) / a.size }))
        .filter(
          ({ b, cost }) =>
            cost <= 0.85 && Math.abs(b.size / a.size - 1) <= 0.38,
        )
        .sort((a, b) => a.cost - b.cost);
      if (
        candidates.length > 1 &&
        candidates[1].cost - candidates[0].cost < 0.25
      )
        return;
      return candidates[0]?.b;
    };
    for (const a of now) {
      const b = nearest(a, old);
      a.state = b && nearest(b, now) === a ? b.state : { id: prefix + ++next };
    }
    old = now;
    return now;
  };
}
export function mergeEvidence(target, found, id) {
  for (const [k, item] of Object.entries(found)) {
    const entry = id ? { ...item, track: id } : item;
    target[k] = target[k] ? [target[k], entry].flat() : entry;
  }
  return target;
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
export function makeBodyAnalyzer() {
  let old = [],
    last = -1,
    closeMotion = -Infinity,
    approach = -Infinity,
    previousReach = -Infinity,
    previousHit = -Infinity;
  const tracks = makeTracks("body");
  return (poses, t) => {
    const now = tracks(poses.map(body).filter(Boolean), t),
      dt = t - last,
      found = {};
    const matched = dt > 0 && dt <= 0.35 && associate(now, old);
    if (now.length === 2 && matched) {
      // Fast arm motion near the other upper body while the rest of the image moves.
      const close = now.some((a, i) => {
        const b = now[1 - i];
        return [7, 8, 9, 10].some((j) => {
          const current = a.p[j],
            prev = matched[i].p[j];
          if (Math.min(current.q, prev.q) < 0.5) return false;
          const speed =
            Math.hypot(
              current.x - prev.x - a.shoulder.x + matched[i].shoulder.x,
              current.y - prev.y - a.shoulder.y + matched[i].shoulder.y,
            ) /
            (a.size * dt);
          return (
            speed > 2 &&
            Math.min(dist(current, b.shoulder), dist(current, b.center)) <
              0.9 * b.size
          );
        });
      });
      if (close) closeMotion = t;
      const gap = dist(now[0].center, now[1].center);
      const before = dist(matched[0].center, matched[1].center);
      const size = (now[0].size + now[1].size) / 2;
      const lateral =
        Math.abs(matched[0].center.x - matched[1].center.x) -
        Math.abs(now[0].center.x - now[1].center.x);
      if (
        gap < 1.6 * size &&
        Math.min(lateral, before - gap) / (size * dt) > 1.2
      )
        approach = t;
    }
    if (now.length === 2 && matched) {
      if (now.some((a, i) => fastReach(a, now[1 - i], matched[i], dt))) {
        found.reach = {
          start: last,
          why: "Кисть быстро приблизилась к голове или корпусу другого человека",
        };
        if (t - previousHit >= 0.4) {
          if (t - previousReach <= 2)
            found.conflict = {
              start: previousReach,
              why: "За 2 с замечено несколько взмахов рядом с другим человеком",
            };
          previousReach = t;
        }
        previousHit = t;
      }
    } else {
      previousReach = -Infinity;
      previousHit = -Infinity;
    }
    for (const a of now) {
      let { history = [], anchor, lowered = -Infinity } = a.state;
      const local = {};
      history = history.filter((b) => t - b.t <= 1);
      if (a.tilt > 50)
        local.bend = {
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
        local.drop = {
          start: from.t,
          why: "Плечи и таз быстро опустились, корпус приблизился к горизонтали",
        };
      if (a.tilt < 65) anchor = null;
      else if (
        !anchor ||
        Math.max(dist(a.shoulder, anchor.shoulder), dist(a.hip, anchor.hip)) >
          0.16 * a.size
      )
        anchor = { hip: a.hip, shoulder: a.shoulder };
      else
        local.still = {
          sequence: t - lowered <= 5,
          why:
            t - lowered <= 5
              ? "После быстрого снижения корпуса плечи и таз почти не смещались не менее 3 с"
              : "При наклоне от 65° плечи и таз почти не смещаются в кадре",
        };
      mergeEvidence(found, local, a.state.id);
      Object.assign(a.state, { history, anchor, lowered });
      history.push({
        tilt: a.tilt,
        shoulder: a.shoulder,
        hip: a.hip,
        size: a.size,
        t,
      });
    }
    old = now;
    last = t;
    return {
      closeMotion,
      approach,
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
function calibrateFace() {
  let lastUsable = -Infinity,
    samples = [],
    base;
  return (landmarks, t, w, h) => {
    if (t - lastUsable > 1.5) base = undefined;
    const p = landmarks.map((a) => ({ x: a.x * w, y: a.y * h }));
    const d = (i, j) => dist(p[i], p[j]),
      span = d(33, 263);
    if (
      span < 80 ||
      Math.min(d(33, 133), d(362, 263)) < 18 ||
      Math.abs(d(1, 33) - d(1, 263)) > 0.22 * span ||
      Math.abs(p[33].y - p[263].y) > 0.25 * span
    )
      return {
        person: false,
        found: {},
        detail: "Для измерения нужен чёткий вид лица",
      };
    lastUsable = t;
    const l = (d(159, 145) + d(158, 153)) / (2 * d(33, 133)),
      r = (d(386, 374) + d(385, 380)) / (2 * d(362, 263));
    const markers = [
      33, 133, 159, 145, 362, 263, 386, 374, 13, 14, 61, 291,
    ].map((i) => p[i]);
    const found = {};
    if (!base) {
      // Blinks are not reference samples. A brief blink should not erase valid calibration.
      if (samples.length && t - samples.at(-1).t > 0.5) samples = [];
      const open = Math.min(l, r) >= 0.13;
      if (open) samples.push({ t, l, r });
      if (open && samples.length >= 10 && t - samples[0].t >= 2) {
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

export function makeFaceAnalyzer() {
  const tracks = makeTracks("face", 0.65);
  return (faces, t, w, h) => {
    const now = faces.length
      ? tracks(
          faces.map((landmarks) => {
            const point = (i) => ({
              x: landmarks[i].x * w,
              y: landmarks[i].y * h,
            });
            return {
              landmarks,
              center: mid(point(33), point(263)),
              size: Math.max(1, dist(point(33), point(263))),
            };
          }),
          t,
        )
      : [];
    const result = {
      markers: [],
      person: false,
      found: {},
      detail: "Лицо не видно",
    };
    for (const a of now) {
      const measure = (a.state.measure ??= calibrateFace());
      const f = measure(a.landmarks, t, w, h);
      mergeEvidence(result.found, f.found, a.state.id);
      if (!result.person) result.detail = f.detail;
      result.person ||= f.person;
      if (f.markers) result.markers.push(...f.markers);
    }
    return result;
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

// A rapid approach may immediately occlude one pose. Keep its timestamp briefly.
export function addMotionEvidence(frame, burst, t) {
  if (!burst) return;
  frame.found.burst = burst;
  if (!frame.found.conflict && t - frame.closeMotion <= 0.5) {
    frame.found.conflict = {
      start: Math.min(burst.start, frame.closeMotion),
      why: "Резкое движение руки у корпуса другого человека совпало со всплеском активности",
    };
  }
  if (!frame.found.conflict && t - frame.approach <= 0.5) {
    frame.found.conflict = {
      start: Math.min(burst.start, frame.approach),
      why: "Два человека резко сблизились на фоне интенсивного движения",
    };
  }
}
