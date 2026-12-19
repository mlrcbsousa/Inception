// Build one self-contained index.html: type-check, bundle with esbuild,
// inline the bundle into the page, stamp the version.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { build } from "esbuild";

// Version stamp: shown in the page and written to dist/version.json, so a
// test can check that the live site serves the commit that was deployed.
const git = (...a) => { try { return execFileSync("git", a, { encoding: "utf8" }).trim(); } catch { return ""; } };
const sha = process.env.GITHUB_SHA || git("rev-parse", "HEAD") || "unknown";
const version = git("describe", "--tags", "--always", "--dirty") || sha.slice(0, 7);
const stamp = { version, sha, built: new Date().toISOString() };
// Public URL for absolute link-preview URLs (og:image must be absolute).
const siteUrl = (process.env.SITE_URL ?? "https://mlrcbsousa.github.io/Inception").replace(/\/$/, "");

// The repo files the explorer shows, bundled into the page. www.conf loses its
// ";" comment lines (300 lines of php-fpm defaults) so the real settings show.
const req = "../srcs/requirements";
const sources = {
  "srcs/docker-compose.yml": "../srcs/docker-compose.yml",
  "srcs/.env.example": "../srcs/.env.example",
  "nginx/Dockerfile": `${req}/nginx/Dockerfile`, "nginx/run.sh": `${req}/nginx/tools/run.sh`, "nginx/default.conf": `${req}/nginx/conf/default.conf`,
  "wordpress/Dockerfile": `${req}/wordpress/Dockerfile`, "wordpress/run.sh": `${req}/wordpress/tools/run.sh`, "wordpress/www.conf": `${req}/wordpress/conf/www.conf`,
  "mariadb/Dockerfile": `${req}/mariadb/Dockerfile`, "mariadb/run.sh": `${req}/mariadb/tools/run.sh`, "mariadb/tmpl.sql": `${req}/mariadb/conf/tmpl.sql`,
  "tools/certs.sh": `${req}/tools/certs.sh`,
};
const files = Object.fromEntries(Object.entries(sources).map(([k, p]) => {
  let t = readFileSync(p, "utf8");
  if (k.endsWith("www.conf")) t = t.split("\n").filter((l) => !l.startsWith(";")).join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  return [k, t];
}));
writeFileSync("src/files.gen.json", JSON.stringify(files));

execFileSync("npx", ["tsc", "--noEmit"], { stdio: "inherit" });
// Every scenario step must still point at a real line.
{
  const check = await build({ entryPoints: ["src/stack.ts"], bundle: true, format: "esm", write: false, platform: "node" });
  const mod = await import("data:text/javascript;base64," + Buffer.from(check.outputFiles[0].text).toString("base64"));
  const broken = mod.brokenRefs();
  if (broken.length) { console.error("scenario lines not found:\n  " + broken.join("\n  ")); process.exit(1); }
}
mkdirSync("dist", { recursive: true });
const out = await build({ entryPoints: ["src/boot.ts"], bundle: true, format: "iife", minify: true, write: false, target: "es2022" });
const js = out.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const html = readFileSync("index.template.html", "utf8")
  .replace("/*BUNDLE*/", () => js)
  .replaceAll("__VERSION__", version)
  .replace("__SHA__", sha)
  .replaceAll("__SITE_URL__", siteUrl);
writeFileSync("dist/index.html", html);
try { copyFileSync("../docs/assets/og-demo.jpg", "dist/og.jpg"); } catch { console.warn("no og-demo.jpg yet: npm run og"); } // link-preview card
writeFileSync("dist/version.json", JSON.stringify(stamp, null, 2) + "\n");
console.log("dist/index.html", version, html.length, "bytes");
