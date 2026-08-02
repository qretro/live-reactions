import { spawn } from "node:child_process";
import { mkdir, readdir, rm } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

/**
 * Records the README demo: three participants pressing reactions through a websocket
 * relay, filmed from a fourth browser context, then encoded to a gif.
 *
 * Usage: pnpm demo:gif
 */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const RELAY_PORT = 5210;
const SITE_PORT = 5181;
const SITE = `http://localhost:${SITE_PORT}`;
const RELAY = `ws://localhost:${RELAY_PORT}`;
const ROOM = "demo";
const VIEWPORT = { width: 900, height: 480 };
const OUT = path.join(ROOT, "docs", "demo.gif");
const VIDEO_DIR = path.join(ROOT, "docs", ".video");

const children = [];

function start(command, args, env) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore" });
  children.push(child);

  return child;
}

async function waitFor(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok)
        return;
    }
    catch {
      // server not up yet
    }

    await new Promise(resolve => setTimeout(resolve, 250));
  }

  throw new Error(`timed out waiting for ${url}`);
}

function pageUrl(id) {
  // A generous bucket: the script paces the presses itself, the rate limit has its own demo.
  const query = new URLSearchParams({ id, "url": RELAY, "room": ROOM, "burst": "10", "per-second": "6" });

  return `${SITE}/ws.html?${query.toString()}`;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

function press(page, emoji) {
  return page.locator("#bar button", { hasText: emoji }).click();
}

async function encode(videoPath) {
  const filters = "fps=13,scale=800:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer:bayer_scale=3";

  await new Promise((resolve, reject) => {
    const ffmpeg = spawn("ffmpeg", ["-y", "-i", videoPath, "-vf", filters, "-loop", "0", OUT], { stdio: "ignore" });
    ffmpeg.on("exit", code => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`))));
    ffmpeg.on("error", reject);
  });
}

async function main() {
  await rm(VIDEO_DIR, { recursive: true, force: true });
  await mkdir(VIDEO_DIR, { recursive: true });

  start("node", ["e2e/relay.mjs"], { RELAY_PORT: String(RELAY_PORT) });
  start("pnpm", ["-F", "playground", "dev", "--port", String(SITE_PORT), "--strictPort"]);

  await waitFor(`http://localhost:${RELAY_PORT}/health`);
  await waitFor(SITE);

  const browser = await chromium.launch();

  const stage = await browser.newContext({
    viewport: VIEWPORT,
    recordVideo: { dir: VIDEO_DIR, size: VIEWPORT },
    colorScheme: "light",
  });
  const stagePage = await stage.newPage();
  await stagePage.goto(pageUrl("you"));

  const guests = await Promise.all(
    ["ann", "bob", "cleo"].map(async (id) => {
      const context = await browser.newContext({ viewport: VIEWPORT });
      const page = await context.newPage();
      await page.goto(pageUrl(id));

      return { id, context, page };
    }),
  );

  const [ann, bob, cleo] = guests;

  await wait(600);

  // One person on their own: reactions simply fly, no balloon
  await press(ann.page, "👍");
  await wait(800);
  await press(ann.page, "👍");
  await wait(1000);

  // Three people on the same emoji: the balloon opens and swells while the window runs
  for (const guest of [bob, ann, cleo]) {
    await press(guest.page, "❤️");
    await wait(320);
  }

  // long enough to see it wiggle, then the window ends and it lets go
  await wait(1500);

  // Five in a row: the balloon reaches burstAt and pops, scattering the reactions
  for (const guest of [cleo, bob, ann, cleo, bob]) {
    await press(guest.page, "🎉");
    await wait(170);
  }

  await wait(2400);

  const video = stagePage.video();
  await stage.close();
  const videoPath = await video?.path();
  await Promise.all(guests.map(guest => guest.context.close()));
  await browser.close();

  if (!videoPath)
    throw new Error("playwright produced no video");

  await encode(videoPath);
  await rm(VIDEO_DIR, { recursive: true, force: true });

  const files = await readdir(path.dirname(OUT));
  process.stdout.write(`wrote ${path.relative(ROOT, OUT)} (${files.join(", ")})\n`);
}

main()
  .catch((error) => {
    process.exitCode = 1;
    process.stderr.write(`${error.message}\n`);
  })
  .finally(() => {
    for (const child of children) child.kill("SIGTERM");
  });
