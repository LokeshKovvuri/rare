import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const staticOrigin = 'https://rare-ai-app.onrender.com';
const root = resolve(dirname(fileURLToPath(import.meta.url)), 'public');
const files = new Map([['/', ['index.html', 'text/html; charset=utf-8']], ['/app.js', ['app.js', 'text/javascript; charset=utf-8']], ['/styles.css', ['styles.css', 'text/css; charset=utf-8']], ['/favicon.svg', ['favicon.svg', 'image/svg+xml']]]);
const vendorFiles = [
  ['transformers.min.js','text/javascript; charset=utf-8'],
  ['ort-wasm-simd-threaded.jsep.mjs','text/javascript; charset=utf-8'],
  ['ort-wasm-simd-threaded.jsep.wasm','application/wasm'],
  ['transformers-LICENSE.txt','text/plain; charset=utf-8'],
  ['onnxruntime-LICENSE.txt','text/plain; charset=utf-8'],
  ['onnxruntime-THIRD-PARTY.txt','text/plain; charset=utf-8'],
];
files.set('/local-worker.js',['local-worker.js','text/javascript; charset=utf-8']);
for(const [name,type] of vendorFiles)files.set('/vendor/'+name,['vendor/'+name,type]);
const hash = str => createHash('sha256').update(str).digest();
function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

export function createApp(env = process.env, request = fetch) {
  const key = env.OPENAI_API_KEY?.trim(), model = env.OPENAI_MODEL?.trim(), access = env.RARE_ACCESS_CODE?.trim();
  const base = env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1';
  const ready = !!(key && model && access && access.length >= 16);
  const limits = new Map();
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self'; img-src 'self' data:; connect-src 'self' https://huggingface.co https://*.huggingface.co https://*.hf.co; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
    const url = new URL(req.url, 'http://localhost');
    try {
      const origin = req.headers.origin;
      // Only the owned static frontend may make cross-origin API requests.
      if (url.pathname.startsWith('/api/') && origin === staticOrigin) {
        res.setHeader('Access-Control-Allow-Origin', staticOrigin);
        res.setHeader('Vary', 'Origin');
        if (req.method === 'OPTIONS') {
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Rare-Access-Code');
          res.setHeader('Access-Control-Max-Age', '600');
          res.writeHead(204);
          return res.end();
        }
      }
      if (req.method === 'GET' && url.pathname === '/api/health') return send(res, 200, { status: 'ok' });
      if (req.method === 'GET' && url.pathname === '/api/status') return send(res, 200, { configured: ready, model: ready ? model : null, accessCodeRequired: ready });
      if (req.method === 'POST' && ['/api/chat','/api/access/verify'].includes(url.pathname)) {
        if (!ready) return send(res, 503, { error: 'The AI provider is not configured. A server administrator must configure the model, API key and access code.' });
        if (req.headers.origin) {
          let origin;
          try { origin = new URL(req.headers.origin); } catch { return send(res, 403, { error: 'Origin not allowed.' }); }
          if (origin.host !== req.headers.host && origin.origin !== staticOrigin) return send(res, 403, { error: 'Origin not allowed.' });
        }
        const supplied = req.headers['x-rare-access-code'];
        const authorized = typeof supplied === 'string' && timingSafeEqual(hash(supplied), hash(access));
        const ip = req.socket.remoteAddress || 'unknown';
        const now = Date.now();
        for (const [address, entry] of limits) if (entry.until < now) limits.delete(address);
        const limit = limits.get(ip) || { count: 0, until: now + 60_000 };
        if (limit.count >= 15) return send(res, 429, { error: 'Too many requests. Please wait a minute.' });
        limit.count++; limits.set(ip, limit);
        if (!authorized) return send(res, 401, { error: 'Incorrect workspace access code. Check it and try again.' });
        if (url.pathname === '/api/access/verify') return send(res,200,{verified:true});
        if (!req.headers['content-type']?.startsWith('application/json')) return send(res, 415, { error: 'Expected JSON.' });
        let body = '';
        req.setEncoding('utf8');
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 100_000) return send(res, 413, { error: 'Conversation is too large.' });
        }
        let messages;
        try { ({ messages } = JSON.parse(body)); } catch { return send(res, 400, { error: 'Invalid request.' }); }
        if (!Array.isArray(messages) || messages.length < 1 || messages.length > 30 ||
            messages.some(m => !m || !['user', 'assistant'].includes(m.role) || typeof m.content !== 'string' || !m.content.trim() || m.content.length > 8000) ||
            messages.at(-1).role !== 'user') return send(res, 400, { error: 'Invalid conversation. Use up to 30 messages, each under 8,000 characters.' });
        const controller = new AbortController();
        const cancel = () => { if (!res.writableEnded) controller.abort(); };
        res.on('close', cancel);
        const timeout = setTimeout(() => controller.abort(), 60_000);
        try {
          const upstream = await request(base.replace(/\/+$/, '') + '/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
            body: JSON.stringify({ model, max_completion_tokens: 1800, messages: messages.map(({role, content}) => ({role, content})) }),
            signal: controller.signal,
          });
          if (!upstream.ok) return send(res, 502, { error: 'The AI provider is unavailable or rejected the request. Check provider settings.' });
          const data = await upstream.json();
          const reply = data.choices?.[0]?.message?.content;
          if (typeof reply !== 'string' || !reply.trim()) return send(res, 502, { error: 'No text response was returned by the AI provider.' });
          return send(res, 200, { reply });
        } catch {
          if (!res.destroyed) return send(res, 502, { error: 'The AI provider could not be reached. Try again.' });
        } finally { clearTimeout(timeout); res.off('close', cancel); }
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && files.has(url.pathname)) {
        const [name, type] = files.get(url.pathname);
        const data = await readFile(resolve(root, name));
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
        return res.end(req.method === 'HEAD' ? undefined : data);
      }
      return send(res, 404, { error: 'Not found.' });
    } catch {
      if (!res.headersSent && !res.destroyed) send(res, 500, { error: 'Unexpected server error.' });
      else if (!res.writableEnded) res.end();
    }
  });
  return server;
}
if (import.meta.url === new URL(process.argv[1], 'file:').href) {
  const port = Number(process.env.PORT || 3000);
  createApp().listen(port, '0.0.0.0', () => console.log('Rare listening on port ' + port));
}
