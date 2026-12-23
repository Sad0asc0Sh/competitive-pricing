const assert = require('node:assert/strict')
const test = require('node:test')
const { loadTsModule } = require('./helpers/ts-loader.cjs')

const { evaluateTorobCandidate, selectBestTorobSearchMatch, areCompatibleConfirmedIdentities, resetMatcherFlags } = loadTsModule('src/lib/pricing/matcher.ts')

resetMatcherFlags()

const target = { productName: 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200T', sku: 'KY-100200', anchorPriceToman: 2500000 }
const card = (prk, titleFa, priceToman, extra = {}) => ({ prk, titleFa, priceToman, sellerCount: 8, available: true, ...extra })

test('M1. تایید خودکار فقط با شناسایی مثبت: کد مدل یکسان (فارسی یا انگلیسی) → approve', () => {
  for (const title of ['دوربین مداربسته داهوا مدل DH-HAC-HFW1200T', 'Dahua DH-HAC-HFW1200T 2MP Bullet Camera']) {
    const r = evaluateTorobCandidate(target, card('x', title, 2450000))
    assert.equal(r.verdict, 'approve', title)
    assert.ok(r.score >= 80)
    assert.equal(r.codeRelation, 'equal')
  }
})

test('M2. مدل هم‌خانواده (پسوند متفاوت / سری دیگر) تایید خودکار نمی‌شود — پیشین ۴.۱.۲ آن را بالای ۸۰٪ می‌برد', () => {
  for (const title of ['دوربین مداربسته داهوا مدل DH-HAC-HFW1200TP', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1500T']) {
    const r = evaluateTorobCandidate(target, card('x', title, 2400000))
    assert.notEqual(r.verdict, 'approve', title)
    assert.ok(r.score < 80, `${title} → ${r.score}`)
  }
})

test('M3. لوازم جانبی، پک چندتایی، برند/کد دیگر و نوع کالای متفاوت رد می‌شوند', () => {
  const wrong = [
    ['bracket', 'پایه دوربین مداربسته داهوا DH-HAC-HFW1200T', 150000],
    ['4pack', 'پک ۴ عددی دوربین مداربسته داهوا DH-HAC-HFW1200T', 9800000],
    ['otherbrand', 'دوربین مداربسته هایک ویژن مدل DS-2CE16D0T-IT3F', 2300000],
    ['psu', 'آداپتور دوربین مداربسته 12 ولت 2 آمپر', 200000],
  ]
  for (const [id, t, p] of wrong) {
    const r = evaluateTorobCandidate(target, card(id, t, p))
    assert.equal(r.verdict, 'reject', `${id} → ${r.verdict} (${r.score})`)
    assert.equal(r.rejected, true)
    assert.ok(r.rejectReason && r.rejectReason.length > 0)
  }
})

test('M4. عنوان خالی به معنی استخراج ناقص است و به بازبینی می‌رود', () => {
  const r = evaluateTorobCandidate(target, card('x', '', 1))
  assert.equal(r.verdict, 'review')
  assert.equal(r.status, 'EXTRACTION_INCOMPLETE')
  assert.equal(r.titleState, 'source_missing')
  assert.equal(r.score, 0)
})

test('M5. انتخاب بهترین کارت: کارت درست بین کارت‌های نویزی انتخاب و confident است', () => {
  const cards = [
    card('sib', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200TP', 2400000),
    card('ok', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200T', 2450000),
    card('brk', 'پایه دوربین مداربسته داهوا DH-HAC-HFW1200T', 150000),
    card('oth', 'دوربین مداربسته هایک ویژن مدل DS-2CE16D0T-IT3F', 2300000),
  ]
  const out = selectBestTorobSearchMatch(target, cards)
  assert.equal(out.best.candidate.prk, 'ok')
  assert.equal(out.confident, true)
  assert.equal(out.verdict, 'approve')
})

test('M6. اگر فقط کارت‌های اشتباه موجود باشد، هیچ کارتی انتخاب نمی‌شود (۰٪ تایید خودکار اشتباه)', () => {
  const cards = [
    card('sib', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200TP', 2400000),
    card('ser', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1500T', 3400000),
    card('brk', 'پایه دوربین مداربسته داهوا DH-HAC-HFW1200T', 150000),
    card('4p', 'پک ۴ عددی دوربین مداربسته داهوا DH-HAC-HFW1200T', 9800000),
  ]
  const out = selectBestTorobSearchMatch(target, cards)
  assert.equal(out.best, null)
  assert.equal(out.confident, false)
  assert.equal(out.verdict, 'reject')
})

test('M7. ابهام بین‌کارتی: دو کارت با هویت متفاوت که هر دو منطبق‌اند، هیچ‌کدام خودکار تایید نمی‌شود', () => {
  const loose = { productName: 'دوربین داهوا 2MP', anchorPriceToman: 2500000 }
  const out = selectBestTorobSearchMatch(loose, [
    card('a', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200T', 2450000),
    card('b', 'دوربین مداربسته داهوا مدل DH-HAC-HFW1200R', 2450000),
  ])
  assert.equal(out.confident, false)
  assert.notEqual(out.verdict, 'approve')
})

test('M8. فهرست خالی نتیجه → reject بدون استثنا', () => {
  const out = selectBestTorobSearchMatch(target, [])
  assert.equal(out.best, null)
  assert.equal(out.verdict, 'reject')
})

test('M9. v4.2.0+ (H02): تضاد میلی‌متر لنز حتی با کد مدل یکسان قفل بازبینی می‌شود و خودکار تایید نمی‌شود', () => {
  const lensTarget = {
    productName: 'دوربین مداربسته تحت شبکه داهوا مدل DH-IPC-HFW2431S-S-S2 لنز 2.8 میلی متر',
    sku: 'DH-IPC-HFW2431S-S-S2',
    anchorPriceToman: 3700000,
  }
  const sameLens = evaluateTorobCandidate(lensTarget, card('ok', 'دوربین مداربسته تحت شبکه داهوا مدل DH-IPC-HFW2431S-S-S2 لنز 2.8mm', 3720000))
  assert.equal(sameLens.verdict, 'approve')

  const diffLens = evaluateTorobCandidate(lensTarget, card('conflict', 'دوربین مداربسته تحت شبکه داهوا مدل DH-IPC-HFW2431S-S-S2 لنز 3.6 میلی متر', 3780000))
  assert.notEqual(diffLens.verdict, 'approve')
  assert.ok(diffLens.score < 80)
})

test('M10. v4.2.0+ (H06/H22): کالای عمومی بدون کد مدل و بدون برند شناخته‌شده خودکار تایید نمی‌شود', () => {
  const genericTarget = {
    productName: 'آداپتور 12 ولت 5 آمپر دوربین مداربسته',
    sku: null,
    anchorPriceToman: 280000,
  }
  const r = evaluateTorobCandidate(genericTarget, card('gen', 'آداپتور 12 ولت 5 آمپر مخصوص دوربین مداربسته', 270000))
  assert.notEqual(r.verdict, 'approve')
  assert.ok(r.score < 80)
})

// ── ۴.۲.۱: «نسل/شمارهٔ سری» در نام‌های بدون کد (eval/matching/realistic3.cjs، N12)
const { parseTitle, parseMatchTargetTitle } = loadTsModule('src/lib/pricing/match/parse.ts')

test('model tiers split only at a terminal segment and preserve technical suffixes and bundles', () => {
  for (const label of ['LITE', 'LIGHT', 'PRO', 'PLUS', 'MAX', 'MINI', 'ULTRA', 'FE']) {
    for (const sep of ['-', ' ', ' - ']) {
      const title = 'سیستم اعلام سرقت سایلکس AB1' + sep + label
      const parsed = parseTitle(title)
      assert.equal(parsed.head?.cls, 'alarm', title)
      assert.deepEqual(parsed.codes.map(c => c.canon), ['AB1'], title)
      assert.deepEqual(parsed.features.tier, [label === 'LIGHT' ? 'lite' : label.toLowerCase()], title)
    }
  }
  assert.equal(parseTitle('اعلام سرقت سایلکس AB1').head?.cls, 'alarm')
  assert.equal(parseTitle('AB1-805Q-LITE').codes[0].canon, 'AB1805Q')
  assert.equal(parseTitle('AB1-PRO-Q').codes[0].canon, 'AB1PROQ')
  assert.equal(parseTitle('AB1-LITEX').features.tier, undefined)
  assert.deepEqual(parseTitle('دزدگیر AB1 + کابل شبکه').bundleWith, ['cable'])
})

test('alarm synonyms match the same tier but variant, accessory, model and brand vetoes survive', () => {
  const target = { productName: 'دزدگیر اماکن سایلکس AB1 LITE' }
  const compare = title => evaluateTorobCandidate(target, card('alarm', title, null, { sellerCount: 200 }))
  const title = 'سیستم اعلام سرقت سایلکس AB1-Lite'
  assert.equal(compare(title).status, 'MATCH_CONFIRMED')
  for (const other of ['AB1', 'AB1-PRO', 'AB2-LITE', 'AB1-Q', 'AB1-805Q', 'AB1-S',
    'AB1-LITE با تمام لوازم', 'AB1-LITE با چشمی و متعلقات', 'AB1-LITE پک کامل']) {
    const result = compare(title.replace('AB1-Lite', other))
    assert.equal(result.status, 'IDENTITY_MISMATCH', other)
    assert.ok(result.identityVeto, other)
  }
  assert.equal(compare(title.replace('سایلکس', 'هایک ویژن')).status, 'IDENTITY_MISMATCH')
})

test('M11. v4.2.1: نسل/شمارهٔ سری — Buds 4 ≠ Buds 3 و Band 8 ≠ Band 7 خودکار تایید نمی‌شوند', () => {
  const buds = { productName: 'هدفون بی سیم شیائومی مدل Redmi Buds 4 Lite', sku: null, anchorPriceToman: 1450000 }
  for (const t of ['هدفون بی سیم شیائومی مدل Redmi Buds 3 Lite']) {
    const r = evaluateTorobCandidate(buds, card('g', t, 1300000))
    assert.notEqual(r.verdict, 'approve', t)
    assert.ok(r.score < 80, `${t} → ${r.score}`)
  }
  const band = { productName: 'مچ بند هوشمند شیائومی مدل Mi Band 8', sku: null, anchorPriceToman: 2400000 }
  const r2 = evaluateTorobCandidate(band, card('g2', 'مچ بند هوشمند شیائومی مدل Mi Band 7', 1900000))
  assert.notEqual(r2.verdict, 'approve')
})

test('M12. v4.2.1: استخراج gen — املاهای یکسان یک مقدارند؛ عدد واحددار/تعداد gen نمی‌شود', () => {
  const g = (s) => parseTitle(s).attrs.gen
  assert.deepEqual(g('Samsung Galaxy Buds2 Pro'), ['buds:2'])
  assert.deepEqual(g('Samsung Galaxy Buds 2 Pro'), ['buds:2'])
  assert.deepEqual(g('Apple iPhone 14 Pro Max 256GB'), ['iphone:14'])
  assert.notDeepEqual(g('Apple iPhone 13 Pro'), g('Apple iPhone 14 Pro'))
  assert.deepEqual(g('Xiaomi Redmi Note 12 4G'), ['note:12'])
  // اعداد دارای واحد، اعشار، تعداد و عدد چهاررقمی gen نیستند
  assert.equal(g('Dahua camera 2 MP lens 2.8 mm'), undefined)
  assert.equal(g('Kingston SSD 64 GB'), undefined)
  assert.equal(g('HDMI cable 3 m'), undefined)
  assert.equal(g('Pack 2 pcs mouse'), undefined)
  assert.equal(g('Intel Core i5 12400'), undefined)
})

test('M13. v4.2.1: gen هم‌خوان تضاد نمی‌سازد؛ املای یکسان با کد یکسان تایید می‌شود', () => {
  const t = { productName: 'هدفون بی سیم سامسونگ مدل Galaxy Buds2 Pro SM-R510', sku: 'SM-R510', anchorPriceToman: 7200000 }
  const same = evaluateTorobCandidate(t, card('ok', 'هدفون بلوتوثی سامسونگ مدل Galaxy Buds2 Pro SM-R510', 7300000))
  assert.equal(same.verdict, 'approve')
  // املای فاصله‌دار («Buds 2»): gen یکی است و نباید تضاد «نسل/شمارهٔ سری» گزارش شود
  // (پایین‌آمدن به review به‌خاطر منطق چندکدی است که پیش از این هم بود، نه gen)
  const spaced = evaluateTorobCandidate(t, card('sp', 'هدفون بلوتوثی سامسونگ مدل Galaxy Buds 2 Pro SM-R510', 7300000))
  assert.ok(!spaced.notes.join(' ').includes('نسل/شمارهٔ سری'))
})

test('M14. v4.2.1: gen یک‌طرفه به‌خاطر تفاوت نوشتار (Cat6 ⟷ «کت ۶») کارت درست را به ریویو نمی‌برد', () => {
  const t = { productName: 'کابل شبکه دی نت Cat6 UTP 305 متری', sku: null, anchorPriceToman: 9500000 }
  const r = evaluateTorobCandidate(t, card('c', 'دی نت کابل شبکه کت 6 UTP 305 متری', 9400000))
  assert.equal(r.verdict, 'approve', `${r.verdict} ${r.score}`)
})

test('M15. v4.2.1: gen یک‌طرفه وقتی طرف مقابل همان واژهٔ سری را بدون عدد دارد (Buds Pro ⟷ Buds2 Pro) تایید خودکار نمی‌شود', () => {
  const t = { productName: 'هدفون بی سیم سامسونگ مدل Galaxy Buds2 Pro', sku: null, anchorPriceToman: 7200000 }
  const r = evaluateTorobCandidate(t, card('g', 'هدفون بی سیم سامسونگ مدل Galaxy Buds Pro', 5200000))
  assert.notEqual(r.verdict, 'approve', `${r.verdict} ${r.score}`)
})

test('M16. SIM and wiring modifiers do not introduce a cable class, even before an unknown head', () => {
  for (const modifier of [
    'سیمکارتی', 'سیم کارتی', 'سیم‌کارتی', 'سيم كارتي', 'سیم کارت خور', 'دو سیم کارته',
    'بی سیم', 'بی‌سیم', 'بیسیم', 'با سیم', 'باسیم', 'تک سیم', 'دو سیم', '۲ سیم',
  ]) {
    assert.equal(parseTitle('سنسور ' + modifier).head, null, modifier)
    const camera = parseTitle(modifier + ' دوربین')
    assert.equal(camera.head?.cls, 'camera', modifier)
    assert.ok(!camera.hits.some((hit) => hit.cls === 'cable'), modifier)
  }
  assert.deepEqual(parseTitle('هدفون بی سیم').features.wireless, ['yes'])
  const sim = parseMatchTargetTitle('پنل دزدگیر سیم کارتی مدل ZX-8129K', {})
  assert.deepEqual(sim.features.sim, ['yes'])
  assert.deepEqual(sim.brands, [])
  assert.equal(sim.norm, parseTitle('پنل دزد‌گیر سیمکارتی مدل ZX-8129K').norm)
  assert.equal(parseTitle('ریموت دزدگیر سیم‌کارتی').head.cls, 'acc:remote')
  const generic = 'پنل دزدگیر سیم کارتی سایلکس'
  assert.notEqual(evaluateTorobCandidate({ productName: generic }, card('generic', generic)).verdict, 'approve')
})

test('M17. Component clauses cannot supply a missing head or turn an internal count into a pack', () => {
  for (const clause of [
    'دارای 4 رله', 'با ۲ رله', 'مجهز به چهار رله', 'دارای ۴ عدد رله', 'بدون رله', 'سه رله',
    'مجهز به ۴ خروجی رله', 'دارای ۲ عدد آنتن', 'مجهز به باتری', 'with 2 relay outputs',
    'دارای رله و باتری', 'دارای ۴ کانال و ۲ رله', 'مجهز به بیست و چهار عدد رله',
  ]) {
    const parsed = parseTitle('کنترلر هوشمند | ' + clause)
    assert.equal(parsed.head, null, clause)
    assert.equal(parsed.pack, null, clause)
  }
  const receiver = parseTitle('گیرنده سه رله')
  assert.equal(receiver.head.cls, 'acc:receiver')
  assert.ok(receiver.hits.some((hit) => hit.cls === 'relay'))
  const alarm = parseTitle('پنل مرکزی دزدگیر ۴ کاناله مجهز به ۴ عدد رله')
  assert.equal(alarm.head.cls, 'alarm')
  assert.deepEqual(alarm.attrs.ch, [4])
  assert.equal(alarm.pack, null)
  assert.equal(parseTitle('مجهز به ۴ رله پنل دزدگیر').head.cls, 'alarm')
  assert.equal(parseTitle('Alarm control panel').head.cls, 'alarm')
  assert.deepEqual(parseTitle('Alarm panel with 4 relay outputs').bundleWith, [])
  assert.deepEqual(parseTitle('Alarm panel equipped with relay + cable').bundleWith, ['cable'])
})

test('M18. Standalone cables and relays conflict with an alarm even with identical model evidence', () => {
  const modelOnly = { productName: 'ZX-8129K' }
  const alarm = card('alarm', 'دزدگیر سیم کارتی مدل ZX-8129K')
  const confirmed = evaluateTorobCandidate(modelOnly, alarm)
  assert.equal(confirmed.status, 'MATCH_CONFIRMED')
  for (const [cls, titles] of [
    ['cable', ['کابل شبکه', 'سیم افشان', 'سیم مخابراتی', 'فروش دو سیم افشان', 'سیم دزدگیر']],
    ['relay', ['رله شیشه ای', 'رله کنترل فاز', 'فروش ۴ رله کنترل فاز', 'رله ۴ کاناله', 'ماژول 4 رله', 'ماژول چهار رله', 'ماژول رله', 'relay module']],
  ]) {
    for (const title of titles) {
      const item = card('part', title + ' مدل ZX-8129K')
      const other = evaluateTorobCandidate(modelOnly, item)
      assert.equal(other.parsed.head?.cls, cls, title)
      assert.equal(other.status, 'MATCH_CONFIRMED', title)
      assert.equal(other.identityKey, confirmed.identityKey)
      assert.equal(areCompatibleConfirmedIdentities(confirmed, other), false, title)
      assert.equal(evaluateTorobCandidate({ productName: alarm.titleFa }, item).status, 'IDENTITY_MISMATCH', title)
      const mixed = selectBestTorobSearchMatch(modelOnly, [alarm, item])
      assert.ok(mixed.allRanked.every((r) => r.status === 'REVIEW_REQUIRED'), title)
    }
  }
})

test('M19. Explicit relay packs, bundles and conflicting channel counts retain their safeguards', () => {
  assert.equal(parseTitle('۴ عدد رله شیشه ای').pack.qty, 4)
  assert.equal(parseTitle('پک ۴ عدد رله').pack.qty, 4)
  assert.deepEqual(parseTitle('دزدگیر به همراه رله').bundleWith, ['relay'])
  assert.deepEqual(parseTitle('دزدگیر + کابل شبکه').bundleWith, ['cable'])
  assert.deepEqual(parseTitle('Alarm panel with relay module').bundleWith, ['relay'])
  const productName = 'دزدگیر مدل ZX-8129K'
  const result = selectBestTorobSearchMatch({ productName }, [4, 8].map((n) => card(String(n), productName + ' ' + n + ' کاناله')))
  assert.ok(result.allRanked.every((r) => r.status === 'REVIEW_REQUIRED'))
})

test('M20. Unbranded codeless targets rank unbranded peers ahead of distinct-brand review candidates without auto-confirming', () => {
  const unbrandedCases = [
    {
      target: { productName: 'آداپتور 12 ولت 2 آمپر' },
      branded: card('branded', 'آداپتور 12 ولت 2 آمپر دلتا', null, { sellerCount: 14 }),
      peer: card('peer', 'آداپتور 12 ولت 2 آمپر', null, { sellerCount: 1 }),
    },
    {
      target: { productName: 'ریموت ساده وارداتی 433 مگاهرتز 4 دکمه' },
      branded: card('branded', 'ریموت ساده وارداتی 433 مگاهرتز 4 دکمه بتا', null, { sellerCount: 15 }),
      peer: card('peer', 'ریموت ساده وارداتی 433 مگاهرتز 4 دکمه', null, { sellerCount: 1 }),
    },
    {
      target: { productName: 'آداپتور 12 ولت 2 آمپر' },
      branded: card('spec-branded', 'آداپتور 12 ولت 2 آمپر', null, { sellerCount: 10, specs: [{ key: 'برند', value: 'متمایزتست' }] }),
      peer: card('peer', 'آداپتور 12 ولت 2 آمپر', null, { sellerCount: 1 }),
    },
  ]
  for (const { target: unbrTarget, branded, peer } of unbrandedCases) {
    const out = selectBestTorobSearchMatch(unbrTarget, [branded, peer])
    assert.equal(out.best.candidate.prk, peer.prk, unbrTarget.productName)
    assert.equal(out.allRanked[0].candidate.prk, peer.prk)
    assert.equal(out.allRanked[1].candidate.prk, branded.prk)
    assert.ok(out.allRanked.every((r) => r.status === 'REVIEW_REQUIRED' && r.verdict === 'review'))
  }

  // Negative/fail-closed: when only branded cards exist, stay REVIEW_REQUIRED and warn it is not a priority review candidate.
  const onlyBranded = selectBestTorobSearchMatch(
    { productName: 'آداپتور 12 ولت 2 آمپر' },
    [card('only-branded', 'آداپتور 12 ولت 2 آمپر دلتا', null, { sellerCount: 12 })],
  )
  assert.equal(onlyBranded.verdict, 'review')
  assert.equal(onlyBranded.best.status, 'REVIEW_REQUIRED')
  assert.match(onlyBranded.explanation, /برند متمایز.*نامزد اولویت‌دار بازبینی/)

  // Negative/fail-closed: when the target itself carries a brand, matching brand still ranks above unbranded.
  const brandedTarget = { productName: 'آداپتور 12 ولت 2 آمپر دلتا' }
  const sameBrand = card('same-brand', 'آداپتور 12 ولت 2 آمپر دلتا', null, { sellerCount: 1 })
  const noBrand = card('no-brand', 'آداپتور 12 ولت 2 آمپر', null, { sellerCount: 12 })
  assert.equal(selectBestTorobSearchMatch(brandedTarget, [noBrand, sameBrand]).best.candidate.prk, sameBrand.prk)
})

test('M21. Persian SIM modifiers and counted relay attributes preserve alarm heads while rejecting standalone cables and relays', () => {
  const { parseTitle } = loadTsModule('src/lib/pricing/match/parse.ts')
  for (const title of [
    'دزدگیر سیم کارتی مدل AB7Q دارای ۴ رله',
    'پنل مرکزی دزدگیر اماکن سیم کارتی مدل AB7-805Q دارای 4 عدد رله',
    'دزدگیر دو سیم کارته مجهز به چهار رله',
    'دزدگیر سیم کارت خور با 4 خروجی رله',
  ]) {
    assert.equal(parseTitle(title).head?.cls, 'alarm', title)
  }
  assert.equal(parseTitle('دو سیم افشان 1.5').head?.cls, 'cable')
  assert.equal(parseTitle('کابل شبکه کت 6').head?.cls, 'cable')
  assert.equal(parseTitle('رله کنترل فاز 220 ولت').head?.cls, 'relay')
  assert.equal(parseTitle('ماژول 4 رله 12 ولت').head?.cls, 'relay')
  assert.equal(evaluateTorobCandidate({ productName: 'دزدگیر سیم کارتی مدل AB7Q دارای ۴ رله' }, card('cable', 'کابل شبکه مدل AB7Q')).status, 'IDENTITY_MISMATCH')
  assert.equal(evaluateTorobCandidate({ productName: 'دزدگیر سیم کارتی مدل AB7Q دارای ۴ رله' }, card('relay', 'رله شیشه ای مدل AB7Q')).status, 'IDENTITY_MISMATCH')
})
