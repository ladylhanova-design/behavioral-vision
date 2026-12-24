export const streamRules = {
  burst: [0, 0.65],
  reach: [0, 0.65],
  drop: [0, 0.8],
  still: [3, 0.35],
  bend: [2, 0.35],
  closed: [0.8, 0.3],
  mouth: [1.5, 0.3],
};
export const kinds = {
  burst: ["Всплеск двигательной активности", "#0c9485"],
  reach: ["Взмах руки рядом с другим человеком", "#de5427"],
  drop: ["Быстрое опускание корпуса", "#da3459"],
  still: ["Неподвижность в наклоне", "#7947cc"],
  bend: ["Длительный наклон", "#1673d1"],
  closed: ["Продолжительное прикрытие век", "#7854d6"],
  mouth: ["Возможная зевота", "#007e86"],
  phone: ["Телефон у руки", "#365dfa"],
  gesture: ["Рука у лица", "#7a50da"],
  fall: ["Возможное падение", "#d83958"],
  drink: ["Питьё", "#009a91"],
  eat: ["Приём пищи", "#ca7a12"],
  force: ["Резкое движение", "#d54e24"],
  motion: ["Активная жестикуляция", "#8f469d"],
  posePhone: ["Жест с телефоном · LSTM", "#4584bd"],
};
export const classes = [
  "Стоя",
  "Питьё",
  "Телефон",
  "Падение",
  "Приём пищи",
  "Резкое движение",
  "Активная жестикуляция",
];
export const clock = (s) =>
  [Math.floor(s / 3600), Math.floor(s / 60) % 60, Math.floor(s) % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export function signals(p, boxes, cls, minScore) {
  const found = {};
  const has = (i) => p[i].q > 0.22;
  if (!has(5) && !has(6)) return found;
  const span = Math.max(
    26,
    distance(p[5], p[6]),
    ...[5, 6].filter(has).map((i) => (has(0) ? distance(p[i], p[0]) * 0.7 : 0)),
  );
  for (const i of [9, 10]) {
    if (!has(i)) continue;
    const hand = p[i];
    if (
      [0, 3, 4].some(
        (j) =>
          has(j) &&
          distance(hand, p[j]) <
            Math.max(
              span * 0.62,
              has(0)
                ? Math.min(
                    ...[5, 6].filter(has).map((j) => distance(p[0], p[j])),
                  ) * 1.13
                : 0,
            ),
      )
    )
      found.gesture = { score: hand.q, why: "Кисть рядом с носом или ухом" };
    for (const box of boxes) {
      const x = Math.max(box.x - hand.x, hand.x - box.x - box.w, 0),
        y = Math.max(box.y - hand.y, hand.y - box.y - box.h, 0);
      if (Math.hypot(x, y) < Math.max(span * 0.54, box.h * 0.8))
        found.phone = {
          score: box.score,
          why: "Детектор телефона и положение кисти",
        };
    }
  }
  if (cls && cls.score >= minScore) {
    const key = ["", "drink", "posePhone", "fall", "eat", "force", "motion"][
      cls.i
    ];
    if (
      key &&
      (!found.phone || key === "fall") &&
      (!["force", "motion", "fall"].includes(key) ||
        [11, 12, 13, 14].every(has))
    ) {
      found[key] = {
        score: cls.score,
        why: "LSTM · 20 поз · " + classes[cls.i],
      };
    }
  }
  return found;
}
// Time is always source time. An episode is counted once after dwell, even across a short gap.
export class Session {
  constructor(config) {
    this.config = config;
    if (
      config.bridge !== false &&
      (!config.scene || ["solo", "all"].includes(config.scene))
    )
      Object.defineProperty(this, "baseline", {
        value: new Session({ ...config, bridge: false }),
      });
    this.baseCount = 0;
    this.events = [];
    this.pending = {};
    this.time = 0;
    this.samples = 0;
    this.seen = 0;
    this.observed = 0;
    this.intervals = [];
    this.paired = 0;
    this.postureTime = 0;
    this.closedTime = 0;
    this.faceTime = 0;
    this.singleTime = 0;
    this.hits = {};
  }
  step(
    t,
    found,
    person,
    pair = false,
    face = this.config.scene === "desk" && person,
    single = person && !pair,
    multiple = pair,
  ) {
    if (t < this.time) return;
    if (this.baseline) {
      this.baseline.step(t, found, person, pair, face, single, multiple);
      this.baseCount = this.baseline.events.filter(
        (e) => e.k === "phone",
      ).length;
    }
    const dt = t - this.time;
    const visible =
      dt <= (this.config.scene === "desk" ? 0.3 : 0.35) &&
      this.wasSeen &&
      person;
    const two = dt <= 0.35 && pair && this.wasPair;
    const one = dt <= 0.35 && single && this.wasSingle;
    const calibrated = dt <= 0.3 && face && this.wasFace;
    const narrowed = calibrated && this.wasClosed && found.closed;
    if (visible || one || calibrated) this.observed += dt;
    if (visible) this.seen += dt;
    if (two) this.paired += dt;
    if (visible && !this.wasMultiple && !multiple) this.postureTime += dt;
    this.wasMultiple = multiple;
    if (one) this.singleTime += dt;
    if (calibrated) this.faceTime += dt;
    if (narrowed) this.closedTime += dt;
    if (["all", "desk", "site"].includes(this.config.scene)) {
      for (let x = this.time; x < t;) {
        const idx = Math.floor(x / 30),
          end = Math.min(t, (idx + 1) * 30),
          length = end - x;
        const row = (this.intervals[idx] ??= {
          start: idx * 30,
          seen: 0,
          paired: 0,
          face: 0,
          closed: 0,
        });
        if (visible) row.seen += length;
        if (two) row.paired += length;
        if (calibrated) row.face += length;
        if (narrowed) row.closed += length;
        x = end;
      }
    }
    this.wasSeen = person;
    this.wasPair = pair;
    this.wasSingle = single;
    this.wasFace = face;
    this.wasClosed = !!found.closed;
    if (multiple)
      for (const k of Object.keys(this.pending))
        if (!streamRules[k]) delete this.pending[k];
    this.time = t;
    this.samples++;
    for (const [k, s] of Object.entries(this.pending)) {
      if (streamRules[k]) {
        if (
          t - s.last > streamRules[k][1] ||
          (streamRules[k][0] > 0 && !found[k])
        )
          delete this.pending[k];
        continue;
      }
      // Preserve continuity only for an already observed phone plus a sustained face gesture.
      // Do not extend the end timestamp unless the phone becomes visible again.
      if (
        k === "phone" &&
        s.event &&
        this.config.bridge !== false &&
        found.gesture &&
        t - s.last <= 12 &&
        t - (s.hold ?? s.last) <= this.config.gap
      ) {
        s.hold = t;
      }
      if (t - (s.hold ?? s.last) > this.config.gap || t - s.last > 12) {
        delete this.pending[k];
      }
    }
    for (const [k, item] of Object.entries(found)) {
      this.hits[k] = (this.hits[k] || 0) + 1;
      const s = (this.pending[k] ??= {
        start: item.start ?? t,
        last: t,
        n: 0,
        peak: 0,
      });
      if (!streamRules[k] && !s.event && t - s.last > 0.65) {
        s.start = t;
        s.n = 0;
        s.peak = 0;
      }
      if (k === "phone" && s.event && t - s.last > this.config.gap) {
        s.event.bridged = true;
        s.event.why = "Телефон до и после жеста у лица";
      }
      s.n++;
      s.last = t;
      s.hold = t;
      s.peak = item.score == null ? null : Math.max(s.peak, item.score);
      if (
        !s.event &&
        (s.n >= 2 || (streamRules[k]?.[0] === 0 && item.start < t)) &&
        t - s.start >=
          (streamRules[k]?.[0] ?? (k === "fall" ? 0.15 : this.config.dwell))
      ) {
        s.event = {
          id: this.events.length + 1,
          k,
          start: s.start,
          detected: t,
          why: item.why,
          status: "pending",
          zone: this.config.zone,
          sequence: !!item.sequence,
          priority:
            ["fall", "drop"].includes(k) || item.sequence
              ? "Высокий"
              : "Обычный",
        };
        this.events.push(s.event);
      }
      if (s.event) Object.assign(s.event, { end: t, score: s.peak, n: s.n });
    }
  }
}
export function stats(s, k) {
  const es = s.events.filter((e) => e.k === k && e.status !== "rejected");
  return {
    count: es.length,
    seconds: es.reduce((v, e) => v + e.end - e.start, 0),
    freq: s.time >= 60 ? (es.length * 3600) / s.time : null,
    verified: es.filter((e) => e.status === "verified").length,
  };
}
export const status = {
  pending: "На проверке",
  verified: "Подтверждено",
  rejected: "Отклонено",
};
export function csv(s) {
  const rows = [
    [
      "№",
      "Действие",
      "Сценарий",
      "Начало, с",
      "Конец, с",
      "Сигнал, с",
      "Длительность, с",
      "Оценка",
      "Статус",
      "Основание",
    ],
    ...s.events.map((e) => [
      e.id,
      kinds[e.k][0],
      e.zone,
      e.start.toFixed(2),
      e.end.toFixed(2),
      e.detected.toFixed(2),
      (e.end - e.start).toFixed(2),
      e.score?.toFixed(3) ?? "",
      status[e.status],
      e.why,
    ]),
  ];
  return (
    "\uFEFF" +
    rows
      .map((a) =>
        a.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(";"),
      )
      .join("\r\n")
  );
}

export function periods(s) {
  return (s.intervals || []).map((row) => {
    const end = Math.min(s.time, row.start + 30);
    const events = s.events.filter(
      (e) =>
        e.status !== "rejected" &&
        e.detected >= row.start &&
        (e.detected < end || (end === s.time && e.detected === end)),
    );
    return {
      ...row,
      end,
      share:
        (row.face ?? row.seen) >= 10
          ? row.closed / (row.face ?? row.seen)
          : null,
      closures: events.filter((e) => e.k === "closed").length,
      yawns: events.filter((e) => e.k === "mouth").length,
      events: events.length,
    };
  });
}
export function csvPeriods(s) {
  if (s.config.scene === "all") {
    const rows = [
      [
        "Начало, с",
        "Конец, с",
        "Видимость позы, с",
        "Две позы, с",
        "Мимика после калибровки, с",
        "Прикрытие век, с",
        "Доля времени с прикрытыми веками, %",
        "Длительное прикрытие век, эпизоды",
        "Возможная зевота, эпизоды",
        "Всего сигналов без отклонённых",
      ],
      ...periods(s).map((r) => [
        r.start,
        r.end.toFixed(2),
        r.seen.toFixed(2),
        r.paired.toFixed(2),
        r.face.toFixed(2),
        r.face ? r.closed.toFixed(2) : "",
        r.share == null ? "" : (r.share * 100).toFixed(1),
        r.face ? r.closures : "",
        r.face ? r.yawns : "",
        r.events,
      ]),
    ];
    return "\uFEFF" + rows.map((row) => row.join(";")).join("\r\n");
  }
  const desk = s.config.scene === "desk";
  const rows = [
    [
      "Начало, с",
      "Конец, с",
      "Видимость, с",
      desk ? "Глаза прикрыты, с" : "Две позы, с",
      desk ? "Доля прикрытия, %" : "Две позы, % времени",
      "Сигналы без отклонённых",
    ],
    ...periods(s).map((r) => [
      r.start,
      r.end.toFixed(2),
      r.seen.toFixed(2),
      (desk ? r.closed : r.paired).toFixed(2),
      desk
        ? r.share == null
          ? ""
          : (r.share * 100).toFixed(1)
        : ((100 * r.paired) / (r.end - r.start)).toFixed(1),
      r.events,
    ]),
  ];
  return "\uFEFF" + rows.map((row) => row.join(";")).join("\r\n");
}
