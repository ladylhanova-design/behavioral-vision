import * as tf from "@tensorflow/tfjs";
import {
  addMotionEvidence,
  makeTracks,
  mergeEvidence,
  makeMotion,
  makeBodyAnalyzer,
  makeFaceAnalyzer,
  posePoints,
} from "./behavior.js";
import {
  FaceLandmarker,
  PoseLandmarker,
  ObjectDetector,
  FilesetResolver,
} from "@mediapipe/tasks-vision";
import { classify } from "./lstm";
import { signals, mid, distance } from "./core";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";
setWasmPaths("/wasm/");
let pose, phone, weights;
let bodyDetector, faceDetector;
export async function load() {
  const files = await FilesetResolver.forVisionTasks("/wasm");

  bodyDetector ??= await PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task" },
    numPoses: 2,
    runningMode: "IMAGE",
  });
  faceDetector ??= await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/models/face_landmarker.task" },
    numFaces: 2,
    runningMode: "IMAGE",
  });
  if (!pose) {
    await tf.setBackend("wasm");
    await tf.ready();
  }
  pose ??= await tf.loadGraphModel("/models/model.json");
  tf.tidy(() => {
    pose.predict(tf.zeros([1, 256, 256, 3], "int32")).dataSync();
  });
  phone ??= await ObjectDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/models/phone.tflite" },
    scoreThreshold: 0.25,
    categoryAllowlist: ["cell phone"],
  });
  weights ??= await fetch("/models/action.json")
    .then((r) => r.json())
    .catch(() => null);
  return !!weights;
}
export function createAnalyzer() {
  const field = makeBodyAnalyzer(),
    motion = makeMotion(),
    small = document.createElement("canvas");
  small.width = 96;
  small.height = 54;
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.imageSmoothingQuality = "high";
  const operator = makeFaceAnalyzer(),
    tracks = makeTracks("arms", 0.55);
  let boxes = [],
    lastBox = -1,
    lastFull = -1,
    handIndex = 0;
  const cv = document.createElement("canvas"),
    ctx = cv.getContext("2d", { willReadFrequently: true });
  return function analyze(v, t, config) {
    const w = (cv.width = Math.min(800, v.videoWidth)),
      h = (cv.height = Math.round((v.videoHeight * w) / v.videoWidth));
    ctx.drawImage(v, 0, 0, w, h);
    const poses = bodyDetector
      .detect(cv)
      .landmarks.map((a) => posePoints(a, w, h));
    const faces = faceDetector.detect(cv).faceLandmarks;
    const face = operator(faces, t, w, h);
    const result = field(poses, t);

    const multiple = poses.length > 1 || faces.length > 1;
    sc.drawImage(cv, 0, 0, 96, 54);
    const rgb = sc.getImageData(0, 0, 96, 54).data;
    const gray = Uint8Array.from({ length: 96 * 54 }, (_, i) =>
      Math.round(
        0.299 * rgb[i * 4] + 0.587 * rgb[i * 4 + 1] + 0.114 * rgb[i * 4 + 2],
      ),
    );
    const burst = motion(
      gray,
      t,
      result.person || poses.some((p) => p[5].q > 0.45 && p[6].q > 0.45),
    );
    addMotionEvidence(result, burst, t);
    const found = { ...result.found, ...face.found };
    const usable = (p, i) =>
      p[i].q > 0.22 && p[i].x >= 0 && p[i].x < w && p[i].y >= 0 && p[i].y < h;
    const upper = (p) =>
      [5, 6].some((i) => usable(p, i)) &&
      [5, 6, 7, 8, 9, 10, 11, 12].filter((i) => usable(p, i)).length >= 3;
    let candidates = poses.filter(upper);
    // Recover a partial upper body when the full-body detector has no usable shoulders.
    if (!candidates.length && !face.markers.length) {
      const size = Math.max(w, h),
        dx = Math.floor((size - w) / 2),
        dy = Math.floor((size - h) / 2);
      const data = tf.tidy(() => {
        const input = tf.browser.fromPixels(cv).pad([
          [dy, size - h - dy],
          [dx, size - w - dx],
          [0, 0],
        ]);
        const a = tf.image
          .resizeBilinear(input, [256, 256])
          .cast("int32")
          .expandDims();
        return pose.predict(a).dataSync();
      });
      const p = Array.from({ length: 17 }, (_, i) => ({
        x: data[i * 3 + 1] * size - dx,
        y: data[i * 3] * size - dy,
        q: data[i * 3 + 2],
      }));
      if (upper(p)) candidates = [p];
    }
    const bodies = tracks(
      candidates.map((p) => ({
        p,
        center: mid(p[5], p[6]),
        size: Math.max(28, distance(p[5], p[6]), distance(p[0], p[5])),
      })),
      t,
    );
    const hands = bodies
      .flatMap(({ p }) =>
        [9, 10].filter((i) => usable(p, i)).map((i) => ({ hand: p[i], p })),
      )
      .sort((a, b) => b.hand.q - a.hand.q);
    if (!hands.length) {
      boxes = [];
      lastBox = -1;
    }
    if (hands.length && (lastBox < 0 || t - lastBox >= 0.18)) {
      boxes = [];
      {
        const { hand, p } = hands[handIndex++ % hands.length];
        const size = Math.round(
          Math.min(
            w,
            h,
            Math.max(170, Math.hypot(p[5].x - p[6].x, p[5].y - p[6].y) * 3),
          ),
        );
        if (hand.q > 0.25) {
          const x = Math.round(
            Math.min(w - size, Math.max(0, hand.x - size * 0.5)),
          );
          const y = Math.round(
            Math.min(h - size, Math.max(0, hand.y - size * 0.68)),
          );
          const roi = document.createElement("canvas");
          roi.width = roi.height = size;
          const cc = roi.getContext("2d");
          cc.filter = "brightness(145%)";
          cc.drawImage(cv, x, y, size, size, 0, 0, size, size);
          boxes = phone.detect(roi).detections.map((d) => ({
            x: x + d.boundingBox.originX,
            y: y + d.boundingBox.originY,
            w: d.boundingBox.width,
            h: d.boundingBox.height,
            score: d.categories[0].score,
          }));
        }
      }
      if ((!boxes.length || hands.length > 2) && t - lastFull > 0.5) {
        boxes.push(
          ...phone.detect(cv).detections.map((d) => ({
            x: d.boundingBox.originX,
            y: d.boundingBox.originY,
            w: d.boundingBox.width,
            h: d.boundingBox.height,
            score: d.categories[0].score,
          })),
        );
        lastFull = t;
      }
      lastBox = t;
    }
    // Each detection is attributed only to its closest visible wrist.
    const nearest = boxes.map(
      (box) =>
        hands
          .slice()
          .sort(
            (a, b) =>
              distance(a.hand, { x: box.x + box.w / 2, y: box.y + box.h / 2 }) -
              distance(b.hand, { x: box.x + box.w / 2, y: box.y + box.h / 2 }),
          )[0]?.p,
    );
    let classReady = false;
    for (const { p, state } of bodies) {
      const sequence = (state.sequence ??= []);
      if ([5, 6, 11, 12].every((i) => usable(p, i))) {
        sequence.push(p);
        if (sequence.length > 20) sequence.shift();
        if (weights && sequence.length === 20) {
          if (!state.cls || state.frames % 5 === 0)
            state.cls = classify(sequence, weights);
          state.frames = (state.frames ?? 0) + 1;
          classReady = true;
        }
      } else {
        state.sequence = [];
        state.cls = null;
        state.frames = 0;
      }
      const visible = p.map((pt, i) => (usable(p, i) ? pt : { ...pt, q: 0 }));
      const local = signals(
        visible,
        boxes.filter((_, i) => nearest[i] === p),
        state.cls,
        config.threshold,
      );
      mergeEvidence(found, local, state.id);
    }
    const handsVisible = hands.length > 0;
    return {
      ...result,
      found,
      w,
      h,
      boxes,
      markers: face.markers,
      face: face.person,
      faceHint: face.detail,
      multiple,
      single: handsVisible,
      people: candidates.length ? candidates : result.people,
      p: !multiple && candidates.length === 1 ? candidates[0] : null,
      coverage: {
        closed: face.person,
        mouth: face.person,
        drop: result.person,
        bend: result.person,
        still: result.person,
        burst:
          result.person || poses.some((p) => p[5].q > 0.45 && p[6].q > 0.45),
        reach: result.pair,
        conflict: result.pair,
        phone: handsVisible,
        gesture: handsVisible,
        force: classReady,
        motion: classReady,
        drink: classReady,
        eat: classReady,
        fall: classReady,
        posePhone: classReady,
      },
    };
  };
}
export function draw(canvas, f, show) {
  const c = canvas.getContext("2d");
  canvas.width = f.w;
  canvas.height = f.h;
  if (!show) return;
  if (f.markers) {
    c.fillStyle = "#5dffe0";
    for (const a of f.markers) {
      c.beginPath();
      c.arc(a.x, a.y, 2, 0, Math.PI * 2);
      c.fill();
    }
  }
  if (f.people) {
    f.people.forEach((p, i) => skeleton(c, p, i ? "#8cbcff" : "#58ffe2"));
  }
  for (const b of f.boxes) {
    c.strokeStyle = "#ffd957";
    c.strokeRect(b.x, b.y, b.w, b.h);
    c.fillStyle = "#ffd957";
    c.fillRect(b.x, b.y - 19, 103, 19);
    c.fillStyle = "#172230";
    c.font = "bold 12px Arial";
    c.fillText("Телефон " + Math.round(100 * b.score) + "%", b.x + 4, b.y - 5);
  }
}

function skeleton(c, p, color) {
  c.lineWidth = 2;
  c.strokeStyle = color;
  for (const [i, j] of [
    [5, 6],
    [5, 7],
    [7, 9],
    [6, 8],
    [8, 10],
    [5, 11],
    [6, 12],
    [11, 12],
    [11, 13],
    [13, 15],
    [12, 14],
    [14, 16],
  ]) {
    const a = p[i],
      b = p[j];
    if (Math.min(a.q, b.q) < 0.22) continue;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.stroke();
  }
  for (const a of p.filter((a) => a.q > 0.22)) {
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(a.x, a.y, 3, 0, 2 * Math.PI);
    c.fill();
    c.stroke();
  }
}
