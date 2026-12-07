// Prepare the reviewed Hall of Fame for GitHub Pages. Inspect the diff before pushing.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const preview = new URL("../test/hall-of-fame/", import.meta.url);
const live = new URL("../hall-of-fame/", import.meta.url);
let page = await readFile(new URL("index.html", preview), "utf8");
const substitutions = [
  ['<meta name="robots" content="noindex,nofollow">', '<link rel="canonical" href="https://morningultimate.com/hall-of-fame/">'],
  ['<nav class="top" aria-label="Staging navigation"><a href="/test/">← Morning Ultimate preview</a><span class="badge">Staging</span></nav>',
   '<nav class="top" aria-label="Site navigation"><a href="/">← Morning Ultimate</a></nav>'],
];
for (const [from, to] of substitutions) {
  if (!page.includes(from)) throw new Error("Review the staging markup before releasing: " + from);
  page = page.replace(from, to);
}
await mkdir(live, { recursive: true });
for (const file of ["hall.js", "games.json"]) {
  await copyFile(new URL(file, preview), new URL(file, live));
}
await writeFile(new URL("index.html", live), page);
