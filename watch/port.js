import {
  readFileSync,
  existsSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { Roster } from "./roster.js";
import { rule } from "../sea/forecast.js";
export function journal(file) {
  const lines = existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n")
    : [];
  return new Roster(
    lines.map((line) => JSON.parse(line)),
    (event) => {
      const row = JSON.stringify(event);
      writeFileSync(
        file + ".stage",
        lines.concat(row).join("\n") + "\n",
        { flush: true },
      );
      renameSync(file + ".stage", file);
      lines.push(row);
    },
  );
}
export function port(roster, out = "release") {
  const catalog = JSON.parse(readFileSync(out + "/chunks.json"));
  return createServer(async (req, res) => {
    function respond(status, value) {
      res.writeHead(status, {
        "content-type": "application/json;charset=utf-8",
      });
      res.end(JSON.stringify(value));
    }
    res.setHeader("cache-control", "no-store");
    try {
      if (req.method === "GET") {
        if (req.url.startsWith("/record/"))
          return respond(200, roster.history(req.url.slice(8)));
        if (req.url === "/today")
          return respond(200, roster.view());
        const key =
          req.url === "/" ? "index.html" : req.url.slice(1);
        if (!Object.hasOwn(catalog, key))
          return respond(404, { error: "未找到资源" });
        const item = catalog[key];
        const zip = /\bgzip\b/.test(
          req.headers["accept-encoding"] ?? "",
        );
        const data = readFileSync(
          out + "/" + key + (zip ? ".gz" : ""),
        );
        res.setHeader(
          "content-type",
          item.mime + ";charset=utf-8",
        );
        res.setHeader("vary", "Accept-Encoding");
        if (zip) res.setHeader("content-encoding", "gzip");
        return res.end(data);
      }
      rule(
        req.method === "POST" &&
          req.headers["content-type"] === "application/json",
        "仅接收 JSON",
      );
      const parts = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        rule(size < 120000, "数据过大");
        parts.push(part);
      }
      const value = JSON.parse(Buffer.concat(parts).toString());
      if (req.url === "/windows")
        return respond(200, roster.search(value));
      if (req.url === "/act")
        return respond(200, roster.act(value));
      return respond(404, { error: "未知入口" });
    } catch (error) {
      if (
        error instanceof SyntaxError ||
        error instanceof TypeError ||
        error instanceof RangeError
      )
        return respond(409, { error: error.message });
      console.error(error);
      respond(500, { error: "值班存档失败" });
    }
  });
}
if (process.argv[1] === resolve("watch/port.js"))
  port(journal("watch.jsonl")).listen(4331, "127.0.0.1", () =>
    console.log("http://127.0.0.1:4331"),
  );
