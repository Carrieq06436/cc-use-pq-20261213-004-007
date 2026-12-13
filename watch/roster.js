import { logbook } from "./logbook.js";
import {
  Forecast,
  rule,
  day,
  areas,
  modes,
} from "../sea/forecast.js";
import { plan, review } from "../voyage/windows.js";
import { fleet, turbines } from "../voyage/legs.js";
import { isDeepStrictEqual } from "node:util";
export class Roster {
  #weather = new Forecast().merge(day()).next;
  #trips = new Map();
  #events = new Map();
  #append;
  constructor(events = [], append = () => {}) {
    for (const row of events) {
      const response = this.act(row.action);
      rule(
        isDeepStrictEqual(response, row.response),
        "历史复算不符",
      );
    }
    rule(this.#events.size === events.length, "重复流水");
    this.#append = append;
  }
  get version() {
    return this.#events.size;
  }
  history(id) {
    return logbook(this.#events.values(), id);
  }
  view() {
    const chart = [];
    for (const area of areas) {
      const modesByArea = {};
      for (const key of Object.keys(modes))
        modesByArea[key] = this.#weather.bands(area, key);
      chart.push({
        area,
        bands: modesByArea,
        values: this.#weather.cells.get(area),
      });
    }
    return structuredClone({
      chart,
      version: this.version,
      trips: [...this.#trips.values()],
      fleet,
      targets: turbines(),
    });
  }
  search(input) {
    if (input.replace) {
      const old = this.#trips.get(input.replace);
      rule(old && old.state !== "撤销", "原船次不可改排");
      rule(
        isDeepStrictEqual(
          [...input.stops].sort(),
          [...old.order].sort(),
        ),
        "改排须覆盖原任务",
      );
    }
    const answer = plan(
      this.#weather,
      input,
      [...this.#trips.values()],
      input.replace,
    );
    return { ...answer, version: this.version };
  }
  act(input) {
    const action = structuredClone(input);
    const { key, version, type, id } = action;
    rule(
      typeof key === "string" &&
        key.length > 0 &&
        key.length < 80,
      "流水号无效",
    );
    const known = this.#events.get(key);
    if (known) {
      rule(isDeepStrictEqual(known.action, action), "流水号冲突");
      return structuredClone(known.response);
    }
    rule(version === this.version, "值班表已变化，请刷新");
    const next = new Map(this.#trips);
    let weather = this.#weather;
    const response = {
      key,
      version: version + 1,
      type,
      changed: [],
    };
    if (type === "forecast") {
      const result = weather.merge(action.packets);
      weather = result.next;
      response.impacts = [];
      response.updated = result.changes.length;
      for (const [name, trip] of next) {
        if (trip.state === "撤销") continue;
        const check = review(weather, trip);
        const state = check.ok
          ? trip.state === "放行"
            ? "放行"
            : "待复核"
          : "暂停";
        const renewed = { ...trip, ...check, state };
        if (!isDeepStrictEqual(renewed, trip)) {
          next.set(name, renewed);
          response.impacts.push({
            id: name,
            state,
            failures: check.failures,
          });
          response.changed.push(name);
        }
      }
    } else {
      rule(
        typeof id === "string" && /^[A-Za-z0-9-]{1,24}$/.test(id),
        "船次编号无效",
      );
      const old = next.get(id);
      let record;
      if (type === "reserve") {
        const { request, choice } = action;
        rule(
          request.replace ? request.replace === id : !old,
          "船次编号重复或改排目标不符",
        );
        const option = this.search(request).options.find(
          (o) => o.key === choice,
        );
        rule(option, "无可用出航窗口");
        record = { ...option, id, state: "待复核" };
      } else {
        rule(old && old.state !== "撤销", "没有生效的船次");
        if (type === "clear") {
          rule(
            old.state === "待复核" && review(weather, old).ok,
            "不满足放行条件",
          );
          record = { ...old, state: "放行" };
        } else {
          rule(type === "cancel", "未知操作");
          record = { ...old, state: "撤销" };
        }
      }
      next.set(id, record);
      response.changed.push(id);
      response.trip = record;
    }
    const event = { action, response };
    this.#append?.(structuredClone(event));
    this.#trips = next;
    this.#weather = weather;
    this.#events.set(key, event);
    return structuredClone(response);
  }
}
