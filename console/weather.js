export function show({ data, panel, el, clock, act, note }) {
  const form = el("form");
  const area = el("select", "", { name: "area" });
  for (const row of data.chart)
    area.add(new Option(row.area, row.area));
  form.append(area);
  const fields = {};
  for (const [key, title, value, max] of [
    ["start", "起刻", 24, 95],
    ["end", "止刻（不含）", 25, 96],
    ["revision", "预报版号", 2, 1000000],
    ["wind", "风速", 7, 100],
    ["wave", "浪高", 10, 200],
  ]) {
    const input = el("input", "", {
      type: "number",
      min: key === "revision" ? 1 : 0,
      max,
      value,
      name: key,
      required: true,
    });
    fields[key] = input;
    const label = el("label", title);
    label.append(input);
    form.append(label);
  }
  const missing = el("input", "", {
    type: "checkbox",
    name: "missing",
  });
  const flag = el("label", "缺报");
  flag.append(missing);
  form.append(flag, el("button", "提交预报"));
  const details = el("div");
  function inspect() {
    const row = data.chart.find((x) => x.area === area.value);
    const start = fields.start.valueAsNumber,
      end = fields.end.valueAsNumber;
    details.replaceChildren(el("h2", "当前观测"));
    for (const item of row.values.slice(start, end)) {
      details.append(
        el(
          "p",
          clock(item.slot) +
            " · 版本 " +
            item.revision +
            " · " +
            (item.missing
              ? "缺报"
              : "风速 " + item.wind + " / 浪高 " + item.wave),
        ),
      );
    }
  }
  form.oninput = inspect;
  inspect();
  form.onsubmit = (e) => {
    e.preventDefault();
    const values = Object.fromEntries(
      Object.entries(fields).map(([k, v]) => [
        k,
        v.valueAsNumber,
      ]),
    );
    const { start, end, wind, wave, revision } = values;
    if (end <= start) return note("止刻必须晚于起刻");
    const packets = [];
    for (let slot = start; slot < end; slot++)
      packets.push({
        slot,
        area: area.value,
        wind,
        wave,
        revision,
        missing: missing.checked,
      });
    act({ type: "forecast", packets });
  };
  panel.append(
    el("h2", "更新预报"),
    el(
      "p",
      "风速以米每秒计，浪高以分米计。相同区域和时段仅接受较新预报。",
    ),
    form,
    details,
  );
}
