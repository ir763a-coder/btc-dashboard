// 每天由 GitHub Actions 執行：抓美國現貨比特幣 ETF 每日淨流量，合併進 data/etf.json
// 金鑰從 GitHub Secrets 的 CRYPTOETF_API_KEY 讀取，不會出現在網頁或程式碼裡。
import fs from 'node:fs/promises';

const FILE = 'data/etf.json';
const KEY = process.env.CRYPTOETF_API_KEY;
if (!KEY) {
  console.error('缺少 CRYPTOETF_API_KEY，請到 GitHub 倉庫的 Settings → Secrets and variables → Actions 新增。');
  process.exit(1);
}

const res = await fetch('https://api.cryptoetf.today/v1/flows/btc', {
  headers: { Authorization: `Bearer ${KEY}` },
});
if (!res.ok) {
  console.error(`API 回應 ${res.status}：${(await res.text()).slice(0, 500)}`);
  process.exit(1);
}
const body = await res.json();
const raw = body.days || body.data || [];
if (!Array.isArray(raw) || raw.length === 0) {
  console.error('回應裡找不到每日資料：' + JSON.stringify(body).slice(0, 500));
  process.exit(1);
}

const pick = (o, keys) => { for (const k of keys) if (o[k] !== undefined && o[k] !== null) return o[k]; };
const incoming = raw
  .map(d => ({
    date: String(pick(d, ['date', 'day', 'd'])).slice(0, 10),
    flow: Number(pick(d, ['netFlowUsdM', 'netFlow', 'flow', 'total', 'value'])),
  }))
  .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && Number.isFinite(d.flow));
if (incoming.length === 0) {
  console.error('無法解析資料格式，第一筆長這樣：' + JSON.stringify(raw[0]));
  process.exit(1);
}

let old = { days: [] };
try { old = JSON.parse(await fs.readFile(FILE, 'utf8')); } catch { /* 第一次執行，沒有舊檔 */ }

const map = new Map((old.days || []).map(d => [d.date, d]));
for (const d of incoming) {
  const prev = map.get(d.date);
  // 0 代表週末或尚未公布：不要用 0 蓋掉已經存下的真實數字
  if (d.flow === 0 && prev && prev.flow !== 0) continue;
  map.set(d.date, d);
}
const days = [...map.values()].sort((a, b) => a.date.localeCompare(b.date));

await fs.mkdir('data', { recursive: true });
await fs.writeFile(FILE, JSON.stringify({
  updatedAt: new Date().toISOString(),
  source: 'cryptoetf.today /v1/flows/btc（單位：百萬美元，正數＝淨流入）',
  days,
}, null, 1) + '\n');
console.log(`完成：本次取得 ${incoming.length} 天，存檔共 ${days.length} 天，最新 ${days.at(-1).date} = ${days.at(-1).flow}`);
