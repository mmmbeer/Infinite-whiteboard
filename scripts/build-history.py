"""Render the static history pages and home-page index from examples/*.json."""
from datetime import date
from html import escape
import json
from pathlib import Path

from example_assets import viewer_src

ROOT = Path(__file__).resolve().parents[1]
BASE = "https://whiteboard.fairway3games.com/"
SLUGS = ["world-war-i", "world-war-ii", "apollo-11", "lewis-and-clark"]
topics = {slug: json.loads((ROOT / "examples" / (slug + ".json")).read_text()) for slug in SLUGS}


def date_label(value):
    day = date.fromisoformat(value)
    return f'<time datetime="{value}">{day:%B} {day.day}, {day.year}</time>'


def figure(image):
    return f'''<figure class="record"><img loading="lazy" src="../assets/history/{image["file"]}" alt="{escape(image["caption"])}">
      <figcaption>{escape(image["caption"])} <a href="{escape(image["source"])}">{escape(image["credit"])} · {escape(image["license"])}</a></figcaption></figure>'''


def chapter_html(index, chapter, images):
    items = []
    for event in chapter["events"]:
        when = date_label(event["date"])
        if event.get("end"):
            when += " to " + date_label(event["end"])
        art = "".join(figure(image) for image in images if image["date"] == event["date"]
                      and (image.get("event") is None or image["event"] == event["title"]))
        # Several events can share a day. Display each archive record once.
        images[:] = [image for image in images if not (image["date"] == event["date"]
                     and (image.get("event") is None or image["event"] == event["title"]))]
        items.append(f'''<li><div class="event-when">{when}</div><div><h3>{escape(event["title"])}</h3>
            <p>{escape(event["summary"])}</p><a class="citation" href="{escape(event["source"])}">Wikipedia · {escape(event["title"])}</a>{art}</div></li>''')
    return f'<section class="chapter history-chapter" id="chapter-{index}"><h2>{escape(chapter["title"])}</h2><p>{escape(chapter["lead"])}</p><ol>{"".join(items)}</ol></section>'


def render(slug, topic):
    title, summary = escape(topic["title"]), escape(topic["summary"])
    path = f"examples/{slug}.html"
    canonical = BASE + path
    image = next(i for i in topic["images"] if i["file"] == topic["hero"])
    related = "".join(f'<a href="./{key}.html">{escape(t["title"])}</a>' for key, t in topics.items() if key != slug)
    calendar_first = topic.get("defaultLayout") == "calendar"
    guidance = ("Start at Camp Dubois and compare the dated entries with the 1814 route map below the departure card. Choose Chapters to follow the two return routes."
                if calendar_first else "Open a chapter from the illustrated overview, or choose Date scale to compare events on a calendar.")
    alternate = ("chapters", "Open a chapter copy", "to follow the route and examine its sources.") if calendar_first else (
        "calendar", "Open a date-scale copy", "to measure elapsed time and compare overlapping events.")
    chapters = topic["chapters"]
    events = [e for c in chapters for e in c["events"]]
    schema = {
        "@context": "https://schema.org", "@type": "LearningResource", "url": canonical,
        "name": topic["title"], "description": topic["summary"], "learningResourceType": "Interactive timeline",
        "inLanguage": "en", "isAccessibleForFree": True, "image": BASE + "assets/history/" + image["file"],
        "temporalCoverage": events[0]["date"] + "/" + events[-1]["date"],
        "citation": list(dict.fromkeys(e["source"] for e in events)),
    }
    index = "".join(f'<a href="#chapter-{n}">{escape(c["title"])}</a>' for n, c in enumerate(chapters))
    images = topic["images"].copy()
    chronology = "\n".join(chapter_html(n, c, images) for n, c in enumerate(chapters))
    return f'''<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{title} | Infinite Whiteboard</title>
  <meta name="description" content="{summary}">
  <meta name="robots" content="index,follow,max-image-preview:large">
  <link rel="canonical" href="{canonical}">
  <meta property="og:type" content="article"><meta property="og:url" content="{canonical}">
  <meta property="og:title" content="{title}"><meta property="og:description" content="{summary}">
  <meta property="og:image" content="{BASE}assets/history/{image["file"]}"><meta property="og:image:alt" content="{escape(image["caption"])}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="icon" href="../assets/favicon.png"><link rel="stylesheet" href="../css/landing.css"><link rel="stylesheet" href="../css/history.css">
  <script type="application/ld+json">{json.dumps(schema, ensure_ascii=False)}</script>
</head>
<body>
  <a class="skip" href="#content">Skip to content</a>
  <header class="masthead wrap"><a class="brand" href="../"><img src="../assets/logo-mark.svg" alt="" width="36" height="36">Infinite Whiteboard</a>
    <a class="collection-link" href="../#historical-timelines">All timelines</a></header>
  <main id="content">
    <header class="history-intro wrap"><div><h1>{title}</h1><p class="period">{escape(topic["period"])}</p>
      <p class="summary">{summary}</p><div class="intro-actions"><a class="open-board" href="../app/?example={slug}">Open an editable copy</a>
      <a href="#chronology">Read the chronology</a></div><p class="local-note">Your copy saves in this browser.</p></div>
      {figure(image)}</header>
    <section class="canvas-section wrap" aria-labelledby="canvas-title"><h2 id="canvas-title">Explore the whiteboard</h2>
      <p>{guidance}</p>
      <iframe src="{viewer_src(slug)}" title="Explore the {title}" loading="lazy"></iframe>
      <p class="calendar-option"><a href="../app/?example={slug}&amp;layout={alternate[0]}">{alternate[1]}</a> {alternate[2]}</p></section>
    <div class="reading"><div class="reading-layout wrap" id="chronology"><aside><nav aria-label="Timeline chapters">{index}<a href="#activity">Source workshop</a></nav></aside>
    <div class="chronology">{chronology}
      <section class="workshop" id="activity"><h2>Source workshop</h2><p>{escape(topic["activity"])}</p>
      <a class="text-link" href="../app/?example={slug}">Work on your own board</a></section></div></div></div>
  </main>
  <footer class="related wrap"><h2>More timelines</h2><nav aria-label="Related timelines">{related}</nav></footer>
</body></html>
'''


def build():
    for slug, topic in topics.items():
        (ROOT / "examples" / (slug + ".html")).write_text(render(slug, topic))
    index = ROOT / "index.html"
    html = index.read_text()
    start, end = "<!-- Historical timelines -->", "<!-- End historical timelines -->"
    a, rest = html.split(start)
    _, b = rest.split(end)
    cards = []
    for slug, t in topics.items():
        cards.append(f'''<a href="./examples/{slug}.html"><img src="./assets/history/{t["hero"]}" loading="lazy" alt="">
          <span>{escape(t["title"])}</span><small>{escape(t["period"])}</small></a>''')
    section = f'''
    <section class="history-index" id="historical-timelines" aria-labelledby="history-title"><div class="wrap">
      <h2 id="history-title">Historical timelines</h2><nav aria-label="Historical example whiteboards">{"".join(cards)}</nav>
    </div></section>
    '''
    index.write_text(a + start + section + end + b)


if __name__ == "__main__":
    build()
