"""Build the viewers, offline HTML, GAS bundle and public Pages downloads."""
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
import shutil
import subprocess
import sys
from zipfile import ZIP_DEFLATED, ZipFile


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

# Only publish the two distributable archives, never the entire build tree.
downloads = root / "dist/site/downloads"
downloads.mkdir(exist_ok=True)
gas_bundle = root / "dist/gate-simulator-gas.zip"
shutil.copyfile(gas_bundle, downloads / gas_bundle.name)
with ZipFile(downloads / "gate-simulator-offline.zip", "w", compression=ZIP_DEFLATED) as archive:
    archive.write(output, output.name)
