"""Serve only the built static site, never the source tree or saves."""
import argparse
import functools
import http.server
import pathlib
import socket
import webbrowser
import zipfile
ROOT=pathlib.Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--channel',choices=['web','compact','hq','dev'],default='web')
parser.add_argument('--port',type=int,default=8616)
parser.add_argument('--lan',action='store_true',help='Make the game available to other devices on a trusted private network.')
parser.add_argument('--open',action='store_true')
parser.add_argument('--release',action='store_true',help='Preview the packaged startup and music downloads without unpacking the ZIP.')
args=parser.parse_args()
path=ROOT/'runtime-builds'/args.channel
package=ROOT/'release'/('6kinoko-'+args.channel+'.zip')
if not (package if args.release else path/'index.html').is_file():
    raise SystemExit('Build the specified channel first.')
site=zipfile.ZipFile(package) if args.release else None
class Page(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,
        '.wasm':'application/wasm','.data':'application/octet-stream','.js':'text/javascript',
        '.svg':'image/svg+xml','.webp':'image/webp','.css':'text/css'}
    def send_head(self):
        if site is None:return super().send_head()
        # The published site is flat. Never fall through to the filesystem
        # for an absent ZIP entry, and never extract anything to disk.
        url=self.path.partition('?')[0]
        name='index.html' if url=='/' else url.removeprefix('/')
        if not name or '/' in name or '\\' in name or name.startswith('.') or name not in site.NameToInfo:
            self.send_error(404)
            return None
        entry=site.getinfo(name)
        stream=site.open(entry)
        self.send_response(200)
        self.send_header('Content-Type',self.guess_type(name))
        self.send_header('Content-Length',str(entry.file_size))
        self.end_headers()
        return stream
    def end_headers(self):
        self.send_header('Cache-Control','no-cache')
        super().end_headers()
    def list_directory(self,path):self.send_error(404)
with http.server.ThreadingHTTPServer(('0.0.0.0' if args.lan else '127.0.0.1',args.port),
    functools.partial(Page,directory=str(path))) as httpd:
    address=f'http://127.0.0.1:{httpd.server_port}/'
    print('6kinoko -',address)
    if args.lan:
        print('Serving built files on LAN. Stop with Ctrl+C.')
        for ip in set(socket.gethostbyname_ex(socket.gethostname())[2]):
            if not ip.startswith('127.'): print(f'http://{ip}:{httpd.server_port}/')
    if args.open:webbrowser.open(address)
    try: httpd.serve_forever()
    except KeyboardInterrupt: pass
    finally:
        if site is not None:site.close()
