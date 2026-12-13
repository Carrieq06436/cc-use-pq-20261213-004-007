import {
  rule,
  time,
  count,
  decision,
  horizon,
} from "../sea/forecast.js";
export const fleet = [
  { name: "海棠", speed: 5, seats: 8, range: 38 },
  { name: "白鹭", speed: 7, seats: 5, range: 32 },
];
export function turbines() {
  return Array.from({ length: 31 }, (_, index) => ({
    id: "T" + String(index + 1).padStart(2, "0"),
    area: index < 14 ? "近场" : "远场",
    x: 18 + index * 2,
    y: (index % 4) * 4,
    hands: (index % 3) + 2,
    duration: 2 + (index % 5),
  }));
}
export const dock = { id: "港口", x: 0, y: 0, area: "港湾" };
export function distance(from, to) {
  return Math.hypot(from.x - to.x, from.y - to.y);
}
export function mission(raw) {
  const vessel = fleet.find((item) => item.name === raw.vessel);
  rule(vessel, "未登记的船");
  const first = count(raw.first, 95, "最早离港");
  const last = count(raw.last, 96, "最迟返港", first + 1);
  rule(
    Array.isArray(raw.stops) &&
      raw.stops.length >= 1 &&
      raw.stops.length <= 4,
    "每航次一至四台",
  );
  rule(new Set(raw.stops).size === raw.stops.length, "任务重复");
  const all = turbines();
  const stops = raw.stops.map((id) => {
    const item = all.find((t) => t.id === id);
    rule(item, "机组不存在");
    return item;
  });
  const hands = Math.max(...stops.map((s) => s.hands));
  rule(hands <= vessel.seats, "作业组超员");
  return { vessel, first, last, stops, hands };
}
export function segments(vessel, sequence) {
  const parts = [];
  let position = dock;
  let miles = 0;
  for (const target of sequence.concat(dock)) {
    const length = distance(position, target);
    const duration = Math.ceil(length / vessel.speed);
    miles += length;
    const regions = new Set([position.area, target.area]);
    if (regions.has("远场") && regions.has("港湾"))
      regions.add("近场");
    parts.push({
      mode: "sail",
      name: position.id + " 至 " + target.id,
      areas: [...regions],
      duration,
    });
    if (target !== dock) {
      for (const [mode, title, span] of [
        ["board", "登乘", 1],
        ["work", "检修", target.duration],
        ["board", "撤离", 1],
      ]) {
        parts.push({
          mode,
          name: target.id + " " + title,
          areas: [target.area],
          duration: span,
        });
      }
    }
    position = target;
  }
  return {
    parts,
    miles: Math.round(miles * 10) / 10,
    duration: parts.reduce((n, p) => n + p.duration, 0),
  };
}
export function evaluate(forecast, route, start) {
  count(start, horizon - 1, "开航");
  let timepoint = start;
  const failures = [];
  const steps = [];
  for (const part of route.parts) {
    const end = timepoint + part.duration;
    rule(end <= horizon, "行程跨日");
    const problems = [];
    for (const area of part.areas) {
      for (let i = timepoint; i < end; i++) {
        const cell = forecast.get(area, i);
        const { ok, reason } = decision(cell, part.mode);
        if (!ok)
          problems.push({
            area,
            slot: i,
            reason,
            name: part.name,
            revision: cell?.revision ?? 0,
          });
      }
    }
    failures.push(...problems);
    steps.push({ ...part, start: timepoint, end, problems });
    timepoint = end;
  }
  return {
    start,
    end: timepoint,
    steps,
    failures,
    ok: !failures.length,
    miles: route.miles,
  };
}
