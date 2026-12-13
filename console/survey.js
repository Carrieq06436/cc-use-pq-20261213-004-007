import { once } from "node:events";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { Roster } from "../watch/roster.js";
import { port } from "../watch/port.js";
import { Survey, launch, setup, totals } from "./instruments.js";
export async function cycle(browser, out = "release") {
  const roster = new Roster();
  const server = port(roster, out).listen(0, "127.0.0.1");
  await once(server, "listening");
  const page = await setup(browser);
  const instrument = new Survey(page, out);
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.message));
  const click = (name) =>
    page
      .getByRole("button", { name, exact: true })
      .first()
      .click();
  const field = (name) => page.locator('[name="' + name + '"]');
  const visible = (text) =>
    page.getByText(text, { exact: true }).first().waitFor();
  const state = () => roster.view().trips[0];
  try {
    await page.goto("http://127.0.0.1:" + server.address().port);
    await visible("今日船班");
    await instrument.checkpoint("全日海况", ["deck.js"], 2400);
    await click("编排船次");
    await field("id").fill("Tide8");
    await page.locator('[value="T01"]').check();
    await page.locator('[value="T02"]').check();
    await click("查窗口");
    await visible("46 个出发窗口");
    await page.locator("article summary").first().click();
    await visible("登记船次");
    const selection = await instrument.checkpoint(
      "双机连排",
      ["arrange.js"],
      2900,
    );
    assert.ok(selection.actions.includes("登记船次"));
    await click("登记船次");
    await visible("Tide8 · 待复核");
    const before = await instrument.checkpoint(
      "待放行",
      ["dispatch.js"],
      1700,
    );
    assert.ok(before.actions.includes("放行 Tide8"));
    await click("放行 Tide8");
    await visible("Tide8 · 放行");
    assert.equal(state().start, 24);
    await instrument.checkpoint("首次放行");
    await click("更新预报");
    await field("area").selectOption("近场");
    await field("start").fill("28");
    await field("end").fill("29");
    await field("missing").check();
    await click("提交预报");
    await visible("Tide8 · 暂停");
    await visible("T01 登乘 · 近场 07:00 缺报 · 版本 2");
    const paused = await instrument.checkpoint(
      "临时缺报",
      ["weather.js"],
      1800,
    );
    assert.equal(state().state, "暂停");
    assert.ok(!paused.actions.includes("放行 Tide8"));
    await click("更新预报");
    await field("area").selectOption("近场");
    await field("start").fill("28");
    await field("end").fill("29");
    await field("revision").fill("3");
    await click("提交预报");
    await visible("Tide8 · 待复核");
    assert.equal(state().state, "待复核");
    await instrument.checkpoint("补报复核");
    await click("放行 Tide8");
    await visible("Tide8 · 放行");
    await click("改排 Tide8");
    await field("first").fill("30");
    await click("查窗口");
    await page.locator("article summary").first().click();
    await click("确认改排");
    await visible("Tide8 · 待复核");
    assert.equal(state().start, 30);
    await instrument.checkpoint("改排复核");
    await click("撤销 Tide8");
    await visible("Tide8 · 撤销");
    assert.equal(state().state, "撤销");
    await instrument.checkpoint("撤销");
    assert.deepEqual(problems, []);
    return instrument.records;
  } finally {
    await page.close();
    server.close();
    server.closeAllConnections();
  }
}
if (process.argv[1] === resolve("console/survey.js")) {
  const browser = await launch();
  try {
    assert.equal(browser.version(), "141.0.7390.37");
    const runs = [];
    for (let i = 0; i < 3; i++) {
      const sample = await cycle(browser);
      runs.push(sample);
      console.log(JSON.stringify(sample));
    }
    console.table(totals(runs));
  } finally {
    await browser.close();
  }
}
