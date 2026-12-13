import test from "node:test";
import assert from "node:assert/strict";
import {
  Forecast,
  day,
  decision,
  areas,
  time,
  normalize,
} from "../sea/forecast.js";
const blank = new Forecast();
const full = blank.merge(day()).next;
const packet = {
  area: "近场",
  slot: 3,
  revision: 2,
  wind: 11,
  wave: 12,
};
test("全日观测三海区互不串值", () => {
  assert.equal(day().length, 288);
  assert.equal(blank.get("港湾", 0), null);
  assert.equal(full.get("近场", 25).revision, 1);
  assert.notDeepEqual(full.get("港湾", 25), full.get("近场", 25));
  assert.equal(time(0), "00:00");
  assert.equal(time(95), "23:45");
  assert.equal(time(96), "24:00");
  assert.throws(() => time(97), /范围/);
  assert.throws(() => full.get("无", 0), /海区/);
  assert.throws(() => full.get("近场", -1), /时段/);
});
test("航行可用不等于允许登乘", () => {
  assert.equal(decision(packet, "sail").ok, true);
  assert.equal(decision(packet, "board").reason, "风速");
  assert.equal(decision(packet, "work").ok, true);
  assert.equal(
    decision({ ...packet, wave: 17 }, "work").reason,
    "浪高",
  );
  assert.equal(
    decision({ ...packet, wave: 18 }, "board").reason,
    "风速与浪高",
  );
  assert.equal(
    decision({ wind: 10, wave: 13 }, "board").ok,
    true,
  );
  assert.equal(decision({ wind: 15, wave: 22 }, "sail").ok, true);
  assert.equal(decision({ wind: 12, wave: 16 }, "work").ok, true);
  assert.equal(decision(null, "work").reason, "缺报");
  assert.throws(() => decision(packet, "diving"), /活动/);
});
test("迟到版本跳过且同版重送不重复改变", () => {
  const sent = full.merge([packet]);
  assert.equal(sent.changes.length, 1);
  const duplicate = sent.next.merge([packet]);
  assert.deepEqual(duplicate.changes, []);
  const outdated = sent.next.merge([
    { ...packet, revision: 1, wind: 30 },
  ]);
  assert.deepEqual(outdated.changes, []);
  assert.equal(outdated.next.get("近场", 3).wind, 11);
  assert.equal(full.get("近场", 3).revision, 1);
  assert.throws(
    () => sent.next.merge([{ ...packet, wave: 16 }]),
    /同版/,
  );
});
test("同批次更新保留最高版本，冲突整批拒绝", () => {
  const high = { ...packet, revision: 3, missing: true };
  const other = { ...packet, slot: 4 };
  const result = full.merge([high, other, packet, packet]);
  assert.equal(result.changes.length, 2);
  assert.equal(result.next.get("近场", 3).missing, true);
  assert.equal(result.next.get("近场", 4).wind, 11);
  assert.throws(
    () => full.merge([packet, other, { ...packet, wind: 40 }]),
    /冲突/,
  );
  assert.equal(full.get("近场", 4).revision, 1);
  assert.throws(
    () => full.merge([packet, { ...other, slot: 99 }]),
    /时段/,
  );
  assert.throws(
    () => normalize({ ...packet, wind: 0.2 }),
    /风速/,
  );
});
test("等判定连续区间完整覆盖全天", () => {
  for (const area of areas)
    for (const mode of ["board", "sail", "work"]) {
      const bands = full.bands(area, mode);
      assert.equal(bands[0].start, 0);
      assert.equal(bands.at(-1).end, 96);
      let prior;
      for (const item of bands) {
        if (prior) {
          assert.notEqual(item.reason, prior.reason);
          assert.equal(item.start, prior.end);
        }
        for (let i = item.start; i < item.end; i++) {
          assert.equal(
            item.ok,
            decision(full.get(area, i), mode).ok,
          );
        }
        prior = item;
      }
    }
  assert.deepEqual(blank.bands("远场", "board"), [
    { start: 0, end: 96, ok: false, reason: "缺报" },
  ]);
});
