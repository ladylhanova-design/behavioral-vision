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
  ScanEye,
  Info,
  Trash2,
  CircleDot,
  History,
  BookOpen,
} from "lucide-react";
import {
  Session,
  kinds,
  clock,
  stats,
  csv,
  status,
  classes,
  periods,
  csvPeriods,
} from "./core";
import { load, createAnalyzer, draw } from "./vision";
import { collect, features, nearest } from "./gait";
import "./style.css";
import { scenarios } from "./behavior.js";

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
  scene: "site",
  zone: "Площадка",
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
      return a.scene ? a : { ...a, scene: "site", zone: "Площадка" };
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
  function changeScene(scene) {
    if (busy) return;
    const next = { ...config, scene, zone: scenarios[scene].name };
    setConfig(next);
    save("config", next);
    select(null);
    setMode("idle");
    setFull(null);
    setFilter("all");
    err("");
    const v = video.current;
    v.pause();
    v.onended = null;
    v.removeAttribute("src");
    v.load();
    if (r.url) URL.revokeObjectURL(r.url);
    run.current = { s: new Session(next), legs: [] };
    canvas.current.width = 1;
  }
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
        const before = cur.s.events.length;
        cur.s.step(t, f.found, f.person, f.pair);
        const high = cur.s.events
          .slice(before)
          .find((e) => e.priority === "Высокий");
        if (high)
          cur.alert = {
            name: high.sequence
              ? "Неподвижность после резкого снижения"
              : kinds[high.k][0],
            until: t + 4,
          };
        draw(canvas.current, f, show.current);
        if (cur.gait) {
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
      gait: consent && config.scene === "solo",
    });
    canvas.current.width = 1;
    try {
      const hasNet = await load(config.scene);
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
  const phone = stats(s, "phone"),
    pending = s.events.filter((e) => e.status === "pending").length;
  const scene = s.config.scene || "solo",
    view = scenarios[scene];
  const chart = view.keys
    .map((k) => ({ ...stats(s, k), k }))
    .sort((a, b) => b.count - a.count);
  const metrics = [
    [Timer, "Время анализа", clock(s.time), s.type || "Нет источника"],
    scene === "site"
      ? [
          UsersRound,
          "Оба в кадре",
          (s.paired || 0).toFixed(1) + " с",
          "Две различимые позы",
        ]
      : scene === "desk"
        ? [
            Eye,
            "Глаза прикрыты",
            s.seen >= 10 ? pct(s.closedTime / s.seen) : "—",
            "Из " + s.seen.toFixed(1) + " с наблюдения",
          ]
        : [
            Smartphone,
            "Телефон у руки",
            phone.count,
            phone.seconds.toFixed(1) + " с суммарно",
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
    .filter((e) => filter === "all" || filter === e.k || filter === e.status)
    .reverse();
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
          <span className="dot" /> Прототип 1.1
          <br />
          Анализ поведения
        </footer>
      </aside>
      <main>
        <div className="top">
          <div>
            <small>
              Видеоаналитика <ChevronRight /> {selected ? "Архив" : view.name}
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
            Архив · {new Date(s.key).toLocaleString("ru")} · {s.config.zone}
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
        {page === 0 && (
          <div className="scenarios" role="group" aria-label="Сценарий съёмки">
            {Object.entries(scenarios).map(([k, a], i) => {
              const Icon = [UsersRound, Eye, PersonStanding][i];
              return (
                <button
                  key={k}
                  disabled={busy}
                  aria-pressed={scene === k}
                  onClick={() => changeScene(k)}
                >
                  <Icon />
                  <span>
                    {a.name}
                    <small>{a.sub}</small>
                  </span>
                </button>
              );
            })}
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
        {busy && r.alert?.until > s.time && (
          <div className="notice warn" role="status">
            Проверьте эпизод · {r.alert.name}
            <button
              onClick={() => {
                r.alert = null;
                nav(1);
              }}
            >
              Проверить
            </button>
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
                {scene === "desk" ? "Показывать точки" : "Показывать скелет"}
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
                  {demo && scene === "solo" && (
                    <video muted playsInline src="/sample.mp4#t=2" />
                  )}
                  <div>
                    <ScanEye size={48} />
                    <h2>
                      {mode === "loading" ? "Подготовка моделей…" : view.title}
                    </h2>
                    <p>
                      {mode === "loading"
                        ? "Первый запуск может занять несколько секунд"
                        : view.hint}
                    </p>
                    {mode === "idle" && scene === "solo" && demo && (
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
                  ? f.detail || (f.person ? "Поза найдена" : "Поза не видна")
                  : "Видео остаётся на устройстве"}
              </small>
              <small>
                {r.s.samples > 2
                  ? (r.s.samples / Math.max(0.1, r.s.time)).toFixed(1) +
                    " кадр/с · " +
                    r.latency +
                    " мс"
                  : view.model}
              </small>
            </div>
          </section>
          <section className="summary">
            <div className="bar">
              <h2>Эпизоды за сессию</h2>
              <button onClick={() => nav(2)} aria-label="Подробная аналитика">
                <ChevronRight />
              </button>
            </div>
            {chart.slice(0, 5).map((a) => (
              <button
                key={a.k}
                className="stat"
                onClick={() => {
                  nav(1);
                  setFilter(a.k);
                }}
              >
                <i style={{ background: kinds[a.k][1] }} />
                {kinds[a.k][0]}
                <b>{a.count}</b>
              </button>
            ))}
            <div className="result">
              <small>{busy ? "Текущие признаки" : "Режим обработки"}</small>
              <b>
                {busy && f
                  ? !f.person && !f.found.burst && scene !== "solo"
                    ? f.detail
                    : Object.keys(f.found)
                        .map((k) => kinds[k][0])
                        .join(" · ") || "Нет устойчивого сигнала"
                  : view.name}
              </b>
              <small>
                {scene !== "solo"
                  ? view.note
                  : full === false
                    ? "Без весов LSTM"
                    : busy && f?.cls
                      ? "LSTM · " + classes[f.cls.i] + " · " + pct(f.cls.score)
                      : "Поза и детектор телефона"}
              </small>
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
            {demo && scene === "solo" && mode === "done" && (
              <button onClick={() => start("Пример")}>
                <Play />
                Повторить пример
              </button>
            )}
            <span>
              {scene === "desk"
                ? "Только с согласия участника"
                : "Без микрофона"}
            </span>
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
                    {view.keys.map((k) => (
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
                      "Время",
                      "Оценка",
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
                      <td>
                        <i style={{ background: kinds[e.k][1] }} />
                        {kinds[e.k][0]}
                        <small>{e.why}</small>
                      </td>
                      <td>{(e.end - e.start).toFixed(1)} с</td>
                      <td>{e.score == null ? "—" : pct(e.score)}</td>
                      <td>{e.priority}</td>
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
                  ? !s.seen
                    ? "Пока недостаточно видимых данных для анализа"
                    : "Подходящих событий пока нет"
                  : "Здесь появятся эпизоды после начала анализа"}
              </p>
            )}
          </section>
        )}
        {page === 2 && (
          <section className="detail">
            <h2>Частота и длительность действий</h2>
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
                      <td>{s.hits[a.k] || 0}</td>
                      <td>{a.count}</td>
                      <td>{a.verified}</td>
                      <td>{a.seconds.toFixed(1)} с</td>
                      <td>{a.freq?.toFixed(1) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {scene === "solo" ? (
              <>
                <h3>Проверка правила объединения</h3>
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
            ) : (
              <>
                <h3>Качество наблюдения</h3>
                <div className="compare">
                  <div>
                    <small>
                      {scene === "desk"
                        ? "После калибровки"
                        : "Видна хотя бы одна поза"}
                    </small>
                    <b>{s.seen.toFixed(1)} с</b>
                  </div>
                  <div>
                    <small>
                      {scene === "desk"
                        ? "Глаза прикрыты или закрыты"
                        : "Видны две позы"}
                    </small>
                    <b>
                      {(scene === "desk" ? s.closedTime : s.paired).toFixed(1)}{" "}
                      с
                    </b>
                  </div>
                  <div>
                    <small>
                      Без измерения {scene === "desk" ? "глаз" : "позы"}
                    </small>
                    <b>{Math.max(0, s.time - s.seen).toFixed(1)} с</b>
                  </div>
                </div>
                <p>{view.note}</p>
                <p>
                  {scene === "site"
                    ? "Всплеск движения может быть вызван техникой или вибрацией камеры. Для анализа наклона нужен один видимый человек. Без двух различимых поз взмах рядом с человеком оценить нельзя."
                    : "Доля закрытия глаз включает короткие моргания и появляется после 10 секунд наблюдения. В журнале отображаются только эпизоды от 0,8 секунды. Время калибровки и потери лица исключается из знаменателя."}
                </p>
              </>
            )}
            {scene !== "solo" && s.intervals?.length > 0 && (
              <>
                <h3>Динамика за каждые 30 секунд</h3>
                <p>
                  Время сигнала определяет интервал. Последний интервал может
                  быть короче.{" "}
                  {scene === "desk"
                    ? "При видимости менее 10 секунд доля не рассчитывается."
                    : "Доля рассчитана от длительности интервала."}
                </p>
                <div className="scroll">
                  <table>
                    <thead>
                      <tr>
                        {[
                          "Период",
                          "Наблюдение",
                          scene === "desk" ? "Глаза прикрыты" : "Две позы",
                          "Доля",
                          "Сигналы",
                        ].map((x) => (
                          <th key={x}>{x}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {periods(s).map((r) => {
                        const share =
                          scene === "desk"
                            ? r.share
                            : r.paired / (r.end - r.start);
                        return (
                          <tr key={r.start}>
                            <td>
                              {clock(r.start)} – {clock(r.end)}
                            </td>
                            <td>{r.seen.toFixed(1)} с</td>
                            <td>
                              {(scene === "desk" ? r.closed : r.paired).toFixed(
                                1,
                              )}{" "}
                              с
                            </td>
                            <td>
                              {share == null ? "—" : pct(share)}
                              <div
                                className="meter"
                                style={{
                                  width: pct(share || 0),
                                  background: "var(--blue)",
                                }}
                              />
                            </td>
                            <td>{r.events}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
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
            <h3>Временная шкала</h3>
            <div className="timeline">
              {s.events
                .filter((e) => e.status !== "rejected")
                .map((e) => (
                  <div
                    key={e.id}
                    title={kinds[e.k][0] + " " + clock(e.start)}
                    style={{
                      background: kinds[e.k][1],
                      top: 4 + view.keys.indexOf(e.k) * 8,
                      left: (e.start / s.time) * 100 + "%",
                      width: ((e.end - e.start) / s.time) * 100 + "%",
                    }}
                  />
                ))}
            </div>
            {scene === "solo" && (
              <p>
                Поза видна примерно {s.seen.toFixed(1)} с из {s.time.toFixed(1)}{" "}
                с. Эпизод использования телефона предполагается только при
                наличии детекции предмета у руки. Это не число поднятий телефона
                со стола.
              </p>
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
              Включите сбор до запуска. В мониторинге выберите «Один участник» и
              запишите один проход сбоку в полный рост. Завершите сессию,
              вернитесь сюда и сохраните образец. Для сравнения запустите новую
              сессию с другим проходом.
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
                  {a.type} · {a.config.zone} · {clock(a.time)} ·{" "}
                  {a.events.length} соб.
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
            <p>
              Изменения применяются при следующем запуске сценария «Один
              участник».
            </p>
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
                    scene: config.scene,
                    zone: config.zone,
                  };
                  setConfig(next);
                  save("config", next);
                }}
              >
                Вернуть исходные значения
              </button>
            </fieldset>
            <p>
              Приоритет проверки повышается при резком снижении корпуса,
              последующей неподвижности в наклоне или возможном падении. Условия
              для площадки и операторной описаны в методике.
            </p>
          </section>
        )}
        {page === 6 && (
          <section className="detail">
            <h2>Как интерпретировать результаты</h2>
            <h3>Площадка · до двух человек</h3>
            <p>
              Закрепите камеру, оставьте в кадре пространство вокруг людей.
              Система отмечает быстрый взмах кисти рядом с другим человеком и
              всплеск движения в сцене. Первый признак требует двух различимых
              поз, второй чувствителен также к перемещению оборудования.{" "}
              {scenarios.site.note}
            </p>
            <p>
              Для одного человека измеряется наклон корпуса в плоскости кадра.
              Сигнал появляется при наклоне свыше 50° в течение 2 с, почти
              неподвижном корпусе от 65° в течение 3 с или быстром снижении плеч
              и таза с наклоном за 1 с. Проверьте, не выполняется ли работа у
              низко расположенного узла.
            </p>
            <h3>Операторная · один доброволец</h3>
            <p>
              {scenarios.desk.hint} При смене участника запустите новую сессию.
              После калибровки фиксируются двустороннее прикрытие глаз ниже 55%
              начального раскрытия от 0,8 с и раскрытие рта свыше 48% его ширины
              от 1,5 с. {scenarios.desk.note}
            </p>
            <p>
              Прочерк в графе оценки означает применение геометрического или
              временного правила. Пороги экспериментальные. Нулевая частота при
              плохом обзоре ничего не говорит об отсутствии события.
            </p>
            <h3>Один участник · жесты</h3>
            <p>
              В кадре должны быть видны плечи, руки и корпус. Разные люди в
              одной сессии суммируются. Смена человека автоматически не
              определяется.
            </p>
            <h3>Три признака жестов</h3>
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
              Оценка в журнале — максимум оценки детектора, кисти или класса за
              эпизод. Это разные величины. Решение о событии принимает оператор.
              В журнале завершённой записи нажмите время, чтобы проверить
              фрагмент. Отклонённые события сохраняются для аудита.
            </p>
            <h3>Проверка гипотезы</h3>
            <p>
              Разметьте эпизоды на независимых записях. Сравните модель по позе
              и правило «предмет + кисть» по пропускам, ложным тревогам в час и
              задержке. Данные не подтверждают пригодность для автоматических
              кадровых решений.
            </p>
          </section>
        )}
      </main>
    </>
  );
}
createRoot(document.getElementById("root")).render(<App />);
