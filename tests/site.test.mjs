import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const pages = [
  "index.html",
  "use-cases/research-synthesis.html",
  "use-cases/project-planning.html",
  "use-cases/story-worldbuilding.html",
  "use-cases/teaching-learning.html",
  ...["world-war-i", "world-war-ii", "apollo-11", "lewis-and-clark", "frankenstein", "lunar-notebook"].map(slug => `examples/${slug}.html`),
];

const seenTitles = new Set();
const seenDescriptions = new Set();

for (const page of pages) {
  const html = readFileSync(join(root, page), "utf8");
  assert.doesNotMatch(html, /class="[^"]*\beyebrow\b/, `${page} omits eyebrow labels`);
  for (const [, content] of html.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)) {
    assert.doesNotMatch(content, /<(?:em|strong|b|i|mark)\b/i, `${page} uses one style per heading`);
  }
  const title = html.match(/<title>([^<]+)<\/title>/)?.[1];
  const description = html.match(/<meta name="description" content="([^"]+)"/)?.[1];
  const canonical = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
  assert.ok(title && !seenTitles.has(title), `${page} has a unique title`);
  assert.ok(description && !seenDescriptions.has(description), `${page} has a unique description`);
  assert.match(canonical || "", /^https:\/\/whiteboard\.fairway3games\.com\//);
  seenTitles.add(title); seenDescriptions.add(description);

  for (const json of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    assert.doesNotThrow(() => JSON.parse(json[1]), `${page} has valid JSON-LD`);
  }

  for (const match of html.matchAll(/(?:href|src)="([^"#]+)"/g)) {
    const reference = match[1].split(/[?#]/, 1)[0];
    if (/^(?:https?:|data:|mailto:)/.test(reference)) continue;
    const target = reference.endsWith("/") ? `${reference}index.html` : reference;
    assert.ok(existsSync(resolve(root, dirname(page), target)), `${page} links to ${reference}`);
  }
}

const app = readFileSync(join(root, "app/index.html"), "utf8");
assert.match(app, /<meta name="robots" content="noindex, follow"/);
assert.match(readFileSync(join(root, "robots.txt"), "utf8"), /Sitemap: https:\/\/whiteboard\.fairway3games\.com\/sitemap\.xml/);

for (const file of ["index.html", "app/index.html", ...pages.slice(1), "robots.txt", "sitemap.xml", "site.webmanifest"]) {
  assert.equal(readFileSync(join(root, file), "utf8"), readFileSync(join(root, "dist", file), "utf8"), `${file} matches dist`);
}
