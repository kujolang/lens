import { createCanvas, loadImage } from "@napi-rs/canvas";
import { readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { logo } from "./brand.mjs";

const W = 1920,
  H = 1080,
  canvas = createCanvas(W, H),
  c = canvas.getContext("2d");
const hero = await loadImage("hero.webp");
const proof = JSON.parse(readFileSync("proof.json", "utf8"));
const ink = "#090909",
  white = "#fff",
  gray = "#dedede";
const clamp = (x) => Math.max(0, Math.min(1, x));
const ease = (x) => 1 - (1 - clamp(x)) ** 4;
function box(x, y, w, h, col = ink) {
  c.fillStyle = col;
  c.fillRect(x, y, w, h);
}
function text(str, x, y, size, col = ink, align = "left") {
  c.font = size + 'px "Departure Mono"';
  c.fillStyle = col;
  c.textAlign = align;
  c.fillText(String(str), x, y);
}
function tag(str, x, y, size = 40) {
  c.font = size + 'px "Departure Mono"';
  box(x, y, c.measureText(str).width + 42, size + 32);
  text(str, x + 21, y + size + 8, size, white);
}
function title(t, end) {
  // Reveal the website's print in alternating bands.
  for (let i = 0; i < 54; i++) {
    const x = 1920 * (1 - ease((t - 0.12 * (i % 3) - 0.003 * i) / 0.7));
    c.save();
    c.beginPath();
    c.rect(x, 20 * i, 1920, 20);
    c.clip();
    c.drawImage(hero, 0, 0, W, H);
    c.restore();
  }
  const grad = c.createLinearGradient(920, 0, 1250, 0);
  grad.addColorStop(0, white);
  grad.addColorStop(1, "rgba(255,255,255,0)");
  box(0, 0, 1250, H, grad);
  const y = 439 + 92 * (1 - ease(t / 0.57));
  if (end) logo(c, 112, y - 111, 118);
  else tag("KUJO  /  BROWSER QA", 111, 180, 33);
  text("Lens", end ? 261 : 103, y, end ? 154 : 212);
  if (t > 0.26) {
    if (end) {
      tag("github.com/kujolang/lens", 112, 551, 43);
      text("BUILT WITH KUJO", 113, 759, 37);
    } else {
      text("See the bug.", 111, 600, 73);
      tag("Verify the fix.", 110, 661, 64);
      text("Chromium   /   Local demo", 111, 884, 40);
    }
  }
}
function heading(a, b) {
  text(a, 107, 114, 37);
  text(b, 1813, 114, 34, ink, "right");
  box(110, 151, 1700, 4);
}
const center = (str, x, y, size, color) =>
  text(str, x, y, size, color, "center");
const desktop = await loadImage("stills/before-1440x900.png");
const mobile = await loadImage("stills/before-390x844.png");
const fixed = await loadImage("stills/fixed-390x844.png");
const issue = proof.before.errors[0];
const viewport = 390,
  width = proof.before.widths["390x844"],
  delta = width - viewport;
function slide(str, x, y, size, t, color = ink) {
  c.save();
  c.beginPath();
  c.rect(x - 6, y - size, 1830, size * 1.24);
  c.clip();
  text(str, x, y + size * 1.2 * (1 - ease(t / 0.54)), size, color);
  c.restore();
}
function cropPhone(img, x, y, w) {
  const h = (w * 553) / 390;
  box(x - 6, y - 6, w + 12, h + 12);
  c.drawImage(img, 0, 0, 390, 553, x, y, w, h);
}
function hook(t) {
  text("CHECKOUT   /   AGENT BUILD", 101, 129, 41);
  slide("Looks good", 94, 360, 135, t + 0.17);
  slide("on desktop.", 94, 519, 135, t - 0.17);
  if (t > 1.42) {
    box(103, 655, 945 * ease((t - 1.42) / 0.48), 162);
    if (t > 1.65) text("On mobile?", 141, 772, 108, white);
  }
  cropPhone(mobile, 1171, 94 + 128 * (1 - ease((t + 0.06) / 0.57)), 615);
  if (t > 2.05) {
    const p = ease((t - 2.05) / 0.56);
    box(1810, 762, 18, 187 * p);
    box(1625, 970, 203 * p, 15);
    slide("Clipped button", 1180, 1041, 42, t - 2.1);
  }
}
function command(t) {
  heading("01   /   RUN LENS", "TWO VIEWPORTS");
  box(110, 195, 1700, 184);
  text("$ ./lens check http://localhost:3000 \\", 149, 270, 52, white);
  slide(
    "  --viewport 1440x900 --viewport 390x844",
    147,
    343,
    51,
    t - 0.28,
    white,
  );
  const x = 202,
    y = 444,
    w = 875,
    h = (w * 900) / 1440;
  box(x - 3, y - 3, w + 6, h + 6);
  c.drawImage(desktop, x, y, w, h);
  const p = ease((t - 0.64) / 0.64);
  cropPhone(mobile, 1252 + 792 * (1 - p), y, 390);
}
async function caliper(t) {
  c.drawImage(await loadImage("frames/" + Math.round(t * 24) + ".png"), 0, 0);
  text("02   /   HORIZONTAL OVERFLOW", 110, 119, 42);
  text("390 x 844", 1808, 119, 42, ink, "right");
  const p = clamp((t - 1.2) / 1.25),
    q = p * p * (3 - 2 * p);
  const extra = delta * q;
  c.drawImage(mobile, 0, 447, 390, 86, 360, 378, 780, 172);
  if (extra > 0)
    c.drawImage(desktop, 850, 447, extra, 86, 1140, 378, extra * 2, 172);
  for (let i = 0; i < 15; i++)
    box(1137, 340 + i * 20, 6, 11, i >= 2 && i <= 10 ? white : ink);
  center("390 px viewport", 751, 832, 59);
  if (t > 2.53) slide("520 px footer", 650, 644, 45, t - 2.53);
  if (t > 4.25) {
    box(1140, 767, 626 * ease((t - 4.25) / 0.49), 115);
    if (t > 4.53) text("+" + delta + " px", 1176, 853, 85, white);
  }
  if (t > 5.27)
    slide(issue.id + "   /   footer#checkout", 259, 1002, 52, t - 5.27);
}
function repair(t) {
  box(0, 0, W, H);
  text("03   /   AGENT REPAIR", 103, 120, 41, white);
  text("lens-report.json", 1815, 120, 41, white, "right");
  box(104, 163, 1710, 3, white);
  slide(issue.id, 104, 329, 79, t + 0.12, white);
  text("footer#checkout   /   520px", 107, 444, 64, white);
  text("dom-summary.json", 107, 537, 48, gray);
  box(105, 623, 1712, 318, white);
  text("- width: 520px;", 150, 744, 85);
  if (t > 0.94) slide("+ width: min(100%, 520px);", 150, 881, 85, t - 0.94);
}
function pass(t) {
  text("04   /   LENS RECHECK", 103, 129, 41);
  slide(proof.after.status, 91, 414, 240, t + 0.14);
  text("390 px viewport", 106, 570, 64);
  text("390 px document", 106, 670, 64);
  tag("0 px overflow", 105, 777, 65);
  cropPhone(fixed, 1171, 94, 615);
  if (t > 0.64) box(1485, 965, 300 * ease((t - 0.64) / 0.58), 14);
}
async function draw(t) {
  box(0, 0, W, H, white);
  if (t < 4.4) hook(t);
  else if (t < 8.25) title(t - 4.4, false);
  else if (t < 12.5) command(t - 8.25);
  else if (t < 21) await caliper(t - 12.5);
  else if (t < 25) repair(t - 21);
  else if (t < 29.125) pass(t - 25);
  else title(t - 29.125, true);
}
if (process.argv.includes("preview")) {
  for (const t of [3, 6, 11, 23, 28, 31, 13, 19]) {
    await draw(t);
    writeFileSync("preview" + t + ".png", canvas.toBuffer("image/png"));
  }
} else
  for (let frame = 0; frame < 768; frame++) {
    await draw(frame / 24);
    if (!process.stdout.write(canvas.data()))
      await once(process.stdout, "drain");
  }
