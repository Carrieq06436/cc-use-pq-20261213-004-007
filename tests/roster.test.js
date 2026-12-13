import assert from "node:assert/strict";
import test from "node:test";
import { Roster } from "../watch/roster.js";
import { journal } from "../watch/port.js";
import { mkdtempSync, rmSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const request = {
  vessel: "海棠",
  first: 24,
  last: 88,
  stops: ["T01", "T02"],
};
const gap = {
  area: "近场",
  slot: 28,
  revision: 2,
  missing: true,
};
const fine = {
  area: "近场",
  slot: 28,
  revision: 3,
  wind: 6,
  wave: 10,
};
function command(r, type, fields = {}) {
  return {
    type,
    key: "R" + r.version,
    version: r.version,
    id: "A",
    ...fields,
  };
}
function reserve(r, input = request) {
  const [choice] = r.search(input).options;
  return command(r, "reserve", {
    request: input,
    choice: choice.key,
  });
}
function issue(r, type, fields) {
  return r.act(command(r, type, fields));
}
test("已放行船次遇登乘缺报须暂停，补报后重新复核", () => {
  const r = new Roster();
  r.act(reserve(r));
  issue(r, "clear");
  assert.equal(r.view().trips[0].state, "放行");
  const response = issue(r, "forecast", { packets: [gap] });
  assert.deepEqual(response.changed, ["A"]);
  const held = r.view().trips[0];
  assert.equal(held.state, "暂停");
  assert.equal(held.failures[0].slot, 28);
  assert.equal(held.failures[0].name, "T01 登乘");
  assert.equal(held.failures[0].reason, "缺报");
  assert.throws(() => issue(r, "clear"), /不满足/);
  assert.deepEqual(r.search(request).options, []);
  issue(r, "forecast", { packets: [fine] });
  assert.equal(r.view().trips[0].state, "待复核");
  const stale = issue(r, "forecast", { packets: [gap] });
  assert.equal(stale.updated, 0);
  assert.deepEqual(stale.changed, []);
  issue(r, "clear");
  const history = r.history("A");
  assert.deepEqual(
    history.map((x) => x.after),
    ["待复核", "放行", "暂停", "待复核", "放行"],
  );
  assert.equal(history[2].cells[0].revision, 2);
  assert.equal(history[3].cells.length, 0);
  assert.equal(history[4].version, 6);
});
test("无关海域预报不撤销原许可，撤销后不被补报恢复", () => {
  const r = new Roster();
  r.act(reserve(r));
  issue(r, "clear");
  const change = issue(r, "forecast", {
    packets: [{ ...gap, area: "远场" }],
  });
  assert.equal(change.updated, 1);
  assert.equal(r.view().trips[0].state, "放行");
  issue(r, "cancel");
  issue(r, "forecast", { packets: [gap] });
  assert.equal(r.view().trips[0].state, "撤销");
  assert.equal(r.history("A").length, 3);
  assert.ok(r.search(request).options.length);
  assert.throws(() => r.act(reserve(r)), /编号重复/);
});
test("改排须保留任务范围，重排失败不改变原放行状态", () => {
  const r = new Roster();
  r.act(reserve(r));
  issue(r, "clear");
  const change = { ...request, replace: "A", first: 30 };
  assert.throws(
    () => r.search({ ...change, stops: ["T02"] }),
    /原任务/,
  );
  assert.throws(
    () => r.act({ ...reserve(r, change), choice: "unknown" }),
    /窗口/,
  );
  assert.equal(r.view().trips[0].state, "放行");
  assert.equal(r.view().trips[0].start, 24);
  const approved = r.act(reserve(r, change));
  assert.equal(approved.trip.state, "待复核");
  assert.equal(approved.trip.start, 30);
  assert.equal(r.view().trips.length, 1);
  assert.equal(r.history("A")[2].description, "重新编排");
});
test("同版预约竞争与回执不被调用者改写", () => {
  const r = new Roster();
  const a = reserve(r);
  const b = { ...a, key: "B", id: "B" };
  const receipt = r.act(a);
  receipt.trip.order.pop();
  assert.throws(() => r.act(b), /刷新/);
  assert.deepEqual(r.act(a).trip.order, ["T01", "T02"]);
  assert.throws(() => r.act({ ...a, id: "C" }), /冲突/);
  assert.equal(r.version, 1);
  assert.deepEqual(r.history("A")[0].order, ["T01", "T02"]);
});
test("整批预报冲突拒绝，不改变舱单与天气", () => {
  const r = new Roster();
  r.act(reserve(r));
  const snapshot = r.view();
  assert.throws(
    () =>
      issue(r, "forecast", {
        packets: [
          gap,
          { ...fine, slot: 29 },
          { ...fine, revision: 2 },
        ],
      }),
    /冲突/,
  );
  assert.deepEqual(r.view(), snapshot);
});
test("日志写失败后仍能用相同请求重新办理", () => {
  let fail = true;
  const rows = [];
  const r = new Roster([], (event) => {
    if (fail) throw Error("写入失败");
    rows.push(event);
  });
  const action = reserve(r);
  assert.throws(() => r.act(action), /写入失败/);
  assert.equal(r.version, 0);
  assert.deepEqual(r.view().trips, []);
  fail = false;
  r.act(action);
  issue(r, "clear");
  issue(r, "forecast", { packets: [gap] });
  const recovered = new Roster(rows);
  assert.deepEqual(recovered.view(), r.view());
  assert.deepEqual(recovered.history("A"), r.history("A"));
  rows[1].response.version = 8;
  assert.throws(() => new Roster(rows), /历史/);
});
test("从文件重新打开并延续版本，损坏末行拒绝恢复", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "sailing-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "log.jsonl");
  const origin = journal(file);
  const action = reserve(origin);
  const first = origin.act(action);
  const opened = journal(file);
  assert.deepEqual(opened.act(action), first);
  issue(opened, "clear");
  assert.equal(journal(file).view().trips[0].state, "放行");
  appendFileSync(file, "bad");
  assert.throws(() => journal(file), SyntaxError);
});
