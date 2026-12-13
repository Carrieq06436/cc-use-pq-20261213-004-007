import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
export function launch() {
  const require = createRequire(
    "/opt/ccusr/browser-runtime/package.json",
  );
  assert.equal(
    require("playwright/package.json").version,
    "1.56.1",
  );
  return require("playwright").chromium.launch();
}
export async function setup(browser) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(4500);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 45,
    downloadThroughput: 400000,
    uploadThroughput: 160000,
  });
  await page.addInitScript(() => {
    window.jank = [];
    window.shifts = [];
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        window.jank.push({
          at: entry.startTime,
          duration: entry.duration,
        });
    }).observe({ type: "longtask", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries())
        if (!entry.hadRecentInput)
          window.shifts.push({
            at: entry.startTime,
            value: entry.value,
          });
    }).observe({ type: "layout-shift", buffered: true });
  });
  return page;
}
async function collect(page, from) {
  return page.evaluate(async (from) => {
    await new Promise((ready) =>
      requestAnimationFrame(() => requestAnimationFrame(ready)),
    );
    const entries = performance
      .getEntriesByType("resource")
      .filter((e) => e.startTime >= from);
    const scripts = entries
      .filter((e) => e.initiatorType === "script")
      .map((e) => ({
        name: new URL(e.name).pathname.slice(1),
        compressed: e.encodedBodySize,
        source: e.decodedBodySize,
        begin: e.startTime - from,
        finish: e.responseEnd - from,
      }));
    const requests = entries
      .filter((x) => x.initiatorType === "fetch")
      .map((e) => ({
        path: new URL(e.name).pathname,
        duration: e.duration,
        bytes: e.encodedBodySize,
      }));
    return {
      scripts,
      requests,
      elapsed: performance.now() - from,
      layout: window.shifts
        .filter((x) => x.at >= from)
        .reduce((n, x) => n + x.value, 0),
      long: window.jank.filter((x) => x.at >= from),
      title: document.querySelector("article h2")?.innerText,
      message: document.querySelector("[role=status]").innerText,
      status: document.querySelector("#bands p").innerText,
      actions: [...document.querySelectorAll("article button")]
        .filter((b) => b.offsetWidth > 0)
        .map((b) => b.innerText),
    };
  }, from);
}
export function verify(stats, sample, expected, budget) {
  assert.deepEqual(
    sample.scripts.map((x) => x.name),
    expected,
  );
  let bytes = 0;
  for (const resource of sample.scripts) {
    const entry = stats[resource.name];
    assert.equal(entry.gzip, resource.compressed);
    assert.equal(entry.raw, resource.source);
    bytes += resource.compressed;
  }
  assert.ok(
    bytes <= budget,
    "脚本传输 " + bytes + " 超过 " + budget,
  );
  assert.ok(sample.title, "页面尚未可见");
  return bytes;
}
export class Survey {
  constructor(page, root) {
    this.page = page;
    this.stats = JSON.parse(readFileSync(root + "/chunks.json"));
    this.position = 0;
    this.records = [];
  }
  async checkpoint(label, expected = [], limit = 0) {
    const sample = await collect(this.page, this.position);
    const bytes = verify(this.stats, sample, expected, limit);
    this.records.push({ label, bytes, ...sample });
    this.position = await this.page.evaluate(() =>
      performance.now(),
    );
    return sample;
  }
}
export function totals(runs) {
  assert.ok(runs.length >= 1);
  return runs[0].map((stage, k) => {
    const group = runs.map((items) => items[k]);
    for (const row of group) {
      assert.equal(row.label, stage.label);
      assert.equal(row.bytes, stage.bytes);
    }
    const times = group
      .map((x) => Math.ceil(x.elapsed))
      .sort((a, b) => a - b);
    const peak = Math.max(...group.map((x) => x.layout));
    const largest = Math.max(
      0,
      ...group.flatMap((x) => x.long.map((t) => t.duration)),
    );
    return {
      label: stage.label,
      bytes: stage.bytes,
      median: times[Math.floor(times.length / 2)],
      slowest: times.at(-1),
      peak,
      largest,
    };
  });
}
