"""Offline Chromium inference fixture host. Real worker source/runtime/weights;
only the worker's fixed model transport host is rewritten to the loopback server.
No production code or inference results are mocked. Does not serve private data.
"""
from http.server import ThreadingHTTPServer,SimpleHTTPRequestHandler
from pathlib import Path
import os
from urllib.parse import urlparse, unquote
ROOT=Path(__file__).resolve().parents[1]/'public'
MODEL=Path(os.environ['RARE_MODEL_FIXTURE_DIR']).resolve()
PREFIX='/model-fixture/HuggingFaceTB/SmolLM2-135M-Instruct/resolve/12fd25f77366fa6b3b4b768ec3050bf629380bac/'
ALLOW={'config.json','tokenizer.json','tokenizer_config.json','generation_config.json','onnx/model_quantized.onnx'}
class Handler(SimpleHTTPRequestHandler):
 def __init__(self,*args,**kw):super().__init__(*args,directory=str(ROOT),**kw)
 def do_GET(self):
  path=unquote(urlparse(self.path).path)
  if path=='/api/status':
   self.send_response(200);self.send_header('Content-Type','application/json');self.end_headers();self.wfile.write(b'{"configured":false,"model":null,"accessCodeRequired":false}');return
  if path=='/local-worker.js':
   code=(ROOT/'local-worker.js').read_text().replace('env.allowRemoteModels = true;', "env.allowRemoteModels = true; env.remoteHost = self.location.origin + '/model-fixture/';")
   self.send_response(200);self.send_header('Content-Type','text/javascript');self.end_headers();self.wfile.write(code.encode());return
  if path.startswith(PREFIX):
   name=path[len(PREFIX):]
   if name not in ALLOW:self.send_error(404);return
   f=MODEL/name
   self.send_response(200);self.send_header('Content-Type','application/octet-stream' if name.endswith('.onnx') else 'application/json');self.send_header('Content-Length',str(f.stat().st_size));self.end_headers()
   with f.open('rb') as source:self.copyfile(source,self.wfile)
   return
  if path.startswith('/model-fixture/'):self.send_error(404);return
  super().do_GET()
 def end_headers(self):
  self.send_header('Content-Security-Policy',"default-src 'self';script-src 'self' 'wasm-unsafe-eval';worker-src 'self' blob:;style-src 'self';img-src 'self' data:;connect-src 'self';object-src 'none';base-uri 'none'")
  super().end_headers()
ThreadingHTTPServer(('127.0.0.1',4183),Handler).serve_forever()
