import { rule } from "../sea/forecast.js";
export function logbook(events, id) {
  const history = [];
  let state;
  for (const { action, response } of events) {
    if (action.type === "forecast") {
      if (
        !state ||
        state === "撤销" ||
        !response.changed.includes(id)
      )
        continue;
      const impact = response.impacts.find((x) => x.id === id);
      rule(impact, "缺少变动依据");
      const cells = impact.failures.map((f) => ({
        area: f.area,
        slot: f.slot,
        revision: f.revision,
        reason: f.reason,
      }));
      history.push({
        version: response.version,
        before: state,
        after: impact.state,
        description: "预报更新",
        cells,
      });
      state = impact.state;
      continue;
    }
    if (action.id !== id) continue;
    const trip = response.trip;
    const reason =
      action.type === "reserve"
        ? state
          ? "重新编排"
          : "登记"
        : action.type === "cancel"
          ? "撤销"
          : "放行";
    history.push({
      version: response.version,
      before: state ?? "未登记",
      after: trip.state,
      description: reason,
      vessel: trip.vessel,
      start: trip.start,
      end: trip.end,
      order: trip.order,
      cells: [],
    });
    state = trip.state;
  }
  rule(history.length > 0, "未知船次");
  return structuredClone(history);
}
