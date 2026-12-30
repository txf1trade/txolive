// 行情資料層：期交所 MIS（台指期 + 加權指數現貨），加權指數備援為 Yahoo（可能延遲）
const MIS = () => process.env.MIS_HOST || 'https://mis.taifex.com.tw';
const YAHOO = () => process.env.YAHOO_HOST || 'https://query1.finance.yahoo.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const p2 = (n) => String(n).padStart(2, '0');
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : null; };

export function taipei(ts = Date.now()) {
  const d = new Date(ts + 288e5);
  return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), dow: d.getUTCDay() };
}
const addDay = (s, n) => new Date(Date.parse(s + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

async function mis(path, body) {
  const r = await fetch(`${MIS()}/futures/api/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json;charset=UTF-8', Accept: 'application/json', 'User-Agent': UA, Origin: 'https://mis.taifex.com.tw', Referer: 'https://mis.taifex.com.tw/futures/' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(6000),
  });
  if (!r.ok) throw new Error(`期交所回應 HTTP ${r.status}`);
  const j = await r.json();
  if (!j?.RtData) throw new Error('期交所沒有回傳資料');
  return j.RtData;
}

const cache = new Map(); // key -> {exp, p}
function memo(key, ttl, fn) {
  const c = cache.get(key);
  if (c && c.exp > Date.now()) return c.p;
  const p = fn();
  cache.set(key, { exp: Date.now() + ttl, p });
  p.catch(() => { if (cache.get(key)?.p === p) cache.delete(key); });
  return p;
}
export const clearCache = () => cache.clear();

async function frontMonth(night) {
  const d = await mis('getQuoteList', { MarketType: night ? '1' : '0', SymbolType: 'F', KindID: '1', CID: 'TXF', ExpireMonth: '', RowSize: '全部', PageNo: '', SortColumn: '', AscDesc: 'A' });
  const pool = (d.QuoteList || []).filter((q) => /^TXF[A-L]\d-[FM]$/.test(q?.SymbolID || ''));
  const q = pool.find((x) => num(x.CLastPrice)) || pool[0];
  if (!q) throw new Error('找不到台指期近月合約');
  return q.SymbolID.slice(0, 5);
}

// 1 分 K（時間為該分鐘的結束時間）合成 5 分 K
export function to5m(d, kind) {
  const cd = String(d?.Quote?.CDate || '');
  if (!/^\d{8}$/.test(cd)) return [];
  const base = `${cd.slice(0, 4)}-${cd.slice(4, 6)}-${cd.slice(6)}`;
  const m = new Map();
  for (const r of d.Ticks || []) {
    if (!Array.isArray(r) || r.length < 5) continue;
    const t = String(r[0]).padStart(6, '0');
    if (!/^\d{6}$/.test(t)) continue;
    let s = (+t.slice(0, 2) * 60 + +t.slice(2, 4) + 1439) % 1440;
    if (kind === 'day') s = Math.min(824, Math.max(525, s));
    else if (kind === 'spot') s = Math.min(814, Math.max(540, s));
    else if (s >= 300 && s < 900) s = s < 600 ? 299 : 900;
    const [o, h, l, c] = r.slice(1, 5).map(num);
    if (!(o && h && l && c)) continue;
    const b = Math.floor(s / 5) * 5;
    const key = `${kind === 'night' && s < 900 ? addDay(base, 1) : base} ${p2(Math.floor(b / 60))}:${p2(b % 60)}`;
    const v = Number(r[5]) || 0, x = m.get(key);
    if (!x) m.set(key, [key, o, h, l, c, v]);
    else { x[2] = Math.max(x[2], h); x[3] = Math.min(x[3], l); x[4] = c; x[5] += v; }
  }
  const bars = [...m.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const px = num(d.Quote?.CLastPrice), z = bars.at(-1);
  if (px && z) { z[4] = px; z[2] = Math.max(z[2], px); z[3] = Math.min(z[3], px); }
  return bars;
}
const refOf = (q) => num(q?.CRefPrice) || (num(q?.CLastPrice) && Number.isFinite(Number(q?.CDiff)) && q?.CDiff !== '' ? num(q.CLastPrice) - Number(q.CDiff) : null);

async function yahooIndex() {
  const r = await fetch(`${YAHOO()}/v8/finance/chart/%5ETWII?interval=5m&range=1d`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`Yahoo HTTP ${r.status}`);
  const x = (await r.json())?.chart?.result?.[0], q = x?.indicators?.quote?.[0];
  if (!q) throw new Error('Yahoo 沒有資料');
  const bars = [];
  x.timestamp.forEach((t, n) => {
    const v = [q.open[n], q.high[n], q.low[n], q.close[n]];
    if (v.some((y) => !(y > 0))) return;
    const k = taipei(t * 1000), b = Math.floor(k.min / 5) * 5;
    bars.push([`${k.date} ${p2(Math.floor(b / 60))}:${p2(b % 60)}`, ...v.map((y) => +y.toFixed(2)), 0]);
  });
  return { bars, ref: num(x.meta?.chartPreviousClose ?? x.meta?.previousClose), delayed: true };
}
async function index() {
  let ref = null;
  try {
    const d = await mis('getChartData1M', { SymbolID: 'TXF-S' });
    const bars = to5m(d, 'spot');
    ref = refOf(d.Quote);
    if (bars.length && ref) return { bars, ref, delayed: false };
  } catch { /* 改用備援 */ }
  return yahooIndex();
}

export async function snapshot(now = Date.now()) {
  const { min, dow } = taipei(now);
  const wk = dow >= 1 && dow <= 5;
  const day = min >= 525 && min < 900;
  const opening = (wk && min >= 525 && min < 826) || (wk && min >= 900) || (dow >= 2 && dow <= 6 && min < 301);
  const code = await memo(`c${day}`, 20e3, () => frontMonth(!day));
  const live = opening ? 3000 : 30e3;
  const [a, b, i] = await Promise.allSettled([
    memo(`${code}-F`, day ? live : 60e3, () => mis('getChartData1M', { SymbolID: `${code}-F` })),
    memo(`${code}-M`, day ? 60e3 : live, () => mis('getChartData1M', { SymbolID: `${code}-M` })),
    memo('idx', wk && min >= 540 && min < 816 ? live : 60e3, index),
  ]);
  const F = a.status === 'fulfilled' ? to5m(a.value, 'day') : [], M = b.status === 'fulfilled' ? to5m(b.value, 'night') : [];
  // 目前盤別抓不到就報錯，不拿舊盤冒充即時
  const main = day ? a : b;
  if (main.status === 'rejected') throw main.reason;
  const f = [...F, ...M].sort((x, y) => (x[0] < y[0] ? -1 : 1));
  if (!f.length) throw new Error('期交所目前沒有 K 線資料');
  const dayLast = (F.at(-1)?.[0] || '') > (M.at(-1)?.[0] || '');
  const q = (dayLast ? a : b).value?.Quote, fp = refOf(q);
  if (!fp) throw new Error('缺少台指期參考價');
  const cd = String(q.CDate || ''), ct = String(q.CTime || '').padStart(6, '0');
  const ix = i.status === 'fulfilled' && i.value.ref ? i.value : { bars: [], ref: null, delayed: false };
  return {
    ok: true, contract: code, open: opening, f, fp, fpDay: refOf(a.value?.Quote) || fp, i: ix.bars, ip: ix.ref, indexDelayed: ix.delayed,
    quoteTime: `${cd.slice(4, 6)}/${cd.slice(6)} ${ct.slice(0, 2)}:${ct.slice(2, 4)}:${ct.slice(4, 6)}`, bar: f.at(-1)[0], fetched: now,
  };
}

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
