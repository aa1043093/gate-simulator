"""Package the static viewers as a bounded, read-only Google Apps Script web app."""
from pathlib import Path
import base64, gzip, hashlib, json, zipfile
root=Path(__file__).resolve().parent
dest=root.parent/'dist'
site=dest/'site'
package=dest/'gate-simulator-gas'
package.mkdir(exist_ok=True)
assets=package/'gate-data'
assets.mkdir(exist_ok=True)
pieces={}
files=[]
for name in ('eg40','eg7000','eg30'):
    raw=(site/(name+'.html')).read_bytes()
    blob=base64.b64encode(gzip.compress(raw,compresslevel=6,mtime=0))
    pieces[name]=[]
    for offset in range(0,len(blob),2000000):
        part=blob[offset:offset+2000000]
        digest=hashlib.sha256(part).hexdigest()
        pieces[name].append(digest)
        path=assets/f'gate-{digest}.txt'
        path.write_bytes(part)
        files.append(path)
    print(name,len(pieces[name]),len(blob))
page=(site/'index.html').read_text()
loader=(root/'loader.js').read_text().replace('__COUNTS__',json.dumps({m:len(p) for m,p in pieces.items()}))
page=page[:page.index('function loadModel(tab){')]+loader+'\n'+page[page.index('function selectModel(tab){'):]
page=page.replace('loadModel(tab).catch(error=>showSettingsStatus(error.message,true));','loadModel(tab).catch(()=>{});')
page=page.replace('<meta name="viewport" content="width=device-width, initial-scale=1">','<base target="_top">')
page=page.replace('</style>','''.load-failure{max-width:35rem;margin:12vh auto;padding:24px;line-height:1.75;overflow-wrap:anywhere}
.load-failure button{color:white;background:#006957;border:0;border-radius:8px;padding:12px 18px;font:inherit;cursor:pointer}
</style>''')
assert 'github.io' not in page and 'frame.src=' not in page
code=(root/'Code.gs').read_text().replace('__DATA__',json.dumps(pieces,indent=2)).replace('__HTML__',json.dumps(page,ensure_ascii=False))
for key,value in [('Code.gs',code),('appsscript.json',(root/'appsscript.json').read_text()),('使い方.txt',(root/'README.txt').read_text())]:
    path=package/key
    path.write_text(value)
    files.append(path)
with zipfile.ZipFile(dest/'gate-simulator-gas.zip','w',compression=zipfile.ZIP_DEFLATED) as z:
    for path in files:z.write(path,path.relative_to(package))
