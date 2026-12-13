export function show({
  data,
  el,
  panel,
  clock,
  act,
  open,
  call,
  note,
  live,
}) {
  panel.append(el("h2", "值班复核"));
  if (!data.trips.length) panel.append(el("p", "尚无船次"));
  for (const trip of data.trips) {
    const box = el("section");
    const { id, state } = trip;
    box.append(
      el("h2", id + " · " + state),
      el(
        "p",
        trip.vessel +
          " · " +
          clock(trip.start) +
          " 至 " +
          clock(trip.end) +
          " · " +
          trip.order.join(" → "),
      ),
    );
    const detail = el("details");
    detail.append(el("summary", "航段与作业"));
    for (const step of trip.steps) {
      detail.append(
        el(
          "p",
          step.name +
            " " +
            clock(step.start) +
            " 至 " +
            clock(step.end) +
            " · " +
            step.areas.join(" / "),
        ),
      );
    }
    box.append(detail);
    for (const issue of trip.failures)
      box.append(
        el(
          "p",
          issue.name +
            " · " +
            issue.area +
            " " +
            clock(issue.slot) +
            " " +
            issue.reason +
            " · 版本 " +
            issue.revision,
        ),
      );
    if (state === "待复核")
      box.append(
        el("button", "放行 " + id, {
          onclick: () => act({ id, type: "clear" }),
        }),
      );
    if (state !== "撤销") {
      box.append(
        el("button", "改排 " + id, {
          onclick: () => open("arrange", trip),
        }),
        el("button", "撤销 " + id, {
          onclick: () => act({ id, type: "cancel" }),
        }),
      );
    }
    const history = el("details");
    history.append(el("summary", "查看值班记录"));
    history.ontoggle = async () => {
      if (!history.open || history.children.length > 1) return;
      const loading = el("p", "读取中…");
      history.append(loading);
      try {
        const rows = await call("/record/" + id);
        if (!live()) return;
        if (rows.at(-1).version > data.version) {
          note("船次已变化，请重新进入复核");
          return;
        }
        for (const row of rows) {
          const text =
            "版本 " +
            row.version +
            " · " +
            row.description +
            " · " +
            row.before +
            " → " +
            row.after;
          const details = el("div");
          details.append(el("strong", text));
          if (row.vessel)
            details.append(
              el(
                "p",
                row.vessel +
                  " " +
                  clock(row.start) +
                  " 至 " +
                  clock(row.end) +
                  " · " +
                  row.order.join(" → "),
              ),
            );
          for (const c of row.cells)
            details.append(
              el(
                "p",
                c.area +
                  " " +
                  clock(c.slot) +
                  " · " +
                  c.reason +
                  " · 预报 " +
                  c.revision,
              ),
            );
          history.append(details);
        }
      } catch (error) {
        note(error.message);
      } finally {
        loading.remove();
      }
    };
    box.append(history);
    panel.append(box);
  }
}
