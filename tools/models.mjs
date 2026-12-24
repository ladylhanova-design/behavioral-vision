import { mkdir, cp, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
await mkdir("public/models", { recursive: true });
await cp("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});
for (const name of [
  "tfjs-backend-wasm",
  "tfjs-backend-wasm-simd",
  "tfjs-backend-wasm-threaded-simd",
]) {
  await cp(
    "node_modules/@tensorflow/tfjs-backend-wasm/dist/" + name + ".wasm",
    "public/wasm/" + name + ".wasm",
  );
}
const hashes = {
  "pose_landmarker_lite.task":
    "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
  "face_landmarker.task":
    "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
  "model.json":
    "957721af760b24a1abc93ce5d42caf0cb7795723ab873d3791f5f42f5cb8c7ca",
  "group1-shard1of3.bin":
    "58dd47fd600a4849c342ce14e2ec32102744ca3d5f7fd9e6888d284f7f922cba",
  "group1-shard2of3.bin":
    "08da980bc00886854f29b49b9c14528cd41626c0498c67b450de394713f1d0bc",
  "group1-shard3of3.bin":
    "c1c6b712e33456aa95aa556b6425528d04fe8730ce9b92de38ec58e947fede34",
  "phone.tflite":
    "0720bf247bd76e6594ea28fa9c6f7c5242be774818997dbbeffc4da460c723bb",
};
for (const [file, hash] of Object.entries(hashes)) {
  const url = file.endsWith(".task")
    ? "https://storage.googleapis.com/mediapipe-models/" +
      file.split("_lite")[0].split(".")[0] +
      "/" +
      file.split(".")[0] +
      "/float16/1/" +
      file
    : file === "phone.tflite"
      ? "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite"
      : "https://tfhub.dev/google/tfjs-model/movenet/singlepose/thunder/4/" +
        file +
        "?tfjs-format=file";
  const path = "public/models/" + file;
  const ok = (data) => createHash("sha256").update(data).digest("hex") === hash;
  if (await readFile(path).then(ok, () => false)) continue;
  const data = execFileSync("curl", ["-fsSL", "--retry", "2", url], {
    maxBuffer: 10e6,
  });
  if (!ok(data)) throw Error("Unexpected artifact: " + file);
  await writeFile(path, data);
}
