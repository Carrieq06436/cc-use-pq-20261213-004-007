import test from "node:test";
import assert from "node:assert/strict";
import { mission, segments, evaluate } from "../voyage/legs.js";
import { Forecast, day } from "../sea/forecast.js";
import {
  plan,
  review,
  permutations,
  overlap,
  clash,
} from "../voyage/windows.js";
const sea = new Forecast().merge(day()).next;
const request = {
  vessel: "海棠",
  first: 24,
  last: 88,
  stops: ["T01", "T02"],
};
const input = mission(request);
const route = segments(input.vessel, input.stops);
test("航行、登撤、检修和返港均占时间", () => {
  assert.equal(route.duration, 19);
  assert.equal(route.parts.length, 9);
  assert.equal(route.parts[0].duration, 4);
  assert.equal(route.parts.at(-1).duration, 5);
  assert.equal(input.hands, 3);
  const run = evaluate(sea, route, 24);
  assert.equal(run.end, 43);
  assert.equal(run.steps[1].start, 28);
  assert.equal(run.steps[2].end, 31);
  assert.equal(run.steps.at(-1).end, 43);
  assert.throws(() => evaluate(sea, route, 78), /跨日/);
});
test("任务组限制重复和非法时间窗", () => {
  assert.throws(
    () => mission({ ...request, stops: [] }),
    /一至四台/,
  );
  assert.throws(
    () => mission({ ...request, stops: ["T01", "T01"] }),
    /重复/,
  );
  assert.throws(
    () => mission({ ...request, stops: ["T99"] }),
    /机组/,
  );
  assert.throws(
    () => mission({ ...request, vessel: "空船" }),
    /未登记/,
  );
  assert.throws(() => mission({ ...request, last: 24 }), /返港/);
  const orders = [...permutations(["a", "b", "c", "d"])];
  assert.equal(orders.length, 24);
  assert.equal(new Set(orders.map((x) => x.join(""))).size, 24);
});
test("最后返港一刻缺报阻挡，之后缺报不阻挡", () => {
  const missing = (slot) =>
    sea.merge([
      { area: "港湾", revision: 2, slot, missing: true },
    ]).next;
  const blocked = evaluate(missing(42), route, 24);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.failures.length, 1);
  assert.equal(blocked.failures[0].name, "T02 至 港口");
  assert.equal(evaluate(missing(43), route, 24).ok, true);
  assert.equal(evaluate(missing(23), route, 24).ok, true);
});
test("一个出发点展示一份最早返程方案，回查时保持原顺序", () => {
  const result = plan(sea, request);
  assert.equal(result.counts.valid, 92);
  assert.equal(result.options.length, 46);
  assert.equal(result.options[0].key, "T01-T02@24");
  assert.equal(result.options.at(-1).end, 88);
  const shifts = new Set();
  for (const candidate of result.options) {
    shifts.add(candidate.start);
    const again = review(sea, candidate);
    assert.equal(again.ok, true);
    assert.deepEqual(again.steps, candidate.steps);
  }
  assert.equal(shifts.size, 46);
  assert.equal(
    plan(sea, { ...request, last: 42 }).counts.deadline,
    2,
  );
  assert.equal(
    plan(sea, { ...request, last: 43 }).options.length,
    1,
  );
});
test("远场航行经过近场，作业阈值与航行独立", () => {
  const remote = {
    ...request,
    first: 0,
    last: 96,
    stops: ["T15"],
  };
  const result = plan(sea, remote);
  assert.equal(result.counts.weather, 14);
  assert.equal(result.blocked[0].slot, 45);
  assert.equal(result.blocked[0].name, "T15 撤离");
  const option = result.options[0];
  assert.ok(option.steps[0].areas.includes("近场"));
  const gap = sea.merge([
    { area: "近场", slot: 0, revision: 2, missing: true },
  ]).next;
  assert.equal(review(gap, option).ok, false);
  assert.ok(
    !plan(gap, remote).options.some((x) => x.start === 0),
  );
  const impossible = plan(sea, {
    ...request,
    stops: ["T01", "T31"],
  });
  assert.equal(impossible.counts.range, 2);
  assert.deepEqual(impossible.options, []);
});
test("船的时间边界可以相接，机组任务在其他船上也不重复", () => {
  const [x] = plan(sea, request).options;
  const old = { ...x, state: "暂停", id: "A" };
  const y = { ...x, start: 43, end: 60, order: ["T05"] };
  assert.equal(overlap(x, y), false);
  assert.equal(clash(y, [old]), undefined);
  assert.equal(clash({ ...y, start: 42 }, [old]), old);
  assert.equal(
    clash({ ...y, vessel: "白鹭", order: ["T01"] }, [old]),
    old,
  );
  assert.equal(clash(x, [old], "A"), undefined);
  assert.equal(clash(x, [{ ...old, state: "撤销" }]), undefined);
});
