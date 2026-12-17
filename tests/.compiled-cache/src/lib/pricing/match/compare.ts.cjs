"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.DEFAULT_MATCH_FLAGS = void 0;
exports.phoneticWordMatch = phoneticWordMatch;
exports.relateCodes = relateCodes;
exports.conflictingPrimarySpec = conflictingPrimarySpec;
exports.compareParsed = compareParsed;
/**
 * مقایسهٔ ساختاریافتهٔ «محصول سایت» با «کارت ترب» و تولید امتیاز تطابق (۰..۱۰۰) به‌همراه دلیل.
 *
 * اصول طراحی:
 *  ۱) تایید خودکار فقط با «شناسایی مثبت» (کد مدل یکسان/هم‌ارز، یا مشخصات کامل برای کالای بی‌کد) — نه صرفاً شباهت متن.
 *  ۲) هر «وتو» (لوازم جانبی، پک، استوک، رده/برند/کد/مشخصات متضاد) امتیاز را به ناحیهٔ رد می‌برد.
 *  ۳) هر «ابهام» (کد ناقص/پسوند متفاوت، برند نامعلوم، مشخصه‌ی راستی‌آزمایی‌نشده) تایید خودکار را قفل و به ریویو می‌برد.
 *  ۴) امتیاز عددی = احتمال تقریبی هم‌هویتی (لجستیک روی شواهد) و سپس با وتو/قفل‌ها محدود می‌شود.
 */
const text_1 = require("./text");
const systemone_supervisor_1 = require("../systemone-supervisor");
const descriptors_1 = require("./descriptors");
const lexicon_1 = require("./lexicon");
const parse_1 = require("./parse");
exports.DEFAULT_MATCH_FLAGS = {
    aliasCodes: true,
    tailCodes: true,
    headClass: true,
    riskMarkers: true,
    attrConflicts: true,
    brandConflicts: true,
    approveNeedsId: true,
    softPrice: true,
};
const REL_RANK = { equal: 8, alias: 7, tail: 6, ext_seg: 5, stem: 4, ext_chars: 3, sibling: 2, unrelated: 1 };
const PRIMARY_ATTRS = new Set([
    "mp", "ch", "cap", "ram", "ports", "volt", "amp", "watt", "va", "ah", "uf", "kvar", "ka",
    "poles", "curve", "phase", "ingress", "len", "cm", "mm2", "dim", "cat", "ctype", "rg", "speed", "poe", "inch", "cabletype", "lens", "gen",
    "access_model", "frequency", "buttons", "bluetooth", "encoding", "protocol", "control_application", "shutter_motor",
]);
const SOFT_ATTRS = new Set(["wifi", "res"]);
const EXACT_PRIMARY_ATTRS = new Set(["cap", "ram", "ch", "ports", "poles", "phase", "gen", "frequency", "buttons", "bluetooth", "encoding", "protocol", "control_application", "shutter_motor"]);
const ATTR_LABEL = {
    mp: "رزولوشن (مگاپیکسل)",
    ch: "تعداد کانال",
    cap: "ظرفیت",
    ram: "حافظه رم",
    encoding: "انکودینگ/چیپ",
    protocol: "نوع کدگذاری",
    ports: "تعداد پورت",
    volt: "ولتاژ",
    frequency: "فرکانس",
    buttons: "تعداد دکمه",
    bluetooth: "بلوتوث",
    access_model: "مدل کنترل دسترسی",
    control_application: "کاربرد برد یا گیرنده",
    shutter_motor: "نوع موتور کرکره",
    amp: "جریان (آمپر)",
    watt: "توان (وات)",
    va: "توان ظاهری (VA)",
    ah: "ظرفیت باتری (Ah)",
    uf: "ظرفیت خازنی (uF)",
    kvar: "توان راکتیو (kVAr)",
    ka: "قدرت قطع (kA)",
    poles: "تعداد پل/قطب",
    curve: "تیپ/منحنی قطع",
    phase: "تعداد فاز",
    len: "طول",
    cm: "اندازه (سانتیمتر)",
    mm2: "سطح مقطع (mm²)",
    dim: "ابعاد/سایز",
    cat: "رده کابل (Cat)",
    ctype: "نوع کابل (UTP/FTP)",
    rg: "نوع کواکسیال (RG)",
    speed: "سرعت پورت",
    poe: "PoE",
    inch: "اینچ",
    cabletype: "نوع کابل",
    lens: "لنز",
    gen: "نسل/شمارهٔ سری",
    wifi: "کلاس Wi-Fi",
    ingress: "درجه حفاظت IP",
    res: "رزولوشن",
};
// ───────────────────────────── ابزارها ─────────────────────────────
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
/**
 * ۴.۲.۱ — مشخصهٔ «نسل/شمارهٔ سری» (gen) فقط از نوشتار لاتین استخراج می‌شود؛ پس اگر یک طرف «Cat6» و طرف دیگر «کت ۶»
 * بنویسد، gen فقط یک‌طرفه است و نباید کارتِ درست را به ریویو ببرد (اندازه‌گیری روی کورپوس مصنوعی: پوشش کالای بی‌کد
 * ۲۳٫۶٪ ← ۱۲٫۱٪ بود). gen یک‌طرفه فقط وقتی «ناشناخته» حساب می‌شود که عنوانِ طرف مقابل همان واژهٔ سری را
 * «بدون عدد» داشته باشد («Galaxy Buds Pro» در برابر «Galaxy Buds2 Pro»)؛ در غیر این صورت خنثی است.
 */
function namesSeriesWithoutNumber(p, vals) {
    const norm = ` ${p.norm} `;
    return vals.some((v) => {
        const word = String(v).split(":")[0];
        return word.length >= 3 && norm.includes(` ${word} `);
    });
}
function levenshtein(a, b) {
    if (a === b)
        return 0;
    if (!a.length)
        return b.length;
    if (!b.length)
        return a.length;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
        const cur = [i];
        for (let j = 1; j <= b.length; j++) {
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        }
        prev = cur;
    }
    return prev[b.length];
}
const digitsOf = (s) => (s.match(/\d/g) ?? []).length;
const lettersOf = (s) => (s.match(/[A-Z]/g) ?? []).length;
function stripPrefixSegs(segs) {
    return segs.length >= 2 && (0, parse_1.isAliasPrefix)(segs[0]) ? segs.slice(1) : segs;
}
function segPrefix(shorter, longer) {
    if (shorter.length >= longer.length)
        return false;
    return shorter.every((s, i) => longer[i] === s);
}
/** نسبت طول کدِ کوتاه به بلند که از آن به بعد اختلاف «پسوند واریانت» است نه «ریشهٔ مدل» */
const STEM_RATIO = 0.8;
function contractedCode(short, long) {
    if (long.segs.length < 2)
        return false;
    const first = long.segs[0];
    if (first.length < 3 || !/[A-Z]/.test(first) || !/\d/.test(first) || !short.canon.startsWith(first))
        return false;
    const suffix = short.canon.slice(first.length);
    // The short form may separate the suffix, but must retain the entire series.
    if (short.segs.length !== 1 && short.raw.toUpperCase() !== `${first}-${suffix}`)
        return false;
    return /^[A-Z]{1,3}$/.test(suffix) && long.segs.at(-1).endsWith(suffix) &&
        /^\d{2,}$/.test(long.canon.slice(first.length, -suffix.length));
}
function phoneticWordMatch(a, b) {
    const [fa, en] = /^[a-z]+$/.test(a) ? [b, a] : [a, b];
    if (!/^[\u0600-\u06ff]{3,}$/u.test(fa) || !/^[a-z]{3,}$/.test(en))
        return false;
    const x = (0, text_1.phoneticSkeleton)(fa);
    const y = (0, text_1.phoneticSkeleton)(en);
    const min = Math.min(x.length, y.length);
    return min >= 3 && (x === y || (min >= 4 && Math.abs(x.length - y.length) <= 1 && levenshtein(x, y) <= 1));
}
function relateCodes(a, b) {
    if (a.canon === b.canon)
        return "equal";
    const [s, l] = a.canon.length <= b.canon.length ? [a, b] : [b, a];
    if (contractedCode(s, l))
        return "tail";
    if (l.canon.endsWith(s.canon)) {
        const leftover = l.canon.slice(0, l.canon.length - s.canon.length);
        if (s.canon.length >= 4 && (0, parse_1.isAliasPrefix)(leftover) && digitsOf(s.canon) >= 2)
            return "alias";
        if (s.canon.length >= 5 && digitsOf(s.canon) >= 3 && lettersOf(s.canon) >= 1)
            return "tail";
    }
    // افزودن بخش (سگمنت) جدید: DH-IPC-HFW1431S ⟷ DH-IPC-HFW1431S-S4
    const sv = [s.segs, stripPrefixSegs(s.segs)];
    const lv = [l.segs, stripPrefixSegs(l.segs)];
    for (const x of sv)
        for (const y of lv)
            if (x.length && segPrefix(x, y))
                return "ext_seg";
    // افزودن حرف/رقم به آخرین بخش: DS-2CD1023G0E-I ⟷ DS-2CD1023G0E-IF
    const strippedS = stripPrefixSegs(s.segs).join("");
    const strippedL = stripPrefixSegs(l.segs).join("");
    if ((l.canon.startsWith(s.canon) && s.canon.length >= 5) || (strippedS.length >= 5 && strippedL.startsWith(strippedS))) {
        // پسوند کوتاه روی یک کد کامل (…-I ⟷ …-IF) = مدل هم‌خانوادهٔ متفاوت؛ کد بسیار کوتاه‌تر = «ریشهٔ مدل» (ابهام، نه تضاد)
        const ratio = strippedL.startsWith(strippedS) ? strippedS.length / strippedL.length : s.canon.length / l.canon.length;
        return ratio >= STEM_RATIO ? "ext_chars" : "stem";
    }
    const ed = levenshtein(strippedS, strippedL);
    const maxLen = Math.max(strippedS.length, strippedL.length);
    let common = 0;
    while (common < strippedS.length && strippedS[common] === strippedL[common])
        common++;
    if (ed <= Math.max(2, Math.ceil(maxLen * 0.2)) || (strippedS.length >= 5 && common >= Math.ceil(strippedS.length * 0.6)))
        return "sibling";
    return "unrelated";
}
function numbersClose(a, b) {
    if (a === b)
        return true;
    const d = Math.abs(a - b);
    const maxAbs = Math.max(Math.abs(a), Math.abs(b), 1e-9);
    if (maxAbs < 1)
        return d / maxAbs <= 0.04;
    return d <= 0.06 || d / maxAbs <= 0.04;
}
function valuesIntersect(a, b) {
    for (const x of a) {
        for (const y of b) {
            if (typeof x === "number" && typeof y === "number") {
                if (numbersClose(x, y))
                    return true;
            }
            else if (String(x) === String(y))
                return true;
        }
    }
    return false;
}
const showVals = (v) => v.join("/");
function isExactRemoteSpec(key) {
    return key === "frequency" || key === "buttons" || key === "bluetooth";
}
// A chip identifier and an RF protocol can coexist. Compare each only to its own kind.
function comparableAttrs({ attrs }) {
    const protocol = attrs.encoding?.filter((value) => (0, parse_1.encodingMode)(String(value)));
    if (!protocol?.length)
        return attrs;
    const { encoding, ...other } = attrs;
    const chips = encoding.filter((value) => !protocol.includes(value));
    return chips.length ? { ...other, encoding: chips, protocol } : { ...other, protocol };
}
function conflictingPrimarySpec(a, b) {
    const other = comparableAttrs(b);
    for (const [key, left] of Object.entries(comparableAttrs(a))) {
        const right = other[key];
        if (!PRIMARY_ATTRS.has(key) || !left.length || !right?.length)
            continue;
        const match = EXACT_PRIMARY_ATTRS.has(key) ? left.some((value) => right.includes(value)) : valuesIntersect(left, right);
        if (!match)
            return `${ATTR_LABEL[key] ?? key} متناقض است (${showVals(left)} در برابر ${showVals(right)})`;
    }
    return undefined;
}
function stem(w) {
    return w.replace(/(?:های|ها|ان|ی|ه|ات)$/u, "");
}
function compareParsed(t, c, opt) {
    const F = opt.flags;
    const notes = [];
    const vetoes = [];
    const blockers = [];
    let hasIdentityBlocker = false;
    let logit = -1.5;
    const scoreComponents = { prior: logit };
    let previousLogit = logit;
    const recordContribution = (name) => {
        scoreComponents[name] = Number((logit - previousLogit).toFixed(4));
        previousLogit = logit;
    };
    /** تضادهای ساختاری (فرم/فناوری/نوع دستگاه/مشخصات اصلی): اگر کد یکسان باشد قفل ریویو، وگرنه وتو */
    const structuralConflicts = [];
    const veto = (cap, reason, identity = true) => {
        vetoes.push({ cap, reason, identity });
    };
    const block = (reason, reviewableBySubq = false) => {
        blockers.push(reason);
        hasIdentityBlocker ||= !reviewableBySubq;
    };
    let seriesMismatch = false;
    const tCodes = t.codes.filter((x) => !x.inCompat);
    const cCodes = c.codes.filter((x) => !x.inCompat);
    const cCompatCodes = c.codes.filter((x) => x.inCompat);
    const targetCoded = tCodes.length > 0;
    const familyMatch = t.family != null && t.family === c.family;
    let familyContentConflict = false;
    // ── ۱) نشانگرهای ریسک (فقط کارت ترب نسبت به محصول سایت)
    if (F.riskMarkers) {
        if (c.counterfeit && !t.counterfeit)
            veto(4, `کارت ترب «${c.counterfeit}» (کپی/غیراصل) است`);
        if (c.defective && !t.defective)
            veto(4, `کارت ترب «${c.defective}» (معیوب/قطعه) است`);
        if (c.used && !t.used)
            veto(8, `کارت ترب کالای دست‌دوم/استوک است («${c.used}») ولی محصول سایت نو است`);
        else if (t.used && !c.used)
            block("محصول سایت استوک است ولی کارت ترب نو است");
        const tp = t.pack;
        const cp = c.pack;
        if (cp && !tp)
            veto(10, `پک/باندل چندعددی تشخیص داده شد («${cp.word}»${cp.qty ? ` ×${cp.qty}` : ""}) ولی محصول سایت تکی است`);
        else if (tp && !cp)
            veto(10, "محصول سایت پک/باندل است ولی کارت ترب تکی است");
        else if (tp && cp) {
            if (tp.qty != null && cp.qty != null && tp.qty !== cp.qty)
                veto(10, `تعداد در پک متفاوت است (سایت ${tp.qty} ، ترب ${cp.qty})`);
            else if (tp.qty == null || cp.qty == null)
                block("تعداد اقلام پک مشخص نیست");
        }
        if (c.bundleWith.length && !t.bundleWith.length) {
            veto(10, `کارت ترب مجموعهٔ ترکیبی است (به‌همراه ${c.bundleWith.join("، ")}) ولی محصول سایت تکی است`);
        }
        else if (t.bundleWith.length && !c.bundleWith.length) {
            block("محصول سایت مجموعهٔ ترکیبی است ولی کارت ترب تکی است");
        }
        if (targetCoded && c.withAccessories.some((item) => !t.withAccessories.includes(item))) {
            veto(10, "اقلام همراه کارت ترب با محصول سایت متفاوت است");
        }
        else if (c.withAccessories.length > t.withAccessories.length)
            notes.push("کارت ترب لوازم همراه ذکر کرده است");
        if (familyMatch && [...new Set(c.withAccessories)].sort().join("|") !== [...new Set(t.withAccessories)].sort().join("|")) {
            familyContentConflict = true;
            block("اقلام همراه خانوادهٔ ریموتگ در عنوان‌های دو کالا یکسان نیست");
        }
    }
    // ── ۲) رده/نوع کالا (head noun)
    let classMatch = "unknown";
    if (F.headClass) {
        const th = t.head;
        const ch = c.head;
        if (c.trailingAccessory && !t.trailingAccessory && (!th || !(0, lexicon_1.isAccessoryClass)(th.cls))) {
            veto(5, `لوازم جانبی/قطعه فرعی در عنوان کارت ترب تشخیص داده شد («${c.trailingAccessory.slice(4)}») ولی محصول سایت کالای اصلی است`);
        }
        if (th && ch) {
            if (th.cls === ch.cls) {
                // A broad noun already contributes lexical evidence. It can rule out a
                // different class, but cannot independently corroborate a match.
                classMatch = th.broad || ch.broad ? "broad" : "match";
                if (classMatch === "match")
                    logit += 1.0;
            }
            else {
                classMatch = "conflict";
                if ((0, lexicon_1.isAccessoryClass)(ch.cls) && !(0, lexicon_1.isAccessoryClass)(th.cls)) {
                    veto(5, `لوازم جانبی/قطعه فرعی تشخیص داده شد (کارت ترب از رده «${ch.cls.slice(4)}» است ولی محصول سایت کالای اصلی است)`);
                }
                else {
                    veto(8, `نوع کالا متفاوت است (محصول سایت «${th.cls}» ، کارت ترب «${ch.cls}»)`);
                }
            }
        }
        else if (th && !ch) {
            logit -= 0.6;
            notes.push("نوع کالا در عنوان ترب مشخص نیست");
        }
        else if (!th && ch) {
            if ((0, lexicon_1.isAccessoryClass)(ch.cls)) {
                veto(5, `کارت ترب لوازم جانبی («${ch.cls.slice(4)}») است ولی محصول سایت کالای اصلی است`);
            }
            else {
                logit -= 0.3;
            }
        }
        // ویژگی‌های فرعی (بولت/دام ، IP/آنالوگ ، DVR/NVR ، اینترنال/اکسترنال ، مدیریتی/غیرمدیریتی)
        if (classMatch === "match" || classMatch === "broad") {
            const featConflicts = [];
            for (const key of ["form", "tech", "hddkind", "mgmt"]) {
                const tv = t.features[key];
                const cv = c.features[key];
                if (tv?.length && cv?.length) {
                    // «IP» به‌تنهایی در برخی عنوان‌ها هر دو فناوری را می‌رساند؛ اشتراک کافی است
                    if (!tv.some((x) => cv.includes(x)))
                        featConflicts.push(`${key}: ${tv.join("/")} ≠ ${cv.join("/")}`);
                    else
                        logit += 0.4;
                }
            }
            const subsOf = (p) => p.hits.filter((h) => h.cls === "recorder" && h.sub).map((h) => h.sub);
            const ts = subsOf(t);
            const cs = subsOf(c);
            if (ts.length && cs.length && !ts.some((x) => cs.includes(x)))
                featConflicts.push(`نوع دستگاه ضبط: ${ts.join("/")} ≠ ${cs.join("/")}`);
            if (F.attrConflicts)
                structuralConflicts.push(...featConflicts);
        }
    }
    recordContribution("type");
    // ── ۳) برند
    const tExplicit = new Set(t.brands);
    const cExplicit = new Set(c.brands);
    const tAll = new Set([...t.brands, ...t.impliedBrands]);
    const cAll = new Set([...c.brands, ...c.impliedBrands]);
    let brand = "unknown";
    let explicitBrandAgree = false;
    if (tAll.size && cAll.size) {
        const inter = (0, lexicon_1.areBrandSetsCompatible)(tAll, cAll);
        brand = inter ? "match" : "conflict";
        explicitBrandAgree = tExplicit.size > 0 && cExplicit.size > 0 && (0, lexicon_1.areBrandSetsCompatible)(tExplicit, cExplicit);
    }
    // ── ۴) کد مدل
    let codeRel = "none";
    let positiveId = false;
    const matchedCodes = [];
    const missingCodes = [];
    let identityKey = "";
    let relBest = null;
    let tcBest = null;
    let ccBest = null;
    let supportedContraction = false;
    if (targetCoded) {
        if (!cCodes.length) {
            logit -= 1.2;
            block("کد مدل در عنوان کارت ترب نیست؛ هویت فقط با مشخصات قابل‌احراز نیست");
            for (const tc of tCodes)
                missingCodes.push(tc.raw);
            if (cCompatCodes.length)
                notes.push("کد مدل فقط در بند «مناسب برای …» ذکر شده (میزبان است نه خود کالا)");
        }
        else {
            const per = tCodes.map((tc) => {
                let best = null;
                for (const cc of cCodes) {
                    const rawRelation = relateCodes(tc, cc);
                    // A learned expansion only resolves the exact contracted pair, never a sibling.
                    const knownExpansion = rawRelation === "tail" && explicitBrandAgree && cCodes.length === 1 && tCodes.length === 1 &&
                        opt.verifiedAliases?.some((alias) => alias.kind === "model_code" && alias.value.toLowerCase() === cc.raw.toLowerCase());
                    const rel = knownExpansion ? "alias" : rawRelation;
                    if (!best || REL_RANK[rel] > REL_RANK[best.rel])
                        best = { rel, cc };
                }
                // A short code repeated in the other language cannot verify the expanded model on the same panel.
                if (best?.rel === "equal" && tCodes.length === 1 && cCodes.length > 1) {
                    const expansion = cCodes.find((cc) => contractedCode(tc, cc));
                    if (expansion)
                        best = { rel: "tail", cc: expansion };
                }
                return { tc, best: best };
            });
            per.sort((x, y) => REL_RANK[y.best.rel] - REL_RANK[x.best.rel]);
            const top = per[0];
            relBest = top.best.rel;
            tcBest = top.tc;
            ccBest = top.best.cc;
            codeRel = relBest;
            for (const p of per)
                (REL_RANK[p.best.rel] >= REL_RANK.ext_seg ? matchedCodes : missingCodes).push(p.tc.raw);
            const spec = Math.max(0.5, Math.min(1, 0.45 + 0.07 * top.tc.canon.length));
            const rank = REL_RANK[relBest];
            if (relBest === "equal") {
                logit += 7.0 * spec;
                notes.push(`کد مدل دقیقاً یکسان: ${top.tc.canon}`);
                positiveId = true;
            }
            else if (relBest === "alias") {
                if (F.aliasCodes) {
                    logit += 5.6 * spec;
                    notes.push(`کد مدل هم‌ارز با حذف پیشوند برند: ${top.tc.raw} ⟷ ${top.best.cc.raw}`);
                    positiveId = true;
                }
                else {
                    veto(20, `کد مدل متفاوت است (${top.tc.raw} ≠ ${top.best.cc.raw})`);
                }
            }
            else if (relBest === "tail") {
                if (F.tailCodes) {
                    logit += 3.4 * spec;
                    notes.push(`کد ناقص منطبق: ${top.tc.raw} ⊂ ${top.best.cc.raw} (کد کامل تأیید نشد)`);
                    supportedContraction = explicitBrandAgree && tCodes.length === 1 && cCodes.length === 1 &&
                        (contractedCode(top.tc, top.best.cc) || contractedCode(top.best.cc, top.tc));
                    block("کد مدل محصول سایت ناقص است و فقط بخشی از کد کارت ترب را می‌پوشاند", supportedContraction);
                }
                else {
                    veto(20, `کد مدل متفاوت است (${top.tc.raw} ≠ ${top.best.cc.raw})`);
                }
            }
            else if (relBest === "ext_seg") {
                logit += 1.6;
                notes.push(`کد مدل با افزوده/کسری بخش پایانی: ${top.tc.raw} ⟷ ${top.best.cc.raw} (ممکن است نسخهٔ متفاوت باشد)`);
                block("پسوند/نسخهٔ کد مدل بین سایت و ترب یکسان نیست");
            }
            else if (relBest === "stem") {
                logit += 0.8;
                notes.push(`کد مدل یکی از دو طرف فقط ریشهٔ مدل است: ${top.tc.raw} ⟷ ${top.best.cc.raw}`);
                block("کد مدل ناقص/ریشه‌ای است و مدل دقیق تایید نشد");
            }
            else if (relBest === "ext_chars" || relBest === "sibling") {
                veto(20, `کد مدل مشابه ولی متفاوت (هم‌خانواده): سایت «${top.tc.raw}» ، ترب «${top.best.cc.raw}»`);
            }
            else {
                veto(20, `عدم تطابق کد مدل فنی: «${tCodes.map((x) => x.raw).join(", ")}» در کارت ترب («${cCodes.map((x) => x.raw).join(", ")}») نیست`);
            }
            // چند کد در محصول سایت: همه باید پوشش داده شوند
            if (rank >= REL_RANK.ext_seg && per.length > 1 && per.some((p) => REL_RANK[p.best.rel] < REL_RANK.ext_seg)) {
                block("محصول سایت چند کد دارد و همهٔ آنها در کارت ترب تایید نشد");
            }
            // کدهای اضافیِ هم‌خانواده در کارت ترب (دو مدل در یک کارت)
            if (rank >= REL_RANK.ext_seg) {
                const extras = cCodes.filter((cc) => cc !== ccBest && tCodes.every((tc) => REL_RANK[relateCodes(tc, cc)] < REL_RANK.ext_seg));
                if (extras.some((cc) => ccBest && REL_RANK[relateCodes(ccBest, cc)] >= REL_RANK.sibling && relateCodes(ccBest, cc) !== "unrelated")) {
                    block("کارت ترب چند مدل هم‌خانواده را با هم ذکر کرده است");
                }
            }
            identityKey = `code:${top.tc.canon}`;
        }
    }
    else if (cCodes.length) {
        logit -= 0.5;
        block("محصول سایت کد مدل ندارد ولی کارت ترب مدل مشخصی دارد؛ تطابق مدل قابل‌احراز نیست");
        notes.push(`کارت ترب کد مدل «${cCodes.map((x) => x.raw.toUpperCase()).join(", ")}» دارد`);
    }
    // قفل‌های وابسته به برند برای کدهای کوتاه/هم‌ارز
    if (targetCoded && relBest && (relBest === "equal" || relBest === "alias") && tcBest && ccBest) {
        const shorter = Math.min(tcBest.canon.length, ccBest.canon.length);
        const shortestCanon = tcBest.canon.length <= ccBest.canon.length ? tcBest.canon : ccBest.canon;
        const distinctive = shorter >= 8 && digitsOf(shortestCanon) >= 3;
        if (relBest === "alias" && !(distinctive || (brand === "match" && explicitBrandAgree))) {
            block("کد با حذف پیشوند برند هم‌ارز شد ولی کد کوتاه است و برند مشترک صریحی تایید نشد");
        }
        if (shorter <= 6 && brand !== "match")
            block("کد مدل کوتاه است و برند مشترکی برای راستی‌آزمایی نیست");
    }
    recordContribution("model");
    // ── ۵) برند: امتیاز/تضاد
    if (brand === "match")
        logit += targetCoded ? 1.0 : 2.0;
    else if (brand === "conflict" && F.brandConflicts) {
        const bothExplicitConflict = tExplicit.size > 0 && cExplicit.size > 0 && !(0, lexicon_1.areBrandSetsCompatible)(tExplicit, cExplicit);
        if (positiveId && relBest === "equal" && !bothExplicitConflict) {
            block(`برند متضاد با وجود کد یکسان (سایت: ${[...tAll].join("/")} ، ترب: ${[...cAll].join("/")})`);
        }
        else {
            veto(22, `برند متفاوت است (سایت: ${[...tAll].join("/")} ، ترب: ${[...cAll].join("/")})`);
        }
    }
    else if (brand === "unknown" && !targetCoded) {
        if (cAll.size && !tAll.size)
            block("برند محصول سایت مشخص نیست ولی کارت ترب برند دارد");
        else if (tAll.size && !cAll.size)
            block("برند کارت ترب در عنوان نیامده است");
    }
    recordContribution("brand");
    // بررسی نسخه/رده (Pro / Plus / Ultra / Lite / Mini / Max / FE)
    const tTiers = t.features.tier ?? [];
    const cTiers = c.features.tier ?? [];
    if (tTiers.length > 0 || cTiers.length > 0) {
        const sameTiers = tTiers.length === cTiers.length && tTiers.every((x) => cTiers.includes(x));
        // Apply the same variant veto to seller titles as to discovery cards, even for a long exact code.
        if (!sameTiers)
            veto(16, `نسخه/واریانت متفاوت است (سایت «${tTiers.join("/") || "معمولی"}» ≠ ترب «${cTiers.join("/") || "معمولی"}»)`);
    }
    // ── ۶) مشخصات تایپ‌شده
    const idByCode = positiveId; // شناسایی مثبت از راه کد (equal/alias)
    const targetAttrs = comparableAttrs(t);
    const candidateAttrs = comparableAttrs(c);
    const attrKeys = new Set([...Object.keys(targetAttrs), ...Object.keys(candidateAttrs)]);
    const bothRemotes = t.head?.cls === "acc:remote" && c.head?.cls === "acc:remote";
    const sameRemoteFrequency = bothRemotes && t.attrs.frequency?.length === 1 && c.attrs.frequency?.length === 1 &&
        t.attrs.frequency[0] === c.attrs.frequency[0];
    const sameShutterApplication = t.attrs.control_application?.includes("shutter") && c.attrs.control_application?.includes("shutter");
    let attrMatches = 0;
    let primaryUnverified = 0;
    let primaryExtra = 0;
    const hardConflicts = [];
    const softConflicts = [];
    const multiValued = [];
    for (const key of attrKeys) {
        const tv = targetAttrs[key];
        const cv = candidateAttrs[key];
        const primary = PRIMARY_ATTRS.has(key);
        const remoteSpec = bothRemotes && isExactRemoteSpec(key);
        const label = ATTR_LABEL[key] ?? key;
        if (primary && ((tv?.length ?? 0) > 1 || (cv?.length ?? 0) > 1)) {
            if ((key === "encoding" || key === "protocol") && F.attrConflicts)
                block(`چند مقدار متفاوت برای ${label} گزارش شده است`);
            else if (remoteSpec && F.attrConflicts)
                veto(18, `یک عنوان چند مقدار متفاوت برای ${label} دارد`);
            else
                multiValued.push(label);
        }
        if (tv?.length && cv?.length) {
            if (EXACT_PRIMARY_ATTRS.has(key) ? tv.some((value) => cv.includes(value)) : valuesIntersect(tv, cv)) {
                attrMatches++;
                logit += targetCoded ? 0.35 : 0.9;
            }
            else if (primary) {
                const conflict = `${label}: سایت «${showVals(tv)}» ، ترب «${showVals(cv)}»`;
                if (remoteSpec) {
                    if (F.attrConflicts)
                        veto(18, `تضاد مشخصات فنی: ${conflict}`);
                }
                else
                    hardConflicts.push(conflict);
            }
            else
                softConflicts.push(`${label}: «${showVals(tv)}» ≠ «${showVals(cv)}»`);
        }
        else if (key === "buttons" && sameRemoteFrequency) {
            continue; // تعداد دکمهٔ ذکرنشده را با فرکانس مشترک می‌توان نادیده گرفت.
        }
        else if (key === "shutter_motor" && sameShutterApplication) {
            continue; // برخی فروشندگان نوع موتور را در عنوان پنل کرکره ذکر نمی‌کنند.
        }
        else if (tv?.length && !cv?.length) {
            // رزولوشن: mp سایت در برابر 1080p ترب
            if (key === "mp" && c.attrs.res?.length) {
                const ok = tv.some((x) => typeof x === "number" && c.attrs.res.some((y) => typeof y === "number" && Math.abs(x - y) <= 1.01));
                if (!ok)
                    softConflicts.push(`رزولوشن: سایت ${showVals(tv)}MP ، ترب ${showVals(c.attrs.res)}MP-معادل`);
                else
                    attrMatches++;
            }
            else if (key === "gen") {
                if (namesSeriesWithoutNumber(c, tv))
                    primaryUnverified++;
            }
            else if (primary && (key !== "poe" || t.head?.cls === "switch"))
                primaryUnverified++;
        }
        else if (cv?.length && !tv?.length) {
            if (key === "res" && t.attrs.mp?.length)
                continue;
            if (key === "gen") {
                if (namesSeriesWithoutNumber(t, cv))
                    primaryExtra++;
                continue;
            }
            if (primary)
                primaryExtra++;
        }
    }
    if (hardConflicts.length && F.attrConflicts)
        structuralConflicts.push(...hardConflicts);
    if (structuralConflicts.length) {
        if (idByCode)
            block(`تضاد مشخصات با وجود کد مدل یکسان — ${structuralConflicts.join(" | ")}`);
        else
            veto(18, `تضاد مشخصات فنی: ${structuralConflicts.join(" | ")}`);
    }
    if (softConflicts.length && F.attrConflicts) {
        if (idByCode)
            notes.push(`مشخصهٔ فرعی متفاوت (با کد یکسان، قفل نمی‌کند): ${softConflicts.join(" | ")}`);
        else {
            logit -= 1.5;
            block(`مشخصهٔ فرعی متفاوت: ${softConflicts.join(" | ")}`);
        }
    }
    if (multiValued.length && !idByCode)
        block(`یک عنوان چند مقدار متفاوت برای ${[...new Set(multiValued)].join("، ")} دارد (مجموعهٔ چندنسخه‌ای/عنوان متناقض)`);
    if (!targetCoded) {
        if (primaryUnverified)
            block("بخشی از مشخصات محصول سایت در کارت ترب ذکر نشده و راستی‌آزمایی نشد");
        if (primaryExtra)
            block("کارت ترب مشخصاتی دارد که در محصول سایت ذکر نشده (ممکن است مدل متفاوتی باشد)");
    }
    for (const conflict of c.evidenceConflicts ?? [])
        block(conflict);
    recordContribution("specifications");
    // ── ۷) واژه‌های توصیفی (مهم‌تر برای کالای بی‌کد — با سیاست حساس به رده)
    const tDescWords = t.descriptorWords ?? t.words;
    const cDescWords = c.descriptorWords ?? c.words;
    const descCmp = (0, descriptors_1.compareTitleDescriptors)(tDescWords, t.norm, cDescWords, c.norm, t.head?.cls ?? c.head?.cls, opt.descriptorPolicy);
    const cWords = new Set(c.words.map(stem));
    const matchedSeries = new Set();
    for (const word of descCmp.unmatchedTargetHard) {
        const series = descCmp.unmatchedCandHard.find((other) => !matchedSeries.has(other) && phoneticWordMatch(word, other));
        if (!series)
            continue;
        cWords.add(stem(word));
        matchedSeries.add(series);
        notes.push(`هم‌خوانی آوایی نام سری: ${word} ↔ ${series}`);
        const verified = opt.verifiedAliases?.some((alias) => alias.kind === "commercial_name" && alias.value.toLowerCase() === series);
        if (!targetCoded && !verified && (attrMatches < 2 || !explicitBrandAgree || classMatch !== "match")) {
            block("شباهت آوایی نام سری به شواهد فنی مستقل نیاز دارد");
        }
    }
    const cNorm = ` ${c.norm} `;
    let coverage = 1;
    if (descCmp.matchedColors.length > 0 && !targetCoded) {
        logit += 0.35;
        notes.push(`هم‌خوانی توصیف رنگ: ${descCmp.matchedColors.join("، ")}`);
    }
    const softTargetSet = new Set(descCmp.unmatchedTargetSoft.map((item) => item.split(":").slice(1).join(":")));
    const hardTargetWords = t.words.filter((w) => !softTargetSet.has(w));
    // §5/§6 سند رخداد — مقایسهٔ خانوادهٔ طراحی نام‌دار با تحمل املایی؛ تعارض اثبات‌شده وتو، مارکر یک‌طرفه جریمه/بلاکر.
    // مارکر وقتی «بیان‌نشده» است که اسم خانواده هیچ‌جا در عنوان طرف مقابل نیامده باشد (حتی بدون واژهٔ «طرح»).
    const familyCmpRaw = (0, descriptors_1.compareNamedFamilies)(t.designFamily, c.designFamily);
    const familyCmp = {
        familyMismatch: familyCmpRaw.familyMismatch,
        unexplainedCandFamily: familyCmpRaw.unexplainedCandFamily.filter((noun) => !(0, descriptors_1.familyNounExplained)(noun, t.words, t.norm)),
        unexplainedTargetFamily: familyCmpRaw.unexplainedTargetFamily.filter((noun) => !(0, descriptors_1.familyNounExplained)(noun, c.words, c.norm)),
    };
    if (familyCmp.familyMismatch) {
        veto(20, `خانوادهٔ طراحی نام‌دار متفاوت است (طرح ${t.designFamily} ≠ طرح ${c.designFamily})`);
    }
    // کف پوشش ۰٫۵۵/۰٫۳۵ فقط وقتی معنادار است که کارت هیچ توصیف‌گر سختِ پوشش‌نداده یا خانوادهٔ نام‌دارِ بدون پشتوانه ندارد؛
    // نشت تطابق رنگِ descriptorWords به متر پوشش واژه‌ای نباید به کارتی که هیچ واژهٔ هدف را ندارد امتیاز کف بدهد.
    const familyFloorAllowed = descCmp.unmatchedCandHard.length === 0 && familyCmp.unexplainedCandFamily.length === 0 && !familyCmp.familyMismatch;
    if (t.words.length) {
        let hit = 0;
        for (const w of t.words)
            if (cWords.has(stem(w)) || cNorm.includes(` ${w} `))
                hit++;
        coverage = hit / t.words.length;
        const hardHit = hardTargetWords.filter((w) => cWords.has(stem(w)) || cNorm.includes(` ${w} `)).length;
        const hardCoverage = hardTargetWords.length ? hardHit / hardTargetWords.length : 1;
        const effectiveCoverage = hardTargetWords.length
            ? hardCoverage
            : familyFloorAllowed
                ? Math.max(coverage, descCmp.matchedColors.length > 0 ? 0.55 : 0.35)
                : coverage;
        logit += (targetCoded ? 0.5 : 1.4) * effectiveCoverage - (targetCoded ? 0.2 : 0.5);
        if (!targetCoded) {
            const need = hardTargetWords.length >= 4 ? 0.75 : 0.99;
            if (hardTargetWords.length > 0 && hardCoverage < need) {
                logit -= 1.0;
                block("واژه‌های اختصاصی محصول سایت (نام سری/نسخه) در کارت ترب پوشش کامل ندارد");
            }
            else if (descCmp.unmatchedTargetSoft.length > 0) {
                block(`توصیفات غیرفنی محصول سایت (ظاهر/جنس/شکل/بازاریابی) در کارت ترب یکسان نیست (${descCmp.unmatchedTargetSoft.map((x) => x.split(":")[1]).slice(0, 3).join("، ")})`, descCmp.unmatchedTargetSoft.every((item) => item.startsWith("marketing:")));
            }
            if (familyCmp.unexplainedCandFamily.length > 0) {
                logit -= 1.0;
                block(`کارت ترب خانوادهٔ طراحی نام‌دار («طرح ${familyCmp.unexplainedCandFamily[0]}») دارد که در محصول سایت نیامده است`);
            }
            else if (familyCmp.unexplainedTargetFamily.length > 0) {
                notes.push(`خانوادهٔ طراحی نام‌دار محصول سایت («طرح ${familyCmp.unexplainedTargetFamily[0]}») در کارت ترب نیامده است`);
                missingCodes.push(`طرح ${familyCmp.unexplainedTargetFamily[0]}`);
            }
        }
    }
    // واژه‌های اختصاصیِ فقط-در-ترب: نام سری لاتین (Elements/Extreme)، واژهٔ نوع‌ساز (مدیریتی/پرو) یا توضیحات زیاد
    // ⇒ برای کالای بی‌کد مانع تایید خودکارند؛ توصیفات نرمِ ظاهر/جنس/شکل فقط ابهام (نیازمند بررسی) می‌سازند نه رد قطعی.
    const tStems = new Set(t.words.map(stem));
    const tNorm = ` ${t.norm} `;
    const hardCandOnly = descCmp.unmatchedCandHard.filter((w) => !matchedSeries.has(w) && !tStems.has(stem(w)) && !tNorm.includes(` ${w} `));
    if (!targetCoded) {
        const latin = hardCandOnly.filter((w) => /^[a-z]{3,}$/.test(w));
        const variant = [...new Set([...hardCandOnly.filter((w) => lexicon_1.VARIANT_WORDS.has(w)), ...descCmp.strictVariantMismatch.filter((w) => !tStems.has(stem(w)) && !tNorm.includes(` ${w} `))])];
        const other = hardCandOnly.filter((w) => !/^[a-z]{3,}$/.test(w) && !lexicon_1.VARIANT_WORDS.has(w));
        // Penalize a competing name without turning an uncertain transliteration into a permanent veto.
        if (latin.length && explicitBrandAgree && hardTargetWords.length === 1 && coverage === 0 &&
            (attrMatches >= 2 || latin.some((word) => /^(?:مدل|model)$/.test(c.tokens[c.tokens.indexOf(word) - 1])))) {
            seriesMismatch = true;
            logit -= 4;
        }
        if (latin.length)
            block(`کارت ترب نام سری/نسخهٔ لاتین دارد که در محصول سایت نیست («${latin.slice(0, 3).join("، ")}»)`);
        else if (variant.length)
            block(`کارت ترب واژهٔ نوع‌ساز دارد که در محصول سایت نیست («${variant.slice(0, 3).join("، ")}»)`);
        else if (other.length > (brand === "match" ? 3 : 1)) {
            // جریمهٔ متقارن سمت کارت (آینهٔ جریمهٔ −۱٫۰ واژه‌های اختصاصی هدف): توضیحات اختصاصیِ پوشش‌نداده امتیاز را هم پایین می‌آورند.
            logit -= 1.0;
            block("کارت ترب توضیحات اختصاصی بیشتری از محصول سایت دارد (برند/سری/نسخهٔ احتمالاً متفاوت)");
        }
        else if (descCmp.unmatchedCandSoft.length > 0 &&
            (descCmp.unmatchedTargetSoft.length === 0 || descCmp.unmatchedTargetSoft.every((x) => x.startsWith("marketing:")))) {
            // عدم‌تقارن سرکوب اصلاح شد: صفت بازاریابیِ تنها در هدف دیگر دروازهٔ این بلاکر را برای همهٔ کارت‌ها باز نمی‌کند.
            block(`کارت ترب توصیف ظاهری/جنس/شکل متفاوتی دارد (${descCmp.unmatchedCandSoft.map((x) => x.split(":")[1]).slice(0, 3).join("، ")})`, descCmp.unmatchedCandSoft.every((item) => item.startsWith("marketing:")));
        }
        for (const key of ["form", "tech", "hddkind"]) {
            if (c.features[key]?.length && !t.features[key]?.length)
                block(`کارت ترب ویژگی «${c.features[key].join("/")}» دارد که در محصول سایت ذکر نشده`);
        }
    }
    if (c.designStyle && !t.designStyle) {
        const designNoun = c.designStyle.replace(/^طرح\s+/, "");
        const nounInTarget = Boolean(designNoun) && (tStems.has(stem(designNoun)) || tNorm.includes(` ${designNoun} `));
        if (nounInTarget && brand === "match") {
            notes.push(`عبارت «${c.designStyle}» در کنار برند منطبق به‌عنوان توصیف شکل ظاهری تفسیر شد`);
        }
        else {
            block(`عبارت «${c.designStyle}» ممکن است توصیف شکل ظاهری یا کالای مشابه باشد و نیازمند بررسی است`);
        }
    }
    recordContribution("title");
    // ── ۸) قیمت (لنگر نرم) و سخت‌گیری کالای گران‌قیمت
    const isHighValue = opt.anchorPriceToman != null && Number.isFinite(opt.anchorPriceToman) && opt.anchorPriceToman >= 10_000_000;
    if (isHighValue) {
        if (brand !== "match") {
            block("کالای گران‌قیمت است و برند مشترک بین محصول سایت و کارت ترب احراز نشد");
        }
        if (!targetCoded && opt.anchorPriceToman >= 15_000_000) {
            block("کالای بسیار گران‌قیمت بدون کد مدل است و تایید خودکار بدون بازبینی مجاز نیست");
        }
        if (primaryUnverified > 0) {
            block("در کالای گران‌قیمت، تمام مشخصات اصلی عنوان سایت باید در کارت ترب تایید شود");
        }
    }
    if (F.softPrice && opt.priceRatio != null && Number.isFinite(opt.priceRatio) && opt.priceRatio > 0) {
        const r = opt.priceRatio;
        if (r < 0.42) {
            veto(12, `قیمت کارت ترب بیش از ۵۸٪ کمتر از لنگر قیمت محصول است — احتمال قطعه جانبی یا کالای اشتباه`, false);
        }
        else if (r > 2.3) {
            veto(15, `قیمت کارت ترب بیش از ۲.۳ برابر لنگر قیمت محصول است — احتمال پک چندتایی یا مدل بالاتر`, false);
        }
        else if (r < 0.55 || r > 1.9) {
            logit -= 1.6;
            block("قیمت کارت ترب نسبت به لنگر قیمت محصول غیرعادی است");
        }
        else if (isHighValue && (r < 0.65 || r > 1.55)) {
            logit -= 0.8;
            block("برای کالای گران‌قیمت، انحراف قیمت کارت ترب نسبت به لنگر محصول بیش از حد مجاز است");
        }
        else if (r >= 0.85 && r <= 1.3) {
            logit += 0.5;
            notes.push("هم‌خوانی قیمت با لنگر محصول");
        }
    }
    recordContribution("price");
    // ── ۹) معیار تایید برای کالای بی‌کد: همهٔ مشخصات راستی‌آزمایی‌شده + رده + برند (یا هر دو نامعلوم) + هم‌خوانی قیمت
    if (t.family === "remotag") {
        if (!familyMatch && !idByCode)
            block("نام متمایز ریموتگ در عنوان خودِ کالا احراز نشد");
        const sameNamedModel = Boolean(t.attrs.access_model?.length && c.attrs.access_model?.length &&
            valuesIntersect(t.attrs.access_model, c.attrs.access_model));
        const corroboratedSpec = ["volt", "frequency", "ch"].some((key) => t.attrs[key]?.length && c.attrs[key]?.length && valuesIntersect(t.attrs[key], c.attrs[key]));
        if (!idByCode && !(familyMatch && sameNamedModel && corroboratedSpec)) {
            block("خانوادهٔ ریموتگ شناخته شد، ولی مدل دقیق و مشخصات فنی مشترک برای تأیید کافی نیست");
        }
    }
    if (!targetCoded) {
        const hasAnchorEvidence = attrMatches > 0 || (t.words.length > 0 && coverage >= 0.99);
        const brandOk = brand === "match";
        if (classMatch !== "match")
            block("نوع کالا برای راستی‌آزمایی بدون کد مدل کافی نیست");
        if (!brandOk)
            block("برند مشترک برای کالای بدون کد مدل تایید نشد");
        if (!hasAnchorEvidence)
            block("مشخصه‌ای برای راستی‌آزمایی کالای بدون کد مدل وجود ندارد");
        if (F.softPrice && opt.priceRatio != null && (opt.priceRatio < 0.6 || opt.priceRatio > 1.7)) {
            block("برای کالای بدون کد مدل، قیمت کارت ترب باید به لنگر قیمت نزدیک باشد (۰٫۶ تا ۱٫۷ برابر)");
        }
        positiveId = blockers.length === 0 && !vetoes.length && classMatch === "match" && brandOk && hasAnchorEvidence;
        if (positiveId)
            logit += 2.4;
    }
    recordContribution("positiveIdentification");
    const identityVeto = vetoes.find((v) => v.identity)?.reason ?? structuralConflicts[0];
    const onlyMarketingDifferences = [...descCmp.unmatchedTargetSoft, ...descCmp.unmatchedCandSoft]
        .every((item) => item.startsWith("marketing:"));
    const codelessIdentitySupport = !targetCoded && !cCodes.length && explicitBrandAgree && classMatch === "match" &&
        attrMatches > 0 && hardTargetWords.length > 0 && hardCandOnly.length === 0 && onlyMarketingDifferences &&
        hardTargetWords.every((word) => cWords.has(stem(word)) || cNorm.includes(` ${word} `)) &&
        [...attrKeys].every((key) => !PRIMARY_ATTRS.has(key) ||
            (targetAttrs[key]?.length === 1 && candidateAttrs[key]?.length === 1 && targetAttrs[key][0] === candidateAttrs[key][0]));
    const contractionSupport = supportedContraction && !primaryUnverified && !primaryExtra &&
        (classMatch === "match" || attrMatches > 0 || (!t.words.length && !c.words.length) || t.words.some((word) => c.words.includes(word)));
    // ───── ترکیب نهایی
    const reviewCap = Math.min(opt.approveAbovePct - 1, Math.max(opt.rejectBelowPct + 5, opt.approveAbovePct - 6));
    const rawScore = Math.round(100 * sigmoid(logit));
    let score = rawScore;
    let rejectReason;
    if (vetoes.length) {
        const cap = Math.min(...vetoes.map((v) => v.cap));
        score = Math.min(score, cap);
        rejectReason = vetoes.map((v) => v.reason).join(" ؛ ");
    }
    else {
        if (blockers.length)
            score = Math.min(score, reviewCap);
        if (F.approveNeedsId && !positiveId)
            score = Math.min(score, reviewCap);
    }
    score = Math.max(0, Math.min(100, score));
    if (seriesMismatch)
        score = Math.min(15, score);
    const verdict = vetoes.length ? "reject" : (0, systemone_supervisor_1.classifyThreeZoneScore)(score, opt.rejectBelowPct, opt.approveAbovePct);
    if (verdict === "reject" && !rejectReason) {
        rejectReason = `امتیاز تطابق (${score}%) زیر خط قرمز رد ناظر (${opt.rejectBelowPct}%) است`;
    }
    if (!identityKey) {
        identityKey = `desc:${[...tAll].sort().join(",")}|${t.head?.cls ?? "?"}|${Object.entries(c.attrs)
            // فرکانس مشترک اجازه می‌دهد کارت‌هایی با تعداد دکمهٔ ذکرنشده هم‌هویت باشند.
            .filter(([key]) => !SOFT_ATTRS.has(key) && (key !== "gen" || Boolean(t.attrs.gen?.length)) && (key !== "buttons" || !sameRemoteFrequency))
            .map(([k, v]) => `${k}=${showVals(v)}`)
            .sort()
            .join(",")}|fam:${t.designFamily ?? ""}>${c.designFamily ?? ""}`;
    }
    return {
        score,
        verdict,
        rejectReason,
        matchedCodes,
        missingCodes,
        notes: [...notes, ...blockers.map((b) => `⚠ ${b}`)],
        codeRel,
        brand,
        identityKey,
        positiveId,
        blockers,
        vetoes: vetoes.map((v) => v.reason),
        identityVeto,
        supportsSubqApproval: !hasIdentityBlocker && !vetoes.length && !identityVeto && (idByCode || codelessIdentitySupport || contractionSupport),
        hasConflict: vetoes.length > 0 || structuralConflicts.length > 0 || familyContentConflict || familyCmp.familyMismatch ||
            Boolean(c.evidenceConflicts?.length) || codeRel === "ext_seg" || codeRel === "ext_chars" || codeRel === "sibling",
        seriesMismatch,
        familyConflict: familyCmp.familyMismatch,
        unexplainedFamily: [...familyCmp.unexplainedCandFamily, ...familyCmp.unexplainedTargetFamily],
        scoreComponents,
        rawScore,
    };
}
