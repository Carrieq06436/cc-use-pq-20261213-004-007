export function show(
  { data, panel, el, clock, live, call, act, note },
  old,
) {
  const form = el("form");
  const targets = el("div", "", { className: "targets" });
  const result = el("div");
  const fields = {};
  function add(key, title, input) {
    const label = el("label", title);
    input.name = key;
    input.required = true;
    fields[key] = input;
    label.append(input);
    form.append(label);
  }
  const vessel = el("select");
  for (const boat of data.fleet)
    vessel.add(
      new Option(
        boat.name + " · 续航 " + boat.range + " 刻",
        boat.name,
      ),
    );
  if (old) vessel.value = old.vessel;
  add("vessel", "船只", vessel);
  add(
    "id",
    "船次编号",
    el("input", "", {
      value: old?.id ?? "",
      readOnly: !!old,
      maxLength: 24,
    }),
  );
  for (const [key, title, value] of [
    ["first", "最早第几刻", 24],
    ["last", "最迟返港刻", 88],
  ])
    add(
      key,
      title,
      el("input", "", { type: "number", min: 0, max: 96, value }),
    );
  for (const t of data.targets) {
    const input = el("input", "", {
      type: "checkbox",
      value: t.id,
      checked: !!old?.order.includes(t.id),
      disabled: !!old,
    });
    const label = el("label");
    label.append(
      input,
      t.id + " " + t.area + " " + t.duration + "刻",
    );
    targets.append(label);
  }
  form.append(targets, el("button", "查窗口"));
  panel.append(
    el("h2", old ? "改排 " + old.id : "安排检修"),
    el(
      "p",
      "每天 96 刻，从零点第 0 刻算起，每刻 15 分钟。选择一至四台。",
    ),
    form,
    result,
  );
  let attempt = 0;
  form.oninput = () => {
    attempt++;
    result.replaceChildren();
    note("");
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const turn = ++attempt;
    const request = {
      vessel: vessel.value,
      first: fields.first.valueAsNumber,
      last: fields.last.valueAsNumber,
      stops: [...targets.querySelectorAll(":checked")].map(
        (x) => x.value,
      ),
      replace: old?.id,
    };
    const id = fields.id.value;
    result.replaceChildren();
    note("核对作业与返港时段…");
    try {
      const response = await call("/windows", request);
      if (!live() || turn !== attempt) return;
      if (response.version !== data.version) {
        note("预报或船班变化，请刷新");
        return;
      }
      const { options, blocked, counts } = response;
      note(options.length + " 个出发窗口");
      result.append(
        el(
          "p",
          "路线超续航 " +
            counts.range +
            " · 超截止 " +
            counts.deadline +
            " · 组合受海况阻挡 " +
            counts.weather +
            " · 占用冲突 " +
            counts.occupied,
        ),
      );
      if (blocked.length) {
        const reasons = el("details");
        reasons.append(el("summary", "查看不能开航的时刻"));
        for (const item of blocked)
          reasons.append(
            el(
              "p",
              clock(item.start) +
                " " +
                (item.name ?? "") +
                " " +
                (item.area ?? "") +
                " " +
                item.reason +
                (item.slot == null ? "" : " " + clock(item.slot)),
            ),
          );
        result.append(reasons);
      }
      for (const option of options) {
        const box = el("details");
        box.append(
          el(
            "summary",
            clock(option.start) +
              " 至 " +
              clock(option.end) +
              " · " +
              option.order.join(" → ") +
              " · " +
              option.hands +
              " 人",
          ),
        );
        for (const step of option.steps)
          box.append(
            el(
              "p",
              clock(step.start) +
                " 至 " +
                clock(step.end) +
                " " +
                step.name +
                " · " +
                step.areas.join(" / "),
            ),
          );
        const button = el(
          "button",
          old ? "确认改排" : "登记船次",
        );
        button.onclick = () =>
          act({
            type: "reserve",
            request,
            choice: option.key,
            id,
          });
        box.append(button);
        result.append(box);
      }
    } catch (error) {
      if (turn === attempt) note(error.message);
    }
  };
}
