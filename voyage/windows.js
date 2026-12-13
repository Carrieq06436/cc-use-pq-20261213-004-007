import { rule } from "../sea/forecast.js";
import { mission, segments, evaluate } from "./legs.js";
export function* permutations(stops) {
  if (!stops.length) {
    yield [];
    return;
  }
  for (const item of stops) {
    const rest = stops.filter((t) => t !== item);
    for (const tail of permutations(rest)) yield [item, ...tail];
  }
}
function compare(a, b) {
  return (
    a.end - b.end ||
    a.miles - b.miles ||
    a.key.localeCompare(b.key)
  );
}
export function overlap(a, b) {
  return a.start < b.end && b.start < a.end;
}
export function clash(option, orders, ignore) {
  return orders.find(
    (x) =>
      x.id !== ignore &&
      x.state !== "撤销" &&
      (x.order.some((id) => option.order.includes(id)) ||
        (x.vessel === option.vessel && overlap(x, option))),
  );
}
export function plan(forecast, raw, orders = [], ignore = null) {
  const { vessel, first, last, stops, hands } = mission(raw);
  const selected = new Map();
  const rejected = new Map();
  const counts = {
    range: 0,
    deadline: 0,
    occupied: 0,
    weather: 0,
    valid: 0,
  };
  for (const permutation of permutations(stops)) {
    const route = segments(vessel, permutation);
    const order = permutation.map((x) => x.id);
    if (route.duration > vessel.range) {
      counts.range++;
      continue;
    }
    if (first + route.duration > last) {
      counts.deadline++;
      continue;
    }
    for (
      let start = first;
      start + route.duration <= last;
      start++
    ) {
      const identity = {
        vessel: vessel.name,
        order,
        hands,
        start,
        end: start + route.duration,
        key: order.join("-") + "@" + start,
      };
      const busy = clash(identity, orders, ignore);
      if (busy) {
        counts.occupied++;
        if (!rejected.has(start))
          rejected.set(start, {
            start,
            reason: "占用 " + busy.id,
          });
        continue;
      }
      const option = {
        ...identity,
        ...evaluate(forecast, route, start),
      };
      if (!option.ok) {
        counts.weather++;
        const firstIssue = option.failures[0];
        const prior = rejected.get(start);
        if (!prior || option.failures.length < prior.errors)
          rejected.set(start, {
            start,
            ...firstIssue,
            errors: option.failures.length,
          });
        continue;
      }
      counts.valid++;
      if (
        !selected.has(start) ||
        compare(option, selected.get(start)) < 0
      )
        selected.set(start, option);
    }
  }
  const options = [...selected.values()].sort(compare);
  return {
    options,
    counts,
    blocked: [...rejected.values()]
      .filter((r) => !selected.has(r.start))
      .sort((a, b) => a.start - b.start),
  };
}
export function review(forecast, order) {
  const { vessel, stops } = mission({
    vessel: order.vessel,
    first: order.start,
    last: order.end,
    stops: order.order,
  });
  const route = segments(vessel, stops);
  rule(
    route.duration === order.end - order.start &&
      route.duration <= vessel.range,
    "航程配置变化",
  );
  return evaluate(forecast, route, order.start);
}
