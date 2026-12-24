// Laboratory sampler. npm install --no-save playwright (use installed Chrome).
// Run from the project directory. Keep inputs and keypoints outside the repository.
const { chromium } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path");
(async () => {
  const folder = path.resolve(process.argv[2]),
    files = fs
      .readdirSync(folder)
      .filter((n) => n.endsWith(".mp4"))
      .sort();
  const b = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const p = await b.newPage();
    await p.route("**/*", (route) => {
      const name = new URL(route.request().url()).pathname;
      if (name === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<input type="file"><video muted></video>',
        });
      if (name === "/vision.mjs")
        return route.fulfill({
          path: "node_modules/@mediapipe/tasks-vision/vision_bundle.mjs",
          contentType: "text/javascript",
        });
      if (/^\/(wasm|models)\/[\w.-]+$/.test(name))
        return route.fulfill({ path: "public" + name });
      return route.abort();
    });
    await p.goto("http://127.0.0.1:4876");
    await p.evaluate(async () => {
      const { PoseLandmarker, FilesetResolver } = await import("/vision.mjs");
      window.pose = await PoseLandmarker.createFromOptions(
        await FilesetResolver.forVisionTasks("/wasm"),
        {
          baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task" },
          numPoses: 2,
          runningMode: "IMAGE",
        },
      );
    });
    for (const file of files) {
      const output = path.join(folder, file + ".poses.json");
      if (fs.existsSync(output) && fs.existsSync(output + ".gray.json"))
        continue;
      await p.locator("input").setInputFiles(path.join(folder, file));
      const data = await p.evaluate(async () => {
        const video = document.querySelector("video"),
          cv = document.createElement("canvas"),
          ctx = cv.getContext("2d", { willReadFrequently: true });
        await new Promise((ok, no) => {
          video.onloadeddata = ok;
          video.onerror = () => no(Error("video"));
          video.src = URL.createObjectURL(
            document.querySelector("input").files[0],
          );
        });
        const w = (cv.width = Math.min(800, video.videoWidth)),
          h = (cv.height = Math.round(
            (w * video.videoHeight) / video.videoWidth,
          ));
        const frames = [],
          motion = [],
          small = document.createElement("canvas");
        small.width = 96;
        small.height = 54;
        const sc = small.getContext("2d", { willReadFrequently: true });
        sc.imageSmoothingQuality = "high";
        for (let i = 0; i < video.duration * 10; i++) {
          await new Promise((ok) => {
            video.onseeked = ok;
            video.currentTime = i / 10;
          });
          ctx.drawImage(video, 0, 0, w, h);
          sc.drawImage(cv, 0, 0, 96, 54);
          const rgb = sc.getImageData(0, 0, 96, 54).data;
          motion.push(
            Array.from({ length: 96 * 54 }, (_, i) =>
              Math.round(
                0.299 * rgb[i * 4] +
                  0.587 * rgb[i * 4 + 1] +
                  0.114 * rgb[i * 4 + 2],
              ),
            ),
          );
          frames.push(
            window.pose.detect(cv).landmarks.map((a) =>
              [
                0, 2, 5, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28,
              ].map((j) => ({
                x: a[j].x * w,
                y: a[j].y * h,
                q: a[j].visibility,
              })),
            ),
          );
        }
        URL.revokeObjectURL(video.src);
        return { frames, motion };
      });
      fs.writeFileSync(output, JSON.stringify(data.frames));
      fs.writeFileSync(output + ".gray.json", JSON.stringify(data.motion));
      console.log(
        file,
        data.frames.length,
        data.frames.filter((x) => x.length === 2).length,
      );
    }
  } finally {
    await b.close();
  }
})();
