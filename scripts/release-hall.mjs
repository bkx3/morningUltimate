// Prepare the reviewed MU Almanac for GitHub Pages. Inspect the diff before pushing.
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const preview = new URL("../test/almanac/", import.meta.url);
const live = new URL("../almanac/", import.meta.url);
let page = await readFile(new URL("index.html", preview), "utf8");
const substitutions = [
  ['<meta name="robots" content="noindex,nofollow">', '<link rel="canonical" href="https://morningultimate.com/almanac/">'],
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

for (const prefix of ["/", "/test/"]) {
  const oldDirectory = new URL(`..${prefix}hall-of-fame/`, import.meta.url);
  const destination = `${prefix}almanac/`;
  const redirect = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>MU Almanac</title>
<link rel="canonical" href="https://morningultimate.com/almanac/">
<meta name="robots" content="noindex,nofollow">
<script>location.replace("${destination}" + location.search + location.hash);</script>
<noscript><meta http-equiv="refresh" content="0;url=${destination}"></noscript>
</head>
<body><a href="${destination}">MU Almanac</a></body>
</html>
`;
  await mkdir(oldDirectory, { recursive: true });
  await writeFile(new URL("index.html", oldDirectory), redirect);
  // Cached copies of the old page still request these relative URLs.
  for (const file of ["hall.js", "games.json"]) {
    await copyFile(new URL(file, preview), new URL(file, oldDirectory));
  }
}
