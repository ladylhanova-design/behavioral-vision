import * as tf from "@tensorflow/tfjs";
import { makeMotion, makeSite, makeDesk, posePoints } from "./behavior.js";
import {
  FaceLandmarker,
  PoseLandmarker,
  ObjectDetector,
  FilesetResolver,
} from "@mediapipe/tasks-vision";
import { classify } from "./lstm";
import { signals } from "./core";
import { setWasmPaths } from "@tensorflow/tfjs-backend-wasm";
setWasmPaths("/wasm/");
let pose, phone, weights;
let site, desk;
export async function load(scene) {
  if (scene === "site" || scene === "desk") {
    const files = await FilesetResolver.forVisionTasks("/wasm");
    if (scene === "site")
      site ??= await PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task" },
        numPoses: 2,
        runningMode: "IMAGE",
      });
    else
      desk ??= await FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "/models/face_landmarker.task" },
        numFaces: 2,
        runningMode: "IMAGE",
      });
    return null;
  }
  if (!pose) {
    await tf.setBackend("wasm");
    await tf.ready();
  }
  pose ??= await tf.loadGraphModel("/models/model.json");
  tf.tidy(() => {
    pose.predict(tf.zeros([1, 256, 256, 3], "int32")).dataSync();
  });
  phone ??= await ObjectDetector.createFromOptions(
    await FilesetResolver.forVisionTasks("/wasm"),
    {
      baseOptions: { modelAssetPath: "/models/phone.tflite" },
      scoreThreshold: 0.25,
      categoryAllowlist: ["cell phone"],
    },
  );
  weights ??= await fetch("/models/action.json")
    .then((r) => r.json())
    .catch(() => null);
  return !!weights;
}
export function createAnalyzer() {
  const field = makeSite(),
    operator = makeDesk(),
    motion = makeMotion(),
    small = document.createElement("canvas");
  small.width = 96;
  small.height = 54;
  const sc = small.getContext("2d", { willReadFrequently: true });
  sc.imageSmoothingQuality = "high";
  let seq = [],
    counter = 0,
    cls,
    boxes = [],
    last = -1,
    lastBox = -1,
    lastFull = -1;
  const cv = document.createElement("canvas"),
    ctx = cv.getContext("2d", { willReadFrequently: true });
  return function analyze(v, t, config) {
    const w = (cv.width = Math.min(800, v.videoWidth)),
      h = (cv.height = Math.round((v.videoHeight * w) / v.videoWidth));
    ctx.drawImage(v, 0, 0, w, h);
    if (config.scene === "site") {
      const result = field(
        site.detect(cv).landmarks.map((a) => posePoints(a, w, h)),
        t,
      );
      sc.drawImage(cv, 0, 0, 96, 54);
      const rgb = sc.getImageData(0, 0, 96, 54).data;
      const gray = Uint8Array.from({ length: 96 * 54 }, (_, i) =>
        Math.round(
          0.299 * rgb[i * 4] + 0.587 * rgb[i * 4 + 1] + 0.114 * rgb[i * 4 + 2],
        ),
      );
      const burst = motion(gray, t, result.person);
      if (burst) result.found.burst = burst;
      return { w, h, ...result };
    }
    if (config.scene === "desk")
      return { w, h, ...operator(desk.detect(cv).faceLandmarks, t, w, h) };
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
    const person = p.slice(5, 13).filter((a) => a.q > 0.22).length >= 3;
    if (t - last > 0.6 || !person) {
      seq = [];
      cls = null;
      counter = 0;
    }
    if (t - lastBox >= 0.18 || lastBox < 0) {
      boxes = [];
      if (!boxes.length && person) {
        const hand = [p[9], p[10]].sort((a, b) => b.q - a.q)[0];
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
      if (!boxes.length && person && t - lastFull > 0.5) {
        boxes = phone.detect(cv).detections.map((d) => ({
          x: d.boundingBox.originX,
          y: d.boundingBox.originY,
          w: d.boundingBox.width,
          h: d.boundingBox.height,
          score: d.categories[0].score,
        }));
        lastFull = t;
      }
      lastBox = t;
    }
    if (
      person &&
      p[11].q > 0.22 &&
      p[12].q > 0.22 &&
      p[5].q > 0.22 &&
      p[6].q > 0.22
    ) {
      seq.push(p);
      counter++;
      if (seq.length > 20) seq.shift();
      if (weights && seq.length === 20 && counter % 5 === 0)
        cls = classify(seq, weights);
    } else {
      seq = [];
      counter = 0;
      cls = null;
    }
    last = t;
    return {
      p,
      boxes,
      w,
      h,
      person,
      cls,
      found: person ? signals(p, boxes, cls, config.threshold) : {},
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
    return;
  }
  if (!f.person) return;
  if (f.people) {
    f.people.forEach((p, i) => skeleton(c, p, i ? "#8cbcff" : "#58ffe2"));
    return;
  }
  skeleton(c, f.p, "#58ffe2");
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
