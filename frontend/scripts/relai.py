"""V14 : pour les photos sur l'émulateur, un relais entre l'appli d'essai et deux serveurs. Les lectures publiques (carte,
stations, passages, gares, recherche, trajets) viennent du vrai serveur, sans rien y écrire ; tout le reste (l'écran de
démonstration, ses réglages) reste sur le serveur d'essai de cette machine.   python relai.py 8002 8001"""
import re
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT, LOCAL = int(sys.argv[1]), f"http://127.0.0.1:{sys.argv[2]}"
REAL = "https://optigoing.fr"
READ = re.compile(r"^/api/(map/|stop/(next|warm)|stations/|gares|lines/|around|journey|velib|geo/search|coverage)")


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def go(self):
        n = int(self.headers.get("content-length") or 0)
        body = self.rfile.read(n) if n else None
        real = READ.match(self.path) and self.command in ("GET", "POST")
        # jamais un identifiant ni un jeton vers le vrai serveur : seulement la question
        keep = ("content-type", "accept", "accept-encoding", "if-none-match", "range") if real else tuple(k.lower() for k in self.headers if k.lower() not in ("host", "connection", "content-length"))
        req = urllib.request.Request((REAL if real else LOCAL) + self.path, data=body, method=self.command,
                                     headers={**{k: v for k, v in self.headers.items() if k.lower() in keep}, **({"User-Agent": "OptiGo-essais/14"} if real else {})})
        try:
            r = urllib.request.urlopen(req, timeout=60)
        except urllib.error.HTTPError as e:
            r = e
        except Exception as e:  # noqa: BLE001
            self.send_response(502); self.send_header("content-length", "0"); self.end_headers(); print("relai", self.path[:80], e, flush=True)
            return
        data = r.read()
        self.send_response(r.status if hasattr(r, "status") else r.code)
        for k, v in r.headers.items():
            if k.lower() in ("content-type", "content-encoding", "etag", "cache-control", "content-range"):
                self.send_header(k, v)
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)

    do_GET = do_POST = do_PUT = do_DELETE = do_PATCH = do_HEAD = go

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
