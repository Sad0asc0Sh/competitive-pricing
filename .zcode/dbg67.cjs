const { loadTsModule } = require('../tests/helpers/ts-loader.cjs');
const { fetchViaTorobMcpServer } = loadTsModule('src/lib/sources/torob-mcp-client.ts');
process.chdir('D:/project/competitive-pricing');
const NOW = new Date('2026-11-28T10:00:00.000Z');
const NAME = 'دوربین مداربسته بولت هایک ویژن مدل DS-2CD1023G0E-I';
const TARGET = { productName: NAME, sku: 'DS-2CD1023G0E-I', anchorPriceToman: 2400000 };
const GOOD_A = { prk: 'good-a', name_fa: NAME, name_en: 'x', price_toman: 2400000, available: true, shop_name: 'در ۵ فروشگاه', shop_count: 5, url: 'https://torob.com/p/good-a/' };
const replyOf = (body, payload, isError = false) => new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result: { isError, content: [{ type: 'text', text: typeof payload === 'string' ? payload : JSON.stringify(payload) }] } }), { status: 200, headers: { 'content-type': 'application/json' } });
const mk = (mode) => {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(init.body);
    const { name, arguments: args } = body.params;
    if (name === 'search_products') return replyOf(body, { products: [GOOD_A] });
    if (name === 'price_history') return replyOf(body, { series: [] });
    if (name === 'product_details') {
      if (mode === 'rate') return new Response('rate limited', { status: 429, headers: { 'content-type': 'text/plain' } });
      return replyOf(body, detailPayload());
    }
    return replyOf(body, 'unknown tool', true);
  };
  return () => { globalThis.fetch = orig; };
};
const detailPayload = () => ({ prk: 'good-a', name_fa: NAME, name_en: 'x', cheapest_price_toman: 2400000, available: true, offer_count: 1, offers: [{ ...mcpOffer({ shop: 'ف۱', price: 2380000 }), product_title: NAME }], in_person_sellers: [] });
(async () => {
  // سناریوی 6: بودجهٔ جزئیات = 1ms
  const restore6 = mk('ok');
  const res6 = await fetchViaTorobMcpServer({ mcpUrl: 'http://x', ...TARGET, now: NOW, prk: 'good-a', budgets: { detailsTimeoutMs: 4000, detailsBudgetMs: 1, searchTimeoutMs: 2000, searchBudgetMs: 8000 } });
  restore6();
  console.log('T6:', JSON.stringify({ status: res6.torob?.status, error: res6.error, metaFailure: res6.meta?.detailsFailure, attempts: (res6.meta?.detailsAttempts ?? []).length }));
  // سناریوی 7: 429
  const restore7 = mk('rate');
  const res7 = await fetchViaTorobMcpServer({ mcpUrl: 'http://x', ...TARGET, now: NOW, prk: 'good-a', budgets: { detailsTimeoutMs: 4000, detailsBudgetMs: 8000, searchTimeoutMs: 2000, searchBudgetMs: 8000 } });
  restore7();
  console.log('T7:', JSON.stringify({ status: res7.torob?.status, attempts: (res7.meta?.detailsAttempts ?? []).map(a => `${a.attempt}|${a.failureKind}|blocked=${a.failureCode}`) }));
})();
