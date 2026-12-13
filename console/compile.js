import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { execFileSync } from "node:child_process";
export function compile(out = "release") {
  mkdirSync(out, { recursive: true });
  const result = {};
  for (const [file, mime] of Object.entries({
    "index.html": "text/html",
    "deck.css": "text/css",
    "deck.js": "text/javascript",
    "arrange.js": "text/javascript",
    "weather.js": "text/javascript",
    "dispatch.js": "text/javascript",
  })) {
    const source = "console/" + file;
    if (file.endsWith(".js"))
      execFileSync(process.execPath, ["--check", source]);
    const raw = readFileSync(source);
    const gz = gzipSync(raw);
    writeFileSync(out + "/" + file, raw);
    writeFileSync(out + "/" + file + ".gz", gz);
    result[file] = { mime, raw: raw.length, gzip: gz.length };
  }
  writeFileSync(out + "/chunks.json", JSON.stringify(result));
  return result;
}
if (process.argv[1] === resolve("console/compile.js"))
  console.table(compile());
