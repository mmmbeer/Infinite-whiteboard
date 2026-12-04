"""Build the static reading guide from the same scenes as the editable board."""
from html import escape
import json
from pathlib import Path

from example_assets import viewer_src

ROOT = Path(__file__).resolve().parents[1]
URL = "https://whiteboard.fairway3games.com/"
topic = json.loads((ROOT / "examples/frankenstein.json").read_text())
canonical = URL + "examples/frankenstein.html"
title, summary = escape(topic["title"]), escape(topic["summary"])


def figure(art):
    return f'''<figure class="record"><img loading="lazy" src="../assets/frankenstein/{art["file"]}" alt="{escape(art["alt"])}">
      <figcaption>{escape(art["caption"])} <a href="{escape(art["source"])}">{escape(art["credit"])} · Public domain</a></figcaption></figure>'''


def scene_entry(scene):
    art = "".join(figure(a) for a in topic["images"] if a.get("stage") == scene["stage"])
    return f'''<li><div class="event-when">{escape(scene["stage"])}<br>{escape(scene["voice"])}</div>
      <div><h3>{escape(scene["title"])}</h3><p>{escape(scene["plot"])}</p>
      <h4>{escape(scene["lens"])}</h4><p>{escape(scene["reading"])}</p>
      <a class="citation" href="{escape(scene["passage"])}">Read the passage in the 1831 edition</a>{art}</div></li>'''


schema = {
    "@context": "https://schema.org", "@type": "LearningResource", "name": topic["title"],
    "description": topic["summary"], "url": canonical, "learningResourceType": "Literary storyboard",
    "inLanguage": "en", "isAccessibleForFree": True,
    "image": URL + "assets/frankenstein/creation.webp", "citation": topic["text"],
    "about": {"@type": "Book", "name": "Frankenstein; or, The Modern Prometheus",
              "bookEdition": "1831", "author": {"@type": "Person", "name": "Mary Shelley"}},
}
portraits = "".join(figure(a) for a in topic["images"] if "stage" not in a)
scenes = "\n".join(scene_entry(scene) for scene in topic["scenes"])
page = f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title} | Mary Shelley’s novel in ten scenes | Infinite Whiteboard</title>
  <meta name="description" content="{summary}"><meta name="robots" content="index,follow,max-image-preview:large">
  <link rel="canonical" href="{canonical}">
  <meta property="og:type" content="article"><meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{title}"><meta property="og:description" content="{summary}">
  <meta property="og:image" content="{schema["image"]}"><meta property="og:image:alt" content="The frontispiece to the 1831 Frankenstein">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../assets/favicon.png"><link rel="stylesheet" href="../css/landing.css"><link rel="stylesheet" href="../css/history.css">
  <script type="application/ld+json">{json.dumps(schema, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="masthead wrap"><a class="brand" href="../"><img src="../assets/logo-mark.svg" alt="" width="36" height="36">Infinite Whiteboard</a>
    <a class="collection-link" href="../#literature">Literary storyboards</a></header>
  <main id="content">
    <header class="history-intro wrap"><div><h1>{title}</h1><p class="period">Mary Shelley · {escape(topic["edition"])}</p>
      <p class="summary">{summary}</p><div class="intro-actions"><a class="open-board" href="../app/?example=frankenstein">Open an editable copy</a>
      <a href="#guide">Read the scene guide</a></div><p class="local-note">Your copy saves in this browser.</p></div>
      <figure class="record"><img src="../assets/frankenstein/creation.webp" alt="{escape(topic["images"][-1]["alt"])}">
      <figcaption>Frontispiece to the 1831 edition. <a href="{topic["images"][-1]["source"]}">W. Chevalier after Theodor von Holst · Public domain</a></figcaption></figure></header>
    <section class="canvas-section wrap"><h2>Explore the storyboard</h2><p>Follow the chapter ruler from left to right. Each scene has a close-reading note beneath it. The board includes the ending.</p>
      <iframe src="{viewer_src('frankenstein')}" title="Interactive Frankenstein storyboard" loading="lazy"></iframe></section>
    <div class="reading"><div class="reading-layout wrap"><aside><nav aria-label="Reading guide">
      <a href="#guide">The novel in ten scenes</a><a href="#author">Mary Shelley in print</a><a href="#notebook">Reader’s notebook</a>
    </nav></aside><div>
      <section class="chapter" id="guide"><h2>The novel in ten scenes</h2>
      <p>Walton writes to Margaret. Victor tells Walton his history. Inside Victor’s account, the creature tells his own.
      The scenes follow the order in which those voices reach the reader.</p>
      <p><a class="citation" href="{topic["text"]}">Read the complete 1831 text at Project Gutenberg</a></p><ol>{scenes}</ol></section>
      <section class="chapter" id="author"><h2>Mary Shelley in print</h2><p>{escape(topic["authorNote"])}</p>
      <a class="citation" href="{escape(topic["introduction"])}">Read Shelley’s introduction</a>
      <div class="portrait-pair">{portraits}</div></section>
      <section class="workshop" id="notebook"><h2>Reader’s notebook</h2><p>{escape(topic["activity"])}</p>
      <a class="citation" href="../app/?example=frankenstein">Compare the promises on your own board</a></section>
    </div></div></div>
  </main>
  <footer class="related wrap"><a href="../#literature">Return to Infinite Whiteboard</a></footer>
</body></html>
'''
(ROOT / "examples/frankenstein.html").write_text(page)
