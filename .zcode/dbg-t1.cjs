const { loadTsModule } = require('../tests/helpers/ts-loader.cjs');
const { fetchViaTorobMcpServer } = loadTsModule('src/lib/sources/torob-mcp-client.ts');
process.chdir('D:/project/competitive-pricing');
const mcpOffer = (o) => ({ shop_name: o.shop, shop_city: 'تهران', shop_id: o.shop, shop_score: 4.6, shop_votes: 60, price_toman: o.price, price_text: String(o.price), available: true, price_unreliable: false, is_adv: false, delivered_price_toman: o.price, guarantee: 'enabled', installment_providers: [], last_price_change_date: '۳ روز پیش', has_public_torob_profile: true, shop_score_percentile: null });
const NOW = new Date('2026-11-28T10:00:00.000Z');
const NAME = 'دوربین مداربسته بولت هایک ویژن مدل DS-2CD1023G0E-I';
const TARGET = { productName: NAME, sku: 'DS-2CD1023G0E-I', anchorPriceToman: 2400000 };
const goodCard = (prk, title) => ({ prk, name_fa: title, name_en: 'Hikvision DS-2CD1023G0E-I IP Camera', price_toman: 2400000, available: true, shop_name: 'در ۵ فروشگاه', shop_count: 5, url: `https://torob.com/p/${prk}/` });
const GOOD_A = goodCard('good-a', NAME);
const GOOD_B = goodCard('good-b', NAME);
const payloadFor = (prk) => detailPayload(prk === GOOD_B.prk ? GOOD_B : GOOD_A);
const detailPayload = (card) => ({ prk: card.prk, name_fa: card.name_fa, name_en: card.name_en, cheapest_price_toman: 2400000, available: true, offer_count: 2, offers: [{ ...mcpOffer({ shop: 'ف۱', price: 2380000 }), product_title: card.name_fa }, { ...mcpOffer({ shop: 'ف۲', price: 2420000 }), product_title: card.name_fa }], in_person_sellers: [] });
const sleepWithAbort = (ms, signal) => new Promise((resolve, reject) => {
  if (signal?.aborted) return reject(new DOMException('aborted', 'AbortError'));
  const t = setTimeout(() => resolve(), ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); }, { once: true });
});
const detailsScript = { 'good-a': [{ kind: 'timeout' }, { kind: 'ok' }] };
const fallbackCalls = [];
const orig = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const body = JSON.parse(init.body);
  const { name, arguments: args } = body.params;
  if (name === 'search_products') return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: false, content: [{ type: 'text', text: JSON.stringify({ products: [GOOD_A, GOOD_B] }) }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (name === 'price_history') return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: false, content: [{ type: 'text', text: JSON.stringify({ series: [] }) }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  if (name === 'product_details') {
    const prkScript = detailsScript[args.prk] ?? [{ kind: 'ok' }];
    const step = prkScript.length > 1 ? prkScript.shift() : (prkScript[0] ?? { kind: 'ok' });
    if (step.kind === 'timeout') { await sleepWithAbort(9000, init.signal); }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: false, content: [{ type: 'text', text: JSON.stringify(payloadFor(args.prk)) }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError: true, content: [{ type: 'text', text: 'unknown tool' }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
};
(async () => {
  const res = await fetchViaTorobMcpServer({
    mcpUrl: 'http://fake-mcp.local/mcp', ...TARGET, now: NOW, prk: GOOD_A.prk,
    budgets: { detailsTimeoutMs: 4000, detailsBudgetMs: 8000, searchTimeoutMs: 2000, searchBudgetMs: 8000 },
    fallbackDetails: (card, timeoutMs) => { fallbackCalls.push(card.prk); return Promise.resolve({ origin: 'torob_v4', data: payloadFor(card.prk) }); },
  });
  console.log(JSON.stringify({ ok: res.ok, status: res.torob?.status, error: res.error, attempts: (res.meta?.detailsAttempts ?? []).map(a => `${a.prk}|t${a.attempt}|${a.transport}|${a.failureKind}|code=${a.failureCode}`), fallbackCalls }, null, 1));
  globalThis.fetch = orig;
})();
