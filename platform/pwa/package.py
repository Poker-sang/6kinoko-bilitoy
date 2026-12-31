"""Wrap a fingerprinted portable build as a self-contained installable site."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import subprocess
import zipfile

folder = Path(__file__).resolve().parent
release = folder.parents[1] / "release"
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("channel", choices=("web", "hq"), nargs="?", default="web")
channel = parser.parse_args().channel
source = release / f"6kinoko-{channel}.zip"
target = release / ("6kinoko-pwa.zip" if channel == "web" else "6kinoko-pwa-hq.zip")

def packed(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True)

def text(name):
    return (folder / name).read_text("utf-8")

with zipfile.ZipFile(source) as archive:
    files = {name: archive.read(name) for name in archive.namelist()}
    if any(Path(n).name != n or "/" in n or "\\" in n for n in files):
        raise ValueError("Expected a flat portable release")
    page = files["index.html"].decode()
    if page.count("</head>") != 1 or "bilitoy." in page or "manifest.webmanifest" in page:
        raise ValueError("Use a portable build without any platform wrapper")

icons = json.loads(subprocess.check_output(["node", str(folder/"icons.cjs")]))
for size in (180, 192, 512):
    name = f"icon-{size}.png"
    files[name] = base64.b64decode(icons[name], validate=True)
    if files[name][16:24] != size.to_bytes(4, "big") * 2:
        raise ValueError("Wrong icon dimensions")
manifest = {
    "id": "./", "scope": "./", "start_url": "./", "display": "standalone",
    "lang": "zh-CN", "name": "魔理沙と６つのキノコ", "short_name": "六个蘑菇",
    "description": "魔理沙与六个蘑菇 · 非官方网页移植",
    "background_color": "#0b201f", "theme_color": "#193932", "categories": ["games"],
    "icons": [{"src": f"./icon-{n}.png", "sizes": f"{n}x{n}", "type": "image/png",
               "purpose": "any maskable"} for n in (192, 512)]
}
files["manifest.webmanifest"] = packed(manifest).encode()
client = text("install.js").encode()
client_name = "install." + hashlib.sha256(client).hexdigest()[:16] + ".js"
files[client_name] = client
insert = f'''<link rel="manifest" href="./manifest.webmanifest">
<link rel="apple-touch-icon" sizes="180x180" href="./icon-180.png">
<script defer src="./{client_name}"></script>
'''
files["index.html"] = page.replace("</head>", insert + "</head>").encode()
inventory = {name: base64.b64encode(hashlib.sha256(blob).digest()).decode() for name, blob in files.items()}
worker = text("worker.js").replace("__INVENTORY__", packed(inventory))
version = hashlib.sha256(worker.encode()).hexdigest()
files["sw.js"] = worker.replace("__VERSION__", version).encode()
with zipfile.ZipFile(target, "w") as out:
    for name, data in sorted(files.items()):
        entry = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        entry.create_system = 3
        entry.external_attr = 0o100644 << 16
        out.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
with zipfile.ZipFile(target) as written:
    if written.testzip() or any(written.read(k) != v for k, v in files.items()):
        raise ValueError("Incomplete offline application")
print(target.name, target.stat().st_size, "bytes", version[:16])
