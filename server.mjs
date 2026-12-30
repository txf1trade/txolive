// 在自己的電腦執行：node server.mjs，然後開 http://localhost:8787
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import handler from './api/quote.js';
const PORT = process.env.PORT || 8787;
http.createServer(async (req, res) => {
  const u = req.url.split('?')[0];
  if (u === '/api/quote') return handler(req, res);
  if (u !== '/' && u !== '/index.html') { res.statusCode = 404; return res.end(); }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(await readFile(new URL('./index.html', import.meta.url)));
}).listen(PORT, '127.0.0.1', () => console.log(`開啟 http://localhost:${PORT}`));
