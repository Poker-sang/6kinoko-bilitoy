"""Serve only the built static site, never the source tree or saves."""
import argparse
import functools
import http.server
import pathlib
import socket
import webbrowser
ROOT=pathlib.Path(__file__).resolve().parents[1]
parser=argparse.ArgumentParser()
parser.add_argument('--channel',choices=['web','compact','hq','dev'],default='web')
parser.add_argument('--port',type=int,default=8616)
parser.add_argument('--lan',action='store_true',help='Make the game available to other devices on a trusted private network.')
parser.add_argument('--open',action='store_true')
args=parser.parse_args()
path=ROOT/'runtime-builds'/args.channel
if not (path/'index.html').exists():raise SystemExit('Build the specified channel first.')
class Page(http.server.SimpleHTTPRequestHandler):
    extensions_map={**http.server.SimpleHTTPRequestHandler.extensions_map,
        '.wasm':'application/wasm','.data':'application/octet-stream','.js':'text/javascript',
        '.svg':'image/svg+xml','.webp':'image/webp','.css':'text/css'}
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
