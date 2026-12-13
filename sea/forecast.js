export function rule(condition, text) {
  if (!condition) throw new RangeError(text);
}
export function count(value, limit, field, min = 0) {
  rule(
    Number.isSafeInteger(value) && value >= min && value <= limit,
    field + "超出范围",
  );
  return value;
}
export const areas = ["港湾", "近场", "远场"];
export const modes = {
  sail: { wind: 15, wave: 22 },
  board: { wind: 10, wave: 13 },
  work: { wind: 12, wave: 16 },
};
export const horizon = 96;
export function time(index) {
  count(index, horizon, "刻度");
  if (index === 96) return "24:00";
  return (
    String(index >> 2).padStart(2, "0") +
    ":" +
    String((index % 4) * 15).padStart(2, "0")
  );
}
export function normalize(raw) {
  const { area, slot, revision } = raw;
  rule(areas.includes(area), "未知海区");
  count(slot, horizon - 1, "时段");
  count(revision, 1000000, "版号", 1);
  if (raw.missing === true)
    return { area, slot, revision, missing: true };
  const wind = count(raw.wind, 100, "风速");
  const wave = count(raw.wave, 200, "浪高");
  return { area, slot, revision, wind, wave };
}
export function decision(value, mode) {
  rule(Object.hasOwn(modes, mode), "未知活动");
  const limit = modes[mode];
  if (!value || value.missing)
    return { ok: false, reason: "缺报" };
  const flags = [];
  if (value.wind > limit.wind) flags.push("风速");
  if (value.wave > limit.wave) flags.push("浪高");
  return {
    ok: !flags.length,
    reason: flags.join("与") || "可用",
  };
}
export class Forecast {
  constructor() {
    this.cells = new Map(
      areas.map((area) => [area, Array(horizon).fill(null)]),
    );
  }
  get(area, slot) {
    rule(this.cells.has(area), "海区不存在");
    count(slot, horizon - 1, "时段");
    return this.cells.get(area)[slot];
  }
  merge(packets) {
    rule(
      Array.isArray(packets) &&
        packets.length > 0 &&
        packets.length <= 1000,
      "预报批次为空或过大",
    );
    const next = new Forecast();
    for (const area of areas)
      next.cells.set(area, this.cells.get(area).slice());
    const known = new Map();
    const changes = [];
    for (const row of packets) {
      const packet = normalize(row);
      const { area, slot, revision } = packet;
      const id = area + "-" + slot + "-" + revision;
      const prior = known.get(id);
      rule(
        !prior ||
          JSON.stringify(prior) === JSON.stringify(packet),
        "同版内容冲突",
      );
      known.set(id, packet);
      const current = this.get(area, slot);
      if (current?.revision === revision)
        rule(
          JSON.stringify(current) === JSON.stringify(packet),
          "同版内容冲突",
        );
      const previous = next.get(area, slot);
      if (!previous || previous.revision < revision)
        next.cells.get(area)[slot] = Object.freeze(packet);
    }
    for (const area of areas)
      for (let slot = 0; slot < horizon; slot++) {
        if (next.get(area, slot) !== this.get(area, slot))
          changes.push(next.get(area, slot));
      }
    return { next, changes };
  }
  bands(area, mode) {
    const result = [];
    for (let slot = 0; slot < horizon; slot++) {
      const verdict = decision(this.get(area, slot), mode);
      const last = result.at(-1);
      if (last?.reason === verdict.reason) last.end = slot + 1;
      else
        result.push({ start: slot, end: slot + 1, ...verdict });
    }
    return result;
  }
}
export function day() {
  return areas.flatMap((area, i) =>
    Array.from({ length: 96 }, (_, slot) => ({
      area,
      slot,
      wind: 6 + ((slot + i) % 4),
      wave:
        6 +
        i * 2 +
        (slot % 3) +
        (slot >= 45 && slot < 52 && i === 2 ? 10 : 0),
      revision: 1,
    })),
  );
}
