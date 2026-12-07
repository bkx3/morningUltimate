import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

for (const prefix of ["/", "/test/"]) {
  test(`${prefix}hall-of-fame/ forwards shared chart links to the Almanac`, async () => {
    const file = new URL(`..${prefix}hall-of-fame/index.html`, import.meta.url);
    const html = await readFile(file, "utf8");
    const script = html.match(/<script>([\s\S]+?)<\/script>/)[1];
    const destination = `${prefix}almanac/`;
    assert.ok(html.includes(`<a href="${destination}">`));

    const sharedLinks = [
      "",
      "#explore",
      "?year=2013&metric=cold&date=2013-12-09#explore",
      "?metric=firstPull&year=past-year&date=2026-12-04&sort=recent",
    ];
    for (const suffix of sharedLinks) {
      const { search, hash } = new URL(`https://morningultimate.com${prefix}hall-of-fame/${suffix}`);
      let redirected;
      runInNewContext(script, { location: { search, hash, replace(url) { redirected = url; } } });
      assert.equal(redirected, destination + suffix);
    }
  });
}
