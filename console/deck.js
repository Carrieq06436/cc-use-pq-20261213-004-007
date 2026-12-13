function el(tag, text = "", attrs = {}) {
  const e = document.createElement(tag);
  e.textContent = text;
  Object.assign(e, attrs);
  return e;
}
function clock(slot) {
  return (
    String(Math.floor(slot / 4)).padStart(2, "0") +
    ":" +
    String((slot % 4) * 15).padStart(2, "0")
  );
}
async function call(path, body) {
  const response = await fetch(
    path,
    body
      ? {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        }
      : {},
  );
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
const get = (selector) => document.querySelector(selector);
const panel = get("article");
function paint({ chart, trips, version }) {
  const canvas = el("canvas", "", {
    width: 1160,
    height: 260,
    ariaLabel: "港湾、近场、远场的航行登乘检修窗口",
  });
  const ctx = canvas.getContext("2d");
  ctx.font = "16px system-ui";
  ctx.fillStyle = "#163548";
  for (let i = 0; i <= 96; i += 8)
    ctx.fillText(clock(i), 130 + i * 10, 19);
  let top = 34;
  for (const row of chart) {
    for (const [key, title] of [
      ["sail", "航行"],
      ["board", "登撤"],
      ["work", "作业"],
    ]) {
      ctx.fillStyle = "#163548";
      ctx.fillText(row.area + " " + title, 8, top + 14);
      for (const band of row.bands[key]) {
        ctx.fillStyle = band.ok
          ? "#249587"
          : band.reason === "缺报"
            ? "#b6b9bc"
            : "#e48b40";
        ctx.fillRect(
          130 + band.start * 10,
          top,
          (band.end - band.start) * 10,
          16,
        );
      }
      top += 24;
    }
  }
  get("#bands").replaceChildren(
    el("h2", "海况 · 版本 " + version),
    canvas,
    el(
      "p",
      "绿色可用，橙色超限，灰色缺报。生效船次 " +
        trips.filter((t) => t.state !== "撤销").length +
        "，暂停 " +
        trips.filter((t) => t.state === "暂停").length +
        "。",
    ),
  );
}
let version = 0,
  busy = false;
const loads = {
  arrange: () => import("./arrange.js"),
  weather: () => import("./weather.js"),
  dispatch: () => import("./dispatch.js"),
};
async function open(page, arg, message = "") {
  if (busy) return;
  const id = ++version;
  const live = () => id === version;
  const note = (text) => {
    if (live()) get("[role=status]").textContent = text;
  };
  panel.replaceChildren();
  note("核对中…");
  try {
    const [data, view] = await Promise.all([
      call("/today"),
      loads[page]?.(),
    ]);
    if (!live()) return;
    paint(data);
    note(message);
    async function act(action, target = "dispatch") {
      if (!live() || busy) return;
      busy = true;
      try {
        const response = await call("/act", {
          ...action,
          version: data.version,
          key: crypto.randomUUID(),
        });
        busy = false;
        await open(
          target,
          null,
          "已办理 · 版本 " +
            response.version +
            " · 变动 " +
            (response.changed.join("、") || "无"),
        );
      } catch (error) {
        busy = false;
        note(error.message);
      }
    }
    if (view)
      view.show(
        { data, panel, el, clock, live, call, open, act, note },
        arg,
      );
    else
      panel.append(
        el("h2", "今日船班"),
        el(
          "p",
          data.trips
            .filter((t) => t.state !== "撤销")
            .map((t) => t.id + " " + t.vessel + " " + t.state)
            .join(" · ") || "暂无安排",
        ),
      );
    performance.mark("ready-" + (page ?? "sea"));
  } catch (error) {
    note(error.message);
  }
}
for (const id of Object.keys(loads))
  get("#" + id).onclick = () => open(id);
get("#refresh").onclick = () => open();
open();
