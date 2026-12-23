"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decomposeTargetProduct = exports.buildSearchQueryPlan = exports.buildSearchQueries = void 0;
exports.resolveDiscoveryBudgets = resolveDiscoveryBudgets;
exports.assessMarketCoverage = assessMarketCoverage;
exports.resolveTorobSource = resolveTorobSource;
const client_1 = require("../ai/client");
const config_1 = require("../ai/config");
const listing_1 = require("../pricing/listing");
const matcher_1 = require("../pricing/matcher");
const compare_1 = require("../pricing/match/compare");
const descriptors_1 = require("../pricing/match/descriptors");
const parse_1 = require("../pricing/match/parse");
const text_1 = require("../pricing/match/text");
const own_shop_1 = require("../pricing/own-shop");
const systemone_supervisor_1 = require("../pricing/systemone-supervisor");
const torob_cache_1 = require("./torob-cache");
const torob_identity_1 = require("./torob-identity");
const torob_payload_1 = require("./torob-payload");
const torob_query_1 = require("./torob-query");
var torob_query_2 = require("./torob-query");
Object.defineProperty(exports, "buildSearchQueries", { enumerable: true, get: function () { return torob_query_2.buildSearchQueries; } });
Object.defineProperty(exports, "buildSearchQueryPlan", { enumerable: true, get: function () { return torob_query_2.buildSearchQueryPlan; } });
Object.defineProperty(exports, "decomposeTargetProduct", { enumerable: true, get: function () { return torob_query_2.decomposeTargetProduct; } });
const ROW_LIMIT = 30;
function resolveDiscoveryBudgets(mode, codeless, override) {
    const base = mode === "extended"
        ? {
            maxSearchRequests: codeless ? 14 : 9,
            maxDetails: 12,
            maxPagesPerQuery: 3,
            searchConcurrency: 2,
            detailsConcurrency: 2,
            searchBudgetMs: 26_000,
            detailsBudgetMs: 28_000,
            searchTimeoutMs: 4_500,
            detailsTimeoutMs: 7_000,
            maxPerTitleBucket: 2,
            searchContinuationRequests: 8,
        }
        : {
            maxSearchRequests: codeless ? 10 : 6,
            maxDetails: 8,
            maxPagesPerQuery: 2,
            searchConcurrency: 2,
            detailsConcurrency: 2,
            searchBudgetMs: 16_000,
            detailsBudgetMs: 18_000,
            searchTimeoutMs: 4_500,
            detailsTimeoutMs: 7_000,
            maxPerTitleBucket: 2,
            searchContinuationRequests: 6,
        };
    return { ...base, ...override };
}
function candidateTrace(result, extraction, queries, inspectionPriority) {
    const { candidate, parsed } = result;
    return {
        prk: candidate.prk,
        url: (0, torob_payload_1.torobProductUrl)(candidate.prk),
        queries,
        titleFa: candidate.titleFa || null,
        titleEn: candidate.titleEn || null,
        titleState: result.titleState,
        titleFields: candidate.titleEvidence?.fields ?? [],
        normalizedTitle: parsed?.norm ?? "",
        brands: parsed ? [...new Set([...parsed.brands, ...parsed.impliedBrands])] : [],
        family: parsed?.family,
        models: [...(parsed?.codes.filter((code) => !code.inCompat).map((code) => code.raw) ?? []),
            ...(parsed?.attrs.access_model ?? []).map(String)],
        specs: parsed?.attrs,
        components: result.scoreComponents,
        rawScore: result.rawScore,
        score: result.titleState === "present" ? result.score : null,
        status: result.status,
        reasons: [...new Set([...(result.rejectReason ? [result.rejectReason] : []), ...result.notes, ...(result.blockers ?? [])])]
            .map((reason) => reason.slice(0, 400)).slice(0, 10),
        extraction,
        imageUrls: candidate.imageUrls,
        ...(inspectionPriority != null ? { inspectionPriority: Math.round(inspectionPriority * 10) / 10 } : {}),
        sellerCount: candidate.sellerCount ?? null,
        ...(candidate.priceToman != null ? { priceToman: candidate.priceToman } : {}),
    };
}
function mergeCards(target, prev, next) {
    const prevResult = (0, matcher_1.evaluateTorobCandidate)(target, prev);
    const nextResult = (0, matcher_1.evaluateTorobCandidate)(target, next);
    const [stronger, fallback] = !nextResult.hasConflict && nextResult.score > prevResult.score ? [next, prev] : [prev, next];
    const titleFa = (0, text_1.normalizeText)(stronger.titleFa) ? stronger.titleFa : fallback.titleFa;
    const titleEn = (0, text_1.normalizeText)(stronger.titleEn) ? stronger.titleEn : fallback.titleEn;
    return {
        ...prev,
        titleFa,
        titleEn,
        titleEvidence: {
            fields: [...new Set([...(prev.titleEvidence?.fields ?? []), ...(next.titleEvidence?.fields ?? [])])],
            parsed: Boolean(prev.titleEvidence?.parsed || next.titleEvidence?.parsed),
        },
        priceToman: stronger.priceToman ?? fallback.priceToman,
        sellerCount: (0, torob_payload_1.maxSellerCount)(prev.sellerCount, next.sellerCount),
        available: prev.available ?? next.available,
        detailsUrl: prev.detailsUrl ?? next.detailsUrl,
        shopName: prev.shopName ?? next.shopName,
        imageUrls: [...new Set([...(prev.imageUrls ?? []), ...(next.imageUrls ?? [])])].slice(0, 4),
    };
}
function inspectDetails(target, targetTitle, card, read, confirmation, observations = []) {
    const detailsPrk = read.data?.prk;
    if (detailsPrk && detailsPrk !== card.prk) {
        read = { ...read, data: undefined, issue: "details_prk_mismatch" };
    }
    const details = read.data;
    const hasDetailTitle = Boolean((0, text_1.normalizeText)(details?.titleFa) || (0, text_1.normalizeText)(details?.titleEn));
    const hasSearchTitle = Boolean((0, text_1.normalizeText)(card.titleFa) || (0, text_1.normalizeText)(card.titleEn));
    const prices = details?.offers.map(({ price }) => price).filter((price) => price > 0).sort((a, b) => a - b) ?? [];
    const candidate = {
        ...card,
        ...(hasDetailTitle ? { titleFa: details?.titleFa ?? "", titleEn: details?.titleEn, titleEvidence: details?.titleEvidence } : {}),
        ...(!hasDetailTitle && !hasSearchTitle && details?.titleEvidence?.fields.length ? { titleEvidence: details.titleEvidence } : {}),
        specs: details?.specs,
        imageUrls: [...new Set([...(details?.imageUrls ?? []), ...(card.imageUrls ?? [])])].slice(0, 4),
        sellerCount: details?.totalSellerCount ?? card.sellerCount,
        priceToman: card.priceToman ?? (prices.length ? prices[Math.floor((prices.length - 1) / 2)] : null),
        detailsUrl: card.detailsUrl ?? details?.detailsUrl,
    };
    let cardResult = { ...(0, matcher_1.evaluateTorobCandidate)(target, { ...candidate, priceToman: null }), candidate };
    const hardVeto = (0, torob_identity_1.panelIdentityVeto)(target, targetTitle, cardResult);
    let quantityLabel = false;
    for (const observation of observations) {
        const observed = { ...candidate, titleFa: observation.titleFa ?? "", titleEn: observation.titleEn, specs: undefined };
        const evaluated = { ...(0, matcher_1.evaluateTorobCandidate)(target, { ...observed, priceToman: null }), candidate: observed };
        if (evaluated.parsed?.pack && (0, torob_identity_1.isSellerEvidenceProbeCandidate)(target, targetTitle, evaluated)) {
            quantityLabel = true;
            continue;
        }
        if (cardResult.status !== "IDENTITY_MISMATCH" && (evaluated.hasConflict ||
            (cardResult.parsed && evaluated.parsed && (0, torob_identity_1.conflictingEvidence)(cardResult.parsed, evaluated.parsed)))) {
            cardResult = { ...(0, torob_identity_1.reviewCard)(cardResult, target, "شواهد عنوان کارت در جست‌وجو و جزئیات ترب متناقض است"), hasConflict: true };
            break;
        }
    }
    const extraction = read.unavailable ? "unavailable" : !details || details.sellerRows == null || read.issue
        ? "incomplete" : details.sellerRows === 0 ? "empty" : "extracted";
    const cardSource = hasDetailTitle ? "product_details" : hasSearchTitle ? "search_card" : undefined;
    const inspection = (0, torob_identity_1.inspectSellerOffers)(target, targetTitle, cardResult, details?.offers ?? [], {
        origin: read.origin, cardSource, complete: extraction === "extracted", truncated: Boolean(details?.offersTruncated), quantityLabel,
    });
    const { sellerCorroborated, sellerAssessments, offers, ambiguousPack, sellerMatches, subqCorroboratableOffers } = inspection;
    let result = inspection.result;
    const gateEligibility = (0, torob_identity_1.assessDiscoveryEligibility)(target, targetTitle, result);
    // A complete seller review already considered corroboration. Discovery eligibility alone cannot reverse its rejection.
    if (gateEligibility.eligible && result.rejected && extraction === "extracted" &&
        sellerAssessments.some(({ status }) => status === "REVIEW_REQUIRED")) {
        gateEligibility.eligible = false;
        gateEligibility.probe = false;
        gateEligibility.reason = result.rejectReason ?? "شواهد هویتی کارت برای بازبینی کافی نیست";
    }
    const rejection = hardVeto ?? (gateEligibility.eligible ? undefined : gateEligibility.reason);
    if (rejection) {
        result = { ...cardResult, status: "IDENTITY_MISMATCH", verdict: "reject", rejected: true, needsReview: false,
            rejectReason: rejection, hasConflict: Boolean(hardVeto) || cardResult.hasConflict };
    }
    else if (result.rejected) {
        result = (0, torob_identity_1.reviewCard)(result, target, result.rejectReason ?? "شواهد محلی برای احراز هویت کافی نیست");
    }
    const sellerTitle = !hasDetailTitle && !hasSearchTitle
        ? details?.offers.find((offer) => (0, text_1.normalizeText)(offer.listingTitle))?.listingTitle ?? undefined : undefined;
    const adminConfirmed = confirmation?.prk === card.prk && confirmation.origin === "admin_review" &&
        result.titleState === "present" && !rejection && !result.hasConflict &&
        (!ambiguousPack || result.status === "MATCH_CONFIRMED");
    // §4 سند رخداد — دروازهٔ کارت والد از مرحلهٔ A به پنل منتقل می‌شود (منبع یگانهٔ طبقه‌بندی).
    return {
        result,
        read,
        extraction,
        origin: cardSource ?? (sellerTitle ? "seller_listing" : undefined),
        sellerTitle,
        sellerCorroborated,
        adminConfirmed,
        parentGate: gateEligibility.parentGate,
        familyMarkers: gateEligibility.familyMarkers,
        sellerAssessments,
        sellerMatches,
        offers,
        subqCorroboratableOffers,
        identityEvidence: (0, torob_identity_1.localPanelIdentityEvidence)(result, gateEligibility, hardVeto, {
            complete: !read.blocked && !read.challenged && (extraction === "extracted" || extraction === "empty"), adminConfirmed, issue: read.issue,
        }),
    };
}
/** Compare the live card itself, never a seller title borrowed to complete it. */
function identityDrift(target, targetTitle, hint, item) {
    const data = item.read.data;
    if (!data || item.origin !== "product_details" || item.extraction === "incomplete" || item.extraction === "unavailable")
        return;
    const live = (0, matcher_1.evaluateTorobCandidate)(target, { ...item.result.candidate, priceToman: null });
    if (!live.parsed)
        return;
    const cached = (0, parse_1.parseIdentityTitle)([hint.title, hint.titleEn].filter(Boolean).join(" "), hint.specs, targetTitle.brands);
    const conflict = (0, torob_identity_1.panelIdentityVeto)(target, targetTitle, live) ?? (0, torob_identity_1.conflictingEvidence)(cached, live.parsed);
    if (conflict)
        return conflict;
    const before = cached.codes.filter((code) => !code.inCompat);
    const after = live.parsed.codes.filter((code) => !code.inCompat);
    if (before.length && after.length && !before.some((a) => after.some((b) => a.canon === b.canon))) {
        return "کد مدل کارت نسبت به آخرین تأیید تغییر کرده است";
    }
    const words = cached.descriptors?.unknownTokens ?? cached.words;
    const current = live.parsed.descriptors?.unknownTokens ?? live.parsed.words;
    const replacedName = words.some((word) => !current.some((other) => word === other || (0, compare_1.phoneticWordMatch)(word, other))) &&
        current.some((word) => !words.some((other) => word === other || (0, compare_1.phoneticWordMatch)(word, other)));
    if (!after.length && replacedName && (live.status !== "MATCH_CONFIRMED" || before.length)) {
        return "نام مدل کارت نسبت به آخرین تأیید تغییر کرده است";
    }
}
function resolveIdentity(inspected) {
    if (inspected.identityEvidence.status === "confirmed")
        return "MATCH_CONFIRMED";
    if (inspected.identityEvidence.status === "rejected")
        return "IDENTITY_MISMATCH";
    return inspected.result.titleState === "present" ? "REVIEW_REQUIRED" : "EXTRACTION_INCOMPLETE";
}
function reviewInspectedPanel(item, target, reason) {
    item.identityEvidence = { ...item.identityEvidence, status: "ambiguous", reason };
    item.result = (0, torob_identity_1.reviewCard)(item.result, target, reason);
}
function asConfirmedIdentity(result) {
    return { ...result, status: "MATCH_CONFIRMED", verdict: "approve", rejected: false, needsReview: false };
}
function confirmCorroboratedPanel(item, confirmed, reason) {
    item.identityEvidence = { ...item.identityEvidence, status: "confirmed", reason };
    item.result = confirmed;
    // Each seller still needs its own local evidence before its offer can enter pricing.
    if (!confirmed.supportsSubqApproval || item.sellerAssessments.some((assessment) => assessment.conflictingAttributes.length > 0))
        return;
    for (const index of item.subqCorroboratableOffers) {
        const assessment = { ...item.sellerAssessments[index], status: "MATCH_CONFIRMED", confidenceReason: reason };
        item.sellerAssessments[index] = assessment;
        const offer = item.offers[index];
        item.offers[index] = { ...offer, torobIdentity: { ...offer.torobIdentity, status: "MATCH_CONFIRMED", reason, assessment } };
        item.sellerMatches[index] = asConfirmedIdentity(item.sellerMatches[index]);
    }
}
/** Never use an alias to verify itself or learn a second alias through it. */
function verifiedPanelAliases(item, target, targetTitle, external, now) {
    if (resolveIdentity(item) !== "MATCH_CONFIRMED" || item.origin !== "product_details" ||
        item.result.hasConflict || item.familyMarkers.length || item.identityEvidence.local.hardVeto ||
        item.sellerAssessments.some((a) => a.conflictingAttributes.length))
        return [];
    const card = item.result.candidate;
    const raw = (0, matcher_1.evaluateTorobCandidate)({ ...target, verifiedAliases: undefined }, { ...card, priceToman: null });
    if (!raw.parsed || raw.hasConflict || raw.identityVeto || raw.rejected)
        return [];
    const evidence = (0, torob_identity_1.assessDiscoveryEligibility)(target, targetTitle, raw);
    if (!evidence.eligible || !evidence.sharedBrand || evidence.ambiguousPack)
        return [];
    const threshold = target.approveAbovePct ?? 80;
    const source = item.adminConfirmed ? "admin"
        : item.identityEvidence.noul != null && item.identityEvidence.noul * 100 >= threshold ? "subq"
            : raw.status === "MATCH_CONFIRMED" && raw.score >= threshold ? "local_high_confidence" : null;
    if (!source)
        return [];
    const codes = raw.parsed.codes.filter((code) => !code.inCompat);
    const values = [];
    const provenance = { source, sourcePrk: card.prk, verifiedAt: now.toISOString() };
    const sellers = external.map((o) => (0, parse_1.parseIdentityTitle)(o.listingTitle ?? "", o.listingSpecs, targetTitle.brands));
    if (codes.length === 1 && (raw.codeRelation === "tail" || raw.codeRelation === "alias") &&
        raw.supportsSubqApproval && (item.adminConfirmed ||
        sellers.some((seller) => seller.codes.some((code) => !code.inCompat && code.canon === codes[0].canon)))) {
        values.push({ ...provenance, kind: "model_code", value: codes[0].raw.toUpperCase() });
    }
    if (!codes.length && raw.parsed.head && raw.parsed.head.cls === targetTitle.head?.cls &&
        evidence.matchedTechnicalAttrs.length >= 2 && raw.supportsSubqApproval) {
        for (const word of raw.parsed.words) {
            if (!targetTitle.words.some((other) => (0, compare_1.phoneticWordMatch)(word, other)))
                continue;
            if (!item.adminConfirmed && !sellers.some((seller) => seller.words.includes(word)))
                continue;
            values.push({ ...provenance, kind: "commercial_name", value: word });
        }
    }
    return values;
}
function confirmedPanelMatches(item, panel = item.result) {
    return [panel, ...item.sellerMatches.filter((match) => match?.status === "MATCH_CONFIRMED")];
}
function compatiblePanelMatches(left, right) {
    return left.every((a) => right.every((b) => (0, matcher_1.areCompatibleConfirmedIdentities)(a, b)));
}
function applySubqBatchDecisions(ranked, target, config, ownShopMatcher) {
    const rejectBelowPct = config.rejectBelowPct ?? 45;
    const approveAbovePct = config.approveAbovePct ?? 80;
    const classify = (score) => (0, systemone_supervisor_1.classifyThreeZoneScore)(score, rejectBelowPct, approveAbovePct);
    const scored = ranked.filter((item) => item.subqScore != null);
    const downgradedPrks = [];
    for (const item of scored) {
        if (resolveIdentity(item) !== "MATCH_CONFIRMED")
            continue;
        const { subqScorePct } = item.subqScore;
        const subqVerdict = classify(subqScorePct);
        const blended = Math.round(((item.identityEvidence.local.score ?? 0) + subqScorePct) / 2);
        const requiresReview = config.mode === "subq_api_only"
            ? subqVerdict !== "approve"
            : subqVerdict === "reject" || (config.mode === "hybrid_subq_and_local" && classify(blended) !== "approve");
        if (requiresReview) {
            reviewInspectedPanel(item, target, `تطبیق محلی و امتیاز SubQ (${subqScorePct}٪) برای تأیید هویت هم‌سو نیستند`);
            downgradedPrks.push(item.result.candidate.prk);
        }
    }
    const confirmed = ranked.filter((item) => resolveIdentity(item) === "MATCH_CONFIRMED")
        .map((item) => confirmedPanelMatches(item, asConfirmedIdentity(item.result)));
    for (const item of scored) {
        if (downgradedPrks.includes(item.result.candidate.prk) || resolveIdentity(item) !== "REVIEW_REQUIRED" ||
            !item.result.supportsSubqApproval || item.result.hasConflict || item.identityEvidence.local.hardVeto ||
            (item.result.codeRelation === "tail" && !item.offers.some((offer, index) => !ownShopMatcher(offer) && isUsableSellerRow(offer) &&
                (item.subqCorroboratableOffers.includes(index) || offer.torobIdentity?.status === "MATCH_CONFIRMED"))) ||
            classify(item.identityEvidence.local.score ?? 0) === "reject" || classify(item.subqScore.subqScorePct) !== "approve")
            continue;
        const promoted = asConfirmedIdentity(item.result);
        const promotedMatches = confirmedPanelMatches(item, promoted);
        if (confirmed.some((other) => !compatiblePanelMatches(other, promotedMatches)))
            continue;
        confirmCorroboratedPanel(item, promoted, `SubQ تطابق هویت پنل را تأیید کرد (${item.subqScore.subqScorePct}٪)`);
        confirmed.push(confirmedPanelMatches(item));
    }
    return downgradedPrks;
}
function applySubqVote(item, vote, target, config) {
    item.identityEvidence.noul = vote.noul;
    if (vote.noul == null) {
        reviewInspectedPanel(item, target, vote.reason);
    }
    else if (vote.noul < config.rejectBelow) {
        const reason = "امتیاز SubQ برای تطابق دقیق زیر آستانهٔ رد است";
        item.identityEvidence = { ...item.identityEvidence, status: "rejected", reason };
        item.result = { ...item.result, status: "IDENTITY_MISMATCH", verdict: "reject", rejected: true, needsReview: false, rejectReason: reason };
    }
    else if (vote.noul >= config.confirmAt && item.result.supportsSubqApproval &&
        (item.extraction === "empty" || item.subqCorroboratableOffers.length > 0 ||
            item.offers.some((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED")) &&
        item.sellerAssessments.every((assessment) => assessment.conflictingAttributes.length === 0)) {
        confirmCorroboratedPanel(item, asConfirmedIdentity(item.result), "SubQ تطابق را با پشتوانهٔ شواهد فنی مستقل تأیید کرد");
    }
    else {
        reviewInspectedPanel(item, target, vote.noul >= config.confirmAt
            ? `شواهد محلی برای تأیید رأی SubQ کافی نیست · ${item.identityEvidence.reason}`
            : `امتیاز SubQ در بازهٔ بازبینی است · ${item.identityEvidence.reason}`);
    }
}
function uniqueOffers(offers) {
    const eligible = offers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED");
    const keys = (0, listing_1.sellerIdentityKeys)(eligible);
    const confirmed = new Map();
    eligible.forEach((offer, index) => {
        const key = `${keys[index] ?? `row:${index}`}|${offer.sellerType ?? "online"}`;
        const prev = confirmed.get(key);
        const oldTime = prev?.lastChangedAt?.getTime() || 0;
        const newTime = offer.lastChangedAt?.getTime() || 0;
        const usable = Number(isUsableSellerRow(offer)) - Number(Boolean(prev && isUsableSellerRow(prev)));
        const takeNew = !prev || usable > 0 || (usable === 0 && (newTime > oldTime || (newTime === oldTime && offer.price < prev.price)));
        const chosen = takeNew ? offer : prev;
        const id = chosen.shopId || prev?.shopId || offer.shopId;
        confirmed.set(key, id && !chosen.shopId ? { ...chosen, shopId: id } : chosen);
    });
    const excluded = new Map();
    for (const offer of offers) {
        if (offer.torobIdentity?.status === "MATCH_CONFIRMED")
            continue;
        const key = [offer.torobIdentity?.prk ?? "", (0, own_shop_1.compactShopKey)(offer.shopId) || (0, own_shop_1.compactShopKey)(offer.shopName),
            offer.sellerType ?? "online", offer.price, (0, text_1.normalizeText)(offer.listingTitle)].join("|");
        if (!excluded.has(key))
            excluded.set(key, offer);
    }
    return [...confirmed.values(), ...excluded.values()].sort((a, b) => a.price - b.price);
}
function isUsableSellerRow(offer) {
    return Number.isFinite(offer.price) && offer.price > 0 && offer.inStock !== false && !offer.isAd && !offer.priceUnreliable;
}
const isConfirmedHint = (hint) => hint.identityStatus === "MATCH_CONFIRMED" || hint.relationStatus === "confirmed";
function sellerCountDropped(previous, current) {
    return previous != null && previous > 0 && (previous - current >= 2 || current <= previous * 0.6);
}
// At least two single-seller panels, a majority of the selected set, and no
// consolidated panel with four competitors.
function fragmentedPanels(counts) {
    const singles = counts.filter((count) => count === 1).length;
    return singles >= 2 && singles * 2 > counts.length && counts.every((count) => count < 4);
}
function verifiedSmallMarket(sellers, streak = 0) {
    return sellers != null && sellers > 0 && sellers < 4 && streak >= 2;
}
// Counts on different links can describe the same shop. Only a single panel
// provides a lower bound, and an incomplete set cannot validate old coverage.
function estimateCoverage(confirmed, memory, fresh) {
    const counts = [];
    for (const hint of confirmed) {
        const count = hint.externalCompetitorCount;
        if (!fresh(hint) || count == null || !Number.isInteger(count) || count < 0)
            return "UNKNOWN";
        counts.push(count);
    }
    const maxSinglePanelExternal = Math.max(0, ...counts);
    if (!maxSinglePanelExternal || memory?.lastCoverageStatus === "UNKNOWN")
        return "UNKNOWN";
    const previous = memory?.lastConfirmedExternalSellers;
    if (counts.length === 1 && sellerCountDropped(previous, maxSinglePanelExternal))
        return "SPARSE";
    const verifiedSmall = verifiedSmallMarket(previous, memory?.consecutiveZeroGainDiscoveries);
    if (memory?.lastCoverageStatus === "SUFFICIENT" && (maxSinglePanelExternal >= 4 || verifiedSmall))
        return "SUFFICIENT";
    return fragmentedPanels(counts) || maxSinglePanelExternal < 4 || memory?.lastCoverageStatus === "SPARSE" ? "SPARSE" : "UNKNOWN";
}
/** Apply exactly the same evidence rules to the current trace and the next JSONB snapshot. */
function assessMarketCoverage(previous, source, hints) {
    const report = source.torob;
    const coverage = report.coverage;
    const sellers = report.uniqueConfirmedExternalSellers ?? coverage?.uniqueConfirmedExternalSellers ?? 0;
    const previousCount = previous?.lastConfirmedExternalSellers;
    const changed = Boolean(previous?.identityFingerprint && report.identityFingerprint &&
        previous.identityFingerprint !== report.identityFingerprint);
    const known = new Set(hints.map((h) => h.prk));
    const confirmed = new Set([...hints.filter(isConfirmedHint).map((h) => h.prk), ...(report.reusedConfirmedPrks ?? [])]);
    const gained = report.selectedPanelPrks?.some((prk) => !confirmed.has(prk)) ||
        report.discoveryDiagnostics?.some((d) => !confirmed.has(d.prk) && (d.classification === "CONFIRMED_COMPATIBLE" ||
            (!known.has(d.prk) && (d.classification === "POTENTIAL_MATCH" || d.classification === "NOT_YET_INSPECTED"))));
    const unreadable = report.search?.queries.some((q) => (q.issue || q.rows == null) && q.issue !== "search_budget") ||
        report.panelEvidence?.some((p) => p.coverageStatus === "unavailable" || p.coverageStatus === "uncertain");
    const failed = Boolean(!source.ok || !coverage || coverage.accessRestricted || coverage.sourceUnavailable ||
        coverage.status === "unavailable" || unreadable || source.isChallenged || source.meta?.challenged || source.meta?.accessRestricted ||
        source.sourceStatus === "challenged" || source.sourceStatus === "error" ||
        report.subqBatchIdentity?.status === "error" || ["error", "partial"].includes(report.subqReview?.status ?? ""));
    const deep = Boolean(report.discoveryPath === "deep_discovery" && !failed &&
        report.identityStatus === "MATCH_CONFIRMED" && report.search?.queries.some((q) => q.rows != null && !q.issue) &&
        !report.missingConfirmedPrks?.length);
    const gaps = [];
    if (coverage?.promisingUninspectedCount)
        gaps.push("پنل‌های مستعد بررسی نشده‌اند");
    if (coverage && coverage.budgetExhaustedReason !== "none")
        gaps.push("بودجهٔ استعلام تمام شد");
    if (coverage?.pagesRemaining)
        gaps.push("صفحات جست‌وجو باقی مانده‌اند");
    if (coverage?.sellerOffersTruncated || coverage?.searchResponseTruncated || source.isTruncated ||
        source.sourceStatus === "truncated")
        gaps.push("پاسخ ترب ناقص برگردانده شد");
    if (report.newSimilarPrksFound?.length)
        gaps.push("پنل مشابه تازه پیدا شد");
    if (report.driftedPrks?.length)
        gaps.push("هویت پنل تغییر کرد");
    if (changed)
        gaps.push("نام یا شناسهٔ محصول تغییر کرد");
    if (!failed && sellerCountDropped(previousCount, sellers))
        gaps.push("تعداد رقبا کاهش یافت");
    const unknown = failed || report.marketCoverageStatus === "UNKNOWN" || report.status !== "MATCH_CONFIRMED" ||
        !sellers || coverage?.status === "uncertain" ||
        (!gaps.length && (coverage?.status === "partial" || report.missingConfirmedPrks?.length ||
            (report.discoveryPath === "deep_discovery" && !deep)));
    const clean = deep && !unknown && coverage?.status === "complete_within_scope" &&
        report.search?.queries.some((q) => !q.cached && q.rows != null && !q.issue);
    const streak = previous?.consecutiveZeroGainDiscoveries ?? 0;
    const consecutiveZeroGainDiscoveries = gaps.length || gained ? 0 : clean ? Math.min(5, streak + 1) : streak;
    const selectedCounts = (report.panelEvidence ?? []).filter((p) => report.selectedPanelPrks?.includes(p.prk))
        .map((p) => p.confirmedCompetitorCount);
    const fragmented = fragmentedPanels(selectedCounts);
    const reasons = [...gaps];
    if (unknown) {
        reasons.unshift(coverage?.accessRestricted ? "دسترسی به ترب محدود شد"
            : failed ? "خواندن یا ارزیابی شواهد کامل نشد" : "شواهد مستقل کافی نیست");
    }
    else if ((sellers < 4 || fragmented) && !verifiedSmallMarket(sellers, consecutiveZeroGainDiscoveries)) {
        reasons.push(fragmented ? "فروشندگان میان پنل‌های تک‌فروشنده پراکنده‌اند" : "کمتر از چهار رقیب مستقل یافت شد");
    }
    const marketCoverageStatus = unknown ? "UNKNOWN" : reasons.length ? "SPARSE" : "SUFFICIENT";
    if (!reasons.length)
        reasons.push(sellers >= 4 && !fragmented ? "حداقل چهار رقیب مستقل تأیید شد" : "دو کشف عمیق کامل، پنل تازه‌ای نیافتند");
    return { marketCoverageStatus, coverageReasons: reasons, consecutiveZeroGainDiscoveries, deep, changed };
}
function stemFa(word) {
    return word.replace(/(?:های|ها|ان|ی|ه|ات)$/u, "");
}
function hasDescriptorOverlap(targetTitle, parsed) {
    if (!parsed)
        return { overlapRatio: 1, matched: 0, unrelatedHardWords: 0, softMatched: 0 };
    const tDescWords = targetTitle.descriptorWords ?? targetTitle.words;
    const cDescWords = parsed.descriptorWords ?? parsed.words;
    if (!tDescWords.length)
        return { overlapRatio: 1, matched: 0, unrelatedHardWords: 0, softMatched: 0 };
    const descCmp = (0, descriptors_1.compareTitleDescriptors)(tDescWords, targetTitle.norm, cDescWords, parsed.norm, targetTitle.head?.cls ?? parsed.head?.cls);
    const cWords = new Set(cDescWords.map(stemFa));
    const cNorm = ` ${parsed.norm} `;
    let matched = 0;
    for (const word of tDescWords) {
        if (cWords.has(stemFa(word)) || cNorm.includes(` ${word} `))
            matched++;
    }
    return {
        overlapRatio: matched / tDescWords.length,
        matched,
        unrelatedHardWords: descCmp.unmatchedCandHard.length,
        softMatched: descCmp.matchedSoft.length,
    };
}
function isHighAlignmentReviewCandidate(target, result, elig, meta) {
    if (result.status === "MATCH_CONFIRMED")
        return true;
    if (result.titleState !== "present")
        return true;
    const targetAnchor = target.anchorPriceToman;
    const cardPrice = result.candidate.priceToman;
    const plausiblePrice = !(targetAnchor && targetAnchor > 0 && cardPrice && cardPrice > 0) ||
        (cardPrice / targetAnchor >= 0.45 && cardPrice / targetAnchor <= 2.1);
    // کارت‌های کشف‌شده از کالاهای مشابه یا دارای هم‌پوشانی فنی/توصیفی قوی حتی با اختلاف قیمتِ ظاهری همچنان هم‌تراز در نظر گرفته می‌شوند.
    return (plausiblePrice || meta?.retrievalOrigin === "similar_products") &&
        (elig.sharedDescriptors.length > 0 || (elig.matchedTechnicalAttrs.length > 0 && elig.sharedBrand) || elig.matchedTechnicalAttrs.length >= 2);
}
function inspectionMarketSignals(card, hint, isOwn) {
    const own = Boolean(hint?.ownStorePresent || (card?.shopName && isOwn(card)));
    const sellers = card?.sellerCount ?? hint?.reportedSellerCount ?? ((hint?.externalCompetitorCount ?? 0) + Number(own));
    // Diminishing returns: a consolidated panel can outrank an exact singleton, but size alone cannot bypass identity.
    const bonus = 22 * Math.log2(Math.max(1, sellers)) + (own ? 16 : 0);
    return { sellers, bonus };
}
function scoreInspectionPriority(target, targetTitle, result, meta, codeless, known, hint, confirmedHint, isOwn) {
    const fromSimilarOrKnown = known ||
        meta?.retrievalOrigin === "similar_products" ||
        meta?.retrievalOrigin === "known_prk" ||
        meta?.retrievalOrigin === "hybrid_index";
    const resultForEligibility = meta && result.titleState !== "present" && (hint?.title || hint?.titleEn)
        ? (0, matcher_1.evaluateTorobCandidate)(target, { ...result.candidate, titleFa: hint.title ?? "", titleEn: hint.titleEn, specs: hint.specs })
        : result;
    const assessed = (0, torob_identity_1.assessDiscoveryEligibility)(target, targetTitle, resultForEligibility, { fromSimilarOrKnown });
    const veto = (0, torob_identity_1.panelIdentityVeto)(target, targetTitle, resultForEligibility, assessed);
    const eligibility = assessed.eligible && veto
        ? { ...assessed, eligible: false, probe: false, hardContradictions: [veto], reason: veto }
        : assessed;
    if (!eligibility.eligible) {
        return { priority: -100, sellers: 0, strongIdentity: false, probe: false, highAlignment: false, eligibility, preferKnown: false, marketPriority: false };
    }
    const preferKnown = known && (confirmedHint || (!resultForEligibility.rejected &&
        (resultForEligibility.score >= 40 || resultForEligibility.supportsSubqApproval === true)));
    const probe = eligibility.probe || (codeless && result.rejected && result.score > 15);
    const highAlignment = isHighAlignmentReviewCandidate(target, result, eligibility, meta);
    let score = 0;
    if (known && confirmedHint) {
        if (hint && hint.identityStatus === "MATCH_CONFIRMED" && (hint.externalCompetitorCount ?? 0) >= 2) {
            score += 150;
        }
        else if (hint && hint.ownStorePresent && (hint.externalCompetitorCount ?? 0) === 0) {
            score += 95;
        }
        else {
            score += 120;
        }
    }
    if (result.supportsSubqApproval && !result.rejected)
        score += 20;
    if (result.status === "MATCH_CONFIRMED")
        score += 100;
    else if (result.titleState !== "present")
        score += 52;
    else if (!result.rejected)
        score += 58;
    else
        score += 38;
    const parsed = result.parsed;
    if (parsed) {
        const desc = hasDescriptorOverlap(targetTitle, parsed);
        if ((targetTitle.descriptorWords ?? targetTitle.words).length > 0) {
            if (desc.matched > 0)
                score += 28 * desc.overlapRatio + Math.min(8, desc.softMatched * 4);
            else if (desc.unrelatedHardWords > 0)
                score -= 22;
        }
        const matchedSpecs = eligibility.matchedTechnicalAttrs.length;
        score += matchedSpecs * 13;
        if (eligibility.sharedBrand)
            score += 12;
        // جریمهٔ اولویت برای کد مدل غیرمنتظره روی کالای بی‌کد و مشخصات فنی اضافهٔ درخواست‌نشده تا نویزها جای نامزدهای اصلی را نگیرند
        const targetHasCodes = targetTitle.codes.some((c) => !c.inCompat);
        const candCodes = parsed.codes.filter((c) => !c.inCompat);
        if (!targetHasCodes && candCodes.length > 0)
            score -= 22;
        const extraPrimarySpecs = Object.keys(parsed.attrs).filter((k) => !targetTitle.attrs[k]?.length && k !== "res" && k !== "gen").length;
        score -= Math.min(18, extraPrimarySpecs * 7);
        const targetBrands = [...targetTitle.brands, ...targetTitle.impliedBrands];
        const candBrands = [...parsed.brands, ...parsed.impliedBrands];
        // For unbranded codeless targets, prefer unbranded peers ahead of cards carrying a distinct brand.
        if (codeless && !targetBrands.length && candBrands.length && !result.rejected && result.titleState === "present" && !confirmedHint) {
            score -= 24;
        }
        // پاداش تکمیل عنوان ناقص: اشتراک رده و مشخصات فنی بدون تعارض ساختاری
        if (!result.hasConflict && (desc.matched > 0 || matchedSpecs > 0) &&
            ((targetBrands.length > 0 && !candBrands.length) ||
                Object.keys(targetTitle.attrs).some((k) => !parsed.attrs[k]?.length))) {
            score += 12;
        }
    }
    score += (result.rawScore ?? result.score) * 0.25;
    const anchor = target.anchorPriceToman;
    const price = result.candidate.priceToman;
    if (anchor && anchor > 0 && price && price > 0) {
        const r = price / anchor;
        if (r >= 0.55 && r <= 1.85)
            score += 8;
        else if (r < 0.42 || r > 2.3)
            score -= 18;
    }
    const distinctQueries = meta?.observations.length ?? 0;
    score += Math.min(9, distinctQueries * 3);
    const { sellers, bonus } = inspectionMarketSignals(result.candidate, hint, isOwn);
    const supported = !result.rejected && !result.hasConflict && result.titleState === "present" &&
        (result.status === "MATCH_CONFIRMED" || result.supportsSubqApproval || (highAlignment && eligibility.sharedBrand));
    const marketPriority = Boolean(supported && bonus > 0);
    // Capacity never supplies identity evidence. For a coded pair, eligibility
    // has already checked the model relation and ruled out structural conflicts.
    const evidence = resultForEligibility.parsed;
    const brandedTarget = targetTitle.brands.length > 0 || targetTitle.impliedBrands.length > 0;
    const modelPeer = !codeless && eligibility.sharedBrand && evidence?.codes.some((code) => !code.inCompat);
    const unbrandedPeer = codeless && !brandedTarget && !evidence?.brands.length && !evidence?.impliedBrands.length;
    const strongIdentity = Boolean(evidence && !resultForEligibility.rejected && !resultForEligibility.hasConflict &&
        (unbrandedPeer || modelPeer || (supported && (brandedTarget ? eligibility.sharedBrand : !codeless))));
    score += supported ? bonus : Math.min(6, Math.log2(Math.max(1, sellers)) * 2);
    return { priority: score, sellers, strongIdentity, probe, highAlignment, eligibility, preferKnown, marketPriority };
}
function titleBucketKey(card) {
    const title = (0, text_1.normalizeText)(`${card.titleFa ?? ""} ${card.titleEn ?? ""}`);
    return title || `blank:${card.prk}`;
}
async function resolveTorobSource(options) {
    const startedAt = performance.now();
    const memory = options.identityMemory;
    const identityFingerprint = `${(0, text_1.normalizeText)(options.productName)}|${(0, text_1.normalizeText)(options.sku)}`;
    const identityChanged = Boolean(memory?.identityFingerprint && memory.identityFingerprint !== identityFingerprint);
    const knownPrkHints = new Map((options.knownPrkHints ?? []).map((h) => [h.prk, h]));
    const rejectedHints = new Set([...knownPrkHints.values()].filter((h) => ["CONFIRMED_INCOMPATIBLE", "IDENTITY_MISMATCH"].includes(h.identityStatus?.toUpperCase() ?? "")).map((h) => h.prk));
    const target = {
        verifiedAliases: identityChanged ? [] : (0, torob_identity_1.freshAliases)(memory, options.now).filter((alias) => !rejectedHints.has(alias.sourcePrk)),
        productName: options.productName,
        sku: options.sku,
        anchorPriceToman: options.anchorPriceToman,
        rejectBelowPct: options.matchConfig?.rejectBelowPct,
        approveAbovePct: options.matchConfig?.approveAbovePct,
        descriptorPolicy: options.matchConfig?.descriptorPolicy,
    };
    const targetTitle = (0, parse_1.parseMatchTargetTitle)(target.productName, { sku: target.sku });
    const profile = (0, torob_query_1.decomposeTargetProduct)(options.productName, options.sku);
    const codeless = profile.isCodeless;
    const unbrandedCodelessTarget = codeless && targetTitle.brands.length === 0 && targetTitle.impliedBrands.length === 0;
    const legacyAI = (0, config_1.legacyTorobAIEnabled)();
    const subqIdentityConfig = options.matchConfig?.subqIdentityConfig;
    const subqApiEnabled = subqIdentityConfig?.enabled !== false && subqIdentityConfig?.mode !== "local_instant_only";
    const subqApiKey = subqIdentityConfig?.apiKey?.trim();
    let subqBatchIdentity = subqIdentityConfig && {
        status: subqApiEnabled && !subqApiKey ? "not_configured" : "skipped",
        mode: subqIdentityConfig.mode,
        reason: subqIdentityConfig.mode === "local_instant_only" ? "ناظر در حالت فقط محلی است و داوری SubQ اجرا نشد"
            : !subqApiEnabled ? "ناظر SubQ غیرفعال است"
                : !subqApiKey ? "کلید API سرویس SubQ تنظیم نشده است"
                    : "شرایط اجرای داوری دسته‌ای پنل‌ها با SubQ فراهم نبود",
        evaluatedCount: 0, confirmedPrks: [], downgradedPrks: [], latencyMs: 0,
    };
    const supervisor = subqIdentityConfig ? undefined : options.matchConfig?.subqSupervisor;
    let subqReview = supervisor && {
        status: "skipped", eligiblePanels: 0, requests: 0, answeredPanels: 0,
        reason: "پنل واجد شرایط داوری SubQ در دسترس نیست",
    };
    const mode = options.mode ?? options.matchConfig?.discoveryMode ?? "interactive";
    const budgets = resolveDiscoveryBudgets(mode, codeless, options.budgets);
    const ownShopMatcher = (0, own_shop_1.makeOwnShopMatcher)(options.matchConfig?.ownShopNames, options.matchConfig?.ownShopIds);
    const confirmed = [...knownPrkHints.values()].filter(isConfirmedHint);
    const fresh = (hint) => hint.identityStatus === "MATCH_CONFIRMED" &&
        (0, torob_identity_1.withinDays)(hint.lastVerifiedAt, options.now, 14) && Boolean((0, text_1.normalizeText)(hint.title) || (0, text_1.normalizeText)(hint.titleEn));
    const isAdminConfirmed = (prk) => (options.confirmation?.origin === "admin_review" && options.confirmation.prk === prk) ||
        knownPrkHints.get(prk)?.adminConfirmed === true;
    const isDirectOrAdminConfirmed = (prk) => prk === options.prk || isAdminConfirmed(prk);
    const protectedLink = (hint) => hint.isPrimary || isDirectOrAdminConfirmed(hint.prk);
    const priority = (hint) => Number(protectedLink(hint)) * 2 + Number(fresh(hint));
    const rememberedMarket = (hint) => inspectionMarketSignals(undefined, hint, ownShopMatcher).bonus;
    confirmed.sort((a, b) => priority(b) - priority(a) || rememberedMarket(b) - rememberedMarket(a) ||
        (b.externalCompetitorCount ?? 0) - (a.externalCompetitorCount ?? 0));
    const confirmedPrks = new Set(confirmed.map((h) => h.prk));
    const preCoverage = identityChanged ? "UNKNOWN" : estimateCoverage(confirmed, memory, fresh);
    const invalidated = memory?.lastCoverageStatus === "SUFFICIENT" && preCoverage !== "SUFFICIENT";
    const streak = invalidated || identityChanged ? 0 : memory?.consecutiveZeroGainDiscoveries ?? 0;
    const windowHours = preCoverage === "SUFFICIENT" || streak >= 2 ? 168 : streak === 1 ? 72 : 24;
    const age = memory?.lastDeepDiscoveryAt ? options.now.getTime() - Date.parse(memory.lastDeepDiscoveryAt) : NaN;
    let fast = !options.forceDeepDiscovery && !identityChanged && mode === "interactive" && confirmed.some(fresh) &&
        age >= 0 && age < windowHours * 3_600_000 && (!options.prk || confirmedPrks.has(options.prk));
    // A manually scoped PRK retains its direct lookup until the first broad discovery.
    let directLookup = Boolean(!fast && !options.forceDeepDiscovery && !identityChanged && mode === "interactive" && options.prk &&
        (!confirmedPrks.has(options.prk) || !memory?.lastDeepDiscoveryAt));
    let discoveryPathReason = options.forceDeepDiscovery ? "درخواست کشف عمیق مجدد"
        : identityChanged ? "نام یا شناسهٔ محصول تغییر کرد"
            : mode === "extended" ? "استعلام توسعه‌یافته"
                : directLookup ? "بررسی مستقیم پنل ثبت‌شده"
                    : !confirmed.some(fresh) ? "پنل تأییدشدهٔ تازه در دسترس نیست"
                        : !memory?.lastDeepDiscoveryAt ? "کشف عمیق اولیه"
                            : `${invalidated ? "پوشش قبلی معتبر نیست · " : ""}${preCoverage} · ${fast ? "در بازهٔ" : "خارج از بازهٔ"} ${windowHours} ساعته`;
    const driftedPrks = new Set();
    const skippedRejectedPrks = new Set();
    const newSimilarPrks = new Set();
    let driftFallbackTriggered = false;
    const knownPrkSet = new Set([
        ...(options.prk ? [options.prk] : []),
        ...(options.cachedPrk ? [options.cachedPrk] : []),
        ...(options.knownPrks ?? []),
        ...(options.knownPrkHints ?? []).map((h) => h.prk),
    ]);
    const singleFlightEnabled = options.matchConfig?.singleFlightEnabled !== false;
    const localInFlight = new Map();
    const singleFlight = (kind, key, fn) => {
        const request = () => {
            apiRequestsMade++;
            return fn();
        };
        if (options.cache && singleFlightEnabled) {
            return options.cache.runSingleFlight(kind, key, request).promise;
        }
        const fullKey = `${kind}:${key}`;
        const existing = localInFlight.get(fullKey);
        if (existing)
            return existing;
        const promise = request().finally(() => {
            if (localInFlight.get(fullKey) === promise)
                localInFlight.delete(fullKey);
        });
        localInFlight.set(fullKey, promise);
        return promise;
    };
    const verifiedExternalOffers = (item) => resolveIdentity(item) === "MATCH_CONFIRMED" && item.extraction === "extracted"
        ? item.offers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED" &&
            !ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId }))
        : [];
    const verifiedOwnOffers = (item) => resolveIdentity(item) === "MATCH_CONFIRMED" && item.extraction === "extracted"
        ? item.offers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED" &&
            ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId }))
        : [];
    const buildItemPanelEvidence = (item, role, selectionReason, exclusionReason) => {
        const rawId = resolveIdentity(item);
        const identityStatus = rawId === "MATCH_CONFIRMED" || rawId === "IDENTITY_MISMATCH" ? rawId : "REVIEW_REQUIRED";
        const classification = identityStatus === "MATCH_CONFIRMED" ? "CONFIRMED_COMPATIBLE"
            : identityStatus === "IDENTITY_MISMATCH" || item.result.rejected ? "CONFIRMED_INCOMPATIBLE"
                : "POTENTIAL_MATCH";
        const externalKeys = new Set();
        const confirmedExternalKeys = new Set();
        const sellerKeys = (0, listing_1.sellerIdentityKeys)(item.offers);
        let ownStoreOfferCount = 0;
        let reviewRequiredCompetitorCount = 0;
        let rejectedCompetitorCount = 0;
        let freshExternalCount = 0;
        let newestMs = 0;
        const freshCutoffMs = options.now.getTime() - 7 * 86_400_000;
        item.offers.forEach((offer, idx) => {
            const isOwn = ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId });
            if (isOwn) {
                ownStoreOfferCount++;
                return;
            }
            const sk = sellerKeys[idx] ?? `row:${idx}`;
            externalKeys.add(sk);
            const changedMs = offer.lastChangedAt?.getTime() ?? 0;
            if (changedMs > newestMs)
                newestMs = changedMs;
            const isPricedValid = isUsableSellerRow(offer);
            if (identityStatus === "MATCH_CONFIRMED" && offer.torobIdentity?.status === "MATCH_CONFIRMED" && isPricedValid) {
                confirmedExternalKeys.add(sk);
                if (changedMs >= freshCutoffMs)
                    freshExternalCount++;
            }
            else if (offer.torobIdentity?.status === "IDENTITY_MISMATCH") {
                rejectedCompetitorCount++;
            }
            else {
                reviewRequiredCompetitorCount++;
                if (isPricedValid && changedMs >= freshCutoffMs)
                    freshExternalCount++;
            }
        });
        const reportedSellerCount = item.read.data?.totalSellerCount ?? item.result.candidate.sellerCount ?? null;
        const extractedOfferCount = item.offers.length;
        const offersTruncated = Boolean(item.read.data?.offersTruncated ||
            (reportedSellerCount != null && reportedSellerCount > extractedOfferCount));
        const coverageStatus = item.read.blocked || item.read.challenged || item.extraction === "unavailable" ? "unavailable"
            : item.extraction === "incomplete" ? "uncertain"
                : offersTruncated ? "partial"
                    : "complete_within_scope";
        const metaInfo = candidates.get(item.result.candidate.prk);
        const retrievalOrigin = metaInfo?.retrievalOrigin ??
            (knownPrkSet.has(item.result.candidate.prk) ? "known_prk" : "direct_prk");
        const similarProductSeed = metaInfo?.similarSeedPrk ?? null;
        const discoveringQueries = metaInfo
            ? [...new Set(metaInfo.observations.map((o) => search.queries[o.query - 1]?.query).filter((q) => Boolean(q)))]
            : [];
        const sellerSpecificTitles = [...new Set(item.offers.map((o) => o.listingTitle?.trim()).filter((t) => Boolean(t)))];
        const cardElig = (0, torob_identity_1.assessDiscoveryEligibility)(target, targetTitle, item.result, {
            fromSimilarOrKnown: retrievalOrigin === "similar_products" || retrievalOrigin === "known_prk" || retrievalOrigin === "hybrid_index",
        });
        const technicalAttributeMatches = [...new Set([
                ...cardElig.matchedTechnicalAttrs,
                ...item.sellerAssessments.flatMap((a) => a.matchedAttributes),
            ])];
        const missingIdentityEvidence = [...new Set([
                ...item.sellerAssessments.flatMap((a) => a.missingAttributes),
                ...(item.result.blockers ?? []),
            ])];
        const hardContradictions = [...new Set([
                ...cardElig.hardContradictions,
                ...item.sellerAssessments.flatMap((a) => a.conflictingAttributes),
                ...(item.identityEvidence.local.hardVeto ? [item.identityEvidence.local.hardVeto] : []),
            ])];
        const evidenceSources = [];
        if (item.result.titleState === "present")
            evidenceSources.push(item.origin ?? "card_title");
        if (item.result.candidate.specs?.length)
            evidenceSources.push("card_specs");
        if (sellerSpecificTitles.length > 0)
            evidenceSources.push("seller_listing");
        if (retrievalOrigin === "similar_products")
            evidenceSources.push("similar_products");
        if (item.sellerCorroborated)
            evidenceSources.push("seller_corroboration");
        if (item.adminConfirmed)
            evidenceSources.push("admin_confirmation");
        return {
            prk: item.result.candidate.prk,
            identityStatus,
            classification,
            title: item.result.candidate.titleFa || item.result.candidate.titleEn || item.sellerTitle || null,
            url: (0, torob_payload_1.torobProductUrl)(item.result.candidate.prk),
            matchConfidence: Math.max(0, Math.min(1, (item.result.score ?? 0) / 100)),
            score: item.result.score,
            ...(item.subqScore ? { ...item.subqScore, localScore: item.identityEvidence.local.score } : {}),
            reportedSellerCount,
            extractedOfferCount,
            ownStoreOfferCount,
            uniqueExternalSellerCount: externalKeys.size,
            confirmedCompetitorCount: confirmedExternalKeys.size,
            reviewRequiredCompetitorCount,
            rejectedCompetitorCount,
            offersTruncated,
            coverageStatus,
            ...(role ? { groupRole: role } : {}),
            retrievalOrigin,
            similarProductSeed,
            sellerSpecificTitles,
            technicalAttributeMatches,
            missingIdentityEvidence,
            hardContradictions,
            sellerAssessments: item.sellerAssessments,
            freshness: newestMs > 0 ? new Date(newestMs).toISOString() : null,
            freshExternalCount,
            discoveringQueries,
            evidenceSources: [...new Set(evidenceSources)],
            ...(selectionReason !== undefined ? { selectionReason } : {}),
            ...(exclusionReason !== undefined ? { exclusionReason } : {}),
        };
    };
    const search = { queries: [], candidates: [], accepted: 0, eligible: 0 };
    const candidates = new Map();
    const inspected = [];
    const inspectedPrks = new Set();
    const inspectionRanks = new Map();
    let ranked = [];
    let aiIdentityCheck = null;
    const rankForInspection = (result) => {
        const { prk } = result.candidate;
        return scoreInspectionPriority(target, targetTitle, result, candidates.get(prk), codeless, knownPrkSet.has(prk), knownPrkHints.get(prk), confirmedPrks.has(prk) || isAdminConfirmed(prk), ownShopMatcher);
    };
    const canInspect = (card) => {
        const known = inspectionRanks.get(card.prk);
        if (known)
            return known.eligibility.eligible;
        const result = (0, matcher_1.evaluateTorobCandidate)(target, card);
        const rank = rankForInspection(result);
        inspectionRanks.set(card.prk, rank);
        return rank.eligibility.eligible;
    };
    const rejectedBeforeDetails = () => [...inspectionRanks].flatMap(([prk, { eligibility }]) => !eligibility.eligible && !inspectedPrks.has(prk) && !confirmedPrks.has(prk) ? [prk] : []);
    const buildIdentityEvidence = () => {
        const decisions = new Map(inspected.map((item) => [item.result.candidate.prk, item.identityEvidence]));
        const rankedByPrk = new Map(ranked.map((result) => [result.candidate.prk, result]));
        for (const [prk, { card }] of candidates) {
            if (decisions.has(prk) || confirmedPrks.has(prk))
                continue;
            const result = rankedByPrk.get(prk) ?? (0, matcher_1.evaluateTorobCandidate)(target, card);
            const eligibility = inspectionRanks.get(prk)?.eligibility ?? (0, torob_identity_1.assessDiscoveryEligibility)(target, targetTitle, result);
            decisions.set(prk, (0, torob_identity_1.localPanelIdentityEvidence)(result, eligibility, eligibility.hardContradictions[0], { complete: false }));
        }
        return [...decisions.values()];
    };
    let apiRequestsMade = 0;
    let cacheHits = 0;
    let similarProbesExecuted = 0;
    let mcpSimilarAttempts = 0;
    let mcpSimilarFallbacks = 0;
    let searchDurationMs = 0;
    let verifyDurationMs = 0;
    let budgetExhaustedReason = "none";
    let stoppingReason = directLookup ? "direct_prk_lookup" : "scope_completed";
    let searchResponseTruncated = false;
    let completedSearch = false;
    let unavailable = false;
    let extractionIssue = false;
    let accessRestricted = false;
    let explanation = "هیچ کارت قابل استعلامی از جستجوی ترب دریافت نشد";
    const sortModesUsed = new Set();
    const categoriesUsed = new Set();
    const streamLastPage = new Map();
    const executedKeys = new Set();
    const executedNormalizedQueries = new Set();
    const observedSuggestedQueries = new Set();
    const discoveredCategories = [];
    const buildDiscoveryDiagnostics = (panelMap) => {
        const diagnostics = [];
        const seen = new Set();
        for (const item of inspected) {
            const prk = item.result.candidate.prk;
            seen.add(prk);
            const ev = panelMap?.get(prk) ?? buildItemPanelEvidence(item);
            const metaInfo = candidates.get(prk);
            const retrievalOrigin = ev.retrievalOrigin ?? "search";
            const rawId = resolveIdentity(item);
            const classification = rawId === "MATCH_CONFIRMED" ? "CONFIRMED_COMPATIBLE"
                : rawId === "IDENTITY_MISMATCH" || item.result.rejected ? "CONFIRMED_INCOMPATIBLE"
                    : "POTENTIAL_MATCH";
            const adminState = classification === "CONFIRMED_COMPATIBLE" ? "confirmed_compatible"
                : classification === "CONFIRMED_INCOMPATIBLE" ? "confirmed_incompatible"
                    : "inspected_insufficient_evidence";
            const sellerSpecificTitles = ev.sellerSpecificTitles ??
                [...new Set(item.offers.map((o) => o.listingTitle?.trim()).filter((t) => Boolean(t)))];
            diagnostics.push({
                prk,
                canonicalCardTitle: item.result.candidate.titleFa || item.result.candidate.titleEn || null,
                sellerSpecificTitles,
                retrievalOrigin,
                similarProductSeed: metaInfo?.similarSeedPrk ?? null,
                classification,
                adminState,
                technicalAttributeMatches: ev.technicalAttributeMatches ?? [],
                missingIdentityEvidence: ev.missingIdentityEvidence ?? [],
                hardContradictions: ev.hardContradictions ?? [],
                candidateInspectionPriority: inspectionRanks.get(prk)?.priority ?? null,
                inspectionCompleted: item.extraction !== "incomplete" && item.extraction !== "unavailable",
                confirmedSellerCount: item.offers.filter((o) => o.torobIdentity?.status === "MATCH_CONFIRMED").length,
                reviewRequiredSellerCount: item.offers.filter((o) => !o.torobIdentity || o.torobIdentity.status === "REVIEW_REQUIRED").length,
                rejectedSellerCount: item.offers.filter((o) => o.torobIdentity?.status === "IDENTITY_MISMATCH").length,
                externalCompetitorCount: ev.uniqueExternalSellerCount,
                reasonForInclusionOrExclusion: ev.selectionReason ?? ev.exclusionReason ??
                    item.result.rejectReason ?? item.result.blockers?.[0] ?? "جزئیات کارت بررسی شد",
                sellerAssessments: item.sellerAssessments,
            });
        }
        for (const r of ranked) {
            const prk = r.candidate.prk;
            if (seen.has(prk))
                continue;
            seen.add(prk);
            const metaInfo = candidates.get(prk);
            const retrievalOrigin = metaInfo?.retrievalOrigin ?? (knownPrkSet.has(prk) ? "known_prk" : "search");
            const { eligibility: elig, priority } = inspectionRanks.get(prk);
            const deferred = confirmedPrks.has(prk);
            const classification = deferred || elig.eligible ? "NOT_YET_INSPECTED" : "CONFIRMED_INCOMPATIBLE";
            const adminState = deferred || elig.eligible ? "discovered_not_inspected" : "confirmed_incompatible";
            diagnostics.push({
                prk,
                canonicalCardTitle: r.candidate.titleFa || r.candidate.titleEn || null,
                sellerSpecificTitles: [],
                retrievalOrigin,
                similarProductSeed: metaInfo?.similarSeedPrk ?? null,
                classification,
                adminState,
                technicalAttributeMatches: elig.matchedTechnicalAttrs,
                missingIdentityEvidence: elig.eligible
                    ? [...new Set([...(r.blockers ?? []), "جزئیات کارت در محدودهٔ فعلی استعلام دریافت نشد"])]
                    : [],
                hardContradictions: elig.hardContradictions,
                candidateInspectionPriority: priority,
                inspectionCompleted: false,
                confirmedSellerCount: 0,
                reviewRequiredSellerCount: 0,
                rejectedSellerCount: 0,
                externalCompetitorCount: 0,
                reasonForInclusionOrExclusion: deferred ? "جزئیات پنل تأییدشده هنوز بررسی نشده است" : elig.reason,
            });
        }
        return diagnostics;
    };
    const trackSearch = (coverage, panelMap) => {
        const diagnostics = buildDiscoveryDiagnostics(panelMap);
        const diagMap = new Map(diagnostics.map((d) => [d.prk, d]));
        search.candidates = ranked.map((result) => {
            const metaEntry = candidates.get(result.candidate.prk);
            const observations = metaEntry?.observations ?? [];
            const item = inspected.find((entry) => entry.result.candidate.prk === result.candidate.prk);
            const { eligibility, priority } = inspectionRanks.get(result.candidate.prk);
            const trace = candidateTrace(result, item?.extraction ?? "not_requested", observations.map(({ query }) => query), priority);
            if (!item && confirmedPrks.has(result.candidate.prk)) {
                trace.status = "EXTRACTION_INCOMPLETE";
                trace.reasons = ["جزئیات پنل تأییدشده هنوز بررسی نشده است"];
            }
            else if (!item && !eligibility.eligible) {
                trace.status = "IDENTITY_MISMATCH";
                trace.reasons = [...new Set([eligibility.reason, ...trace.reasons])].slice(0, 10);
            }
            const diag = diagMap.get(result.candidate.prk);
            if (metaEntry) {
                trace.retrievalOrigin = metaEntry.retrievalOrigin;
                trace.similarProductSeed = metaEntry.similarSeedPrk;
            }
            if (diag)
                trace.classification = diag.classification;
            if (item) {
                const { status, reasons, titleFa, titleEn, specs, imageUrls } = candidateTrace(item.result, item.extraction, []);
                trace.inspection = { status, reasons, titleFa, titleEn, specs, imageUrls, origin: item.read.origin };
                trace.detailSpecs = item.read.data?.specs;
            }
            return { ...trace, observations };
        });
        for (const item of inspected) {
            if (!candidates.has(item.result.candidate.prk)) {
                const diag = diagMap.get(item.result.candidate.prk);
                search.candidates.push({
                    ...candidateTrace(item.result, item.extraction, [], inspectionRanks.get(item.result.candidate.prk)?.priority),
                    origin: item.read.origin,
                    detailSpecs: item.read.data?.specs,
                    retrievalOrigin: knownPrkSet.has(item.result.candidate.prk) ? "known_prk" : "direct_prk",
                    ...(diag ? { classification: diag.classification } : {}),
                });
            }
        }
        const eligible = ranked.filter(({ candidate }) => inspectionRanks.get(candidate.prk)?.eligibility.eligible);
        search.accepted = eligible.filter((result) => result.status === "MATCH_CONFIRMED").length;
        search.eligible = eligible.length;
        if (coverage)
            search.coverage = coverage;
        search.discoveryDiagnostics = diagnostics;
        return search.queries.length || diagnostics.length ? search : undefined;
    };
    const meta = () => ({
        via: options.via,
        searchQueries: search.queries.map(({ query, mapped, issue }) => ({ query, cards: mapped, ...(issue ? { error: issue } : {}) })),
        ...(aiIdentityCheck ? { aiIdentityCheck } : {}),
    });
    const missingConfirmed = () => confirmed.filter(({ prk }) => !inspected.some((item) => item.result.candidate.prk === prk && !item.read.blocked && !item.read.challenged &&
        (item.extraction === "extracted" || item.extraction === "empty")));
    const metrics = (coverage) => ({
        discoveryPath: fast ? "fast_known_prks" : "deep_discovery",
        discoveryPathReason,
        stoppingReason: coverage.stoppingReason,
        budgetExhaustedReason: coverage.budgetExhaustedReason,
        similarProbesExecuted,
        mcpSimilarAttempts,
        mcpSimilarFallbacks,
        newSimilarPrksInspected: [...newSimilarPrks].filter((prk) => inspected.some((item) => item.result.candidate.prk === prk && (item.extraction === "extracted" || item.extraction === "empty") &&
            !item.read.blocked && !item.read.challenged)),
        uniqueConfirmedExternalSellers: coverage.uniqueConfirmedExternalSellers,
        uninspectedDueToBudgetCount: coverage.uninspectedDueToBudgetCount,
        elapsedMs: Math.round(performance.now() - startedAt),
        torobRequests: apiRequestsMade,
        subqCalls: (subqReview?.requests ?? 0) + Number(Boolean(subqBatchIdentity?.evaluatedCount)),
        reusedConfirmedPrks: inspected.filter((item) => confirmedPrks.has(item.result.candidate.prk) &&
            resolveIdentity(item) === "MATCH_CONFIRMED").map((item) => item.result.candidate.prk),
        skippedRejectedPrks: [...skippedRejectedPrks],
        newSimilarPrksFound: [...newSimilarPrks],
        driftFallbackTriggered,
        driftedPrks: [...driftedPrks],
        missingConfirmedPrks: missingConfirmed().map((hint) => hint.prk),
    });
    const finalize = (source) => {
        const report = source.torob;
        const coverage = report.coverage;
        const current = metrics(coverage);
        Object.assign(report, current, { identityFingerprint });
        const { marketCoverageStatus, coverageReasons } = assessMarketCoverage(memory, source, [...knownPrkHints.values()]);
        Object.assign(report, { marketCoverageStatus, coverageReasons });
        Object.assign(coverage, current, { marketCoverageStatus, coverageReasons });
        return source;
    };
    const buildCoverage = (statusOverride, offers, sellerTruncated = false) => {
        const pagesRemaining = [...streamLastPage.values()].filter((s) => s.hasNextPage).length;
        const uninspected = ranked.filter((r) => !inspectedPrks.has(r.candidate.prk));
        const promisingUninspectedCount = uninspected.filter((r) => {
            const metaEntry = candidates.get(r.candidate.prk);
            const p = inspectionRanks.get(r.candidate.prk);
            return p && (p.highAlignment || p.probe || (p.eligibility.eligible && metaEntry?.retrievalOrigin === "similar_products"));
        }).length;
        const evaluatedOffers = offers ?? inspected.flatMap((i) => i.offers);
        // uniqueOffers keeps an online and an in-person row per seller. Count the
        // shop only once across both channels and all compatible selected panels.
        const uniqueConfirmedExternalSellers = (0, listing_1.distinctSellerCount)(evaluatedOffers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED" && !ownShopMatcher(offer) && isUsableSellerRow(offer)));
        const confirmedSellerListings = evaluatedOffers.filter((o) => o.torobIdentity?.status === "MATCH_CONFIRMED").length;
        const reviewRequiredSellerListings = evaluatedOffers.filter((o) => !o.torobIdentity || o.torobIdentity.status === "REVIEW_REQUIRED").length;
        const rejectedSellerListings = evaluatedOffers.filter((o) => o.torobIdentity?.status === "IDENTITY_MISMATCH").length;
        const totalCalls = apiRequestsMade + cacheHits;
        const cacheHitRate = totalCalls > 0 ? Math.round((cacheHits / totalCalls) * 1000) / 1000 : 0;
        const limitations = [];
        const missing = missingConfirmed();
        const deferred = new Set(missing.filter(({ prk }) => !inspectedPrks.has(prk)).map(({ prk }) => prk));
        if (missing.length) {
            limitations.push(`جزئیات ${missing.length} کارت تأییدشده دریافت نشد`);
        }
        for (const { candidate } of uninspected) {
            if (inspectionRanks.get(candidate.prk)?.eligibility.eligible)
                deferred.add(candidate.prk);
        }
        const full = inspectedPrks.size >= budgets.maxDetails;
        if (!accessRestricted && full && deferred.size && budgetExhaustedReason === "none") {
            budgetExhaustedReason = "details_requests";
            stoppingReason = "request_budget";
        }
        const uninspectedDueToBudgetCount = full || budgetExhaustedReason === "details_time" ? deferred.size : 0;
        if (accessRestricted)
            limitations.push("دسترسی به ترب محدود یا با چالش امنیتی متوقف شد");
        if (unavailable)
            limitations.push("بعضی درخواست‌های ترب با قطعی یا عدم دسترسی مواجه شدند");
        if (budgetExhaustedReason !== "none")
            limitations.push(`محدودیت بودجهٔ استعلام (${budgetExhaustedReason}) باعث توقف پیش از پایان کامل شد`);
        if (pagesRemaining > 0)
            limitations.push(`${pagesRemaining} صفحهٔ بعدی جست‌وجو بررسی نشد`);
        if (promisingUninspectedCount > 0)
            limitations.push(`${promisingUninspectedCount} کارت بالقوه مرتبط بدون استعلام جزئیات باقی ماند`);
        if (sellerTruncated)
            limitations.push("فهرست فروشندگان یک یا چند کارت توسط ترب برش خورده است");
        if (searchResponseTruncated)
            limitations.push("تعداد نتایج صفحهٔ جست‌وجو بیش از سقف دریافت در یک صفحه بود");
        let status = statusOverride ?? "complete_within_scope";
        if (!statusOverride) {
            if (accessRestricted || (unavailable && search.queries.length === 0 && !options.prk && !inspected.length)) {
                status = "unavailable";
            }
            else if (budgetExhaustedReason !== "none" ||
                missing.length > 0 ||
                pagesRemaining > 0 ||
                promisingUninspectedCount > 0 ||
                sellerTruncated ||
                searchResponseTruncated ||
                unavailable) {
                status = "partial";
            }
            else if ((search.queries.length === 0 && directLookup) ||
                (reviewRequiredSellerListings > 0 && confirmedSellerListings === 0) ||
                inspected.some((i) => i.extraction === "incomplete" || i.extraction === "unavailable")) {
                status = "uncertain";
            }
            else {
                status = "complete_within_scope";
            }
        }
        return {
            mode,
            status,
            stoppingReason,
            budgetExhaustedReason,
            queriesGenerated: directLookup || fast ? 0 : queryPlan.length,
            queriesExecuted: search.queries.filter((q) => q.rows != null || q.cached).length,
            pagesRequested: search.queries.length,
            pagesRemaining,
            sortModesUsed: [...sortModesUsed],
            categoriesUsed: [...categoriesUsed],
            similarProbesExecuted,
            uniqueConfirmedExternalSellers,
            uninspectedDueToBudgetCount,
            uniquePrksDiscovered: new Set([...candidates.keys(), ...inspectedPrks]).size,
            candidatePrksInspected: inspected.length,
            candidatePrksNotInspected: uninspected.length,
            promisingUninspectedCount,
            sellerListingsExtracted: evaluatedOffers.length,
            confirmedSellerListings,
            reviewRequiredSellerListings,
            rejectedSellerListings,
            apiRequestsMade,
            cacheHits,
            cacheHitRate,
            searchDurationMs,
            verifyDurationMs,
            searchResponseTruncated,
            sellerOffersTruncated: sellerTruncated,
            sourceUnavailable: unavailable,
            accessRestricted,
            limitations,
            // تشخیص‌های یادآور پوشش بازار — هرگز پوشش کامل ترب را بدون شواهد گزارش نمی‌کنیم.
            searchStoppingReason: (searchPhaseStoppingReason ?? stoppingReason),
            detailsStoppingReason: inspected.length > 0 ? stoppingReason : null,
            knownPrksInspected: inspected.filter((i) => knownPrkSet.has(i.result.candidate.prk)).length,
            newPrksInspected: inspected.filter((i) => !knownPrkSet.has(i.result.candidate.prk)).length,
            singleSellerPrksDiscovered: [...candidates.values()].filter((c) => (c.card.sellerCount ?? 1) <= 1).length,
            multiSellerPrksDiscovered: [...candidates.values()].filter((c) => (c.card.sellerCount ?? 1) > 1).length,
            singleSellerPrksInspected: inspected.filter((i) => (i.result.candidate.sellerCount ?? 1) <= 1).length,
            multiSellerPrksInspected: inspected.filter((i) => (i.result.candidate.sellerCount ?? 1) > 1).length,
            estimatedRemainingDiscoveryOpportunity: promisingUninspectedCount + pagesRemaining * ROW_LIMIT,
            yieldContinuationRequestsUsed: continuationRequestsUsed(),
        };
    };
    const fail = (status, reason, extraMeta = {}) => {
        const coverage = buildCoverage(status === "SOURCE_UNAVAILABLE" ? "unavailable" : undefined, []);
        const searchTrace = trackSearch(coverage);
        return finalize({
            source: "torob",
            prk: options.prk,
            offers: [],
            totalSellerCount: 0,
            fetchedAt: options.now,
            ok: false,
            error: reason,
            torob: {
                status,
                reason,
                sellerRows: null,
                reportedSellers: null,
                search: searchTrace,
                coverage,
                torobEvidence: buildIdentityEvidence(),
                rejectedPanelPrks: rejectedBeforeDetails(),
                ...(subqReview ? { subqReview } : {}),
                ...(subqBatchIdentity ? { subqBatchIdentity } : {}),
                ...(searchTrace?.discoveryDiagnostics ? { discoveryDiagnostics: searchTrace.discoveryDiagnostics } : {}),
                ...(status === "IDENTITY_MISMATCH" || status === "REVIEW_REQUIRED" ? { identityStatus: status } : {}),
            },
            meta: { ...meta(), coverage, ...extraMeta },
        });
    };
    const planDiscovery = () => {
        const plan = (0, torob_query_1.buildSearchQueryPlan)(options.productName, options.sku, target.verifiedAliases);
        const inferred = plan.find(q => q.inferredModelVariant)?.inferredModelVariant;
        if (inferred) {
            const existing = plan.find(q => (0, text_1.normalizeText)(q.query) === (0, text_1.normalizeText)(inferred));
            if (existing)
                existing.strategy = "sort_sellers";
            else
                plan.push({ query: inferred, strategy: "sort_sellers", phase: "expand", priority: 97 });
        }
        return plan;
    };
    let queryPlan = planDiscovery();
    let searchRequestsUsed = 0;
    let searchTimeLeft = budgets.searchBudgetMs;
    // ادامهٔ واجدشرط: سهمیهٔ درخواست مازاد بر بودجهٔ پایه که فقط وقتی بازدهٔ PRK تازه ادامه دارد مصرف می‌شود.
    // مصرف واقعیِ استخر همیشه از «searchRequestsUsed − maxSearchRequests» مشتق می‌شود (منبع واحد حقیقت).
    let searchSoftAllowance = 0;
    const continuationRequestsUsed = () => Math.max(0, searchRequestsUsed - budgets.maxSearchRequests);
    const continuationLeft = () => Math.max(0, budgets.searchContinuationRequests - continuationRequestsUsed());
    let searchPhaseStoppingReason = null;
    const isDuplicateSearchFailure = () => {
        if (search.queries.length < 2)
            return false;
        const prev = search.queries[search.queries.length - 1];
        const curr = search.queries[search.queries.length - 2];
        return Boolean(prev.issue && curr.issue && prev.rows == null && curr.rows == null);
    };
    const originRank = (origin) => origin === "direct_prk" ? 4 : origin === "similar_products" ? 3 : origin === "known_prk" || origin === "hybrid_index" ? 2 : 1;
    const ingestCards = (decoded, queryIdx, searchKeyStr, provenance) => {
        let newPrks = 0;
        let newPromising = 0;
        for (const card of decoded.candidates) {
            if (provenance?.retrievalOrigin === "similar_products") {
                if ((fast || directLookup) && knownPrkSet.has(card.prk)) {
                    if (rejectedHints.has(card.prk) && card.prk !== options.prk)
                        skippedRejectedPrks.add(card.prk);
                    continue;
                }
                if (!knownPrkSet.has(card.prk) && !candidates.has(card.prk))
                    newSimilarPrks.add(card.prk);
            }
            const existing = candidates.get(card.prk);
            const titleFa = card.titleFa || null;
            const titleEn = card.titleEn || null;
            const observations = existing?.observations ?? [];
            if (!observations.some((item) => item.query === queryIdx && item.titleFa === titleFa && item.titleEn === titleEn)) {
                observations.push({ query: queryIdx, titleFa, titleEn });
            }
            const searchKeys = existing?.searchKeys ?? new Set();
            searchKeys.add(searchKeyStr);
            const merged = existing ? mergeCards(target, existing.card, card) : card;
            const defaultOrigin = knownPrkHints.has(card.prk) && !knownPrkHints.get(card.prk)?.relationStatus && !confirmedPrks.has(card.prk)
                ? "hybrid_index"
                : knownPrkSet.has(card.prk)
                    ? "known_prk"
                    : "search";
            const incomingOrigin = provenance?.retrievalOrigin ?? defaultOrigin;
            const retrievalOrigin = existing && originRank(existing.retrievalOrigin) > originRank(incomingOrigin)
                ? existing.retrievalOrigin
                : incomingOrigin;
            const similarSeedPrk = existing?.similarSeedPrk ?? provenance?.similarSeedPrk ?? null;
            const metaEntry = { card: merged, observations, searchKeys, retrievalOrigin, similarSeedPrk };
            candidates.set(card.prk, metaEntry);
            if (!existing) {
                newPrks++;
                const scored = (0, matcher_1.evaluateTorobCandidate)(target, merged);
                const p = rankForInspection(scored);
                if (p.highAlignment || p.probe || (p.eligibility.eligible && provenance?.retrievalOrigin === "similar_products")) {
                    newPromising++;
                }
            }
        }
        return { newPrks, newPromising };
    };
    const executeSearchAction = async (action, deadline) => {
        const req = { sort: "popularity", page: 1, ...action.req };
        const key = (0, torob_cache_1.searchCacheKey)(req);
        if (executedKeys.has(key))
            return { newPromising: 0, newPrks: 0 };
        if (searchRequestsUsed >= budgets.maxSearchRequests + searchSoftAllowance) {
            budgetExhaustedReason = "search_requests";
            stoppingReason = "request_budget";
            return { abortedBudget: true, newPromising: 0, newPrks: 0 };
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            budgetExhaustedReason = "search_time";
            stoppingReason = "time_budget";
            search.queries.push({
                query: action.req.query,
                rows: null,
                mapped: 0,
                issue: "search_budget",
                page: action.req.page ?? 1,
                sort: action.req.sort ?? "popularity",
                ...(action.req.category ? { category: action.req.category } : {}),
                strategy: action.strategy,
            });
            return { abortedBudget: true, newPromising: 0, newPrks: 0 };
        }
        executedKeys.add(key);
        executedNormalizedQueries.add((0, text_1.normalizeText)(req.query));
        sortModesUsed.add(req.sort ?? "popularity");
        if (req.category)
            categoriesUsed.add(req.category);
        searchRequestsUsed++;
        const cachedRead = !options.forceDeepDiscovery && options.cache?.getSearch(key, options.now.getTime());
        let read;
        let isCached = false;
        if (cachedRead) {
            read = cachedRead;
            isCached = true;
            cacheHits++;
        }
        else {
            read = await singleFlight("search", key, () => options.search(req, Math.min(remaining, budgets.searchTimeoutMs)))
                .catch(() => ({ unavailable: true, issue: "search_unavailable" }));
        }
        const decoded = read.data === undefined ? null : (0, torob_payload_1.decodeTorobSearch)(read.data, req.limit, req.page ?? 1);
        const issue = read.issue ?? decoded?.issue ?? (!decoded ? "search_schema" : undefined);
        if (!isCached && options.cache && decoded && !issue && !read.blocked && !read.challenged && !read.unavailable) {
            options.cache.setSearch(key, read, decoded.candidates.length === 0, options.now.getTime());
        }
        if (read.blocked || read.challenged) {
            accessRestricted = true;
            stoppingReason = "access_restricted";
            search.queries.push({
                query: req.query,
                rows: decoded?.rows ?? null,
                mapped: decoded?.candidates.length ?? 0,
                issue,
                origin: read.origin,
                page: req.page,
                sort: req.sort,
                ...(req.category ? { category: req.category } : {}),
                strategy: action.strategy,
                cached: isCached,
            });
            return { blocked: true, challenged: read.challenged, newPromising: 0, newPrks: 0 };
        }
        unavailable ||= Boolean(read.unavailable);
        extractionIssue ||= Boolean(decoded?.issue || (issue && !read.unavailable));
        completedSearch ||= decoded?.rows != null;
        if (decoded?.truncated)
            searchResponseTruncated = true;
        const queryIdx = search.queries.length + 1;
        const yieldCounts = decoded ? ingestCards(decoded, queryIdx, action.streamKey) : { newPrks: 0, newPromising: 0 };
        search.queries.push({
            query: req.query,
            rows: decoded?.rows ?? null,
            mapped: decoded?.candidates.length ?? 0,
            issue,
            origin: read.origin,
            page: req.page,
            sort: req.sort,
            ...(req.category ? { category: req.category } : {}),
            strategy: action.strategy,
            hasNextPage: decoded?.hasNextPage,
            totalMatches: decoded?.totalMatches,
            newPrks: yieldCounts.newPrks,
            cached: isCached,
        });
        if (decoded) {
            for (const s of decoded.suggestedQueries)
                observedSuggestedQueries.add(s);
            for (const cat of decoded.suggestedCategories) {
                if (!discoveredCategories.some((existing) => existing.id === cat.id))
                    discoveredCategories.push(cat);
            }
            const prevStream = streamLastPage.get(action.streamKey);
            streamLastPage.set(action.streamKey, {
                page: req.page ?? 1,
                hasNextPage: decoded.hasNextPage,
                query: req.query,
                sort: req.sort,
                category: req.category,
                promisingYield: (prevStream?.promisingYield ?? 0) + yieldCounts.newPromising,
                totalMatches: decoded.totalMatches,
                rows: decoded.rows ?? 0,
            });
        }
        return { decoded: decoded ?? undefined, newPromising: yieldCounts.newPromising, newPrks: yieldCounts.newPrks };
    };
    const recomputeRanking = () => {
        const outcome = (0, matcher_1.selectBestTorobSearchMatch)(target, [...candidates.values()].map(({ card }) => card), options.matchConfig?.minSellerCount);
        ranked = outcome.allRanked;
        explanation = outcome.explanation;
        for (const r of ranked) {
            const p = rankForInspection(r);
            inspectionRanks.set(r.candidate.prk, p);
        }
        return outcome;
    };
    const toAction = (planned) => {
        const sort = planned.strategy === "sort_sellers" ? "sellers" : planned.sort ?? "popularity";
        return {
            req: { query: planned.query, limit: ROW_LIMIT, page: 1, sort },
            strategy: sort === "sellers" ? "sort_sellers" : planned.strategy,
            priority: planned.priority,
            streamKey: `${(0, text_1.normalizeText)(planned.query)}|${sort}|`,
        };
    };
    const expandedSellerStreams = new Set();
    const buildExpansionActions = () => {
        const actions = [];
        const expandExecutedCount = search.queries.filter((q) => q.strategy && ["alternative_wording", "vocabulary_expansion", "broad_fallback"].includes(q.strategy)).length;
        const phase2ExecCount = Math.max(0, search.queries.length - fastQueries.length);
        const paginationExecutedCount = search.queries.filter((q) => q.strategy === "pagination").length;
        // 1. Diversified planned expansion queries (alternative wording, brandless tech, Persian brands).
        let boostedAlt = false;
        let boostedBrand = false;
        for (const planned of queryPlan) {
            const action = toAction(planned);
            if (!executedKeys.has((0, torob_cache_1.searchCacheKey)({ page: 1, sort: "popularity", ...action.req }))) {
                let priority = action.priority;
                if (planned.phase === "expand" && expandExecutedCount === 0 && !boostedAlt && planned.strategy === "alternative_wording") {
                    priority = 94;
                    boostedAlt = true;
                }
                else if (planned.phase === "expand" && !boostedBrand && planned.strategy === "brand" && phase2ExecCount > 0) {
                    priority = 89;
                    boostedBrand = true;
                }
                actions.push({ ...action, priority });
            }
        }
        // 2. Vocabulary expansions from Torob suggestions and high-alignment observed titles + seller listings.
        // واژگان فقط از کارت‌های هویت-سازگار گرفته می‌شود؛ لیستینگ‌های کارت ناسازگار/خانوادهٔ نام‌دارِ متضاد
        // (مثل طرح پرلا) نباید واژگان جستجوی بازارِ هدف را بسازند.
        const vocabEligibleInspected = inspected.filter((item) => !item.result.rejected &&
            item.parentGate !== "PARENT_HARD_CONFLICT" &&
            !(item.parentGate === "PARENT_AMBIGUOUS" && (item.familyMarkers?.length ?? 0) > 0));
        const highAlignTitles = [
            ...ranked
                .filter(({ candidate }) => inspectionRanks.get(candidate.prk)?.highAlignment)
                .slice(0, 6)
                .map((r) => `${r.candidate.titleFa ?? ""} ${r.candidate.titleEn ?? ""}`.trim()),
            ...vocabEligibleInspected.flatMap((item) => item.offers.map((o) => o.listingTitle).filter((t) => Boolean(t))),
        ];
        // واژگان بازار (عنوان‌های فروشنده/کارت‌های هم‌تراز) برای همهٔ محصولات استخراج می‌شود؛ شرط پیشین
        // (stageAEligibleCount <= 2) مجرای «عبارت‌بندی واقعی بازار» را برای کالاهای کددارِ تأییدشده می‌بست.
        // extractVocabularyExpansions خودش با executedNormalizedQueries تکرار را حذف می‌کند.
        const vocabExpansions = (0, torob_query_1.extractVocabularyExpansions)(profile, highAlignTitles, [...observedSuggestedQueries], executedNormalizedQueries, 3, options.matchConfig?.descriptorPolicy);
        for (const planned of vocabExpansions) {
            const action = toAction(planned);
            if (!executedKeys.has((0, torob_cache_1.searchCacheKey)({ page: 1, sort: "popularity", ...action.req }))) {
                actions.push(action);
            }
        }
        // 3. Selective page-2/3 retrieval balanced against query & sort diversity.
        const paginatable = [...streamLastPage.entries()]
            .filter(([, stream]) => stream.hasNextPage && stream.page < budgets.maxPagesPerQuery)
            .sort((a, b) => b[1].promisingYield - a[1].promisingYield || (b[1].totalMatches ?? 0) - (a[1].totalMatches ?? 0));
        // تا ۳ جریانِ صفحه‌بندی‌پذیر با بیشترین بازده در هر موج؛ انتخاب صفحات بازده‌محور است نه ترتیبی.
        paginatable.slice(0, 3).forEach(([streamKey, stream], idx) => {
            const nextPage = stream.page + 1;
            const req = { query: stream.query, limit: ROW_LIMIT, page: nextPage, sort: stream.sort ?? "popularity", category: stream.category };
            if (!executedKeys.has((0, torob_cache_1.searchCacheKey)(req))) {
                const yieldBoost = Math.min(1, stream.promisingYield);
                const basePrio = nextPage === 2 && idx === 0 && paginationExecutedCount === 0
                    ? 91
                    : nextPage === 2
                        ? Math.max(76, 85 - paginationExecutedCount * 4)
                        : Math.max(70, (mode === "extended" ? 82 : 74) - paginationExecutedCount * 3);
                const lowYieldPenalty = nextPage > 2 && stream.promisingYield === 0 ? 6 : 0;
                actions.push({ req, strategy: "pagination", priority: basePrio + yieldBoost - lowYieldPenalty, streamKey });
            }
        });
        // 4. Count overflow lookups separately from precise model searches, across all waves.
        const richStreams = [...streamLastPage.values()]
            .filter((s) => (s.sort ?? "popularity") === "popularity" && !s.category &&
            (s.page > 1 || s.hasNextPage || (s.totalMatches ?? 0) > ROW_LIMIT || s.rows >= ROW_LIMIT))
            .sort((a, b) => b.promisingYield - a.promisingYield);
        let sellerSlots = Math.min(2 - expandedSellerStreams.size, budgets.maxSearchRequests - searchRequestsUsed);
        for (const { query } of richStreams) {
            if (sellerSlots <= 0)
                break;
            const action = toAction({ query, strategy: "sort_sellers", phase: "expand", priority: sellerSlots === 2 ? 93 : 89 });
            if (executedKeys.has((0, torob_cache_1.searchCacheKey)(action.req)) || actions.some(a => a.streamKey === action.streamKey))
                continue;
            actions.push(action);
            sellerSlots--;
        }
        if (richStreams.length) {
            const { query } = richStreams[0];
            const req = { query, limit: ROW_LIMIT, page: 1, sort: "price" };
            if (!executedKeys.has((0, torob_cache_1.searchCacheKey)(req))) {
                actions.push({ req, strategy: "sort_price", priority: 82, streamKey: `${(0, text_1.normalizeText)(query)}|price|` });
            }
        }
        // 5. Category-restricted search when unfiltered broad searches suffer heavy class/off-domain noise.
        if (discoveredCategories.length && ranked.length >= 10) {
            const classMismatchCount = ranked.filter((r) => (targetTitle.head && r.parsed?.head && r.parsed.head.cls !== targetTitle.head.cls) ||
                (targetTitle.head && !r.parsed?.head && r.rejected)).length;
            if (classMismatchCount >= 4 && classMismatchCount / ranked.length >= 0.35) {
                const bestCat = discoveredCategories.find((c) => {
                    const catParsed = (0, parse_1.parseTitle)(c.title);
                    return !targetTitle.head || !catParsed.head || catParsed.head.cls === targetTitle.head.cls;
                }) ?? discoveredCategories[0];
                const baseQuery = queryPlan[1]?.query ?? queryPlan[0]?.query;
                if (bestCat && baseQuery) {
                    const req = { query: baseQuery, limit: ROW_LIMIT, page: 1, sort: "popularity", category: bestCat.id };
                    if (!executedKeys.has((0, torob_cache_1.searchCacheKey)(req))) {
                        actions.push({ req, strategy: "category", priority: 95, streamKey: `${(0, text_1.normalizeText)(baseQuery)}|popularity|${bestCat.id}` });
                    }
                }
            }
        }
        return actions.sort((a, b) => b.priority - a.priority);
    };
    let fastIdx = 0;
    const fastQueries = queryPlan.filter(q => q.phase === "fast");
    // Only tier variants must survive an otherwise conclusive fast search.
    const pendingTierVariant = () => Boolean(profile.parsed.features.tier?.length) &&
        queryPlan.some(q => q.phase === "expand" && q.strategy === "sort_sellers" &&
            !executedKeys.has((0, torob_cache_1.searchCacheKey)(toAction(q).req)));
    const runSearchPhase = async (allowEarlyConsolidationStop) => {
        const searchStart = Date.now();
        const deadline = searchStart + searchTimeLeft;
        try {
            // Preserve one request for similar_products as soon as we have a plausible seed.
            const searchSlots = () => {
                const reserve = options.similar && !similarProbesExecuted &&
                    (confirmed.length || ranked.some((r) => !r.rejected && inspectionRanks.get(r.candidate.prk)?.eligibility.eligible));
                return budgets.maxSearchRequests + budgets.searchContinuationRequests - searchRequestsUsed - Number(Boolean(reserve));
            };
            // Phase 1: Fast discovery.
            while (fastIdx < fastQueries.length && searchSlots() > 0 && budgets.searchConcurrency > 0) {
                // When a previous request failed with a transient error and no results were returned yet,
                // execute sequentially to avoid fanning out into an unavailable endpoint.
                const lastFailed = search.queries.length > 0 && search.queries[search.queries.length - 1].rows == null;
                const waveSize = (allowEarlyConsolidationStop || lastFailed || candidates.size === 0)
                    ? 1
                    : Math.min(budgets.searchConcurrency, fastQueries.length - fastIdx, searchSlots());
                const batch = fastQueries.slice(fastIdx, fastIdx + waveSize).map(toAction);
                fastIdx += waveSize;
                const outcomes = await Promise.all(batch.map((action) => executeSearchAction(action, deadline)));
                const blocked = outcomes.find((o) => o.blocked);
                if (blocked)
                    return fail("SOURCE_UNAVAILABLE", "ترب دسترسی جستجو را محدود کرده است", { challenged: blocked.challenged, accessRestricted: true });
                const bestOutcome = recomputeRanking();
                if (outcomes.some((o) => o.abortedBudget))
                    break;
                // کف اکتشاف: توقف زودهنگام «confirmed_consolidated» فقط پس از اجرای حداقل ۳ کوئری سریع (یا همهٔ
                // کوئری‌های سریعِ کوتاه) مجاز است؛ یافتن یک کارت تلفیقی معتبر، اثباتِ کامل بودن پوشش بازار نیست.
                const minExecutedFastQueries = Math.min(3, fastQueries.length);
                if (allowEarlyConsolidationStop && mode === "interactive" && bestOutcome.confident && bestOutcome.best &&
                    fastIdx >= minExecutedFastQueries) {
                    const bestCard = bestOutcome.best.candidate;
                    const bestCodeRel = bestOutcome.best.codeRelation;
                    const bestHint = knownPrkHints.get(bestCard.prk);
                    const knownSelfOnly = Boolean(bestHint && bestHint.ownStorePresent && (bestHint.externalCompetitorCount ?? 0) === 0);
                    const otherPromising = ranked.some((r) => {
                        return r.candidate.prk !== bestCard.prk && inspectionRanks.get(r.candidate.prk)?.eligibility.eligible;
                    });
                    const lastDecoded = outcomes.find((o) => o.decoded)?.decoded;
                    const hasExpansionSignals = Boolean(options.matchConfig?.preferBroadDiscovery) ||
                        knownSelfOnly ||
                        (bestCard.sellerCount ?? 1) <= 3 ||
                        otherPromising ||
                        Boolean(lastDecoded?.hasNextPage) ||
                        (lastDecoded?.rows ?? 0) >= ROW_LIMIT ||
                        (bestCodeRel !== "equal" && bestCodeRel !== "alias");
                    if (!hasExpansionSignals && !pendingTierVariant()) {
                        stoppingReason = "confirmed_consolidated";
                        return undefined;
                    }
                }
                if (isDuplicateSearchFailure() && candidates.size === 0 && fastIdx >= fastQueries.length)
                    break;
            }
            // Phase 2: Selective adaptive expansion when signals show additional PRKs may exist.
            const bestOutcome = recomputeRanking();
            const eligibleCards = ranked.filter(({ candidate }) => inspectionRanks.get(candidate.prk)?.eligibility.eligible);
            const confirmedCards = eligibleCards.filter((r) => r.status === "MATCH_CONFIRMED");
            const fragmentedConfirmed = confirmedCards.some((r) => (r.candidate.sellerCount ?? 1) <= 2 ||
                Boolean(knownPrkHints.get(r.candidate.prk)?.ownStorePresent && (knownPrkHints.get(r.candidate.prk)?.externalCompetitorCount ?? 0) === 0));
            const needsExpansion = budgetExhaustedReason === "none" &&
                (codeless || pendingTierVariant() ||
                    mode === "extended" ||
                    Boolean(options.matchConfig?.preferBroadDiscovery) ||
                    !bestOutcome.confident ||
                    fragmentedConfirmed ||
                    eligibleCards.some((r) => !r.rejected && r.status !== "MATCH_CONFIRMED") ||
                    [...streamLastPage.values()].some((s) => s.hasNextPage));
            if (!needsExpansion)
                return undefined;
            // (حذف بازگشت زودهنگام پیشین) — ورود فاز ۲ فقط با گیت needsExpansion کنترل می‌شود؛ صف خالی خودش
            // در گارد while تمام می‌شود، بنابراین بازار چند-لیستینگیِ کارهای کددار هم فرصت گسترش می‌یابد.
            let zeroGainStreak = 0;
            const triedStrategies = new Set();
            const noConfirmedYet = confirmedCards.length === 0;
            const fragmentedCandidateSignal = confirmedCards.some((r) => (r.candidate.sellerCount ?? 1) <= 2);
            const similarSlotsWanted = (inspected.length === 0 &&
                !directLookup &&
                options.similar &&
                budgets.maxSearchRequests >= 8 &&
                similarProbesExecuted === 0 &&
                (codeless || fragmentedCandidateSignal || noConfirmedYet))
                ? (fastQueries.length <= 4 && (codeless || noConfirmedYet || mode === "extended") ? 2 : 1)
                : 0;
            const reserveSimilarSearchSlot = similarSlotsWanted > 0;
            const loopSearchCap = Math.max(fastQueries.length, budgets.maxSearchRequests - similarSlotsWanted);
            // ادامهٔ محدود واجدشرط: بودجهٔ پایه تمام شده ولی هنوز صفحهٔ کاوش‌نشده/کاندید امیدبخش مانده → تا سقف
            // ۲/۳ استخر continuation ادامه می‌دهیم؛ نخستین موجِ بدون PRK تازه آن را می‌بندد. ۱/۳ باقی استخر
            // برای پروب‌های similar و واژگان فروشنده محفوظ است (بدون خزندگی بی‌کران و بدون تغییر دروازه‌های هویت).
            const continuationCapPhase2 = Math.max(1, Math.floor(budgets.searchContinuationRequests * 2 / 3));
            const continuationEligible = () => ranked.some((r) => !inspectedPrks.has(r.candidate.prk) && inspectionRanks.get(r.candidate.prk)?.eligibility.eligible &&
                (r.status === "REVIEW_REQUIRED" || (!r.rejected && (r.candidate.sellerCount ?? 1) <= 1))) ||
                [...streamLastPage.values()].some((s) => s.hasNextPage);
            const effectiveSearchCap = Math.max(loopSearchCap, budgets.maxSearchRequests + continuationCapPhase2);
            searchSoftAllowance = budgets.searchContinuationRequests;
            while (budgetExhaustedReason === "none" && searchRequestsUsed < effectiveSearchCap && deadline - Date.now() > 0 &&
                budgets.searchConcurrency > 0 && searchSlots() > 0) {
                const queue = buildExpansionActions();
                if (!queue.length)
                    break;
                const inContinuationZone = searchRequestsUsed >= loopSearchCap;
                if (inContinuationZone && !continuationEligible())
                    break;
                const capNow = inContinuationZone ? effectiveSearchCap : loopSearchCap;
                const batch = queue.slice(0, Math.min(budgets.searchConcurrency, capNow - searchRequestsUsed, searchSlots()));
                const outcomes = await Promise.all(batch.map((action) => executeSearchAction(action, deadline)));
                const blocked = outcomes.find((o) => o.blocked);
                if (blocked)
                    return fail("SOURCE_UNAVAILABLE", "ترب دسترسی جستجو را محدود کرده است", { challenged: blocked.challenged, accessRestricted: true });
                recomputeRanking();
                if (outcomes.some((o) => o.abortedBudget))
                    break;
                for (const action of batch) {
                    triedStrategies.add(action.strategy);
                    if (action.strategy === "sort_sellers" && streamLastPage.has(`${(0, text_1.normalizeText)(action.req.query)}|popularity|`)) {
                        expandedSellerStreams.add(action.streamKey);
                    }
                }
                // متریک plateau بر پایهٔ بازده واقعی: PRKهای یکتای تازه + کاندیدهای امیدبخش؛ کشف PRK تازهٔ
                // کم‌اولویت، موج را «بی‌بازده» نمی‌شمارد و گسترشِ زنده را نمی‌کُشد. در ناحیهٔ continuation،
                // نخستین موج بدون PRK تازه پایان ادامه است.
                const gainedNewPrks = outcomes.reduce((sum, o) => sum + o.newPrks, 0);
                const gainedPromising = outcomes.reduce((sum, o) => sum + o.newPromising, 0);
                if (inContinuationZone && gainedNewPrks === 0)
                    break;
                if (gainedPromising === 0 && gainedNewPrks === 0) {
                    zeroGainStreak++;
                    const moreDiverseLeft = queue.slice(batch.length).some((a) => !triedStrategies.has(a.strategy));
                    if (zeroGainStreak >= 2 && !moreDiverseLeft) {
                        stoppingReason = "plateau";
                        break;
                    }
                }
                else {
                    zeroGainStreak = 0;
                }
            }
            if (!reserveSimilarSearchSlot && searchRequestsUsed >= budgets.maxSearchRequests && budgetExhaustedReason === "none") {
                // Only mark request_budget exhausted if expansion actions still remain.
                if (buildExpansionActions().length > 0) {
                    budgetExhaustedReason = "search_requests";
                    stoppingReason = "request_budget";
                }
            }
        }
        finally {
            const elapsed = Date.now() - searchStart;
            searchDurationMs += elapsed;
            searchTimeLeft = Math.max(0, searchTimeLeft - elapsed);
            // علت توقف فاز جستجو جدا از علت توقف بازرسی ثبت می‌شود (بازرسی علت را بازنویسی نمی‌کند).
            searchPhaseStoppingReason = stoppingReason;
        }
        return undefined;
    };
    if (!directLookup && !fast) {
        const searchFailure = await runSearchPhase(!codeless);
        if (searchFailure)
            return searchFailure;
    }
    const blockedByKnownPrkHint = (prk) => {
        if (!rejectedHints.has(prk) || isDirectOrAdminConfirmed(prk))
            return false;
        const hint = knownPrkHints.get(prk);
        // Re-score database rejections without the old price. New titles or improved parsing
        // can justify reinspection, but historical labels alone cannot restore identity.
        if (!fast && hint.relationStatus === "rejected") {
            const observed = candidates.get(prk)?.card;
            const cached = { prk, titleFa: hint.title ?? "", titleEn: hint.titleEn, specs: hint.specs };
            const card = observed?.titleFa || observed?.titleEn ? observed : cached;
            const sameTitle = (0, text_1.normalizeText)(card.titleFa) === (0, text_1.normalizeText)(cached.titleFa) &&
                (0, text_1.normalizeText)(card.titleEn) === (0, text_1.normalizeText)(cached.titleEn);
            const result = (0, matcher_1.evaluateTorobCandidate)(target, { ...card, specs: sameTitle ? cached.specs : card.specs, priceToman: null });
            if (!result.hasConflict && !(0, torob_identity_1.panelIdentityVeto)(target, targetTitle, result) &&
                (result.status === "MATCH_CONFIRMED" || result.supportsSubqApproval)) {
                skippedRejectedPrks.delete(prk);
                return false;
            }
        }
        skippedRejectedPrks.add(prk);
        return true;
    };
    const canReserve = Boolean(options.similar && budgets.maxSearchRequests > 0 && budgets.searchConcurrency > 0 &&
        budgets.maxDetails >= 2);
    const fullConfirmedSet = canReserve && budgets.maxDetails >= 6 && confirmed.length >= budgets.maxDetails;
    const strongSimilar = (result) => newSimilarPrks.has(result.candidate.prk) &&
        inspectionRanks.get(result.candidate.prk)?.eligibility.eligible && !result.rejected &&
        (result.status === "MATCH_CONFIRMED" || result.supportsSubqApproval);
    const byIdentityAndCapacity = (a, b) => {
        const left = inspectionRanks.get(a.prk);
        const right = inspectionRanks.get(b.prk);
        return Number(right.strongIdentity) - Number(left.strongIdentity) ||
            right.sellers - left.sellers || right.priority - left.priority;
    };
    const buildInspectionOrder = ({ detailCap = budgets.maxDetails, similarOnly = false } = {}) => {
        if (directLookup && options.prk && !inspectedPrks.has(options.prk)) {
            return {
                cards: [{ prk: options.prk, titleFa: "", detailsUrl: options.detailsUrl },
                    ...confirmed.filter(({ prk }) => prk !== options.prk).map(({ prk }) => ({ prk, titleFa: "" }))].slice(0, detailCap),
                hasHighPriorityLeft: () => true,
            };
        }
        if (fast || directLookup || (fullConfirmedSet && similarOnly)) {
            const limit = Math.min(preCoverage === "SUFFICIENT" ? 2 : 3, Math.max(0, budgets.maxDetails - inspected.length));
            const cards = ranked.filter((r) => newSimilarPrks.has(r.candidate.prk) && !inspectedPrks.has(r.candidate.prk) &&
                inspectionRanks.get(r.candidate.prk)?.eligibility.eligible && (!fullConfirmedSet || strongSimilar(r)))
                .sort((a, b) => byIdentityAndCapacity(a.candidate, b.candidate))
                .slice(0, limit).map((result) => result.candidate);
            return { cards, hasHighPriorityLeft: () => true };
        }
        const scored = ranked
            .flatMap((result) => {
            const { prk } = result.candidate;
            if (inspectedPrks.has(prk) || blockedByKnownPrkHint(prk))
                return [];
            const rank = inspectionRanks.get(prk);
            if (similarOnly && !candidates.get(prk)?.similarSeedPrk)
                return [];
            return rank?.eligibility.eligible ? [{ result, ...rank }] : [];
        })
            .sort((a, b) => byIdentityAndCapacity(a.result.candidate, b.result.candidate));
        const picked = new Set();
        const shortlist = [];
        const bucketCounts = new Map();
        const coveredStreams = new Set();
        const addCard = (card, respectBucket) => {
            if (picked.has(card.prk))
                return false;
            const bucket = titleBucketKey(card);
            const count = bucketCounts.get(bucket) ?? 0;
            if (respectBucket && count >= budgets.maxPerTitleBucket)
                return false;
            picked.add(card.prk);
            bucketCounts.set(bucket, count + 1);
            shortlist.push(card);
            const streams = candidates.get(card.prk)?.searchKeys;
            if (streams) {
                for (const s of streams)
                    coveredStreams.add(s);
            }
            return true;
        };
        // Revalidate confirmed links by PRK even when a search title conflicts.
        // Only live details can establish drift. Never borrow the historical title.
        const pending = confirmed.filter(({ prk }) => !inspectedPrks.has(prk))
            .map(hint => ({ hint, ...inspectionMarketSignals(candidates.get(hint.prk)?.card, hint, ownShopMatcher) }))
            .sort((a, b) => priority(b.hint) - priority(a.hint) || b.bonus - a.bonus || b.sellers - a.sellers);
        const remaining = Math.max(0, detailCap - inspected.length);
        for (const { hint, sellers } of pending) {
            const { prk } = hint;
            if (shortlist.length === remaining - 1 && sellers === 1 && !protectedLink(hint)) {
                const consolidated = scored.find((item) => item.strongIdentity && item.marketPriority &&
                    item.sellers >= 4 && !confirmedPrks.has(item.result.candidate.prk));
                if (consolidated)
                    addCard(consolidated.result.candidate, false);
            }
            addCard({ prk, titleFa: "", detailsUrl: prk === options.cachedPrk ? options.detailsUrl : null }, false);
        }
        const preferenceSlotCap = Math.max(1, Math.ceil(detailCap / 2));
        const knownAlreadyInspected = [...inspectedPrks].filter((prk) => knownPrkSet.has(prk)).length;
        const freshAlreadyInspected = inspectedPrks.size - knownAlreadyInspected;
        // Rank credible hints alongside fresh cards, including hints absent from today's search.
        const preferred = new Map();
        for (const prk of knownPrkSet) {
            if (similarOnly && !candidates.get(prk)?.similarSeedPrk)
                continue;
            if (picked.has(prk) || inspectedPrks.has(prk) || blockedByKnownPrkHint(prk))
                continue;
            const current = candidates.get(prk)?.card;
            const hint = knownPrkHints.get(prk);
            const hintTitle = hint?.title ?? "";
            if (!current && !(0, text_1.normalizeText)(hintTitle) && !(0, text_1.normalizeText)(hint?.titleEn) && !isDirectOrAdminConfirmed(prk))
                continue;
            const known = current ?? { prk, titleFa: hintTitle, titleEn: hint?.titleEn, specs: hint?.specs };
            if (!canInspect(known)) {
                if (!isDirectOrAdminConfirmed(prk))
                    skippedRejectedPrks.add(prk);
                continue;
            }
            skippedRejectedPrks.delete(prk);
            if (inspectionRanks.get(prk)?.preferKnown)
                preferred.set(prk, known);
        }
        for (const item of scored) {
            const similarMarket = similarOnly && item.strongIdentity && item.sellers >= 2;
            if (!picked.has(item.result.candidate.prk) && (item.result.status === "MATCH_CONFIRMED" || item.marketPriority || similarMarket)) {
                preferred.set(item.result.candidate.prk, item.result.candidate);
            }
        }
        // 2. Reserve space before admitting preferred cards. A hint absent from search
        // has no overflow pass, whereas live cards can still enter through passes 4–6.
        const rankedPreferred = [...preferred.values()].sort(byIdentityAndCapacity);
        const probes = scored.filter(({ probe, priority, result }) => probe && priority >= 115 && !picked.has(result.candidate.prk) && !preferred.has(result.candidate.prk));
        const open = Math.max(0, remaining - shortlist.length);
        const probeSlots = Math.min(2, probes.length, Math.max(0, open - Number(preferred.size > 0)));
        const preferredLimit = remaining - probeSlots;
        const knownPending = shortlist.filter(({ prk }) => knownPrkSet.has(prk)).length;
        let knownSlots = preferenceSlotCap - knownAlreadyInspected - knownPending;
        let freshSlots = preferenceSlotCap - freshAlreadyInspected - (shortlist.length - knownPending);
        let reservedHints = Math.min(Math.max(0, knownSlots), rankedPreferred.filter(card => !candidates.has(card.prk)).length);
        for (const card of rankedPreferred) {
            if (shortlist.length >= preferredLimit)
                break;
            const live = candidates.has(card.prk);
            if (live && preferredLimit - shortlist.length <= reservedHints)
                continue;
            if (knownPrkSet.has(card.prk)) {
                if (knownSlots <= (live ? reservedHints : 0))
                    continue;
                if (addCard(card, false)) {
                    knownSlots--;
                    if (!live)
                        reservedHints--;
                }
            }
            else if (freshSlots > 0 || inspectionRanks.get(card.prk).sellers >= 2) {
                // Consolidated panels can use spare capacity but never a reserved hint or probe.
                if (addCard(card, false))
                    freshSlots--;
            }
        }
        // 3. Reserve up to 2 probe slots for high-relevance quantity-label / seller-evidence probes.
        for (const item of probes.slice(0, probeSlots))
            addCard(item.result.candidate, false);
        // Capacity order no longer implies that the first unpicked card has the highest score.
        const bestRemainingPriority = () => scored.reduce((best, item) => item.highAlignment && !picked.has(item.result.candidate.prk) ? Math.max(best, item.priority) : best, 0);
        // 4a. Top-tier high-alignment candidates within 22 pts of best remaining so far-weaker stream outliers don't jump ahead.
        const topUnpickedHigh = bestRemainingPriority();
        for (const item of scored) {
            if (item.highAlignment && item.priority >= topUnpickedHigh - 22) {
                addCard(item.result.candidate, true);
            }
        }
        // 4b. Query-diversity pass: ensure strong remaining candidates across uncovered search/page/sort streams get represented.
        const topDiverseBase = bestRemainingPriority();
        for (const item of scored) {
            if (!item.highAlignment || item.priority < topDiverseBase - 35)
                continue;
            const streams = candidates.get(item.result.candidate.prk)?.searchKeys;
            if (streams && [...streams].some((s) => !coveredStreams.has(s))) {
                addCard(item.result.candidate, true);
            }
        }
        // 5. Remaining high-alignment and reviewable candidates respecting duplicate-title diversity cap.
        for (const item of scored)
            addCard(item.result.candidate, true);
        // 6. Overflow pass only if space remains after diverse pass.
        for (const item of scored)
            addCard(item.result.candidate, false);
        const highPriorityPrks = new Set(scored.filter((s) => s.result.status === "MATCH_CONFIRMED" || (s.probe && s.priority >= 115) || s.highAlignment || s.preferKnown || s.marketPriority)
            .map((s) => s.result.candidate.prk));
        for (const card of shortlist) {
            if ((inspectionRanks.get(card.prk)?.sellers ?? 0) >= 2)
                highPriorityPrks.add(card.prk);
        }
        return {
            cards: shortlist.slice(0, remaining),
            hasHighPriorityLeft: (doneSet) => [...highPriorityPrks].some((prk) => !doneSet.has(prk)),
        };
    };
    const reserveDetailSlotForSimilar = fullConfirmedSet ||
        (canReserve && !fast && !directLookup && confirmed.length < budgets.maxDetails - 1);
    const reserveDetailCount = fullConfirmedSet ? 1 : reserveDetailSlotForSimilar ? (budgets.maxDetails >= 8 ? 2 : 1) : 0;
    const initialCap = Math.max(1, budgets.maxDetails - reserveDetailCount);
    const confirmedCards = confirmed.map(({ prk }) => ({
        prk, titleFa: "", detailsUrl: prk === (options.prk ?? options.cachedPrk) ? options.detailsUrl : null,
    }));
    const initialPlan = fast
        ? { cards: confirmedCards.slice(0, initialCap), hasHighPriorityLeft: () => true }
        : buildInspectionOrder({ detailCap: initialCap });
    if (!initialPlan.cards.length) {
        if (extractionIssue)
            return fail("EXTRACTION_INCOMPLETE", "ساختار بعضی پاسخ‌ها یا شناسه‌های کارت ترب قابل استخراج نبود");
        if (!completedSearch && unavailable)
            return fail("SOURCE_UNAVAILABLE", "پاسخی از جستجوی ترب دریافت نشد");
        if (ranked.length && !search.queries.some(({ issue }) => issue)) {
            const reason = inspectionRanks.get(ranked[0].candidate.prk)?.eligibility.reason ?? explanation;
            return fail("IDENTITY_MISMATCH", reason, { rejectedInSearch: true });
        }
        return fail("REVIEW_REQUIRED", "کارت قابل بررسی در محدودهٔ جستجوی انجام‌شده پیدا نشد");
    }
    const verifyStart = Date.now();
    const detailsDeadline = verifyStart + budgets.detailsBudgetMs;
    const inspectOne = async (card) => {
        if (inspectedPrks.has(card.prk) || (!confirmedPrks.has(card.prk) && !isDirectOrAdminConfirmed(card.prk) && !canInspect(card)))
            return undefined;
        const remaining = detailsDeadline - Date.now();
        if (remaining <= 0) {
            if (budgetExhaustedReason === "none")
                budgetExhaustedReason = "details_time";
            stoppingReason = "time_budget";
            return undefined;
        }
        if (inspectedPrks.size >= budgets.maxDetails) {
            if (budgetExhaustedReason === "none")
                budgetExhaustedReason = "details_requests";
            stoppingReason = "request_budget";
            return undefined;
        }
        inspectedPrks.add(card.prk);
        const cacheKey = (0, torob_cache_1.detailsCacheKey)(card);
        const cachedDetail = !fast && !options.forceDeepDiscovery && !confirmedPrks.has(card.prk) &&
            options.cache?.getDetails(cacheKey, options.now.getTime());
        let read;
        if (cachedDetail) {
            read = cachedDetail;
            cacheHits++;
        }
        else {
            read = await singleFlight("details", cacheKey, () => options.details(card, Math.min(remaining, budgets.detailsTimeoutMs)))
                .catch(() => ({ unavailable: true, issue: "details_unavailable" }));
            if (options.cache && !read.blocked && !read.challenged && !read.unavailable && !read.issue && read.data) {
                options.cache.setDetails(cacheKey, read, options.now.getTime());
            }
        }
        const item = inspectDetails(target, targetTitle, card, read, options.confirmation, candidates.get(card.prk)?.observations);
        const hint = knownPrkHints.get(card.prk);
        if (hint && confirmedPrks.has(card.prk) && !read.blocked && !read.challenged) {
            const drift = identityDrift(target, targetTitle, hint, item);
            if (drift) {
                driftedPrks.add(card.prk);
                if (resolveIdentity(item) !== "IDENTITY_MISMATCH")
                    reviewInspectedPanel(item, target, drift);
            }
            else if (!identityChanged && fresh(hint) && item.origin === "product_details" && item.result.supportsSubqApproval &&
                resolveIdentity(item) === "REVIEW_REQUIRED" && !item.result.hasConflict &&
                item.subqCorroboratableOffers.length && item.sellerAssessments.every((a) => !a.conflictingAttributes.length) &&
                (0, text_1.normalizeText)(hint.title) === (0, text_1.normalizeText)(read.data?.titleFa) &&
                (0, text_1.normalizeText)(hint.titleEn) === (0, text_1.normalizeText)(read.data?.titleEn)) {
                confirmCorroboratedPanel(item, asConfirmedIdentity(item.result), "هویت تأییدشده با عنوان و شواهد مستقل فروشنده هم‌خوان است");
            }
        }
        inspected.push(item);
        return item;
    };
    const verifiedOffers = (item) => resolveIdentity(item) === "MATCH_CONFIRMED" && item.extraction === "extracted"
        ? item.offers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED")
        : [];
    const inspectShortlist = async (plan) => {
        if (budgets.detailsConcurrency <= 0 || accessRestricted)
            return;
        let lowTierNoGainBatches = 0;
        for (let i = 0; i < plan.cards.length; i += budgets.detailsConcurrency) {
            if (accessRestricted)
                break;
            if (inspected.length >= budgets.maxDetails || detailsDeadline - Date.now() <= 0) {
                if (detailsDeadline - Date.now() <= 0 && budgetExhaustedReason === "none") {
                    budgetExhaustedReason = "details_time";
                    stoppingReason = "time_budget";
                }
                else if (inspected.length >= budgets.maxDetails && budgetExhaustedReason === "none") {
                    budgetExhaustedReason = "details_requests";
                    stoppingReason = "request_budget";
                }
                break;
            }
            const batchCards = plan.cards.slice(i, i + Math.min(budgets.detailsConcurrency, budgets.maxDetails - inspected.length));
            const results = (await Promise.all(batchCards.map(inspectOne))).filter((x) => Boolean(x));
            if (results.some((item) => item.read.blocked || item.read.challenged)) {
                accessRestricted = true;
                stoppingReason = "access_restricted";
                break;
            }
            if (!results.length)
                break;
            const anyConfirmedExternalOffers = inspected.some((item) => verifiedExternalOffers(item).length > 0);
            const batchYieldedRelevant = results.some((item) => verifiedExternalOffers(item).length > 0 || item.offers.some((o) => o.torobIdentity?.status === "REVIEW_REQUIRED" && !ownShopMatcher({ shopName: o.shopName, shopId: o.shopId })));
            if (anyConfirmedExternalOffers && !plan.hasHighPriorityLeft(inspectedPrks)) {
                lowTierNoGainBatches = batchYieldedRelevant ? 0 : lowTierNoGainBatches + 1;
                if (lowTierNoGainBatches >= 2 && confirmed.every(({ prk }) => inspectedPrks.has(prk))) {
                    stoppingReason = "plateau";
                    break;
                }
            }
        }
    };
    const probedSeedPrks = new Set();
    const similarBudgetRoom = () => budgets.maxSearchRequests > 0
        ? Math.max(0, budgets.maxSearchRequests - searchRequestsUsed) + continuationLeft() : 0;
    const probeSimilar = async (seed) => {
        if (!options.similar || accessRestricted || similarBudgetRoom() <= 0 || searchTimeLeft <= 0 || budgets.searchConcurrency <= 0 || probedSeedPrks.has(seed.prk))
            return;
        const start = Date.now();
        probedSeedPrks.add(seed.prk);
        similarProbesExecuted++;
        searchRequestsUsed++;
        const key = `${seed.prk}|${ROW_LIMIT}`;
        const cached = !fast && !options.forceDeepDiscovery && options.cache?.getSimilar(key, options.now.getTime());
        let read;
        if (cached) {
            cacheHits++;
            read = cached;
        }
        else {
            // Only the single-flight owner makes network calls. A cache hit or join is still one logical probe.
            read = await singleFlight("similar", key, () => {
                let attempted = false;
                return options.similar(seed, ROW_LIMIT, Math.min(searchTimeLeft, budgets.searchTimeoutMs), (kind) => {
                    if (attempted)
                        apiRequestsMade++;
                    attempted = true;
                    if (kind === "mcp")
                        mcpSimilarAttempts++;
                    else
                        mcpSimilarFallbacks++;
                });
            })
                .catch(() => ({ unavailable: true, issue: "similar_unavailable" }));
        }
        const elapsed = Date.now() - start;
        searchDurationMs += elapsed;
        searchTimeLeft = Math.max(0, searchTimeLeft - elapsed);
        if (read.blocked || read.challenged) {
            accessRestricted = true;
            stoppingReason = "access_restricted";
            return;
        }
        if (read.unavailable || read.issue || read.data === undefined) {
            unavailable = true;
            return;
        }
        const decoded = (0, torob_payload_1.decodeTorobSearch)(read.data, ROW_LIMIT, 1);
        searchResponseTruncated ||= decoded.truncated;
        unavailable ||= Boolean(decoded.issue);
        if (!cached && !decoded.issue)
            options.cache?.setSimilar(key, read, options.now.getTime());
        return decoded;
    };
    const ingestSimilar = (decoded, seedPrk) => {
        const gain = ingestCards(decoded, search.queries.length + 1, `similar:${seedPrk}`, {
            retrievalOrigin: "similar_products", similarSeedPrk: seedPrk,
        });
        recomputeRanking();
        return gain;
    };
    // Sequential seeds overlap live details, but each result can stop the next probe.
    const probeFastSeeds = async () => {
        const seeds = confirmedCards.filter(({ prk }) => fresh(knownPrkHints.get(prk)));
        for (const seed of seeds.slice(0, preCoverage === "SUFFICIENT" ? 1 : 3)) {
            const decoded = await probeSimilar(seed);
            if (!decoded || accessRestricted)
                break;
            ingestSimilar(decoded, seed.prk);
            if (ranked.filter(strongSimilar).length >= 2)
                break;
        }
    };
    await Promise.all([fast ? probeFastSeeds() : undefined, inspectShortlist(initialPlan)]);
    if (driftedPrks.size) {
        target.verifiedAliases = target.verifiedAliases?.filter((a) => !driftedPrks.has(a.sourcePrk));
        queryPlan = planDiscovery();
    }
    if (fast && !accessRestricted) {
        const noMarket = !inspected.some((item) => verifiedExternalOffers(item).some(isUsableSellerRow));
        const unresolved = inspected.some((item) => item.origin === "product_details" && item.extraction === "extracted" &&
            resolveIdentity(item) !== "MATCH_CONFIRMED");
        if (driftedPrks.size || noMarket || unresolved) {
            fast = false;
            driftFallbackTriggered = true;
            discoveryPathReason = driftedPrks.size ? "تغییر هویت پنل تأییدشده"
                : noMarket ? "رقیب مستقل قابل استفاده یافت نشد" : "هویت پنل قبلی احراز نشد";
            // Keep the same counters, live details and inspected set on fallback.
            const failure = await runSearchPhase(false);
            if (failure)
                return failure;
        }
        await inspectShortlist(buildInspectionOrder({ similarOnly: fullConfirmedSet }));
    }
    // Keep the direct card and its evidence while using the remaining discovery budget for an empty listing.
    const directCard = inspected.find((item) => item.result.candidate.prk === options.prk);
    if (directLookup && !accessRestricted && directCard?.extraction === "empty" && !directCard.read.blocked && !directCard.read.challenged &&
        directCard.identityEvidence.status !== "rejected") {
        directLookup = false;
        discoveryPathReason = "پنل مستقیم فروشنده‌ای نداشت";
        stoppingReason = "scope_completed";
        const searchFailure = await runSearchPhase(false);
        if (searchFailure)
            return searchFailure;
        await inspectShortlist(buildInspectionOrder({ similarOnly: fullConfirmedSet }));
    }
    // Multi-seed similar-product discovery (within bounded search + detail budgets).
    // «search_requests» تنها وقتی سهمیهٔ continuation باقی مانده باشد پروب را نمی‌بندد (مجرای محدود جدا از بودجهٔ پایه).
    if (!fast && options.similar && !accessRestricted && searchTimeLeft > 0) {
        const rankSimilarSeeds = () => {
            const eligibleSeeds = inspected.filter((item) => !item.result.rejected && !item.result.hasConflict &&
                !driftedPrks.has(item.result.candidate.prk) && item.result.titleState === "present" &&
                (item.extraction === "extracted" || item.extraction === "empty"));
            return eligibleSeeds.map(item => {
                const { uniqueExternalSellerCount: external, ownStoreOfferCount: own } = buildItemPanelEvidence(item);
                const { candidate, score, status } = item.result;
                const sellers = Math.max(external, candidate.sellerCount ?? 0, candidates.get(candidate.prk)?.card.sellerCount ?? 0);
                const confirmed = resolveIdentity(item) === "MATCH_CONFIRMED";
                const tier = verifiedOffers(item).length > 0 && external <= 3 ? 4
                    : own > 0 && external === 0 ? 3 : status === "REVIEW_REQUIRED" && external > 0 ? 2 : 1;
                return { candidate, score, tier, sellers, confirmed };
            }).sort((a, b) => b.tier - a.tier || b.score - a.score);
        };
        // §8/§11 سند رخداد — فروشندگان کارت‌های دارای مارکر خانوادهٔ حل‌نشده یا تعارض سخت، پوششِ بازارِ هدف نیستند
        // و نباید پروب similar را گرسنه کنند (تعداد فروشنده هرگز جایگزین هویت نمی‌شود).
        const aligned = inspected.filter((item) => item.parentGate !== "PARENT_HARD_CONFLICT" &&
            !(item.parentGate === "PARENT_AMBIGUOUS" && item.familyMarkers.length));
        const totalExternalCount = (0, listing_1.distinctSellerCount)(aligned.flatMap(verifiedExternalOffers).filter(isUsableSellerRow));
        const seeds = rankSimilarSeeds();
        const fragmentedInspectedMarket = inspected.some((item) => (item.result.candidate.sellerCount ?? 1) <= 2);
        // پروب‌های similar از باقیماندهٔ بودجهٔ پایه + سهمیهٔ continuation واجدشرط استفاده می‌کنند (یک بودجهٔ محدود مشترک).
        searchSoftAllowance = budgets.searchContinuationRequests;
        const shouldProbeSimilar = seeds.length > 0 && similarBudgetRoom() > 0;
        const maxSimilarProbes = !shouldProbeSimilar ? 0 : directLookup ? 1
            : mode === "extended"
                ? Math.min(3, similarBudgetRoom())
                : ((codeless || fragmentedInspectedMarket) && (fastQueries.length <= 4 || totalExternalCount <= 1 || fragmentedInspectedMarket))
                    ? Math.min(2, similarBudgetRoom())
                    : Math.min(1, similarBudgetRoom());
        // Preserve the single-probe policy. With two probes, explore both sides of
        // the market before newly returned cards can displace either original seed.
        const mainMarket = maxSimilarProbes >= 2
            ? seeds.filter(s => s.confirmed && s.sellers >= 4).sort((a, b) => b.sellers - a.sellers)[0]
            : undefined;
        const smallMarket = mainMarket && seeds.find(s => s.confirmed && s.sellers < 4);
        const firstSeeds = [mainMarket, smallMarket].filter(s => s !== undefined && !probedSeedPrks.has(s.candidate.prk));
        let pendingSimilarCards = false;
        while (probedSeedPrks.size < maxSimilarProbes &&
            similarBudgetRoom() > 0 &&
            searchTimeLeft > 0 && !accessRestricted) {
            const nextSeed = firstSeeds.shift() ??
                rankSimilarSeeds().find(s => !probedSeedPrks.has(s.candidate.prk));
            if (!nextSeed)
                break;
            const seedPrk = nextSeed.candidate.prk;
            const inspectedBeforeProbe = inspected.length;
            const simDecoded = await probeSimilar(nextSeed.candidate);
            if (!simDecoded)
                break;
            const simGain = ingestSimilar(simDecoded, seedPrk);
            pendingSimilarCards ||= simDecoded.candidates.length > 0;
            // Compare both result sets before a singleton can spend the last reserved slot.
            if (firstSeeds.length)
                continue;
            if (inspected.length < budgets.maxDetails && pendingSimilarCards) {
                await inspectShortlist(buildInspectionOrder({ similarOnly: reserveDetailSlotForSimilar }));
                pendingSimilarCards = false;
            }
            const reservedSlotOpen = reserveDetailSlotForSimilar && inspected.length < budgets.maxDetails;
            if (mode !== "extended" && simGain.newPromising > 0 && searchRequestsUsed === budgets.maxSearchRequests - 1 &&
                !reservedSlotOpen && inspected.length > inspectedBeforeProbe)
                break;
        }
        if (pendingSimilarCards && !accessRestricted && inspected.length < budgets.maxDetails) {
            await inspectShortlist(buildInspectionOrder({ similarOnly: reserveDetailSlotForSimilar }));
        }
    }
    if (reserveDetailSlotForSimilar && inspected.length < budgets.maxDetails && !accessRestricted) {
        // No strong new card used the reserved slot. Restore the next confirmed link.
        await inspectShortlist(fullConfirmedSet
            ? { cards: confirmedCards.filter(({ prk }) => !inspectedPrks.has(prk)).slice(0, budgets.maxDetails - inspected.length),
                hasHighPriorityLeft: () => true }
            : buildInspectionOrder());
    }
    // Closed-loop search resumption when no independent external offers are verified yet (including self-only panels),
    // OR when inspected card/seller listings reveal unseen market phrasing on fragmented codeless products.
    const hasExternalVerifiedOffersYet = () => inspected.some((item) => item.read.blocked || item.read.challenged || verifiedExternalOffers(item).length > 0);
    const totalConfirmedExternalSellers = () => (0, listing_1.distinctSellerCount)(inspected.flatMap(verifiedExternalOffers).filter(isUsableSellerRow));
    const onlySelfStoreVerifiedSoFar = () => !hasExternalVerifiedOffersYet() &&
        inspected.some((item) => verifiedOwnOffers(item).length > 0 || buildItemPanelEvidence(item).ownStoreOfferCount > 0);
    const noExternalOffersYet = !hasExternalVerifiedOffersYet();
    const fragmentedCodelessMarket = codeless && totalConfirmedExternalSellers() <= 2;
    // واژگان بازاریِ دیده‌نشده از عنوان لیستینگ فروشندگانِ بازرسی‌شده — برای کالاهای کددارِ تأییدشده هم
    // مجرای کشف «عبارت‌بندی واقعی بازار» را باز می‌کند (دورهای اضافی با سهمیهٔ continuation محدود می‌مانند).
    const hasUnseenSellerVocabulary = () => {
        const observedTitles = [
            ...inspected.flatMap((i) => i.offers.map((o) => o.listingTitle).filter((t) => Boolean(t))),
            ...inspected.map((i) => i.result.candidate.titleFa).filter((t) => Boolean(t)),
        ];
        return (0, torob_query_1.extractVocabularyExpansions)(profile, observedTitles, [...observedSuggestedQueries], new Set(executedNormalizedQueries), 1, options.matchConfig?.descriptorPolicy).length > 0;
    };
    const codedConfirmedVocabMarket = !codeless && !noExternalOffersYet && inspected.length < budgets.maxDetails && hasUnseenSellerVocabulary();
    const canSpendContinuation = budgetExhaustedReason === "none" || (budgetExhaustedReason === "search_requests" && continuationLeft() > 0);
    if (!fast && !directLookup && !accessRestricted && fastIdx < fastQueries.length && searchTimeLeft > 0 && inspected.length < budgets.maxDetails && noExternalOffersYet) {
        const resumedFailure = await runSearchPhase(false);
        if (resumedFailure)
            return resumedFailure;
        await inspectShortlist(buildInspectionOrder());
    }
    else if (!fast && !directLookup && !accessRestricted && searchTimeLeft > 800 &&
        searchRequestsUsed < budgets.maxSearchRequests + continuationLeft() &&
        canSpendContinuation &&
        (fragmentedCodelessMarket || mode === "extended" || noExternalOffersYet || onlySelfStoreVerifiedSoFar() || codedConfirmedVocabMarket)) {
        const extraExpansionRounds = onlySelfStoreVerifiedSoFar() ? 2 : fragmentedCodelessMarket ? 2 : 1;
        for (let round = 0; round < extraExpansionRounds; round++) {
            if (accessRestricted || searchTimeLeft <= 800 || searchRequestsUsed >= budgets.maxSearchRequests + continuationLeft() || !canSpendContinuation)
                break;
            if (round > 0 && hasExternalVerifiedOffersYet() && !fragmentedCodelessMarket)
                break;
            // واژگان حلقهٔ بسته هم فقط از کارت‌های هویت-سازگار (بازرسی‌شدهٔ بدون تعارض خانواده) تغذیه می‌شود.
            const vocabSafeInspected = inspected.filter((i) => !i.result.rejected &&
                i.parentGate !== "PARENT_HARD_CONFLICT" &&
                !(i.parentGate === "PARENT_AMBIGUOUS" && (i.familyMarkers?.length ?? 0) > 0));
            const observedTitles = [
                ...vocabSafeInspected.flatMap((i) => i.offers.map((o) => o.listingTitle).filter((t) => Boolean(t))),
                ...vocabSafeInspected.map((i) => i.result.candidate.titleFa).filter((t) => Boolean(t)),
            ];
            const sellerVocab = (0, torob_query_1.extractVocabularyExpansions)(profile, observedTitles, [...observedSuggestedQueries], executedNormalizedQueries, 3, options.matchConfig?.descriptorPolicy);
            const fallbackAction = sellerVocab.length
                ? toAction(sellerVocab[0])
                : buildExpansionActions()[0];
            if (!fallbackAction || !(sellerVocab.length > 0 || noExternalOffersYet || mode === "extended"))
                break;
            if (searchRequestsUsed >= budgets.maxSearchRequests)
                searchSoftAllowance = budgets.searchContinuationRequests;
            const searchStart = Date.now();
            const outcome = await executeSearchAction(fallbackAction, searchStart + searchTimeLeft);
            searchDurationMs += Date.now() - searchStart;
            searchTimeLeft = Math.max(0, searchTimeLeft - (Date.now() - searchStart));
            if (outcome.blocked)
                return fail("SOURCE_UNAVAILABLE", "ترب دسترسی جستجو را محدود کرده است", { challenged: outcome.challenged, accessRestricted: true });
            recomputeRanking();
            if ((outcome.newPromising > 0 || outcome.newPrks > 0) && inspected.length < budgets.maxDetails) {
                await inspectShortlist(buildInspectionOrder());
            }
            else if (sellerVocab.length === 0 && !onlySelfStoreVerifiedSoFar()) {
                break;
            }
        }
    }
    if (!fast && !directLookup && searchRequestsUsed >= budgets.maxSearchRequests && budgetExhaustedReason === "none" && buildExpansionActions().length > 0) {
        budgetExhaustedReason = "search_requests";
        if (stoppingReason === "scope_completed")
            stoppingReason = "request_budget";
    }
    verifyDurationMs = Date.now() - verifyStart;
    const blocked = inspected.find((item) => item.read.blocked || item.read.challenged);
    const reviewConfig = (0, config_1.getTorobSubqReviewConfig)();
    const canSendToSubq = (item) => item.identityEvidence.status !== "rejected" &&
        !driftedPrks.has(item.result.candidate.prk) &&
        (!fast || (!knownPrkSet.has(item.result.candidate.prk) &&
            (subqIdentityConfig?.mode === "hybrid_subq_and_local" || resolveIdentity(item) === "REVIEW_REQUIRED"))) &&
        !(confirmedPrks.has(item.result.candidate.prk) && resolveIdentity(item) === "MATCH_CONFIRMED") &&
        !item.result.hasConflict && item.result.titleState === "present" &&
        (item.extraction === "extracted" || item.extraction === "empty");
    const requestVotes = (provider, items, legacy = false) => (0, client_1.reviewTorobPanelsWithSubq)({
        productTitle: target.productName,
        panels: items.map(({ result }) => result.candidate),
        supervisor: provider,
        confidentialNumbers: options.confidentialNumbers ?? (options.anchorPriceToman ? [options.anchorPriceToman] : []),
        config: reviewConfig,
        legacy,
    });
    if (!blocked && !accessRestricted && !legacyAI && supervisor) {
        const gray = inspected.filter((item) => item.identityEvidence.status === "ambiguous" && canSendToSubq(item));
        const { votes, report } = await requestVotes(supervisor, gray);
        subqReview = report;
        for (const item of gray) {
            const vote = votes.get(item.result.candidate.prk);
            if (vote)
                applySubqVote(item, vote, target, reviewConfig);
        }
    }
    const rawEvidenceByPrk = new Map(inspected.map((item) => [item.result.candidate.prk, buildItemPanelEvidence(item)]));
    const rankPanelEntry = (item) => {
        const ev = rawEvidenceByPrk.get(item.result.candidate.prk);
        const id = resolveIdentity(item);
        let tier = 0;
        if (id === "MATCH_CONFIRMED" && item.extraction === "extracted" && !item.result.hasConflict && ev.confirmedCompetitorCount > 0) {
            tier = 5;
        }
        else if (id === "MATCH_CONFIRMED" && (item.extraction === "extracted" || item.extraction === "empty") && !item.result.hasConflict) {
            tier = 4;
        }
        else if (item.result.status === "REVIEW_REQUIRED" && item.extraction === "extracted" && !item.result.rejected && !item.result.hasConflict && ev.uniqueExternalSellerCount > 0) {
            tier = 3;
        }
        else if (item.result.status === "REVIEW_REQUIRED" && (item.extraction === "extracted" || item.extraction === "empty") && !item.result.rejected) {
            tier = 2;
        }
        else if (!item.result.rejected && item.result.status !== "IDENTITY_MISMATCH") {
            tier = 1;
        }
        const baseScore = item.result.score ?? 0;
        let utility = baseScore;
        if (tier === 5) {
            utility =
                ev.confirmedCompetitorCount * 100 +
                    (!ev.offersTruncated ? 25 : 0) +
                    (ev.freshExternalCount ?? 0) * 8 +
                    baseScore * 0.5 +
                    (item.adminConfirmed ? 15 : 0);
        }
        else if (tier === 4) {
            utility = baseScore + (item.adminConfirmed ? 15 : 0) - (ev.ownStoreOfferCount > 0 && ev.uniqueExternalSellerCount === 0 ? 5 : 0);
        }
        else if (tier === 3) {
            utility =
                baseScore +
                    Math.min(28, Math.log2(ev.uniqueExternalSellerCount + 1) * 10) +
                    (!ev.offersTruncated ? 6 : 0) +
                    ((ev.freshExternalCount ?? 0) > 0 ? 4 : 0);
        }
        else {
            utility = baseScore + (ev.uniqueExternalSellerCount > 0 ? Math.min(10, ev.uniqueExternalSellerCount * 2) : 0);
        }
        return { tier, utility, confirmedExt: ev.confirmedCompetitorCount, score: baseScore };
    };
    // §11 سند رخداد — زیرکلاس هویتی پنل: COMPATIBLE(3) > AMBIGUOUS-نرم/undefined(2) > AMBIGUOUS-مارک‌دار(1) > HARD(0).
    // undefined هرگز بهترین زیرکلاس نیست؛ بونوس فروشنده‌شمار فقط داخل هم‌زیرکلاس اثر دارد (زیرکلاس پیش از utility مقایسه می‌شود).
    const parentSubclass = (item) => {
        if (item.parentGate === "PARENT_HARD_CONFLICT")
            return 0;
        if (item.parentGate === "PARENT_AMBIGUOUS" && (item.familyMarkers?.length ?? 0) > 0)
            return 1;
        if (item.parentGate === "PARENT_COMPATIBLE")
            return 3;
        return 2;
    };
    const isDistinctBrandOnUnbranded = (item) => unbrandedCodelessTarget &&
        resolveIdentity(item) === "REVIEW_REQUIRED" &&
        Boolean(item.result.parsed && (item.result.parsed.brands.length > 0 || item.result.parsed.impliedBrands.length > 0));
    const rankInspectedPanels = () => [...inspected].sort((a, b) => {
        const ra = rankPanelEntry(a);
        const rb = rankPanelEntry(b);
        if (rb.tier !== ra.tier)
            return rb.tier - ra.tier;
        const ba = Number(isDistinctBrandOnUnbranded(a));
        const bb = Number(isDistinctBrandOnUnbranded(b));
        if (ba !== bb)
            return ba - bb;
        const sa = parentSubclass(a);
        const sb = parentSubclass(b);
        if (sb !== sa)
            return sb - sa;
        if (rb.utility !== ra.utility)
            return rb.utility - ra.utility;
        if (rb.confirmedExt !== ra.confirmedExt)
            return rb.confirmedExt - ra.confirmedExt;
        return rb.score - ra.score || (subqIdentityConfig ? a.result.candidate.prk.localeCompare(b.result.candidate.prk, "en") : 0);
    });
    let inspectedRanked = rankInspectedPanels();
    if (subqIdentityConfig && subqApiEnabled && subqApiKey && !blocked && !accessRestricted) {
        const eligible = inspectedRanked.filter((item) => canSendToSubq(item) && !item.result.rejected &&
            item.result.status !== "IDENTITY_MISMATCH" && item.parentGate !== "PARENT_HARD_CONFLICT");
        if ((!fast && eligible.length > 1) || eligible.some((item) => resolveIdentity(item) === "REVIEW_REQUIRED")) {
            const batch = await (0, systemone_supervisor_1.evaluateSubqBatchPanelIdentity)({
                productName: target.productName,
                sku: target.sku,
                category: options.category,
                targetTitle,
                panels: eligible.map((item) => ({
                    prk: item.result.candidate.prk,
                    titleFa: item.result.candidate.titleFa,
                    titleEn: item.result.candidate.titleEn,
                    parsed: item.result.parsed,
                    sellerTitles: item.offers.filter((offer) => offer.torobIdentity?.status !== "IDENTITY_MISMATCH").map((offer) => offer.listingTitle),
                    locallyConfirmed: resolveIdentity(item) === "MATCH_CONFIRMED",
                })),
                confidentialNumbers: [...(options.confidentialNumbers ?? []), options.anchorPriceToman ?? 0],
                apiKey: subqApiKey,
                baseUrl: subqIdentityConfig.baseUrl,
                model: subqIdentityConfig.model,
            });
            for (const item of eligible) {
                const prk = item.result.candidate.prk;
                if (!Object.hasOwn(batch.scoresByPrk, prk))
                    continue;
                item.subqScore = batch.scoresByPrk[prk];
                item.identityEvidence.noul = item.subqScore.subqNoul;
            }
            const downgradedPrks = batch.status === "ok"
                ? applySubqBatchDecisions(inspectedRanked, target, subqIdentityConfig, ownShopMatcher) : [];
            subqBatchIdentity = {
                status: batch.status,
                mode: subqIdentityConfig.mode,
                reason: batch.status === "ok" ? "داوری دسته‌ای هویت پنل‌ها با SubQ انجام شد"
                    : batch.status === "error" ? ["داوری دسته‌ای هویت پنل‌ها با SubQ ناموفق بود", batch.error].filter(Boolean).join(" · ")
                        : "شواهد قابل ارسال برای داوری دسته‌ای پنل‌ها با SubQ کافی نبود",
                evaluatedCount: batch.evaluatedCount,
                latencyMs: batch.latencyMs,
                confirmedPrks: [],
                downgradedPrks,
                ...(batch.evaluatedCount > 0 ? { model: subqIdentityConfig.model } : {}),
                ...(batch.error ? { apiError: batch.error } : {}),
            };
            for (const item of eligible) {
                if (item.subqScore)
                    rawEvidenceByPrk.set(item.result.candidate.prk, buildItemPanelEvidence(item));
            }
            if (batch.status === "ok")
                inspectedRanked = rankInspectedPanels();
        }
    }
    const primary = directLookup && directCard ? directCard : inspectedRanked[0];
    if (!primary)
        return fail("EXTRACTION_INCOMPLETE", "مهلت دریافت جزئیات کارت ترب پایان یافت");
    const { candidate } = primary.result;
    const data = primary.read.data;
    const panels = data ? [data] : [];
    const panelIds = [candidate.prk];
    let identityStatus = resolveIdentity(primary);
    let reason = primary.identityEvidence.reason;
    const searchRank = ranked.find((result) => result.candidate.prk === candidate.prk);
    const uninspectedConflictingMatch = ranked.some((result) => !inspectedPrks.has(result.candidate.prk) &&
        result.status === "MATCH_CONFIRMED" &&
        !(0, matcher_1.areCompatibleConfirmedIdentities)(primary.result, result));
    if (!primary.adminConfirmed && searchRank?.status === "REVIEW_REQUIRED" && primary.result.status === "MATCH_CONFIRMED" &&
        (0, matcher_1.evaluateTorobCandidate)(target, searchRank.candidate).status === "MATCH_CONFIRMED" && uninspectedConflictingMatch) {
        identityStatus = "REVIEW_REQUIRED";
        reason = searchRank.blockers?.at(-1) ?? "چند کارت هم‌زمان به محصول می‌خورند";
        reviewInspectedPanel(primary, target, reason);
    }
    const batchAttempted = subqBatchIdentity?.status === "ok" || subqBatchIdentity?.status === "error";
    if (legacyAI && !blocked && !accessRestricted && !batchAttempted && canSendToSubq(primary)) {
        const aiCandidates = [primary, ...inspectedRanked.filter((item) => item !== primary && canSendToSubq(item))];
        if (options.matchConfig?.aiIdentityEnabled && (!primary.adminConfirmed || aiCandidates.length > 1) && await (0, client_1.aiEnabled)()) {
            aiIdentityCheck = await (0, client_1.verifyTorobMatchesWithAI)({
                productName: target.productName,
                candidates: aiCandidates.map(({ result }) => result.candidate),
            });
            if (aiIdentityCheck?.verdict === "no_match" ||
                (aiIdentityCheck?.verdict === "match" && aiIdentityCheck.primaryPrk && aiIdentityCheck.primaryPrk !== candidate.prk)) {
                reason = "نظر مدل زبانی با انتخاب تطبیق‌دهنده ناسازگار است و به بررسی مدیر نیاز دارد";
                reviewInspectedPanel(primary, target, reason);
            }
        }
        if (supervisor?.enabled && supervisor.mode !== "local_instant_only" && primary.extraction === "extracted") {
            const { votes, report } = await requestVotes(supervisor, [primary], true);
            subqReview = report;
            const vote = votes.get(candidate.prk);
            if (vote?.noul != null) {
                primary.identityEvidence.noul = vote.noul;
                const subqPct = Math.round(vote.noul * 100);
                const score = supervisor.mode === "subq_api_only" ? subqPct : Math.round((primary.result.score + subqPct) / 2);
                const { rejectBelowPct, approveAbovePct } = supervisor.gates.identity_match;
                if (resolveIdentity(primary) === "MATCH_CONFIRMED" && (subqPct < rejectBelowPct || score < approveAbovePct)) {
                    reviewInspectedPanel(primary, target, "تطبیق محلی و رأی SubQ برای تأیید هویت هم‌سو نیستند");
                }
            }
            else if (vote && (resolveIdentity(primary) !== "MATCH_CONFIRMED" || supervisor.mode === "subq_api_only")) {
                reviewInspectedPanel(primary, target, vote.reason);
            }
        }
        identityStatus = resolveIdentity(primary);
        reason = primary.identityEvidence.reason;
    }
    const restriction = blocked;
    const selfOnlyPanelPrks = [];
    if (!restriction && data && identityStatus === "MATCH_CONFIRMED") {
        const confirmed = inspectedRanked.filter((item) => (item.extraction === "extracted" || item.extraction === "empty") &&
            resolveIdentity(item) === "MATCH_CONFIRMED" && !item.result.hasConflict);
        // Seller descriptions can establish decisive attributes that the parent card did not mention.
        const identities = confirmed.map((item) => confirmedPanelMatches(item, subqIdentityConfig ? asConfirmedIdentity(item.result) : item.result));
        if (identities.some((a, i) => identities.slice(i + 1).some((b) => !compatiblePanelMatches(a, b)))) {
            identityStatus = "REVIEW_REQUIRED";
            reason = "چند کارت با هویت یا مشخصات متفاوت هم‌زمان با محصول سایت منطبق‌اند";
            for (const item of confirmed)
                reviewInspectedPanel(item, target, reason);
        }
        else {
            for (const item of confirmed) {
                if (item === primary)
                    continue;
                const extCount = verifiedExternalOffers(item).length;
                const ownCount = rawEvidenceByPrk.get(item.result.candidate.prk)?.ownStoreOfferCount ?? 0;
                if (extCount === 0 && ownCount > 0) {
                    selfOnlyPanelPrks.push(item.result.candidate.prk);
                }
                else if (item.read.data) {
                    panels.push(item.read.data);
                    panelIds.push(item.result.candidate.prk);
                }
            }
        }
    }
    const panelPrks = new Set(panelIds);
    const offers = uniqueOffers(inspected.flatMap((item) => item.offers.map((offer) => {
        const identity = offer.torobIdentity;
        if (identity?.status !== "MATCH_CONFIRMED" ||
            (!restriction && identityStatus === "MATCH_CONFIRMED" && panelPrks.has(identity.prk)))
            return offer;
        return { ...offer, torobIdentity: { ...identity,
                status: item.identityEvidence.status === "rejected" ? "IDENTITY_MISMATCH" : "REVIEW_REQUIRED",
                reason: item.identityEvidence.status !== "confirmed" ? item.identityEvidence.reason :
                    "کارت این پیشنهاد در مجموعهٔ پنل‌های تأییدشده و سازگار قرار نگرفت" } };
    })));
    const primaryShopCount = data?.totalSellerCount ?? data?.offers.length ?? 0;
    const total = Math.max(primaryShopCount, (0, listing_1.distinctSellerCount)(offers.filter((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED" && panelPrks.has(offer.torobIdentity.prk))));
    const hasConfirmedExternalInSelected = offers.some((offer) => panelPrks.has(offer.torobIdentity?.prk ?? "") &&
        offer.torobIdentity?.status === "MATCH_CONFIRMED" &&
        !ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId }));
    const hasOwnConfirmedInSelected = offers.some((offer) => panelPrks.has(offer.torobIdentity?.prk ?? "") &&
        offer.torobIdentity?.status === "MATCH_CONFIRMED" &&
        ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId }));
    const ownStoreOnlyOnPrimary = Boolean(primaryEvCheck(rawEvidenceByPrk.get(candidate.prk)) &&
        !hasConfirmedExternalInSelected &&
        (rawEvidenceByPrk.get(candidate.prk).ownStoreOfferCount > 0 &&
            rawEvidenceByPrk.get(candidate.prk).uniqueExternalSellerCount === 0));
    function primaryEvCheck(ev) {
        return Boolean(ev);
    }
    let status = identityStatus;
    if (restriction) {
        status = "SOURCE_UNAVAILABLE";
        reason = "ترب دسترسی دریافت جزئیات را محدود کرده است";
    }
    else if (primary.extraction === "unavailable" || primary.extraction === "incomplete") {
        status = "EXTRACTION_INCOMPLETE";
        reason = {
            details_prk_mismatch: "شناسهٔ پاسخ جزئیات با کارت درخواست‌شده متفاوت است",
            details_timeout: "مهلت دریافت جزئیات کارت ترب پایان یافت",
        }[primary.read.issue ?? ""] ?? "کارت ترب مشخص است ولی دریافت یا استخراج جزئیات کامل نشد";
        const http = /^(mcp|torob)_http_(\d{3})$/.exec(primary.read.issue ?? "");
        if (http)
            reason += ` (${http[1] === "mcp" ? "MCP" : "Torob"} HTTP ${http[2]})`;
    }
    else if (identityStatus === "EXTRACTION_INCOMPLETE") {
        reason = primary.sellerTitle
            ? "عنوان فروشنده پیدا شد و برای بازبینی ثبت شد. عنوان معتبر کارت ترب در دسترس نیست"
            : "عنوان قابل استفادهٔ کارت ترب در جستجو و جزئیات دریافت نشد";
    }
    else if (identityStatus === "MATCH_CONFIRMED" && !hasConfirmedExternalInSelected) {
        const reviewablePrks = new Set(inspected.filter((item) => item.identityEvidence.status !== "rejected").map((item) => item.result.candidate.prk));
        const needsSellerReview = offers.some((offer) => reviewablePrks.has(offer.torobIdentity?.prk ?? "") &&
            !ownShopMatcher({ shopName: offer.shopName, shopId: offer.shopId }) &&
            offer.torobIdentity?.status === "REVIEW_REQUIRED");
        if (hasOwnConfirmedInSelected && !needsSellerReview) {
            status = "NO_VALID_OFFERS";
            reason = "تنها پیشنهاد تأییدشده روی کارت ترب مربوط به فروشگاه خودمان است و رقیب مستقلی یافت نشد";
        }
        else {
            status = needsSellerReview ? "REVIEW_REQUIRED" : "NO_VALID_OFFERS";
            reason = needsSellerReview ? "هویت کارت احراز شد و هویت پیشنهادهای فروشندگان نیازمند بازبینی است"
                : "جزئیات کارت دریافت شد و پیشنهاد قابل استفاده‌ای برای قیمت‌گذاری استخراج نشد";
        }
    }
    if (status === "IDENTITY_MISMATCH")
        reason = `عدم تطابق هویت کارت ترب · ${reason}`;
    const panelEvidence = [];
    const selectedPanelPrks = [];
    const reviewPanelPrks = [];
    const rejectedPanelPrks = rejectedBeforeDetails();
    for (const item of inspectedRanked) {
        const prk = item.result.candidate.prk;
        const initialEvidence = rawEvidenceByPrk.get(prk);
        const baseEv = initialEvidence.identityStatus === resolveIdentity(item) ? initialEvidence : buildItemPanelEvidence(item);
        let groupRole;
        let selectionReason = null;
        let exclusionReason = null;
        if (!restriction && identityStatus === "MATCH_CONFIRMED" && panelPrks.has(prk)) {
            if (item === primary) {
                groupRole = ownStoreOnlyOnPrimary ? "self_only" : "primary";
                selectionReason = ownStoreOnlyOnPrimary
                    ? "تنها کارت تأییدشدهٔ موجود؛ فقط شامل پیشنهاد فروشگاه خودمان است"
                    : `انتخاب‌شده به‌عنوان مرجع اصلی بازار (${baseEv.confirmedCompetitorCount} رقیب مستقل تأییدشده)`;
            }
            else {
                groupRole = "compatible_secondary";
                selectionReason = `کارت سازگار تکمیلی با ${baseEv.confirmedCompetitorCount} رقیب مستقل تأییدشده`;
            }
            selectedPanelPrks.push(prk);
            if (groupRole === "self_only" && !selfOnlyPanelPrks.includes(prk))
                selfOnlyPanelPrks.push(prk);
        }
        else if (baseEv.ownStoreOfferCount > 0 && baseEv.uniqueExternalSellerCount === 0 && baseEv.identityStatus !== "IDENTITY_MISMATCH" && !item.result.rejected) {
            groupRole = "self_only";
            exclusionReason = "فقط شامل پیشنهاد فروشگاه خودمان است (فاقد رقیب مستقل)";
            if (!selfOnlyPanelPrks.includes(prk))
                selfOnlyPanelPrks.push(prk);
        }
        else if (baseEv.identityStatus === "IDENTITY_MISMATCH" || item.result.rejected) {
            groupRole = "rejected";
            exclusionReason = item.identityEvidence.reason;
            rejectedPanelPrks.push(prk);
        }
        else {
            groupRole = "review_required";
            if (item === primary) {
                selectionReason = isDistinctBrandOnUnbranded(item)
                    ? "کارت دارای برند متمایز برای کالای بی‌برند است؛ به‌عنوان نامزد اولویت‌دار بازبینی پیشنهاد نمی‌شود"
                    : baseEv.uniqueExternalSellerCount > 0
                        ? `نامزد اولویت‌دار بازبینی با ${baseEv.uniqueExternalSellerCount} فروشندهٔ مستقل؛ نیازمند تأیید هویت`
                        : reason;
            }
            else {
                exclusionReason = item.identityEvidence.reason;
            }
            reviewPanelPrks.push(prk);
        }
        panelEvidence.push({ ...baseEv, groupRole, selectionReason, exclusionReason });
    }
    const panelEvidenceMap = new Map(panelEvidence.map((ev) => [ev.prk, ev]));
    const shouldFetchPriceTrend = Boolean(!accessRestricted && status === "MATCH_CONFIRMED" &&
        data &&
        !data.offersTruncated &&
        primary.offers.length === data.sellerRows &&
        primary.offers.every((offer) => offer.torobIdentity?.status === "MATCH_CONFIRMED"));
    let priceTrend = null;
    if (shouldFetchPriceTrend) {
        const trendKey = (0, torob_cache_1.detailsCacheKey)(candidate);
        const cachedTrend = options.cache?.getPriceTrend(trendKey, options.now.getTime());
        if (cachedTrend?.hit) {
            priceTrend = cachedTrend.value;
            cacheHits++;
        }
        else {
            priceTrend = await singleFlight("trend", trendKey, () => options.priceTrend(candidate));
            options.cache?.setPriceTrend(trendKey, priceTrend, options.now.getTime());
        }
    }
    const offersTruncated = panels.some((panel) => panel.offersTruncated);
    const coverage = buildCoverage(status === "SOURCE_UNAVAILABLE" ? "unavailable" : undefined, offers, offersTruncated || panelEvidence.some((panel) => panel.offersTruncated));
    const searchTrace = trackSearch(coverage, panelEvidenceMap);
    const discoveryDiagnostics = searchTrace?.discoveryDiagnostics ?? buildDiscoveryDiagnostics(panelEvidenceMap);
    if (searchTrace) {
        for (const c of searchTrace.candidates) {
            const pe = panelEvidenceMap.get(c.prk);
            if (pe)
                c.panelEvidence = pe;
        }
    }
    const hybridIndexHintsUsed = [...candidates.values()].filter((m) => m.retrievalOrigin === "hybrid_index" || m.retrievalOrigin === "known_prk").length;
    const selected = {
        ...candidateTrace(primary.result, primary.extraction, candidates.get(candidate.prk)?.observations.map(({ query }) => query) ?? [], inspectionRanks.get(candidate.prk)?.priority),
        origin: primary.read.origin,
        ...(panelEvidenceMap.get(candidate.prk) ? { panelEvidence: panelEvidenceMap.get(candidate.prk) } : {}),
    };
    const complete = status !== "EXTRACTION_INCOMPLETE" && status !== "SOURCE_UNAVAILABLE";
    if (subqBatchIdentity?.status === "ok") {
        subqBatchIdentity.confirmedPrks = inspectedRanked.filter((item) => item.subqScore && resolveIdentity(item) === "MATCH_CONFIRMED")
            .map((item) => item.result.candidate.prk);
    }
    if (subqBatchIdentity && primary.subqScore) {
        subqBatchIdentity.primarySubqNoul = primary.subqScore.subqNoul;
        subqBatchIdentity.primarySubqScorePct = primary.subqScore.subqScorePct;
    }
    return finalize({
        source: "torob",
        prk: candidate.prk,
        productTitle: candidate.titleFa || undefined,
        productTitleEn: candidate.titleEn ?? null,
        detailsUrl: (0, torob_payload_1.safeTorobDetailsUrl)(candidate.detailsUrl, candidate.prk),
        fetchedAt: options.now,
        offers,
        totalSellerCount: total,
        inPersonSellerCount: Math.max(data?.inPersonSellerCount ?? 0, offers.filter((offer) => offer.sellerType === "in_person").length),
        priceTrend,
        ok: complete,
        ...(status !== "MATCH_CONFIRMED" ? { error: reason } : {}),
        torob: {
            learnedAliases: !options.matchConfig?.isSimulated && status === "MATCH_CONFIRMED" && identityStatus === "MATCH_CONFIRMED" && subqBatchIdentity?.status !== "error"
                ? inspectedRanked.filter((item) => selectedPanelPrks.includes(item.result.candidate.prk) &&
                    !driftedPrks.has(item.result.candidate.prk))
                    .flatMap((item) => verifiedPanelAliases(item, target, targetTitle, verifiedExternalOffers(item), options.now))
                : [],
            status,
            reason,
            identityStatus,
            titleOrigin: primary.origin,
            identityScore: selected.score,
            search: searchTrace,
            selected,
            sellerRows: data?.sellerRows == null ? null : panels.reduce((sum, panel) => sum + (panel.sellerRows ?? 0), 0),
            reportedSellers: data?.totalSellerCount ?? null,
            adminConfirmed: primary.adminConfirmed,
            offerIdentityEvaluated: true,
            coverage,
            panelEvidence,
            torobEvidence: buildIdentityEvidence(),
            ...(subqReview ? { subqReview } : {}),
            ...(subqBatchIdentity ? { subqBatchIdentity } : {}),
            discoveryDiagnostics,
            hybridIndexHintsUsed,
            selectedPanelPrks,
            selfOnlyPanelPrks,
            reviewPanelPrks,
            rejectedPanelPrks,
            ownStoreOnlyOnPrimary,
        },
        meta: {
            ...meta(),
            ...(restriction ? { challenged: restriction.read.challenged, accessRestricted: true } : {}),
            extractionIssue: primary.read.issue,
            ...(primary.read.issue ? { diagnostics: [primary.read.issue] } : {}),
            sellerTitle: primary.sellerTitle,
            matchScore: selected.score,
            matchExplanation: reason,
            panels: panels.map((panel, i) => (0, listing_1.listingPanel)(panelIds[i], panel.offers, panel.totalSellerCount ?? panel.offers.length)),
            ...(panelIds.length > 1 ? { mergedPanelPrks: panelIds } : {}),
            offersTruncated,
            onlineOfferCount: data?.onlineOfferCount ?? 0,
            coverage,
        },
    });
}
