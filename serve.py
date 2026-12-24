from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,webbrowser,sys
from pathlib import Path
os.chdir(Path(__file__).parent/'dist')
class Local(SimpleHTTPRequestHandler):
    def send_head(self):
        port = self.server.server_port
        if self.headers.get('Host') not in (f'127.0.0.1:{port}',f'localhost:{port}'):
            self.send_error(403)
            return
        return super().send_head()
    def end_headers(self):
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('Permissions-Policy','camera=(self), microphone=()')
        self.send_header('Cache-Control','no-store')
        super().end_headers()
    def list_directory(self,path):
        self.send_error(403)
    def log_message(self,*args):pass
# Never direct the operator to a different build that happens to occupy the port.
import errno
try:
    srv=ThreadingHTTPServer(('127.0.0.1',4876),Local)
except OSError as exc:
    if exc.errno!=errno.EADDRINUSE:
        raise
    srv=ThreadingHTTPServer(('127.0.0.1',0),Local)
    print("Основной порт занят. Эта копия запущена отдельно, с собственным архивом браузера.")
url=f'http://127.0.0.1:{srv.server_port}/?v=1.3'
print('Контур движения',url,'Для выхода нажмите Ctrl+C',flush=True)
if '--no-open' not in sys.argv:webbrowser.open(url)
try:srv.serve_forever()
except KeyboardInterrupt:srv.server_close()
