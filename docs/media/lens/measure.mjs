import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  readFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
const temp = mkdtempSync(join(tmpdir(), "lens-demo-"));
const font = readFileSync("DepartureMono-Regular.woff2");
let html = readFileSync("checkout.html", "utf8");
const server = createServer((req, res) => {
  const asset = req.url === "/mono.woff2";
  res.setHeader(
    "Content-Type",
    asset ? "font/woff2" : "text/html; charset=utf-8",
  );
  res.end(asset ? font : html);
});
const capture = process.argv.includes("--capture");
async function check(stage, exit) {
  const out = join(temp, stage);
  const args = [
    "check",
    "http://127.0.0.1:" + server.address().port,
    "--viewport",
    "1440x900",
    "--viewport",
    "390x844",
    "--json",
    "--out",
    out,
  ];
  try {
    await promisify(execFile)(resolve("../../../lens"), args);
    assert.equal(exit, 0);
  } catch (e) {
    if (e.code !== exit) throw e;
  }
  const read = (name) => JSON.parse(readFileSync(join(out, name), "utf8"));
  const { findings, repair_brief, status, exit_code } =
    read("lens-report.json");
  assert.equal(exit_code, exit);
  const dom = read("dom-summary.json");
  const widths = Object.fromEntries(
    dom.map((row) => [row.viewport, row.document_width]),
  );
  assert.equal(widths["1440x900"], 1440);
  assert.equal(widths["390x844"], exit ? 520 : 390);
  if (capture) {
    mkdirSync("stills", { recursive: true });
    for (const vp of ["1440x900", "390x844"])
      copyFileSync(
        join(out, "screenshots", vp + ".png"),
        "stills/" + stage + "-" + vp + ".png",
      );
  }
  return {
    status,
    exit_code,
    widths,
    errors: findings.filter((f) => f.severity === "error"),
    steps: repair_brief.recommended_steps,
  };
}
try {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const before = await check("before", 1);
  const [issue] = before.errors;
  assert.equal(issue.id, "LENS-OVERFLOW-001");
  assert(issue.description.includes("footer#checkout (520px)"));
  assert.equal(issue.evidence, "dom-summary.json");
  // This sample client owns the edit. Lens supplies the finding and verifies the result.
  html = html.replace("width: 520px", "width: min(100%, 520px)");
  const after = await check("fixed", 0);
  assert.equal(after.errors.length, 0);
  console.log(JSON.stringify({ before, after }, null, 2));
} finally {
  server.close();
  rmSync(temp, { recursive: true, force: true });
}
