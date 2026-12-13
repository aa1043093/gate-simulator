"""Build all gate models and bundle their viewers into one offline HTML file."""
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import sys


from common import ROOT as root, SRC, OUTPUT as outputs
outputs.mkdir(parents=True, exist_ok=True)
builds = (
    ("scripts/build_eg40.py",),
    ("scripts/build_shinkansen.py",),
    ("scripts/build_shinkansen.py", "--model", "eg30"),
)
with ThreadPoolExecutor(max_workers=len(builds)) as executor:
    jobs = [executor.submit(subprocess.run, [sys.executable, *command], cwd=root, check=True) for command in builds]
    for job in jobs:
        job.result()
page = (SRC / "index.html").read_text(encoding="utf-8")
for token, filename in (
    ("__EG40_VIEWER__", "EG40-3Dビューア.html"),
    ("__EG7000_VIEWER__", "EG-7000-3Dビューア.html"),
    ("__EG30_VIEWER__", "EG30-3Dビューア.html"),
):
    model_html = (outputs / filename).read_bytes()
    page = page.replace(token, b64encode(model_html).decode("ascii"))

output = root / "dist" / "改札機シミュレータ.html"
output.write_text(page, encoding="utf-8")
print(output)

for target in ("scripts/build_pages.py", "gas/build_gas.py"):
    subprocess.run([sys.executable, target], cwd=root, check=True)
