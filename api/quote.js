import { snapshot } from './_market.js';
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  try {
    const d = await snapshot();
    res.setHeader('Cache-Control', d.open ? 'public, max-age=0, s-maxage=3' : 'public, max-age=0, s-maxage=30');
    res.statusCode = 200;
    res.end(JSON.stringify(d));
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.statusCode = 502;
    res.end(JSON.stringify({ ok: false, error: String(e?.message || e) }));
  }
}
