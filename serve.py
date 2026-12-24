from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
import os,webbrowser,sys
from pathlib import Path
os.chdir(Path(__file__).parent/'dist')
class Local(SimpleHTTPRequestHandler):
    def send_head(self):
        if self.headers.get('Host') not in ('127.0.0.1:4876','localhost:4876'):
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
url='http://127.0.0.1:4876'
try:
    srv=ThreadingHTTPServer(('127.0.0.1',4876),Local)
except OSError:
    print('Порт занят. Если программа уже работает, откройте',url)
    raise
print('Контур движения',url,'Для выхода нажмите Ctrl+C',flush=True)
if '--no-open' not in sys.argv:webbrowser.open(url)
try:srv.serve_forever()
except KeyboardInterrupt:srv.server_close()
