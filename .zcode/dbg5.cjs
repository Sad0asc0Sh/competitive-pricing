const { loadTsModule } = require('../tests/helpers/ts-loader.cjs');
const { fetchViaTorobMcpServer } = loadTsModule('src/lib/sources/torob-mcp-client.ts');
const mcpOffer = (o) => ({ shop_name: o.shop, shop_city: 'تهران', shop_id: o.shop, shop_score: 4.6, shop_votes: 60, price_toman: o.price, price_text: String(o.price), available: true, price_unreliable: false, is_adv: false, delivered_price_toman: o.price, guarantee: 'enabled', installment_providers: [], last_price_change_date: '۳ روز پیش', has_public_torob_profile: true, shop_score_percentile: null });
process.chdir('D:/project/competitive-pricing');
const NOW = new Date('2026-11-28T10:00:00.000Z');
const NAME = 'دوربین مداربسته بولت هایک ویژن مدل DS-2CD1023G0E-I';
const TARGET = { productName: NAME, sku: 'DS-2CD1023G0E-I', anchorPriceToman: 2400000 };
const goodCard = (prk, title) => ({ prk, name_fa: title, name_en: 'Hikvision DS-2CD1023G0E-I IP Camera', price_toman: 2400000, available: true, shop_name: 'در ۵ فروشگاه', shop_count: 5, url: `https://torob.com/p/${prk}/` });
const GOOD_A = goodCard('good-a', NAME);
const GOOD_B = goodCard('good-b', NAME);
const detailPayload = (card) => ({ prk: card.prk, name_fa: card.name_fa, name_en: card.name_en, cheapest_price_toman: 2400000, available: true, offer_count: 2, offers: [{ ...mcpOffer({ shop: 'ف۱', price: 2380000 }), product_title: card.name_fa }], in_person_sellers: [] });
const sleepWithAbort = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
  const t = setTimeout(() => resolve(), ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
});
const script = [{ kind: 'timeout', prk: 'good-a' }, { kind: 'timeout', prk: 'good-a' }, { kind: 'ok', prk: 'good-b' }, { kind: 'ok', prk: 'good-b' }, { kind: 'ok' }];
const orig = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const body = JSON.parse(init.body);
  const { name, arguments: args } = body.params;
  const reply = (payload, isError = false) => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError, content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (name === 'search_products') return reply({ products: [GOOD_A, GOOD_B] });
  if (name === 'price_history') return reply({ series: [] });
  if (name === 'product_details') {
    const step = script.length > 1 ? script.shift() : script[0];
    if (step.prk && step.prk !== args.prk) return reply(detailPayload(GOOD_A));
    if (step.kind === 'timeout') { await sleepWithAbort(step.delayMs ?? 9000, init.signal); return reply(detailPayload(GOOD_A)); }
    return reply(detailPayload(GOOD_A));
  }
  return reply('unknown tool', true);
};
(async () => {
  const res = await fetchViaTorobMcpServer({ mcpUrl: 'http://x', ...TARGET, now: NOW, budgets: { detailsTimeoutMs: 4000, detailsBudgetMs: 8000, searchTimeoutMs: 2000, searchBudgetMs: 8000 }, fallbackDetails: undefined });
  console.log('prk:', res.prk, 'ok:', res.ok, 'status:', res.torob?.status, 'err:', res.error);
  console.log('attempts:', JSON.stringify((res.meta?.detailsAttempts ?? []).map(a => `${a.prk}|t${a.attempt}|${a.transport}|${a.failureKind}`)));
  console.log('diag:', JSON.stringify((res.torob?.discoveryDiagnostics ?? []).map(d => `${d.prk}:${d.classification}`)));
  globalThis.fetch = orig;
})();
