#!/usr/bin/env node
// Record clips and PNG screenshots of THORN from the live site, and only there.
//
//   node promo/capture/capture.mjs                    all scripted shots
//   node promo/capture/capture.mjs hub quiz           some of them
//   node promo/capture/capture.mjs --stills           screenshots only
//   node promo/capture/capture.mjs --manual climb_high
//                                                     a visible window: you play,
//                                                     F9 starts and stops recording
//   node promo/capture/capture.mjs --dry-run          print the plan, open nothing
//
// Options: --chrome <path>  use this Chrome/Chromium instead of Playwright's
//          --size 1920x1080 window size (integer multiples of 480x270)
//          --profile <dir>  keep the save between runs (decks, intro seen)
//          --out <dir>      default promo/raw; screenshots go to promo/screenshots
//
// The canvas is recorded with MediaRecorder at 60 fps and a high bitrate:
// Playwright's own video is 25 fps and too compressed for pixel art.
import { readFileSync, mkdirSync, createWriteStream, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROMO = resolve(HERE, "..");
const SITE = JSON.parse(readFileSync(join(PROMO, "edit.json"), "utf8")).url + "/";
const PLAN = JSON.parse(readFileSync(join(HERE, "shots.json"), "utf8"));
const VERBS = { wait: 1, key: 1, down: 1, up: 1, click: 2 };

const { values: o, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    stills: { type: "boolean" }, "dry-run": { type: "boolean" }, manual: { type: "string" },
    chrome: { type: "string" }, size: { type: "string", default: "1920x1080" },
    profile: { type: "string" }, out: { type: "string", default: join(PROMO, "raw") },
  },
});

function fail(msg) { console.error(msg); process.exit(1); }

const [width, height] = o.size.split("x").map(Number);
if (width % 480 || height % 270 || width / 480 !== height / 270)
  fail(`--size ${o.size}: use a whole multiple of 480x270, such as 1920x1080 or 3840x2160`);

function stepsOf(shot) {
  return [...(shot.from ? PLAN[shot.from] : []), ...(shot.before ?? [])];
}
for (const [id, s] of Object.entries(PLAN.shots))
  for (const st of [...stepsOf(s), ...(s.during ?? [])])
    if (!(st[0] in VERBS) || st.length <= VERBS[st[0]]) fail(`shots.json: bad step in ${id}: ${JSON.stringify(st)}`);

const names = o.manual ? [o.manual]
  : positionals.length ? positionals
  : Object.keys(PLAN.shots).filter((n) => !PLAN.shots[n].manual_only);
for (const n of names) if (!PLAN.shots[n]) fail(`unknown shot "${n}". Known: ${Object.keys(PLAN.shots).join(", ")}`);
if (!o.manual) for (const n of names)
  if (PLAN.shots[n].manual_only) fail(`${n} ${PLAN.shots[n].why}`);

if (o["dry-run"]) {
  console.log(`site ${SITE}  window ${width}x${height}  mode ${o.manual ? "manual" : "scripted"}`);
  for (const n of names) {
    const s = PLAN.shots[n];
    console.log(`${n}: ${s.seconds}s, still ${s.still}.png, ${stepsOf(s).length} steps before, ${(s.during ?? []).length} during`);
  }
  process.exit(0);
}

const pw = await import("playwright").catch(() => import("playwright-core"))
  .catch(() => fail("Playwright is not installed: see promo/README.md"));
const { chromium } = pw.default ?? pw;

async function play(page, steps) {
  for (const [verb, a, b] of steps) {
    if (verb === "wait") await page.waitForTimeout(a);
    else if (verb === "key") await page.keyboard.press(a, { delay: 60 });
    else if (verb === "down") await page.keyboard.down(a);
    else if (verb === "up") await page.keyboard.up(a);
    else await page.mouse.click(a * width, b * height, { delay: 60 });
  }
}

// Runs in the page. Chunks go out one at a time, in order.
function startRecorder() {
  const canvas = document.getElementById("glcanvas");
  const type = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"]
    .find((t) => MediaRecorder.isTypeSupported(t));
  const rec = new MediaRecorder(canvas.captureStream(60), { mimeType: type, videoBitsPerSecond: 60e6 });
  let queue = Promise.resolve();
  rec.ondataavailable = (e) => {
    queue = queue.then(async () => {
      const bytes = new Uint8Array(await e.data.arrayBuffer());
      let s = "";
      for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
      await window.thornChunk(btoa(s));
    });
  };
  window.thornStop = () => new Promise((done) => {
    rec.onstop = () => queue.then(done);
    rec.stop();
  });
  rec.start(500);
}

const outDir = resolve(o.out), stillDir = join(PROMO, "screenshots");
mkdirSync(outDir, { recursive: true });
mkdirSync(stillDir, { recursive: true });

async function open() {
  const launch = {
    headless: !o.manual, executablePath: o.chrome,
    viewport: { width, height }, deviceScaleFactor: 1,
    args: ["--autoplay-policy=no-user-gesture-required", "--force-color-profile=srgb", "--hide-scrollbars"],
  };
  let browser = null, ctx;
  if (o.profile) ctx = await chromium.launchPersistentContext(resolve(o.profile), launch);
  else {
    browser = await chromium.launch(launch);
    ctx = await browser.newContext(launch);
  }
  const page = ctx.pages()[0] ?? await ctx.newPage();
  let sink = null;
  await page.exposeFunction("thornChunk", (b64) => { sink?.write(Buffer.from(b64, "base64")); });
  // A certificate or network error stops here. It is never bypassed.
  const res = await page.goto(SITE, { waitUntil: "load", timeout: 60000 })
    .catch((e) => fail(`could not open ${SITE}: ${e.message.split("\n")[0]}`));
  if (!res.ok() || new URL(page.url()).origin !== new URL(SITE).origin)
    fail(`${SITE} answered ${res.status()} at ${page.url()}`);
  const got = await page.evaluate(() => { const c = document.getElementById("glcanvas"); return [c.width, c.height]; });
  if (got[0] !== width || got[1] !== height) console.warn(`canvas is ${got.join("x")}, not ${o.size}`);
  return {
    page,
    close: () => browser ? browser.close() : ctx.close(),
    async start(file) { sink = createWriteStream(file); await page.evaluate(startRecorder); },
    async stop(file) {
      await page.evaluate(() => window.thornStop());
      await new Promise((r) => sink.end(r));
      sink = null;
      console.log(`${file}  ${(statSync(file).size / 1e6).toFixed(1)} MB`);
    },
  };
}

if (o.manual) {
  const s = await open();
  const file = join(outDir, `${o.manual}.webm`);
  let on = false, finished;
  const done = new Promise((r) => { finished = r; });
  await s.page.exposeFunction("thornToggle", async () => {
    if (!on) { on = true; await s.start(file); console.log("recording, F9 to stop"); }
    else {
      await s.page.screenshot({ path: join(stillDir, `${PLAN.shots[o.manual].still}.png`) });
      await s.stop(file);
      finished();
    }
  });
  await s.page.evaluate(() => window.addEventListener("keydown", (e) => {
    if (e.key === "F9") { e.preventDefault(); e.stopImmediatePropagation(); window.thornToggle(); }
  }, true));
  console.log(`play until the moment you want, then press F9 (at least ${PLAN.shots[o.manual].seconds} s)`);
  await done;
  await s.close();
} else {
  for (const n of names) {
    const shot = PLAN.shots[n], s = await open(), file = join(outDir, `${n}.webm`);
    await play(s.page, stepsOf(shot));
    await s.page.screenshot({ path: join(stillDir, `${shot.still}.png`) });
    if (!o.stills) {
      await s.start(file);
      const t0 = Date.now();
      await play(s.page, shot.during ?? []);
      await s.page.waitForTimeout(Math.max(0, shot.seconds * 1000 - (Date.now() - t0)));
      await s.stop(file);
    }
    await s.close();
  }
}
