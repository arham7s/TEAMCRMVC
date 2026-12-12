// Converts the single-file Vite build (dist/index.html) into the body-only
// format the claude.ai Artifact host expects (it adds its own <html>/<head>/<body>).
import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync("dist-artifact/index.html", "utf8");
const headStart = html.indexOf("<head>") + "<head>".length;
const headEnd = html.lastIndexOf("</head>");
let head = html.slice(headStart, headEnd);
// Drop the leading charset/viewport metas (the host supplies its own).
head = head.replace(/^\s*(<meta[^>]*>\s*)+/, "");
// Title and styles first, then the app script, then the mount point.
const title = head.match(/^\s*<title>[\s\S]*?<\/title>/)[0].trim();
head = head.replace(/^\s*<title>[\s\S]*?<\/title>/, "");
const styleStart = head.lastIndexOf("<style");
const style = head.slice(styleStart);
const rest = head.slice(0, styleStart);
const out = `${title}\n${style.trim()}\n${rest.trim()}\n<div id="root"></div>\n`;
writeFileSync(process.argv[2] ?? "dist-artifact/vc-worklog.html", out);
console.log("artifact page:", (out.length / 1024).toFixed(0), "KB");
