"""Build the public, lazy-loading GitHub Pages edition from the offline viewers."""
from pathlib import Path
from hashlib import sha256
import re

from common import SRC, OUTPUT as outputs, ROOT
site = ROOT / "dist/site"
site.mkdir(exist_ok=True)
models = {"eg40":"EG40", "eg7000":"EG-7000", "eg30":"EG30"}
page = (SRC / "index.html").read_text(encoding="utf-8")
# Only the offline version needs embedded base64 frames and its decoder.
page = page[:page.index('<script id="data-eg40"')] + page[page.index('<script>\nconst tabs='):]
page = page[:page.index('// Decode in aligned chunks')] + page[page.index('function loadModel(tab)'):]
page = page.replace('  const data=document.getElementById("data-"+model);\n','')
version = sha256()
for key,title in models.items():
    data = (outputs / (title+"-3Dビューア.html")).read_bytes()
    if re.search(rb"/Users/|file://|github_pat_|gh[pousr]_[A-Za-z0-9]{30}|-----BEGIN .*PRIVATE KEY",data):
        raise ValueError(key+" contains a local path or private data")
    version.update(data)
    (site / (key+".html")).write_bytes(data)
assert 'frame.srcdoc=decodeViewer(data.textContent);' in page
page = page.replace('frame.srcdoc=decodeViewer(data.textContent);',
    'frame.src="./"+model+".html?v='+version.hexdigest()[:12]+'";')
page = page.replace('<title>', '<link rel="icon" href="data:,">\n<title>',1)
page = page.replace('main,[role="tabpanel"]{height:', '''[role="tabpanel"]{position:relative}
[role="tabpanel"][aria-busy=true]::after{
  position:absolute;inset:0;content:attr(data-loading);display:grid;place-content:center;
  color:#006957;font-weight:600;background:#edf2f3;
}
main,[role="tabpanel"]{height:''')
page = page.replace('  panel.append(frame);','''  panel.dataset.loading=tab.textContent+" を読み込んでいます…";
  panel.setAttribute("aria-busy","true");
  const done=()=>panel.removeAttribute("aria-busy");
  ready.then(done,done);
  panel.append(frame);''')
assert "decodeViewer" not in page and "_VIEWER__" not in page
(site / "index.html").write_text(page, encoding="utf-8")
(site / ".nojekyll").touch()
print(site)
