import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  UsersRound,
  Eye,
  Video,
  FileVideo,
  ChartNoAxesCombined,
  ListChecks,
  Settings2,
  ScanLine,
  Play,
  Square,
  Download,
  Check,
  X,
  Activity,
  ShieldCheck,
  PersonStanding,
  MonitorPlay,
  ChevronRight,
  Pause,
  Timer,
  Smartphone,
  Hand,
  ScanEye,
  Info,
  Trash2,
  History,
  BookOpen,
} from "lucide-react";
import {
  eventTitle,
  reviewHint,
  nextReview,
  Session,
  kinds,
  clock,
  stats,
  csv,
  status,
  periods,
  csvPeriods,
} from "./core";
import { load, createAnalyzer, draw } from "./vision";
import { collect, features, nearest } from "./gait";
import "./style.css";
import { groups, keys } from "./behavior.js";

const pages = [
  "Мониторинг",
  "Журнал событий",
  "Аналитика",
  "Походка",
  "Архив сессий",
  "Настройки",
  "Методика",
];
const icons = [
  MonitorPlay,
  ListChecks,
  ChartNoAxesCombined,
  PersonStanding,
  History,
  Settings2,
  BookOpen,
];
const defaultConfig = {
  threshold: 0.85,
  dwell: 0.65,
  gap: 1.6,
};
function read(k, d) {
  try {
    return JSON.parse(localStorage.getItem("bv1-" + k)) ?? d;
  } catch {
    return d;
  }
}
function save(k, d) {
  try {
    localStorage.setItem("bv1-" + k, JSON.stringify(d));
  } catch {
    alert("Хранилище заполнено. Выгрузите журнал в CSV.");
  }
}
function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
const pct = (n) => Math.round(n * 100) + "%";
const label = (i) => "Профиль " + String(i + 1).padStart(2, "0");
function App() {
  const [page, go] = useState(0),
    [config, setConfig] = useState(() => {
      const a = read("config", defaultConfig);
      return Object.fromEntries(
        Object.entries(defaultConfig).map(([k, v]) => [k, a[k] ?? v]),
      );
    });
  const [mode, setMode] = useState("idle"),
    [error, err] = useState(""),
    [overlay, toggle] = useState(true),
    [filter, setFilter] = useState("all");
  const [archive, setArchive] = useState(() => read("archive", [])),
    [selected, select] = useState(null);
  const [demo, setDemo] = useState(false),
    [full, setFull] = useState(null),
    [record, setRec] = useState(false);
  const [, tick] = useState(0),
    [templates, setTemplates] = useState([]),
    [consent, agree] = useState(false);
  const file = useRef(),
    video = useRef(),
    canvas = useRef(),
    run = useRef({ s: new Session(config), legs: [] }),
    show = useRef(true);
  const refresh = () => tick((n) => n + 1);
  const r = run.current,
    s = selected || r.s,
    busy = ["loading", "playing", "paused"].includes(mode);
  useEffect(() => {
    fetch("/sample.mp4", { method: "HEAD" })
      .then((x) =>
        setDemo(x.ok && x.headers.get("content-type")?.startsWith("video/")),
      )
      .catch(() => {});
  }, []);
  function update(a) {
    setArchive(a);
    save("archive", a);
  }
  function persist(session) {
    if (session.samples)
      update(
        [
          session,
          ...read("archive", []).filter((x) => x.key !== session.key),
        ].slice(0, 40),
      );
  }
  function stop() {
    const cur = run.current,
      v = video.current;
    cur.cancel = true;
    clearTimeout(cur.timer);
    if (cur.recorder?.state === "recording") cur.recorder.stop();
    v.onended = null;
    v.pause();
    cur.stream?.getTracks().forEach((x) => x.stop());
    v.srcObject = null;
    if (cur.s.samples) persist(cur.s);
    setMode("done");
  }
  function frame(cur) {
    if (cur.cancel || cur.pause) return;
    const v = video.current,
      t = v.currentTime;
    if (v.ended) {
      stop();
      return;
    }
    try {
      if (v.readyState >= 2 && (cur.last == null || t - cur.last >= 0.095)) {
        const start = performance.now(),
          f = cur.analyze(v, t, cur.s.config);
        cur.latency = Math.round(performance.now() - start);
        cur.last = t;
        cur.f = f;
        cur.s.step(
          t,
          f.found,
          f.person,
          f.pair,
          f.face,
          f.single,
          f.multiple,
          f.coverage,
        );
        draw(canvas.current, f, show.current);
        if (cur.gait && f.p) {
          const x = collect(f.p);
          if (x && cur.legs.length < 600) cur.legs.push(x);
        }
        refresh();
      }
    } catch (e) {
      err("Анализ остановлен. " + e.message);
      stop();
      return;
    }
    cur.timer = setTimeout(() => frame(cur), 12);
  }
  async function start(type, source) {
    if (busy) return;
    err("");
    select(null);
    setMode("loading");
    setFilter("all");
    const v = video.current;
    v.pause();
    v.onended = null;
    v.removeAttribute("src");
    v.load();
    if (r.url) URL.revokeObjectURL(r.url);
    const cur = (run.current = {
      s: Object.assign(new Session(config), { key: Date.now(), type }),
      legs: [],
      gait: consent,
    });
    canvas.current.width = 1;
    try {
      const hasNet = await load();
      if (cur.cancel) return;
      setFull(hasNet);
      cur.analyze = createAnalyzer();
      if (type === "Камера") {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (cur.cancel) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        cur.stream = stream;
        v.srcObject = stream;
        stream.getVideoTracks()[0].onended = () => {
          if (!cur.cancel) stop();
        };
        if (record) {
          const parts = [],
            mr = (cur.recorder = new MediaRecorder(stream));
          mr.ondataavailable = (e) => {
            if (e.data.size) parts.push(e.data);
          };
          mr.onstop = () => {
            if (parts.length)
              download(
                new Blob(parts, { type: mr.mimeType }),
                "session-" +
                  cur.s.key +
                  (mr.mimeType.includes("mp4") ? ".mp4" : ".webm"),
              );
          };
          mr.start(1000);
        }
      } else
        v.src = source
          ? (cur.url = URL.createObjectURL(source))
          : "/sample.mp4";
      await v.play();
      if (cur.cancel) return;
      setMode("playing");
      v.onended = () => {
        if (!cur.cancel) stop();
      };
      frame(cur);
    } catch (e) {
      if (cur.cancel) return;
      stop();
      setMode("idle");
      err(
        e.name === "NotAllowedError"
          ? "Разрешите камеру в настройках браузера или загрузите файл."
          : e.name === "NotFoundError"
            ? "Камера не найдена. Подключите устройство или откройте видео."
            : "Не удалось запустить анализ. " +
              e.message +
              " Попробуйте MP4 (H.264) или WebM.",
      );
    }
  }
  function pause() {
    const v = video.current;
    if (mode === "playing") {
      r.pause = true;
      v.pause();
      clearTimeout(r.timer);
      setMode("paused");
    } else {
      r.pause = false;
      v.play()
        .then(() => {
          setMode("playing");
          frame(r);
        })
        .catch((e) => err(e.message));
    }
  }
  function rate(e, value) {
    e.status = value;
    if (selected || !busy)
      update(archive.map((x) => (x.key === s.key ? s : x)));
    refresh();
  }
  function review(e) {
    if (!busy && !selected && r.s.type !== "Камера") {
      go(0);
      video.current.currentTime = Math.max(0, e.start - 0.75);
      canvas.current.width = 1;
      video.current.play().catch((e) => err(e.message));
    }
  }
  function nav(i) {
    go(i);
    setFilter("all");
    if (![1, 2].includes(i)) select(null);
  }
  const exportCSV = () =>
    download(
      new Blob([csv(s)], { type: "text/csv;charset=utf-8" }),
      "events-" + s.key + ".csv",
    );
  const pending = s.events.filter((e) => e.status === "pending").length;

  const focus = nextReview(s.events);
  const faceTime = s.faceTime ?? 0;
  const chart = keys
    .map((k) => ({ ...stats(s, k), k }))
    .sort((a, b) => b.count - a.count);
  const available = (k) =>
    !!s.hits[k] ||
    !!s.measured?.[k] ||
    (!s.measured && !!s.events.find((e) => e.k === k));
  const groupFilter = groups.find((g) => g.id === filter);
  const metrics = [
    [Timer, "Время анализа", clock(s.time), s.type || "Нет источника"],
    [
      ScanEye,
      "Доля времени с данными",
      s.time ? pct(Math.min(1, (s.observed ?? s.seen) / s.time)) : "—",
      "Поза, жесты или мимика",
    ],
    [
      Activity,
      "Эпизоды",
      s.events.filter((e) => e.status !== "rejected").length,
      "Без отклонённых",
    ],
    [ListChecks, "На проверке", pending, "Решение оператора"],
  ];
  const events = s.events
    .filter(
      (e) =>
        filter === "all" ||
        filter === e.k ||
        groupFilter?.keys.includes(e.k) ||
        filter === e.status,
    )
    .reverse()
    .sort((a, b) => Number(b === focus) - Number(a === focus));
  const f = r.f,
    profile = busy ? null : features(r.legs),
    ranking = profile ? nearest(profile, templates) : [];
  return (
    <>
      <header>
        <div className="brand">
          <b>
            <ScanLine size={24} />
          </b>
          <span>
            Контур движения<small>Видеоаналитика</small>
          </span>
        </div>
        <div className="right">
          <span className="safe">
            <ShieldCheck />
            Локальная обработка
          </span>
          <button aria-label="Методика" onClick={() => nav(6)}>
            <Info />
          </button>
          <strong>ЛА</strong>
        </div>
      </header>
      <aside>
        {pages.map((name, i) => {
          const Icon = icons[i];
          return (
            <button
              key={i}
              className={page === i ? "navOn" : ""}
              onClick={() => nav(i)}
            >
              <Icon />
              {name}
              {i === 1 && pending > 0 ? <em>{pending}</em> : null}
            </button>
          );
        })}
        <footer>
          <span className="dot" /> Версия 1.3
          <br />
          Анализ поведения
        </footer>
      </aside>
      <main>
        <div className="top">
          <div>
            <small>
              Видеоаналитика <ChevronRight />{" "}
              {selected ? "Архив" : "Анализ поведения"}
            </small>
            <h1>{pages[page]}</h1>
          </div>
          {page === 0 ? (
            <div className="actions">
              <button disabled={busy} onClick={() => file.current.click()}>
                <FileVideo />
                Открыть видео
              </button>
              <input
                ref={file}
                type="file"
                accept="video/*"
                hidden
                onChange={(e) => {
                  if (e.target.files[0]) start("Файл", e.target.files[0]);
                  e.target.value = "";
                }}
              />
              {busy ? (
                <button className="stop" onClick={stop}>
                  <Square />
                  Завершить
                </button>
              ) : (
                <button className="primary" onClick={() => start("Камера")}>
                  <Video />
                  Включить камеру
                </button>
              )}
            </div>
          ) : (
            <button onClick={() => nav(0)}>
              <MonitorPlay />
              {busy ? "Вернуться к эфиру" : "Мониторинг"}
            </button>
          )}
        </div>
        {busy && page !== 0 && (
          <div className="notice">
            Анализ продолжается · {clock(r.s.time)}{" "}
            <button onClick={stop}>Завершить</button>
          </div>
        )}
        {selected && (
          <div className="notice">
            Архив · {new Date(s.key).toLocaleString("ru")}
            <button onClick={() => select(null)}>Текущая сессия</button>
          </div>
        )}
        {error && (
          <div role="alert" className="notice warn">
            {error}
            <button onClick={() => err("")}>
              <X />
            </button>
          </div>
        )}
        {page < 3 && (
          <div className="metrics">
            {metrics.map(([Icon, name, val, desc]) => (
              <section key={name}>
                <small>
                  <Icon />
                  {name}
                </small>
                <b>{val}</b>
                <small>{desc}</small>
              </section>
            ))}
          </div>
        )}
        {page < 2 && focus && (
          <div
            className={
              "notice reviewNow " + (focus.priority === "Высокий" ? "warn" : "")
            }
            role="status"
          >
            <div>
              <b>
                {focus.priority === "Высокий"
                  ? "Проверить в первую очередь"
                  : "На проверке"}{" "}
                · {clock(focus.start)} · {eventTitle(focus)}
              </b>
              <small>{reviewHint(focus)}</small>
            </div>
            {!busy && !selected && s.type !== "Камера" ? (
              <button onClick={() => review(focus)}>
                <Play />К фрагменту
              </button>
            ) : (
              page === 0 && (
                <button
                  onClick={() => {
                    nav(1);
                    setFilter("pending");
                  }}
                >
                  К проверке
                </button>
              )
            )}
          </div>
        )}
        <div className="live" hidden={page !== 0}>
          <section className="feed">
            <div className="bar">
              <h2>{r.s.type || "Видеопоток"}</h2>
              <label>
                <input
                  type="checkbox"
                  checked={overlay}
                  onChange={() => {
                    show.current = !overlay;
                    toggle(!overlay);
                  }}
                />
                Показывать разметку
              </label>
            </div>
            <div className="screen">
              <video
                ref={video}
                playsInline
                muted
                controls={mode === "done" && r.s.type !== "Камера"}
                preload="metadata"
              />
              <canvas ref={canvas} hidden={!overlay || mode === "done"} />
              {["idle", "loading"].includes(mode) && (
                <div className="intro">
                  {demo && <video muted playsInline src="/sample.mp4#t=2" />}
                  <div>
                    <ScanEye size={48} />
                    <h2>
                      {mode === "loading"
                        ? "Подготовка моделей…"
                        : "Мониторинг поведения"}
                    </h2>
                    <p>
                      {mode === "loading"
                        ? "Первый запуск может занять несколько секунд"
                        : "Подключите камеру или откройте запись. Все признаки отслеживаются одновременно."}
                    </p>
                    {mode === "idle" && demo && (
                      <button onClick={() => start("Пример")}>
                        <Play />
                        Запустить пример
                      </button>
                    )}
                  </div>
                </div>
              )}
              {["playing", "paused"].includes(mode) && (
                <>
                  <span className="tag">
                    <i />
                    {mode === "paused"
                      ? "Пауза"
                      : r.recorder
                        ? "Идёт запись"
                        : "Анализ"}
                    　{clock(r.s.time)}
                  </span>
                  {r.s.type !== "Камера" && (
                    <button
                      aria-label="Пауза или продолжение"
                      className="pause"
                      onClick={pause}
                    >
                      {mode === "playing" ? <Pause /> : <Play />}
                    </button>
                  )}
                </>
              )}
            </div>
            <div className="under">
              <small>
                {busy && f
                  ? f.face
                    ? "Мимика видна"
                    : f.single && !f.person
                      ? "Видны жесты"
                      : f.detail
                  : "Видео остаётся на устройстве"}
              </small>
              <small>
                {r.s.samples > 2
                  ? (r.s.samples / Math.max(0.1, r.s.time)).toFixed(1) +
                    " кадр/с · " +
                    r.latency +
                    " мс"
                  : "Без микрофона"}
              </small>
            </div>
          </section>
          <section className="summary">
            <div className="bar">
              <h2>События в кадре</h2>
              <button onClick={() => nav(2)} aria-label="Подробная аналитика">
                <ChevronRight />
              </button>
            </div>
            {groups.map((g, i) => {
              const Icon = [
                PersonStanding,
                UsersRound,
                Eye,
                Activity,
                Smartphone,
                Hand,
              ][i];
              const count = g.keys.reduce((n, k) => n + stats(r.s, k).count, 0);
              const measured = g.keys.some(available);
              const ready = g.keys.some((k) => f?.coverage[k]);
              const active = r.s.events.findLast(
                (e) =>
                  g.keys.includes(e.k) &&
                  e.status !== "rejected" &&
                  r.s.time - e.end < 0.6,
              );
              const tip = [
                "Корпус не виден",
                "Нужны два видимых участника",
                f?.faceHint,
                "Движение не измеряется",
                "Кисти не видны",
                "Поза и жесты не видны",
              ][i];
              return (
                <button
                  key={g.id}
                  className={
                    "stat behavior " + (busy && active ? "current" : "")
                  }
                  onClick={() => {
                    nav(1);
                    setFilter(g.id);
                  }}
                >
                  <span
                    className={"symbol " + (busy && ready ? "measuring" : "")}
                  >
                    <Icon />
                  </span>
                  <span>
                    {g.title}
                    <small>
                      {busy && active
                        ? eventTitle(active)
                        : busy && f && !ready
                          ? tip
                          : mode === "done" && !measured
                            ? "Нет данных за сессию"
                            : g.hint}
                    </small>
                  </span>
                  <b>{measured ? count : "—"}</b>
                </button>
              );
            })}
            <div className="result">
              <small>
                {busy
                  ? "Зелёный значок — измерение доступно. Прочерк — нет данных за сессию."
                  : "Число справа показывает количество эпизодов. Нажмите на строку, чтобы открыть журнал."}
              </small>
              {full === false && (
                <small>Дополнительная модель жестов недоступна</small>
              )}
            </div>
          </section>
          <div className="options">
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={record}
                onChange={(e) => setRec(e.target.checked)}
              />{" "}
              Сохранить видео с камеры после завершения
            </label>
            {demo && mode === "done" && (
              <button onClick={() => start("Пример")}>
                <Play />
                Повторить пример
              </button>
            )}
            <span>С согласия участников</span>
          </div>
        </div>
        {page <= 1 && (
          <section>
            <div className="bar">
              <h2>{page ? "Список эпизодов" : "Последние события"}</h2>
              <div className="actions">
                {page === 1 ? (
                  <select
                    aria-label="Фильтр событий"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="all">Все события</option>
                    {Object.entries(status).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                    {groups
                      .filter((g) => g.keys.some((k) => keys.includes(k)))
                      .map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.title}
                        </option>
                      ))}
                    {keys
                      .filter(
                        (k) =>
                          !groups.some(
                            (g) => g.keys.length === 1 && g.keys.includes(k),
                          ),
                      )
                      .map((k) => (
                        <option value={k} key={k}>
                          {kinds[k][0]}
                        </option>
                      ))}
                  </select>
                ) : (
                  <button onClick={() => nav(1)}>
                    Весь журнал <ChevronRight />
                  </button>
                )}
                <button disabled={!s.events.length} onClick={exportCSV}>
                  <Download />
                  CSV
                </button>
              </div>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Начало",
                      "Событие",
                      "Длительность",
                      "Приоритет",
                      "Статус",
                      "Проверка",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {events.slice(0, page ? undefined : 5).map((e) => (
                    <tr key={e.id}>
                      <td>
                        {!busy && !selected && s.type !== "Камера" ? (
                          <button className="link" onClick={() => review(e)}>
                            <Play />
                            {clock(e.start)}
                          </button>
                        ) : (
                          clock(e.start)
                        )}
                      </td>
                      <td className="evidence">
                        <i style={{ background: kinds[e.k][1] }} />
                        <b>{eventTitle(e)}</b>
                        <small>{e.why}</small>
                        <small className="advice">{reviewHint(e)}</small>
                      </td>
                      <td>{(e.end - e.start).toFixed(1)} с</td>
                      <td className={e.priority === "Высокий" ? "urgent" : ""}>
                        {e.priority}
                      </td>
                      <td>
                        <span className={e.status}>{status[e.status]}</span>
                      </td>
                      <td>
                        <button
                          title="Подтвердить"
                          onClick={() => rate(e, "verified")}
                        >
                          <Check />
                        </button>{" "}
                        <button
                          title="Отклонить"
                          onClick={() => rate(e, "rejected")}
                        >
                          <X />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!events.length && (
              <p className="empty">
                {s.samples
                  ? !(s.observed ?? s.seen)
                    ? "Пока недостаточно видимых данных для анализа"
                    : "Подходящих событий пока нет"
                  : "Здесь появятся эпизоды после начала анализа"}
              </p>
            )}
          </section>
        )}
        {page === 2 && (
          <section className="detail">
            <h2>Динамика поведения</h2>
            {s.faceTime != null ? (
              <>
                <p>
                  Показатели рассчитаны по одному видеопотоку. Время наблюдения
                  за разными признаками может совпадать. Если в кадре два
                  человека, доля времени с прикрытыми веками учитывает моменты,
                  когда глаза прикрыты хотя бы у одного из них.
                </p>
                <div className="compare">
                  <div>
                    <small>Поза в кадре</small>
                    <b>{s.seen.toFixed(1)} с</b>
                  </div>
                  <div>
                    <small>Видны два человека</small>
                    <b>{s.paired.toFixed(1)} с</b>
                  </div>
                  <div>
                    <small>Мимика после калибровки</small>
                    <b>{faceTime.toFixed(1)} с</b>
                  </div>
                  <div>
                    <small>Прикрытые глаза, доля времени</small>
                    <b>{faceTime >= 10 ? pct(s.closedTime / faceTime) : "—"}</b>
                  </div>
                </div>
                <h3>Признаки утомления</h3>
                <p>
                  Система отслеживает частоту и длительность прикрытия век, а
                  также эпизоды мимики, похожие на зевоту. Сравнение соседних
                  интервалов помогает заметить повторяющиеся эпизоды. Разговор,
                  взгляд вниз и блики на очках могут влиять на измерения.
                </p>
                {s.intervals?.length > 0 && (
                  <>
                    <div className="scroll">
                      <table>
                        <thead>
                          <tr>
                            {[
                              "Период",
                              "Поза",
                              "Две позы",
                              "Мимика",
                              "Доля прикрытия век",
                              "Длительные эпизоды",
                              "Возможная зевота",
                              "Все сигналы",
                            ].map((x) => (
                              <th key={x}>{x}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {periods(s).map((a) => (
                            <tr key={a.start}>
                              <td>
                                {clock(a.start)} – {clock(a.end)}
                              </td>
                              <td>{a.seen.toFixed(1)} с</td>
                              <td>{a.paired.toFixed(1)} с</td>
                              <td>{a.face.toFixed(1)} с</td>
                              <td>
                                {a.share == null ? "—" : pct(a.share)}
                                <div
                                  className="meter"
                                  style={{
                                    width: pct(a.share || 0),
                                    background: "var(--blue)",
                                  }}
                                />
                              </td>
                              <td>{a.face ? a.closures : "—"}</td>
                              <td>{a.face ? a.yawns : "—"}</td>
                              <td>{a.events}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p>
                      Каждая строка охватывает до 30 секунд. Доля учитывает и
                      короткие моргания. Для её расчёта нужно минимум 10 секунд
                      видимости лица после калибровки. Прочерк означает, что
                      данных недостаточно. Длительные эпизоды отсчитываются от
                      0,8 с.
                    </p>
                    <button
                      onClick={() =>
                        download(
                          new Blob([csvPeriods(s)], {
                            type: "text/csv;charset=utf-8",
                          }),
                          "periods-" + s.key + ".csv",
                        )
                      }
                    >
                      <Download />
                      Интервалы CSV
                    </button>
                  </>
                )}
              </>
            ) : (
              <p>
                Архивная сессия. Доступны только показатели, измеренные в этой
                записи.
              </p>
            )}
            {s.time > 0 && s.events.some((e) => e.status !== "rejected") && (
              <>
                <h3>Последовательность событий</h3>
                <p>
                  {!busy && !selected && s.type !== "Камера"
                    ? "Нажмите на цветную отметку, чтобы просмотреть фрагмент записи."
                    : "Каждая отметка показывает начало и длительность эпизода."}
                </p>
                <div className="tracks">
                  {chart
                    .filter((a) => a.count)
                    .map((a) => (
                      <div className="trackRow" key={a.k}>
                        <span>{kinds[a.k][0]}</span>
                        <div className="track">
                          {s.events
                            .filter(
                              (e) => e.k === a.k && e.status !== "rejected",
                            )
                            .map((e) => (
                              <button
                                key={e.id}
                                disabled={
                                  busy || !!selected || s.type === "Камера"
                                }
                                title={kinds[e.k][0] + " · " + clock(e.start)}
                                aria-label={
                                  kinds[e.k][0] + " " + clock(e.start)
                                }
                                style={{
                                  background: kinds[e.k][1],
                                  left: (100 * e.start) / s.time + "%",
                                  width:
                                    (100 * (e.end - e.start)) / s.time + "%",
                                }}
                                onClick={() => review(e)}
                              />
                            ))}
                        </div>
                      </div>
                    ))}
                  <div className="trackRow">
                    <span />
                    <div className="timeTicks">
                      {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                        <small key={t}>{clock(s.time * t)}</small>
                      ))}
                    </div>
                  </div>
                </div>
              </>
            )}
            <h3>Частота и длительность действий</h3>
            <p>
              За всю сессию · без отклонённых. Признаки могут совпадать по
              времени. Частота за час доступна с первой полной минуты.
            </p>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    {[
                      "Признак",
                      "Кадры с сигналом",
                      "Эпизоды",
                      "Проверено ✓",
                      "Всего",
                      "В час",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chart.map((a) => (
                    <tr key={a.k}>
                      <td>
                        {kinds[a.k][0]}
                        <div
                          className="meter"
                          style={{
                            width:
                              (100 * a.count) / Math.max(1, chart[0].count) +
                              "%",
                            background: kinds[a.k][1],
                          }}
                        />
                      </td>
                      {available(a.k) ? (
                        <>
                          <td>{s.hits[a.k] || 0}</td>
                          <td>{a.count}</td>
                          <td>{a.verified}</td>
                          <td>{a.seconds.toFixed(1)} с</td>
                          <td>{a.freq?.toFixed(1) || "—"}</td>
                        </>
                      ) : (
                        <td colSpan={5}>
                          <small>Недостаточно данных</small>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {s.hits.phone > 0 && (
              <>
                <h3>Проверка подсчёта эпизодов с телефоном</h3>
                <p>
                  Оба алгоритма обрабатывают один поток сигналов о телефоне у
                  руки. Показаны результаты до проверки оператором.
                </p>
                <div className="compare">
                  <div>
                    <small>Только по времени</small>
                    <b>{s.baseCount}</b>
                  </div>
                  <div>
                    <small>С учётом жеста</small>
                    <b>{s.events.filter((e) => e.k === "phone").length}</b>
                  </div>
                  <div>
                    <small>Разница в числе эпизодов</small>
                    <b>
                      {s.baseCount -
                        s.events.filter((e) => e.k === "phone").length}
                    </b>
                  </div>
                </div>
                <p>
                  Если жест сохраняется, повторное обнаружение телефона в
                  течение 12 секунд продлевает эпизод. Длительность включает
                  время между обнаружениями. Проверьте объединённые фрагменты
                  вручную.
                </p>
              </>
            )}
            <button disabled={!s.events.length} onClick={exportCSV}>
              <Download /> Экспорт событий
            </button>
          </section>
        )}
        {page === 3 && (
          <section className="detail">
            <h2>Сравнение походки · эксперимент</h2>
            <p>
              Только для добровольных участников. Шаблоны хранятся в памяти до
              перезагрузки. Сравнение не устанавливает личность и не управляет
              доступом.
            </p>
            <label>
              <input
                disabled={busy}
                type="checkbox"
                checked={consent}
                onChange={(e) => {
                  agree(e.target.checked);
                  if (!e.target.checked) {
                    setTemplates([]);
                    r.legs = [];
                  }
                }}
              />{" "}
              Участники согласны на сравнение походки
            </label>
            <p>
              Включите сбор до запуска. В разделе «Мониторинг» запишите один
              проход сбоку в полный рост. Завершите сессию, вернитесь сюда и
              сохраните образец. Для сравнения запустите новую сессию с другим
              проходом.
            </p>
            <h3>Кадров с видимыми ногами · {r.legs.length}</h3>
            <p>
              {!profile
                ? "Нужны минимум 25 кадров и заметное движение ног."
                : "Извлечены 20 характеристик движения."}
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={!consent || !profile || busy || r.enrolled}
                onClick={() => {
                  setTemplates([...templates, profile]);
                  r.enrolled = true;
                }}
              >
                Сохранить образец
              </button>
              <button
                disabled={!templates.length}
                onClick={() => {
                  setTemplates([]);
                  r.enrolled = false;
                }}
              >
                Удалить образцы
              </button>
            </div>
            <p>Шаблонов в памяти · {templates.length}</p>
            {profile &&
              !busy &&
              !r.enrolled &&
              ranking.map((m) => (
                <p key={m.i}>
                  {label(m.i)} · расстояние {m.d.toFixed(4)}
                </p>
              ))}
            <p>
              Меньшее расстояние означает большее сходство. Порог идентификации
              не калибровался.
            </p>
          </section>
        )}
        {page === 4 && (
          <section className="detail">
            <h2>Завершённые сессии</h2>
            <p>
              Последние 40 сессий в этом браузере. В архиве хранятся показатели
              и решения оператора без видео.
            </p>
            {archive.map((a) => (
              <div key={a.key} className="archive">
                <b>{new Date(a.key).toLocaleString("ru")}</b>
                <span>
                  {a.type} · {clock(a.time)} · {a.events.length} соб.
                </span>
                <button
                  onClick={() => {
                    select(a);
                    nav(2);
                  }}
                >
                  Аналитика
                </button>
                <button
                  onClick={() => {
                    select(a);
                    nav(1);
                  }}
                >
                  Журнал
                </button>
                <button
                  title="Удалить сессию"
                  onClick={() => {
                    if (confirm("Удалить запись сессии из архива?")) {
                      update(archive.filter((i) => i.key !== a.key));
                      if (r.s.key === a.key && !busy) {
                        r.s = new Session(config);
                        setMode("idle");
                      }
                    }
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            {!archive.length && (
              <p className="empty">Сохранённых сессий пока нет</p>
            )}
          </section>
        )}
        {page === 5 && (
          <section className="detail">
            <h2>Параметры жестов и телефона</h2>
            <p>Изменения вступят в силу при следующем запуске анализа.</p>
            <fieldset disabled={busy}>
              {[
                ["threshold", "Порог оценки LSTM", 0.5, 0.99, 0.01],
                ["dwell", "Устойчивость сигнала, с", 0.2, 3, 0.05],
                ["gap", "Пауза между эпизодами, с", 0.7, 6, 0.1],
              ].map(([k, n, min, max, step]) => (
                <label key={k}>
                  {n}
                  <input
                    type="range"
                    min={min}
                    max={max}
                    step={step}
                    value={config[k]}
                    onChange={(e) => {
                      let v = { ...config, [k]: +e.target.value };
                      setConfig(v);
                      save("config", v);
                    }}
                  />
                  <b>{config[k]}</b>
                </label>
              ))}
              <button
                onClick={() => {
                  const next = {
                    ...defaultConfig,
                  };
                  setConfig(next);
                  save("config", next);
                }}
              >
                Вернуть исходные значения
              </button>
            </fieldset>
            <p>
              Приоритет проверки повышается при возможном конфликте, резком
              снижении корпуса, последующей неподвижности в наклоне или
              возможном падении. Критерии описаны в разделе «Методика».
            </p>
          </section>
        )}
        {page === 6 && (
          <section className="detail">
            <h2>Как интерпретировать результаты</h2>
            <h3>Двигательная активность и взаимодействие</h3>
            <p>
              Закрепите камеру и оставьте в кадре пространство вокруг людей. Все
              признаки проверяются в одном потоке. Если части тела перекрыты,
              прочерк в сводке указывает на отсутствие измерений. Одиночный
              взмах относится к резким движениям. При двух или более взмахах
              рядом с другим участником за две секунды система предлагает
              проверить возможный конфликт. Ещё одно основание для проверки —
              резкое сближение людей или быстрое движение руки возле корпуса
              другого человека на фоне всплеска активности. Похожий жест
              возможен при передаче инструмента или оказании помощи. По видео
              нельзя установить намерение человека.
            </p>
            <p>
              Для каждой различимой позы измеряется наклон корпуса в плоскости
              кадра. Сигнал появляется при наклоне свыше 50° в течение 2 с,
              почти неподвижном корпусе от 65° в течение 3 с или быстром
              снижении плеч и таза с наклоном за 1 с. Проверьте, не выполняется
              ли работа у низко расположенного узла.
            </p>
            <h3>Признаки утомления</h3>
            <p>
              Для калибровки нужно не менее двух секунд смотреть прямо в камеру
              с открытыми глазами. Одновременно анализируются до двух различимых
              лиц. При потере ориентиров калибровка начинается заново. Система
              отмечает эпизод, если оба глаза остаются раскрыты менее чем на 55%
              от исходного уровня в течение 0,8 с или дольше. Признаком
              возможной зевоты считается расстояние между губами свыше 48%
              ширины рта в течение 1,5 с или дольше. Такое выражение лица бывает
              и при разговоре или смехе. Показатели требуют проверки и сами по
              себе не подтверждают утомление.
            </p>
            <p>
              Пороги экспериментальные. Сопоставьте сигнал с рабочей задачей.
              Повторные взмахи не подтверждают агрессию, а прикрытые глаза сами
              по себе не доказывают утомление.
            </p>
            <h3>Жесты и взаимодействие с предметами</h3>
            <p>
              В кадре должны быть видны плечи, руки и корпус. Разные люди в
              одной сессии суммируются. Смена человека автоматически не
              определяется.
            </p>

            <p>
              «Телефон у руки» требует видимого телефона рядом с кистью. «Рука у
              лица» — только жест. LSTM оценивает последовательность из 20 поз с
              шагом 5. Её оценки экспериментальны, особенно при перекрытиях.
              Суммировать эти показатели как телефонные звонки нельзя. Если
              телефон временно скрыт, устойчивый жест у лица позволяет связать
              две детекции в течение 12 секунд. Жест сам по себе телефонный
              эпизод не создаёт.
            </p>
            <h3>Сигнал и эпизод</h3>
            <p>
              Оператор проверяет зафиксированное действие по записи. Оценки
              моделей относятся к отдельным признакам и доступны в CSV. В
              журнале завершённой записи нажмите время, чтобы проверить
              фрагмент. Отклонённые события сохраняются для аудита.
            </p>
            <h3>Как сопоставлять эпизоды</h3>
            <p>
              На общей шкале сравните начало и длительность движений. Например,
              после быстрого опускания корпуса человек может сразу выпрямиться
              или остаться неподвижным. Для проверки выберите отметку на шкале
              завершённого видео. Измерения относятся ко всей записи и не дают
              оснований для кадровых решений.
            </p>
          </section>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
