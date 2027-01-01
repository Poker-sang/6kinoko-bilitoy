"""Layer the optional BiliToy UI over a fingerprinted portable release."""
from pathlib import Path
import argparse
import hashlib
import re
import zipfile

folder = Path(__file__).resolve().parent
release = folder.parents[1] / "release"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("channel", nargs="?", default="web", choices=("web", "hq"))
channel = parser.parse_args().channel
source = release / f"6kinoko-{channel}.zip"
target = release / ("6kinoko-toy.zip" if channel == "web" else "6kinoko-toy-hq.zip")

def read(name):
    return (folder/name).read_text(encoding="utf-8")

def name_for(ext, payload):
    return f"bilitoy.{hashlib.sha256(payload).hexdigest()[:16]}.{ext}"

# Install the provider after storage.js and before the host starts the game.
# The portable archive stays independent of the platform and its SDK.
script = ("(() => {\n'use strict';\n" + read("saves.js") + "\n" +
          read("history.js") + "\n" + read("panel.js") + "\n" + read("sync.js") + "\n})();\n").encode()
style = read("panel.css").encode()
js, css = name_for("js", script), name_for("css", style)
with zipfile.ZipFile(source) as original:
    page = original.read("index.html").decode()
    if page.count("</head>") != 1 or "bilitoy." in page or 'id="scroll"' not in page:
        raise ValueError("Expected a portable 6kinoko ZIP")
    # Keep attribution and license notices in full. Only the creator's
    # first-party profile is interactive in the Toy distribution.
    def credit(match):
        label = match.group(1).replace("原作官网", "原作")
        return '<span class="toy-attribution">' + label + '</span>'
    page, count = re.subn(
        r'<a href="https://(?:github\.com/|tasofro\.net/)[^"]*"[^>]*>(.*?)</a>'
        r'<button class="copy-url"[^>]*>.*?</button>', credit, page)
    if count != 5 or re.findall(r'<a +href="([^"]+)"', page) != ["https://space.bilibili.com/8528315/"]:
        raise ValueError("Review changed credit links before packaging for Toy")
    page = page.replace('id="shell" class=', 'id="shell" data-toy class=')
    app, = [n for n in original.namelist() if n.startswith("app.") and n.endswith(".js")]
    tag = f'<script defer src="./{app}"></script>'
    if page.count(tag) != 1 or b"SaveStore.sync.prepare" not in original.read(app):
        raise ValueError("Rebuild the portable ZIP with the current web/app.js first")
    page = page.replace(tag, f'<link rel="stylesheet" href="./{css}">\n'
                             f'<script defer src="./{js}"></script>\n{tag}').encode()
    if len(page) > 1_000_000:
        raise ValueError("Entry document exceeds the Toy limit")
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as out:
        def add(name, payload):
            entry = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            out.writestr(entry, payload, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
        for path in original.namelist():
            add(path, page if path == "index.html" else original.read(path))
        add(js, script)
        add(css, style)
    with zipfile.ZipFile(target) as result:
        if result.testzip() or set(result.namelist()) != set(original.namelist()) | {js, css}:
            raise ValueError("Incomplete overlay")
        for path in original.namelist():
            if path != "index.html" and result.read(path) != original.read(path):
                raise ValueError(f"Portable payload changed: {path}")
print(target.name, target.stat().st_size, "bytes", "index", len(page), "bytes")
