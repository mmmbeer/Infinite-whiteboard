"""Refresh the static example viewer, editor dependencies and embedded viewer URLs."""
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMPORTS = re.compile(r"""(?:from\s+|import\(\s*)["'](\./[\w-]+\.js)["']""")
MAP = re.compile(r'<script type="importmap">.*?</script>', re.S)


def revision(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()[:12]


def viewer_src(slug):
    return f"./viewer.html?example={slug}&amp;v={revision(ROOT / 'examples/viewer.html')}"


def module_map(entry):
    pending = [ROOT / "js" / entry]
    found = {}
    while pending:
        path = pending.pop()
        key = "../js/" + path.name
        if key in found:
            continue
        found[key] = key + "?v=" + revision(path)
        pending.extend(path.parent / dep for dep in IMPORTS.findall(path.read_text()))
    return dict(sorted(found.items()))


def stamp(page, entry):
    html = page.read_text()
    imports = module_map(entry)
    block = '<script type="importmap">\n' + json.dumps({"imports": imports}, indent=2) + '\n  </script>'
    html = MAP.sub(block, html) if MAP.search(html) else html.replace('</head>', '  ' + block + '\n</head>')
    def asset(match):
        path = match[1]
        return path + '?v=' + revision(page.parent / path)
    html = re.sub(r'(\.\./css/[\w-]+\.css)(?:\?v=[a-f0-9]+)?', asset, html)
    if entry == "app.js":
        html = re.sub(r'(src=")\.\./js/app\.js(?:\?v=[a-f0-9]+)?"', r'\g<1>' + imports['../js/app.js'] + '"', html)
    page.write_text(html)


def build():
    viewer = ROOT / 'examples/viewer.html'
    stamp(viewer, 'example-preview.js')
    legacy = ROOT / 'js/example-viewer.js'
    legacy.write_text(re.sub(r'const release = "[^"]+";', 'const release = "' + revision(viewer) + '";', legacy.read_text()))
    stamp(ROOT / 'app/index.html', 'app.js')
    for page in viewer.parent.glob('*.html'):
        if page != viewer:
            html = re.sub(r'\./viewer\.html\?example=([\w-]+)(?:&amp;v=[a-f0-9]+)?',
                          lambda match: viewer_src(match[1]), page.read_text())
            page.write_text(html)


if __name__ == '__main__':
    build()
