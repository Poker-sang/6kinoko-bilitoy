"""Build a root-index BiliToy ZIP and a self-contained double-click demo."""
from pathlib import Path
import argparse
import base64
import hashlib
import re
import sys
import zipfile

sys.path.insert(0, str(Path(__file__).resolve().parent))
import streaming

root=Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('channel',nargs='?',default='web')
parser.add_argument('--offline',action='store_true')
parser.add_argument('--notices-only',action='store_true',help='Refresh the local license reader after an incremental build')
args=parser.parse_args()
web=root/'runtime-builds'/args.channel
release=root/'release'
release.mkdir(exist_ok=True)
def source(path):
    return path.read_text(encoding='utf-8')
def encode(data):
    return base64.b64encode(data).decode('ascii')

# Emscripten uses the absolute build path as an internal dependency name.
# The web assets and every request remain relative to index.html.
js=web/'kinoko.js'
clean=source(js).replace(js.with_suffix('.data').as_posix(),'kinoko.data')
clean=re.sub(r'([\'"])[A-Za-z]:/[^\'"\n]*?/runtime-builds/[^\'"\n]*/kinoko\.data\1',r'\1kinoko.data\1',clean)
js.write_text(clean,encoding='utf-8',newline='\n')
notices=['6kinoko · Browser port','Engine from 6kinoko-modern, based on ebc979db (Poker).',
         '6kinoko-bilitoy · 6kinoko-modern · 6kinoko-rebuild · 6kinoko-tas',
         '网页移植与维护　扑克 · UID 8528315（https://space.bilibili.com/8528315/）',
         '开发与汉化协助　GPT 6.3 Astra',
         '魔理沙と６つのキノコ / New Super Marisa Land © 2010 黄昏フロンティア (Twilight Frontier).',
         'Illustration: モタ. Music: うに, ziki_7. Touhou Project: 上海アリス幻樂団 / ZUN.',
         'This is an unofficial browser port. The game artwork, audio and other game data',
         'are separate from the engine license and belong to their respective owners.','']
for path in ['LICENSE','pack/THIRD_PARTY.txt','assets/fonts/NOTICE.txt','assets/fonts/LICENSE',
             'third_party/boost-1.44.0/LICENSE_1_0.txt','third_party/libogg-1.3.6/COPYING',
             'third_party/libvorbis-1.3.7/COPYING','third_party/SDL3-3.4.16/LICENSE.txt',
             'third_party/squirrel-2.2.2/COPYRIGHT','third_party/sqplus-20080713/COPYRIGHT',
             'third_party/stb/LICENSE','third_party/sqrat-0.8.1/LICENSE']:
    p=root/path
    if p.exists(): notices.extend([path,source(p),''])
for path in ['third_party/zlib-1.2.3/zlib.h','third_party/sqplus-20080713/sqplus/SqPlus.h',
             'third_party/sqrat-0.8.1/include/sqrat.h','third_party/squirrel-2.2.2/include/squirrel.h']:
    p=root/path
    if p.exists():
        first=p.read_bytes().decode('utf8',errors='replace')[:3600]
        if '/*' in first and '*/' in first: notices.extend([path,first[first.index('/*'):first.index('*/')+2],''])
        elif '//' in first:
            header=first[:first.index('#if')] if '#if' in first else first
            notices.extend([path,header[header.index('//'):].strip(),''])
stb=root/'third_party/stb/stb_truetype.h'
if stb.is_file():
    body=source(stb)
    notices.extend(['stb_truetype.h',body[body.rfind('ALTERNATIVE A'):]])
(web/'NOTICE.txt').write_text('\n'.join(notices),encoding='utf8')
if args.notices_only:raise SystemExit(0)
files=sorted([p.name for p in (root/'web').iterdir() if p.is_file()]+['kinoko.js','kinoko.wasm','kinoko.data','NOTICE.txt'])
# Only the upload ZIP uses fingerprinted names. Local development output
# keeps Emscripten's filenames so incremental builds and --offline work.
def published_files():
    names={}
    built={}
    def emit(name,payload):
        p=Path(name)
        tag=hashlib.sha256(payload).hexdigest()[:16]
        if tag.isdigit():tag=hashlib.sha256(payload).hexdigest()[:32]
        names[name]=p.stem+'.'+tag+p.suffix
        built[names[name]]=payload
        return names[name]
    for name in files:
        if name not in ('kinoko.js','kinoko.data','delivery.js','index.html','shell.css'):
            emit(name,(web/name).read_bytes())
    wasm=names['kinoko.wasm']
    plan=streaming.partition((web/'kinoko.data').read_bytes(),built[wasm],wasm,emit)
    # getPreloadedPackage supplies the original virtual file, including all
    # byte offsets. Emscripten never fetches a second copy of kinoko.data.
    loader=source(js).replace('kinoko.wasm',wasm)
    loader=streaming.wrap(loader,source(web/'delivery.js'),plan)
    emit('kinoko.js',loader.encode())
    styles=source(web/'shell.css')
    for name,new in names.items():styles=styles.replace('./'+name,'./'+new)
    emit('shell.css',styles.encode())
    page=source(web/'index.html')
    # An icon request can be deferred until a tab returns. Keep the small
    # favicon available offline even when the host disables the HTTP cache.
    page=page.replace('href="./cap.svg"','href="data:image/svg+xml;base64,'+encode((web/'cap.svg').read_bytes())+'"')
    for name,new in names.items():page=page.replace('./'+name,'./'+new)
    built['index.html']=page.encode()
    if len(built['index.html'])>1000000:raise ValueError('Entry document exceeds the Toy limit')
    return built
payloads=published_files()
dest=release/f'6kinoko-{args.channel}.zip'
with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as z:
    for name in sorted(payloads):
        entry=zipfile.ZipInfo(name,date_time=(2026,1,1,0,0,0))
        entry.create_system=3
        entry.external_attr=0o100644<<16
        z.writestr(entry,payloads[name],compress_type=zipfile.ZIP_DEFLATED,compresslevel=9)
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None and 'index.html' in z.namelist()
print(dest.name,dest.stat().st_size,'bytes',hashlib.sha256(dest.read_bytes()).hexdigest())
if args.offline:
    page=source(web/'index.html')
    css=source(web/'shell.css')
    for name in ('cap.svg','leaves.svg','title.png','dpad.webp','mushrooms.png'):
        mime={'.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'}[Path(name).suffix]
        url=f'data:{mime};base64,'+encode((web/name).read_bytes())
        page=page.replace('./'+name,url)
        css=css.replace('./'+name,url)
    page=page.replace('<link rel="stylesheet" href="./shell.css">','<style>\n'+css+'\n</style>')
    scripts=[]
    def script(match):
        name=match.group(1)
        text=source(web/name)
        if name=='app.js':
            text=text.replace("if(location.protocol==='file:')throw Error('file:');","")
            text=text.replace("if(location.protocol==='file:')detail=", "if(false)detail=")
            text=text.replace('mod=await Kinoko({','mod=await Kinoko({instantiateWasm:(imports,receive)=>{WebAssembly.instantiate(unpack("wasm"),imports).then(x=>receive(x.instance,x.module)).catch(fail);return {};},getPreloadedPackage:()=>unpack("data").buffer,')
        scripts.append(text.replace('</script>','<\\/script>'))
        return ''
    page=re.sub(r'<script defer src="\./([^"]+)"></script>',script,page)
    data='\n'.join('<script type="application/octet-stream" id="payload-'+ext+'">'+
                   encode((web/('kinoko.'+ext)).read_bytes())+'</script>' for ext in ('wasm','data'))
    data+='\n<script type="text/plain" id="notice">'+source(web/'NOTICE.txt').replace('</','<\\/')+'</script>'
    data+="""
<script>
function unpack(name) {
  var tag=document.getElementById('payload-'+name);
  var value=tag.textContent;
  tag.remove();
  if(Uint8Array.fromBase64)return Uint8Array.fromBase64(value);
  var out=new Uint8Array(value.length/4*3-(value.endsWith('==')?2:value.endsWith('=')?1:0));
  for(var i=0,offset=0;i<value.length;i+=65536) {
    var chunk=atob(value.slice(i,i+65536));
    for(var j=0;j<chunk.length;j++)out[offset++]=chunk.charCodeAt(j);
  }
  return out;
}
</script>"""
    page=page.replace('</body>',data+'\n'+'\n'.join('<script>\n'+s+'\n</script>' for s in scripts)+'\n</body>')
    html=release/'6kinoko-offline.html'
    html.write_text(page,encoding='utf8',newline='\n')
    print(html.name,html.stat().st_size,'bytes')
