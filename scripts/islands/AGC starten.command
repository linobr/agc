#!/bin/zsh
set -eu
cd "$(dirname "$0")"
exec /usr/bin/python3 -I -u - "$@" <<'PY'
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit, unquote
from io import BytesIO
import json, sys, subprocess

base=Path('Editor').resolve(strict=True)
host='127.0.0.1'
port=41993
authority=f'{host}:{port}'
url=f'http://{authority}/agc/'

class Editor(SimpleHTTPRequestHandler):
    def __init__(self,*args):
        super().__init__(*args,directory=str(base))
    def log_message(self,*args):
        pass
    def end_headers(self):
        self.send_header('Content-Security-Policy',"connect-src 'self' data: blob:; frame-ancestors 'none'")
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        super().end_headers()
    def list_directory(self,path):
        self.send_error(404)
    def send_head(self):
        request=unquote(urlsplit(self.path).path)
        if self.headers.get('Host')!=authority or not request.startswith('/agc/') or '..' in request.split('/'):
            self.send_error(404)
            return
        return super().send_head()

if sys.argv[1:]==['--check']:
    # Exercise the request handler in memory without binding a port.
    class Request:
        def __init__(self,path):
            self.data=BytesIO(f'GET {path} HTTP/1.0\r\nHost: {authority}\r\n\r\n'.encode())
            self.reply=BytesIO()
        def makefile(self,*args):
            return self.data
        def sendall(self,data):
            self.reply.write(data)
    entry=json.loads((base/'agc/editor-version.json').read_text())['index.html']
    for name in ['',entry['file'],*entry['css'],'assets/agc-playable-template.html','../Start.md']:
        request=Request('/agc/'+name)
        Editor(request,(host,0),None)
        headers,body=request.reply.getvalue().split(b'\r\n\r\n',1)
        if name.startswith('../'):
            assert b' 404 ' in headers
        else:
            assert b' 200 ' in headers and body==(base/'agc'/(name or 'index.html')).read_bytes()
            if name.endswith('.js'):
                assert b'javascript' in headers
    print('Editor files and path checks OK. No socket opened.')
    raise SystemExit
if sys.argv[1:]:
    raise SystemExit('Use AGC starten.command or add --check.')
try:
    httpd=ThreadingHTTPServer((host,port),Editor)
except OSError:
    raise SystemExit('Port 41993 ist belegt. Keine bestehende Sitzung wurde verändert.')
with httpd:
    print('AGC ·',url,'\nFenster geöffnet lassen. Zum Beenden Ctrl+C.')
    subprocess.run(['/usr/bin/open',url],check=False)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
PY
