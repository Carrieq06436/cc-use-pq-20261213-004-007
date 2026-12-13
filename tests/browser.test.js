import test from "node:test";
import assert from "node:assert/strict";
import { compile } from "../console/compile.js";
import { cycle } from "../console/survey.js";
import {
  launch,
  verify,
  totals,
} from "../console/instruments.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { port } from "../watch/port.js";
import { Roster } from "../watch/roster.js";
import { once } from "node:events";
function build(t) {
  const path = mkdtempSync(join(tmpdir(), "offshore-"));
  t.after(() => rmSync(path, { recursive: true }));
  return { path, files: compile(path) };
}
test("冷开海况到改排后撤销，补报与改排均需要复核", async (t) => {
  const { path } = build(t);
  const b = await launch();
  try {
    const result = await cycle(b, path);
    assert.equal(result.length, 8);
    assert.equal(result[0].scripts[0].name, "deck.js");
    assert.equal(result[3].bytes, 0);
    assert.match(result[4].status, /暂停 1/);
    assert.match(result[5].status, /暂停 0/);
    assert.ok(result[6].actions.includes("放行 Tide8"));
    assert.match(result[7].status, /生效船次 0/);
  } finally {
    await b.close();
  }
});
test("识别提前加载、错误计量、超预算及页面未就绪", (t) => {
  const { files } = build(t);
  const resource = files["deck.js"];
  const item = {
    name: "deck.js",
    compressed: resource.gzip,
    source: resource.raw,
  };
  const sample = { title: "今日船班", scripts: [item] };
  const expected = ["deck.js"];
  assert.equal(
    verify(files, sample, expected, 2400),
    resource.gzip,
  );
  assert.throws(
    () => verify(files, sample, expected, 100),
    /传输/,
  );
  assert.throws(() => verify(files, sample, [], 2400));
  assert.throws(
    () => verify(files, { ...sample, title: "" }, expected, 2400),
    /可见/,
  );
  item.compressed = item.source;
  assert.throws(() => verify(files, sample, expected, 9000));
});
test("性能对照按相同视图分别报告峰值与中位耗时", () => {
  const make = (elapsed, layout, long = []) => [
    { elapsed, layout, long, bytes: 800, label: "预报" },
  ];
  const [stats] = totals([
    make(81, 0),
    make(126, 0.05, [{ duration: 62 }]),
    make(68, 0.08),
  ]);
  assert.equal(stats.peak, 0.08);
  assert.equal(stats.largest, 62);
  assert.equal(stats.median, 81);
  assert.equal(stats.slowest, 126);
  assert.throws(() => totals([]));
});
test("公开入口查窗口与历史，并拒绝过时放行", async (t) => {
  const { path } = build(t);
  const server = port(new Roster(), path).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    server.closeAllConnections();
  });
  const url = "http://127.0.0.1:" + server.address().port;
  const post = (path, value) =>
    fetch(url + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
  const request = {
    vessel: "白鹭",
    first: 16,
    last: 70,
    stops: ["T05"],
  };
  const result = await (await post("/windows", request)).json();
  const chosen = result.options[0];
  assert.equal(result.version, 0);
  const receipt = await post("/act", {
    request,
    choice: chosen.key,
    id: "Day",
    type: "reserve",
    key: "a",
    version: 0,
  });
  assert.equal(receipt.status, 200);
  const late = await post("/act", {
    id: "Day",
    type: "clear",
    key: "b",
    version: 0,
  });
  assert.equal(late.status, 409);
  const rows = await (await fetch(url + "/record/Day")).json();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].after, "待复核");
  assert.equal(rows[0].start, 16);
  const today = await (await fetch(url + "/today")).json();
  assert.equal(today.trips.length, 1);
  assert.equal(today.version, 1);
  assert.equal((await fetch(url + "/record/Other")).status, 409);
  assert.equal((await fetch(url + "/watch/port.js")).status, 404);
});
