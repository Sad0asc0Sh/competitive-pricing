/**
 * واژگان دامنهٔ موتور تطابق v2: برندها، رده‌های کالا (head noun)، نشانگرها (پک/استوک/کپی/سازگاری) و واژه‌های بی‌اثر.
 * همهٔ عبارت‌ها هنگام بارگذاری با همان نرمال‌ساز متن عنوان‌ها یکسان‌سازی می‌شوند.
 * توسعه: برای افزودن برند/دستهٔ جدید فقط همین فایل را ویرایش کنید.
 */
import { normalizeText, numberFromToken, tokenize } from "./text";

// ───────────────────────────── برندها ─────────────────────────────

interface BrandDef {
  /** عبارت‌های معادل (فارسی/انگلیسی/املاهای رایج) */
  aliases: string[];
  /** برند مادر (زیر‌برند ⇒ مادر): تضاد برند را نرم می‌کند */
  parent?: string;
  /** پیشوند کد مدل که این برند استفاده می‌کند و فروشندگان اغلب حذفش می‌کنند (DS- ، DH- ، TL-) */
  codePrefixes?: string[];
}

const BRAND_DEFS: Record<string, BrandDef> = {
  hikvision: { aliases: ["هایک ویژن", "هایکویژن", "هایک", "hikvision", "hik vision", "hik"], codePrefixes: ["ds", "ids"] },
  hilook: { aliases: ["هایلوک", "های لوک", "hilook"], parent: "hikvision" },
  ezviz: { aliases: ["ایزویز", "ezviz"], parent: "hikvision" },
  dahua: { aliases: ["داهوا", "دهوا", "dahua"], codePrefixes: ["dh", "dhi"] },
  imou: { aliases: ["ایمو", "imou"], parent: "dahua" },
  uniview: { aliases: ["یونی ویو", "یونیویو", "uniview", "unv"] },
  uniarch: { aliases: ["یونی آرک", "uniarch"] },
  tiandy: { aliases: ["تیاندی", "tiandy"] },
  vivotek: { aliases: ["ویوتک", "vivotek"] },
  axis: { aliases: ["اکسیس", "axis"] },
  bosch: { aliases: ["بوش", "bosch"] },
  sony: { aliases: ["سونی", "sony"] },
  panasonic: { aliases: ["پاناسونیک", "panasonic"] },
  reolink: { aliases: ["ریولینک", "reolink"] },
  zkteco: { aliases: ["زد کی تکو", "زدکی تکو", "zkteco"] },
  wd: { aliases: ["وسترن دیجیتال", "وسترن", "western digital", "westerndigital", "wdc", "wd"] },
  seagate: { aliases: ["سیگیت", "seagate"] },
  toshiba: { aliases: ["توشیبا", "toshiba"] },
  samsung: { aliases: ["سامسونگ", "samsung"] },
  sandisk: { aliases: ["سن دیسک", "سندیسک", "sandisk"] },
  kingston: { aliases: ["کینگستون", "kingston"] },
  lexar: { aliases: ["لکسار", "lexar"] },
  adata: { aliases: ["ای دیتا", "ایدیتا", "adata"] },
  transcend: { aliases: ["ترنسند", "transcend"] },
  tplink: { aliases: ["تی پی لینک", "تیپیلینک", "tp link", "tp-link", "tplink"], codePrefixes: ["tl"] },
  tapo: { aliases: ["تاپو", "tapo"], parent: "tplink" },
  dlink: { aliases: ["دی لینک", "دیلینک", "d link", "d-link", "dlink"] },
  mikrotik: { aliases: ["میکروتیک", "mikrotik"] },
  tenda: { aliases: ["تندا", "tenda"] },
  mercusys: { aliases: ["مرکوسیس", "mercusys"] },
  totolink: { aliases: ["توتولینک", "totolink"] },
  netgear: { aliases: ["نت گیر", "نتگیر", "netgear"] },
  linksys: { aliases: ["لینکسیس", "linksys"] },
  cisco: { aliases: ["سیسکو", "cisco"] },
  huawei: { aliases: ["هواوی", "huawei"] },
  zyxel: { aliases: ["زایکسل", "zyxel"] },
  ubiquiti: { aliases: ["یوبیکوییتی", "ubiquiti", "ubnt"] },
  asus: { aliases: ["ایسوس", "asus"] },
  hp: { aliases: ["اچ پی", "hp"] },
  dell: { aliases: ["دل", "dell"] },
  lg: { aliases: ["ال جی", "lg"] },
  aoc: { aliases: ["ای او سی", "aoc"] },
  benq: { aliases: ["بنکیو", "benq"] },
  dnet: { aliases: ["دی نت", "دینت", "d net", "d-net", "dnet"] },
  legrand: { aliases: ["لگراند", "legrand"] },
  nexans: { aliases: ["نگزنس", "نکسانس", "nexans"] },
  belden: { aliases: ["بلدن", "belden"] },
  apc: { aliases: ["ای پی سی", "apc"] },
  silex: { aliases: ["سایلکس", "silex"] },
  nice: { aliases: ["نایس"] },
  xiaomi: { aliases: ["شیائومی", "شیاومی", "xiaomi", "mi"] },
  redmi: { aliases: ["ردمی", "redmi"], parent: "xiaomi" },
  poco: { aliases: ["پوکو", "poco"], parent: "xiaomi" },
  logitech: { aliases: ["لاجیتک", "logitech"] },
  // ── برق صنعتی و اتوماسیون
  schneider: { aliases: ["اشنایدر الکتریک", "اشنایدر", "schneider electric", "schneider"] },
  telemecanique: { aliases: ["تله مکانیک", "تل مکانیک", "telemecanique"], parent: "schneider" },
  abb: { aliases: ["ای بی بی", "abb"] },
  siemens: { aliases: ["زیمنس", "siemens"] },
  hyundai: { aliases: ["هیوندای", "هیوندا", "hyundai"] },
  ls: { aliases: ["ال اس الکتریک", "ال اس", "ls electric", "lsis", "ls"] },
  chint: { aliases: ["چینت", "چنت", "chint"] },
  delixi: { aliases: ["دلیکسی", "delixi"] },
  finder: { aliases: ["فایندر", "finder"] },
  omron: { aliases: ["امرن", "امرون", "omron"] },
  autonics: { aliases: ["اتونیکس", "آتونیکس", "autonics"] },
  meanwell: { aliases: ["مین ول", "مینوئل", "mean well", "meanwell"] },
  delta: { aliases: ["دلتا", "delta"] },
  parsfanal: { aliases: ["پارس فانال", "پارسفانال", "pars fanal", "parsfanal"] },
  parman: { aliases: ["پارمان", "parman"] },
  shivaamvaj: { aliases: ["شیوا امواج", "shiva amvaj"] },
  faraz: { aliases: ["فراز", "faraz"] },
  khazar: { aliases: ["خزر الکتریک", "خزر", "khazar"] },
  kavian: { aliases: ["کاویان", "kavian"] },
  // ── ریموت، جک، کرکره و آیفون
  beta: { aliases: ["بتا", "beta"] },
  ktm: { aliases: ["کی تی ام", "کیتیام", "ktm"] },
  hsp: { aliases: ["اچ اس پی", "اچاسپی", "hsp"] },
  simaran: { aliases: ["سیماران", "simaran"] },
  taba: { aliases: ["تابا الکترونیک", "تابا", "taba electronics", "taba"] },
  electropeyk: { aliases: ["الکترو پیک", "الکتروپیک", "electro peyk", "electropeyk", "electro pik", "electropik"] },
  suzuki: { aliases: ["سوزوکی", "suzuki"] },
  commax: { aliases: ["کوماکس", "کومکس", "commax"] },
  bft: { aliases: ["بی اف تی", "بیافتی", "bft"] },
  proteco: { aliases: ["پروتکو", "پرو تکو", "proteco"] },
  beninca: { aliases: ["بنینکا", "بن اینکا", "beninca", "benincà"] },
  calypso: { aliases: ["کالیپسو", "calypso"] },
  somfy: { aliases: ["سومفی", "سامفی", "somfy"] },
  yota: { aliases: ["یوتا", "yota"] },
  rosta: { aliases: ["روستا", "رستا", "rosta"] },
  silca: { aliases: ["سیلکا", "silca"] },
  faac: { aliases: ["فک", "فاک", "اف ای ای سی", "faac"] },
  // ── دیجیتال و مصرفی
  apple: { aliases: ["اپل", "apple"] },
  honor: { aliases: ["آنر", "هانر", "honor"] },
  nokia: { aliases: ["نوکیا", "nokia"] },
  motorola: { aliases: ["موتورولا", "motorola"] },
  crucial: { aliases: ["کروشیال", "crucial"] },
  corsair: { aliases: ["کورسیر", "corsair"] },
  msi: { aliases: ["ام اس آی", "ام اس ای", "msi"] },
  lenovo: { aliases: ["لنوو", "lenovo"] },
  anker: { aliases: ["انکر", "anker"] },
  baseus: { aliases: ["باسئوس", "بیسوس", "baseus"] },
  philips: { aliases: ["فیلیپس", "philips"] },
  osram: { aliases: ["اسرام", "اوسرام", "osram"] },
};

export interface BrandInfo {
  id: string;
  parent?: string;
  codePrefixes: string[];
}

const BRAND_INFO = new Map<string, BrandInfo>();
/** شاخص عبارت‌های برند: توکن‌های اول → فهرست [aliasTokens, brandId] به ترتیب طولانی‌ترین */
const BRAND_INDEX = new Map<string, Array<{ tokens: string[]; id: string }>>();

for (const [id, def] of Object.entries(BRAND_DEFS)) {
  BRAND_INFO.set(id, { id, parent: def.parent, codePrefixes: def.codePrefixes ?? [] });
  for (const alias of def.aliases) {
    const tokens = tokenize(normalizeText(alias));
    if (!tokens.length) continue;
    const bucket = BRAND_INDEX.get(tokens[0]) ?? [];
    bucket.push({ tokens, id });
    bucket.sort((a, b) => b.tokens.length - a.tokens.length);
    BRAND_INDEX.set(tokens[0], bucket);
  }
}

export function brandInfo(id: string): BrandInfo | undefined {
  return BRAND_INFO.get(id);
}

/** Primary Persian and Latin display aliases for a recognized brand id. */
export function brandDisplayAliases(brandId: string): { fa?: string; en?: string } {
  const def = BRAND_DEFS[brandId];
  if (!def) return {};
  const fa = def.aliases.find((alias) => /[\u0600-\u06FF]/.test(alias));
  const en = def.aliases.find((alias) => /^[a-z0-9 .-]+$/i.test(alias));
  return {
    ...(fa ? { fa: normalizeText(fa) } : {}),
    ...(en ? { en: normalizeText(en) } : {}),
  };
}

/** برند مادر را هم اضافه می‌کند (tapo ⇒ tplink) */
export function expandBrands(ids: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const id of ids) {
    out.add(id);
    const parent = BRAND_INFO.get(id)?.parent;
    if (parent) out.add(parent);
  }
  return out;
}

/** بررسی سازگاری دو برند: زیربرند با برند مادر خود سازگار است، اما دو زیربرند مجزا (hilook ≠ ezviz ، redmi ≠ poco) با هم در تضادند */
export function areBrandsCompatible(a: string, b: string): boolean {
  if (a === b) return true;
  const pa = BRAND_INFO.get(a)?.parent;
  const pb = BRAND_INFO.get(b)?.parent;
  return pa === b || pb === a;
}

export function areBrandSetsCompatible(setA: Iterable<string>, setB: Iterable<string>): boolean {
  for (const a of setA) {
    for (const b of setB) {
      if (areBrandsCompatible(a, b)) return true;
    }
  }
  return false;
}

export function areKnownBrandSetsCompatible(a: string[], b: string[]): boolean {
  return !a.length || !b.length ||
    (a.every((id) => areBrandSetsCompatible([id], b)) && b.every((id) => areBrandSetsCompatible([id], a)));
}

/** اسکن برندهای صریح و ثبت نام‌های تجاری که در عبارت «طرح ...» آمده‌اند */
export function scanBrands(tokens: string[]): { ids: string[]; consumed: Set<number>; designAliasLengths: Map<number, number> } {
  const ids = new Set<string>();
  const consumed = new Set<number>();
  const designAliasLengths = new Map<number, number>();
  const hasRemoteContext = tokens.some((token) =>
    ["ریموتگ", "ریموت", "جک", "کرکره", "ایفون", "remote"].includes(token) || shutterMotorType(token) === "tubular");
  for (let i = 0; i < tokens.length; i++) {
    const bucket = BRAND_INDEX.get(tokens[i]);
    if (!bucket) continue;
    const isDesign = tokens[i - 1] === "طرح";
    for (const cand of bucket) {
      if (cand.id === "beta" && !isDesign && !hasRemoteContext && !["برند", "brand"].includes(tokens[i - 1])) continue;
      if (cand.tokens.every((t, k) => tokens[i + k] === t)) {
        if (isDesign) designAliasLengths.set(i, cand.tokens.length);
        else ids.add(cand.id);
        for (let k = 0; k < cand.tokens.length; k++) consumed.add(i + k);
        i += cand.tokens.length - 1;
        break;
      }
    }
  }
  return { ids: [...ids], consumed, designAliasLengths };
}

/** A catalog brand field may name a manufacturer outside the alias dictionary. */
export function catalogBrandIds(value: string | null | undefined, expected: string[] = []): string[] {
  const label = normalizeText(value?.split(/[|/()،,]/, 1)[0]);
  if (!label || label.length > 70 || !/^[\p{L}\p{N} -]+$/u.test(label) || !/\p{L}/u.test(label) ||
      /^(?:برند|سازنده|بدون برند|متفرقه|نامشخص|ناشناخته|ندارد|سایر|none|unknown|unbranded|no brand|generic|other)$/.test(label)) {
    return [];
  }
  const known = scanBrands(["برند", ...tokenize(normalizeText(value))]).ids;
  if (known.length) return known;
  const alternate = normalizeText(/^[^()]+\(([^()]+)\)\s*$/.exec(value ?? "")?.[1]);
  const latin = /^[a-z\d -]+$/;
  const persian = /^[\p{Script=Arabic}\d -]+$/u;
  const bilingual = (latin.test(label) && persian.test(alternate)) || (persian.test(label) && latin.test(alternate));
  return [bilingual && expected.includes(alternate) ? alternate : label];
}

/** پیشوند کد که معمولاً حذف می‌شود ⇒ برند مربوط (DS ⇒ hikvision) */
const PREFIX_TO_BRAND = new Map<string, string>();
for (const [id, def] of Object.entries(BRAND_DEFS)) for (const p of def.codePrefixes ?? []) PREFIX_TO_BRAND.set(p, id);

export function brandForCodePrefix(prefix: string): string | undefined {
  return PREFIX_TO_BRAND.get(prefix.toLowerCase());
}

/** برند مستتر در ظاهر کد (بدون پیشوند جداکننده): WD40PURZ ⇒ wd ، ST4000VX016 ⇒ seagate */
const CODE_SHAPE_BRANDS: Array<{ re: RegExp; brand: string }> = [
  { re: /^wd\d/i, brand: "wd" },
  { re: /^st\d{3,}[a-z]{2}\d/i, brand: "seagate" },
  { re: /^hdw[tn]\d/i, brand: "toshiba" },
  { re: /^(?:rb|crs|ccr|css|rbd|hap)\d/i, brand: "mikrotik" },
  { re: /^mb-?m[a-z]\d/i, brand: "samsung" },
  { re: /^sdsq/i, brand: "sandisk" },
  { re: /^(?:dgs|des|dir|dwr)-?\d/i, brand: "dlink" },
  { re: /^(?:eap|archer|deco)/i, brand: "tplink" },
  { re: /^(?:lc1d|lc1f|nsx\d|gv2|gv3|ic60|ez9|act9|atv\d)/i, brand: "schneider" },
  { re: /^(?:sm-[a-z]\d{3}|mz-[a-z0-9]{2}\d)/i, brand: "samsung" },
];

export function brandFromCodeShape(canonLower: string): string | undefined {
  for (const { re, brand } of CODE_SHAPE_BRANDS) if (re.test(canonLower)) return brand;
  return undefined;
}

// ───────────────────────────── رده‌های کالا ─────────────────────────────

export interface ClassDef {
  cls: string;
  sub?: string;
  /** A broad category also used as a host qualifier (e.g. «ریموت دزدگیر»). */
  broad?: boolean;
  phrase: string;
}

/** رده‌های «لوازم جانبی/قطعه» با پیشوند acc: — اگر محصول سایت از این رده‌ها نباشد، کارت ترب از رده acc: رد می‌شود */
export const isAccessoryClass = (cls: string | null | undefined): boolean => Boolean(cls && cls.startsWith("acc:"));

export const CONTROL_PRODUCT_ALIASES: Readonly<Partial<Record<string, readonly string[]>>> = {
  "acc:board": ["برد", "مدار فرمان"],
  "acc:receiver": ["رسیور", "گیرنده"],
};

export const SHUTTER_MOTOR_ALIASES: Readonly<Partial<Record<string, readonly string[]>>> = {
  tubular: ["تیوبلار", "توبلار", "توبولار", "tubular"],
  side: ["ساید"],
  central: ["سانترال"],
};

const SHUTTER_MOTOR_BY_WORD = new Map(
  Object.entries(SHUTTER_MOTOR_ALIASES).flatMap(([type, aliases]) =>
    (aliases ?? []).map((word): [string, string] => [normalizeText(word), type])),
);

export function shutterMotorType(word: string): string | undefined {
  return SHUTTER_MOTOR_BY_WORD.get(word);
}

const CLASS_DEFS: ClassDef[] = [
  // ── دزدگیر
  { cls: "alarm", phrase: "پنل مرکزی دزدگیر" },
  { cls: "alarm", phrase: "سیستم اعلام سرقت" },
  { cls: "alarm", phrase: "اعلام سرقت" },
  { cls: "alarm", phrase: "پنل دزدگیر" },
  { cls: "alarm", phrase: "دزدگیر", broad: true },
  { cls: "alarm", phrase: "alarm control panel" },
  { cls: "alarm", phrase: "alarm panel" },
  { cls: "alarm", phrase: "alarm system" },
  { cls: "alarm", phrase: "alarm", broad: true },
  // ── دوربین
  { cls: "camera", phrase: "دوربین" },
  { cls: "camera", phrase: "camera" },
  { cls: "camera", sub: "ptz", phrase: "اسپید دام" },
  { cls: "camera", sub: "ptz", phrase: "اسپیددام" },
  { cls: "camera", sub: "ptz", phrase: "speed dome" },
  // ── دستگاه ضبط
  { cls: "recorder", phrase: "دستگاه ضبط" },
  { cls: "recorder", phrase: "ضبط کننده" },
  { cls: "recorder", phrase: "ضبط کننده" },
  { cls: "recorder", phrase: "ریکوردر" },
  { cls: "recorder", phrase: "رکوردر" },
  { cls: "recorder", phrase: "recorder" },
  { cls: "recorder", sub: "dvr", phrase: "dvr" },
  { cls: "recorder", sub: "xvr", phrase: "xvr" },
  { cls: "recorder", sub: "nvr", phrase: "nvr" },
  { cls: "recorder", sub: "hvr", phrase: "hvr" },
  // ── ذخیره‌سازی
  { cls: "hdd", phrase: "هارددیسک" },
  { cls: "hdd", phrase: "هارد" },
  { cls: "hdd", phrase: "hdd" },
  { cls: "hdd", phrase: "harddisk" },
  { cls: "hdd", phrase: "hard drive" },
  { cls: "ssd", phrase: "ssd" },
  { cls: "ssd", phrase: "اس اس دی" },
  { cls: "sdcard", phrase: "کارت حافظه" },
  { cls: "sdcard", phrase: "مموری کارت" },
  { cls: "sdcard", phrase: "میکرو اس دی" },
  { cls: "sdcard", phrase: "micro sd" },
  { cls: "sdcard", phrase: "microsd" },
  { cls: "sdcard", phrase: "microsdxc" },
  { cls: "sdcard", phrase: "microsdhc" },
  { cls: "sdcard", phrase: "sdxc" },
  { cls: "sdcard", phrase: "sdhc" },
  { cls: "sdcard", phrase: "sd card" },
  { cls: "sdcard", phrase: "memory card" },
  { cls: "flash", phrase: "فلش مموری" },
  { cls: "flash", phrase: "فلش" },
  { cls: "flash", phrase: "flash drive" },
  // ── شبکه
  { cls: "switch", phrase: "سوییچ" },
  { cls: "switch", phrase: "switch" },
  { cls: "router", phrase: "روتر" },
  { cls: "router", phrase: "router" },
  { cls: "router", sub: "modem", phrase: "مودم" },
  { cls: "router", sub: "modem", phrase: "modem" },
  { cls: "ap", phrase: "اکسس پوینت" },
  { cls: "ap", phrase: "اکسسپوینت" },
  { cls: "ap", phrase: "access point" },
  { cls: "repeater", phrase: "ریپیتر" },
  { cls: "repeater", phrase: "اکستندر" },
  { cls: "repeater", phrase: "repeater" },
  { cls: "repeater", phrase: "extender" },
  { cls: "nic", phrase: "کارت شبکه" },
  // ── برق
  { cls: "psu", phrase: "منبع تغذیه" },
  { cls: "psu", phrase: "پاور" },
  { cls: "psu", phrase: "power supply" },
  { cls: "psu", phrase: "آداپتور" },
  { cls: "psu", phrase: "اداپتور" },
  { cls: "psu", phrase: "adapter" },
  { cls: "psu", phrase: "adaptor" },
  { cls: "psu", phrase: "ترانس" },
  { cls: "psu", phrase: "شارژر" },
  { cls: "ups", phrase: "یو پی اس" },
  { cls: "ups", phrase: "ups" },
  { cls: "surge", phrase: "محافظ برق" },
  { cls: "surge", phrase: "محافظ ولتاژ" },
  { cls: "surge", phrase: "محافظ صاعقه" },
  // ── کابل
  { cls: "cable", sub: "patch", phrase: "پچ کورد" },
  { cls: "cable", sub: "patch", phrase: "پچ" },
  { cls: "cable", sub: "patch", phrase: "patch cord" },
  { cls: "cable", sub: "patch", phrase: "patch cable" },
  { cls: "cable", phrase: "کابل" },
  { cls: "cable", phrase: "cable" },
  { cls: "cable", phrase: "سیم" },
  // ── نمایش و جانبی کامپیوتر
  { cls: "monitor", phrase: "مانیتور" },
  { cls: "monitor", phrase: "نمایشگر" },
  { cls: "monitor", phrase: "monitor" },
  { cls: "mouse", phrase: "ماوس" },
  { cls: "mouse", phrase: "موس" },
  { cls: "mouse", phrase: "mouse" },
  // ── برق صنعتی و تابلو برق
  { cls: "mcb", phrase: "فیوز مینیاتوری" },
  { cls: "mcb", phrase: "کلید مینیاتوری" },
  { cls: "mcb", phrase: "مینیاتوری" },
  { cls: "mcb", phrase: "mcb" },
  { cls: "mccb", phrase: "کلید اتوماتیک کمپکت" },
  { cls: "mccb", phrase: "کلید اتوماتیک" },
  { cls: "mccb", phrase: "اتوماتیک کمپکت" },
  { cls: "mccb", phrase: "mccb" },
  { cls: "rccb", phrase: "کلید محافظ جان" },
  { cls: "rccb", phrase: "فیوز محافظ جان" },
  { cls: "rccb", phrase: "محافظ جان" },
  { cls: "rccb", phrase: "کلید نشتی جریان" },
  { cls: "rccb", phrase: "rccb" },
  { cls: "rccb", phrase: "rcbo" },
  { cls: "rccb", phrase: "rcd" },
  { cls: "mpcb", phrase: "کلید حرارتی مغناطیسی" },
  { cls: "mpcb", phrase: "کلید حرارتی" },
  { cls: "mpcb", phrase: "بیمتال کلیدی" },
  { cls: "mpcb", phrase: "mpcb" },
  { cls: "contactor", phrase: "کنتاکتور" },
  { cls: "contactor", phrase: "contactor" },
  { cls: "bimetall", phrase: "رله حرارتی" },
  { cls: "bimetall", phrase: "بی متال" },
  { cls: "bimetall", phrase: "بیمتال" },
  { cls: "bimetall", phrase: "overload relay" },
  { cls: "bimetall", phrase: "thermal relay" },
  { cls: "acc:coil", phrase: "بوبین" },
  { cls: "acc:coil", phrase: "کویل" },
  { cls: "acc:coil", phrase: "رله شنت" },
  { cls: "acc:coil", phrase: "شنت تریپ" },
  { cls: "acc:coil", phrase: "اندرولتاژ" },
  { cls: "acc:coil", phrase: "آندرولتاژ" },
  { cls: "acc:coil", phrase: "undervoltage" },
  { cls: "acc:coil", phrase: "shunt trip" },
  { cls: "acc:coil", phrase: "coil" },
  { cls: "acc:aux", phrase: "کنتاکت کمکی" },
  { cls: "acc:aux", phrase: "تیغه کمکی" },
  { cls: "acc:aux", phrase: "پلاتین کمکی" },
  { cls: "acc:aux", phrase: "کنتاکت خطا" },
  { cls: "acc:aux", phrase: "کنتاکت آلارم" },
  { cls: "acc:aux", phrase: "کنتاکت الارم" },
  { cls: "acc:aux", phrase: "پلاتین کنتاکتور" },
  { cls: "acc:aux", phrase: "پلاتین" },
  { cls: "acc:aux", phrase: "auxiliary contact" },
  { cls: "acc:aux", phrase: "aux contact" },
  { cls: "acc:handle", phrase: "دسته گردان" },
  { cls: "acc:handle", phrase: "دسته کلید" },
  { cls: "acc:handle", phrase: "دسته ممتد" },
  { cls: "acc:handle", phrase: "مکانیزم دسته" },
  { cls: "acc:handle", phrase: "rotary handle" },
  { cls: "acc:frame", phrase: "فریم" },
  { cls: "acc:frame", phrase: "کادر" },
  { cls: "acc:frame", phrase: "قاب دور" },
  { cls: "acc:frame", phrase: "ترمینال شیلد" },
  { cls: "relay", phrase: "رله کنترل فاز" },
  { cls: "relay", phrase: "رله کنترل بار" },
  { cls: "relay", phrase: "رله شیشه ای" },
  { cls: "relay", phrase: "رله" },
  { cls: "relay", phrase: "relay module" },
  { cls: "relay", phrase: "relay" },
  { cls: "timer", phrase: "تایمر" },
  { cls: "timer", phrase: "timer" },
  { cls: "plc", phrase: "plc" },
  { cls: "inverter", phrase: "اینورتر" },
  { cls: "inverter", phrase: "inverter" },
  { cls: "inverter", phrase: "vfd" },
  { cls: "capacitor", phrase: "خازن" },
  { cls: "capacitor", phrase: "capacitor" },
  { cls: "battery", phrase: "باتری" },
  { cls: "battery", phrase: "باطری" },
  { cls: "battery", phrase: "battery" },
  // ── دیجیتال و مصرفی
  { cls: "phone", phrase: "گوشی موبایل" },
  { cls: "phone", phrase: "گوشی" },
  { cls: "phone", phrase: "موبایل" },
  { cls: "phone", phrase: "تلفن همراه" },
  { cls: "phone", phrase: "smartphone" },
  { cls: "phone", phrase: "آیفون" },
  { cls: "phone", phrase: "ایفون" },
  { cls: "phone", phrase: "iphone" },
  { cls: "headphone", phrase: "هدفون" },
  { cls: "headphone", phrase: "هندزفری" },
  { cls: "headphone", phrase: "ایرباد" },
  { cls: "headphone", phrase: "هدست" },
  { cls: "headphone", phrase: "headphone" },
  { cls: "headphone", phrase: "earbuds" },
  { cls: "headphone", phrase: "handsfree" },
  { cls: "headphone", phrase: "headset" },
  // ── لوازم جانبی/قطعات (head اگر اول بیاید ⇒ کارت «لوازم جانبی» است)
  { cls: "acc:mount", phrase: "پایه" },
  { cls: "acc:mount", phrase: "براکت" },
  { cls: "acc:mount", phrase: "bracket" },
  { cls: "acc:mount", phrase: "mount" },
  { cls: "acc:mount", phrase: "stand" },
  { cls: "acc:tripod", phrase: "سه پایه" },
  { cls: "acc:cover", phrase: "کاور ترمینال" },
  { cls: "acc:cover", phrase: "کاور" },
  { cls: "acc:cover", phrase: "درپوش" },
  { cls: "acc:cover", phrase: "محافظ صفحه" },
  { cls: "acc:cover", phrase: "گلس" },
  { cls: "acc:cover", phrase: "برچسب محافظ" },
  { cls: "acc:cover", phrase: "قاب" },
  { cls: "acc:cover", phrase: "هوزینگ" },
  { cls: "acc:cover", phrase: "housing" },
  { cls: "acc:cover", phrase: "سایبان" },
  { cls: "acc:cover", phrase: "پوسته" },
  { cls: "acc:cover", phrase: "محافظ" },
  { cls: "acc:adapter", phrase: "مبدل" },
  { cls: "acc:adapter", phrase: "تبدیل" },
  { cls: "acc:adapter", phrase: "کانورتر" },
  { cls: "acc:adapter", phrase: "converter" },
  { cls: "acc:junction", phrase: "جعبه تقسیم" },
  { cls: "acc:junction", phrase: "جعبه اتصال" },
  { cls: "acc:junction", phrase: "جانکشن" },
  { cls: "acc:junction", phrase: "junction" },
  { cls: "acc:junction", phrase: "باکس اتصال" },
  { cls: "acc:junction", phrase: "کم باکس" },
  { cls: "acc:connector", phrase: "فیش" },
  { cls: "acc:connector", phrase: "سوکت" },
  { cls: "acc:connector", phrase: "کانکتور" },
  { cls: "acc:connector", phrase: "connector" },
  { cls: "acc:connector", phrase: "جک" },
  { cls: "acc:connector", phrase: "jack" },
  { cls: "acc:connector", phrase: "بالون" },
  { cls: "acc:connector", phrase: "balun" },
  { cls: "access_control", phrase: "ماژول ریموتگ" },
  { cls: "access_control", phrase: "برد ریموتگ" },
  { cls: "access_control", phrase: "ریموتگ module" },
  { cls: "access_control", phrase: "module ریموتگ" },
  { cls: "access_control", phrase: "اکسس کنترل" },
  { cls: "access_control", phrase: "کنترل دسترسی" },
  { cls: "access_control", phrase: "ماژول کنترل دسترسی" },
  { cls: "access_control", phrase: "برد کنترل دسترسی" },
  { cls: "access_control", phrase: "access control module" },
  { cls: "access_control", phrase: "access controller" },
  { cls: "access_control", phrase: "access control" },
  { cls: "acc:siren", phrase: "بلندگو دزدگیر" },
  { cls: "acc:siren", phrase: "آژیر دزدگیر" },
  { cls: "acc:siren", phrase: "بلندگو آژیر" },
  { cls: "acc:siren", phrase: "آژیر پیزو" },
  { cls: "acc:siren", phrase: "بلندگو", broad: true },
  { cls: "acc:siren", phrase: "آژیر" },
  { cls: "acc:siren", phrase: "پیزو" },
  { cls: "acc:siren", phrase: "هورن" },
  { cls: "acc:siren", phrase: "siren" },
  { cls: "acc:siren", phrase: "speaker", broad: true },
  { cls: "acc:remote", phrase: "ریموت" },
  { cls: "acc:remote", phrase: "remote" },
  { cls: "acc:tag", phrase: "تگ ریموتگ" },
  { cls: "acc:tag", phrase: "کارت ریموتگ" },
  { cls: "acc:tag", phrase: "جاسوئیچی ریموتگ" },
  { cls: "acc:tag", phrase: "key fob" },
  { cls: "acc:reader", phrase: "ریدر" },
  { cls: "acc:reader", phrase: "reader" },
  { cls: "acc:case", phrase: "کیس هارد" },
  { cls: "acc:case", phrase: "کیس" },
  { cls: "acc:case", phrase: "داک" },
  { cls: "acc:case", phrase: "dock" },
  { cls: "acc:case", phrase: "enclosure" },
  { cls: "acc:module", phrase: "ماژول" },
  { cls: "acc:module", phrase: "module" },
  { cls: "acc:module", phrase: "sfp" },
  { cls: "acc:lens", phrase: "لنز" },
  { cls: "acc:lens", phrase: "lens" },
  { cls: "acc:antenna", phrase: "آنتن" },
  { cls: "acc:antenna", phrase: "antenna" },
  { cls: "acc:screw", phrase: "پیچ" },
  { cls: "acc:screw", phrase: "رولپلاک" },
  { cls: "acc:pad", phrase: "پد" },
  { cls: "acc:bag", phrase: "کیف" },
  { cls: "acc:rack", phrase: "رک" },
  { cls: "acc:rack", phrase: "rack" },
  ...Object.entries(CONTROL_PRODUCT_ALIASES).flatMap(([cls, aliases]) => (aliases ?? []).map((phrase) => ({ cls, phrase }))),
  { cls: "notice_board", phrase: "تابلو اعلانات" },
  { cls: "notice_board", phrase: "تابلو اعلان" },
  { cls: "notice_board", phrase: "bulletin board" },
  { cls: "acc:manual", phrase: "دفترچه" },
  { cls: "acc:box", phrase: "کارتن" },
  { cls: "acc:box", phrase: "جعبه خالی" },
  { cls: "acc:box", phrase: "باکس" },
  { cls: "acc:box", phrase: "محفظه" },
  { cls: "acc:box", phrase: "تابلو برق خالی" },
];

export interface ClassHit extends Omit<ClassDef, "phrase"> {
  /** شاخص توکن آغاز */
  at: number;
  /** Tokens in the phrase. An inferred head consumes zero tokens, while its source hit retains the span. */
  len: number;
}

const CLASS_INDEX = new Map<string, Array<{ tokens: string[]; def: Omit<ClassDef, "phrase"> }>>();
for (const { phrase, ...def } of CLASS_DEFS) {
  const tokens = tokenize(normalizeText(phrase));
  if (!tokens.length) continue;
  const bucket = CLASS_INDEX.get(tokens[0]) ?? [];
  bucket.push({ tokens, def });
  bucket.sort((a, b) => b.tokens.length - a.tokens.length);
  CLASS_INDEX.set(tokens[0], bucket);
}

// «دو سیم» describes wiring, whereas «دو سیم افشان» counts actual wires.
const WIRE_TYPES = new Set(["افشان", "مفتولی", "مخابراتی", "برق", "ارت", "مسی", "لاکی", "نسوز", "نمره"]);

function isWireModifier(tokens: string[], at: number): boolean {
  const prev = tokens[at - 1];
  if (prev === "بی") return true;
  if (WIRE_TYPES.has(tokens[at + 1])) return false;
  if (prev === "با") return !["همراه", "بهمراه", "سازگار"].includes(tokens[at - 2]);
  return prev === "تک" || prev === "چند" || (numberFromToken(prev) != null && !PACK_WORDS.has(tokens[at - 2]));
}

/** همهٔ برخوردهای رده در توکن‌ها (بلندترین عبارت اول، بدون هم‌پوشانی) */
export function scanClasses(tokens: string[]): ClassHit[] {
  const hits: ClassHit[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] === "سیم" && isWireModifier(tokens, i)) continue;
    const bucket = CLASS_INDEX.get(tokens[i]);
    if (!bucket) continue;
    for (const cand of bucket) {
      if (cand.tokens.every((t, k) => tokens[i + k] === t)) {
        hits.push({ ...cand.def, at: i, len: cand.tokens.length });
        i += cand.tokens.length - 1;
        break;
      }
    }
  }
  return hits;
}

// ───────────────────────────── ویژگی‌های فرعی (فرم/فناوری) ─────────────────────────────

interface FeatureDef {
  feature: string;
  value: string;
  phrase: string;
}

const FEATURE_DEFS: FeatureDef[] = [
  // شکل دوربین
  { feature: "form", value: "bullet", phrase: "بولت" },
  { feature: "form", value: "bullet", phrase: "بالت" },
  { feature: "form", value: "bullet", phrase: "bullet" },
  { feature: "form", value: "dome", phrase: "دام" },
  { feature: "form", value: "dome", phrase: "dome" },
  { feature: "form", value: "dome", phrase: "گنبدی" },
  { feature: "form", value: "ptz", phrase: "ptz" },
  { feature: "form", value: "ptz", phrase: "اسپید دام" },
  { feature: "form", value: "ptz", phrase: "اسپیددام" },
  { feature: "form", value: "ptz", phrase: "speed dome" },
  { feature: "form", value: "ptz", phrase: "چرخشی" },
  { feature: "form", value: "fisheye", phrase: "فیش آی" },
  { feature: "form", value: "fisheye", phrase: "fisheye" },
  // فناوری دوربین/دستگاه
  { feature: "tech", value: "ip", phrase: "تحت شبکه" },
  { feature: "tech", value: "ip", phrase: "تحتشبکه" },
  { feature: "tech", value: "ip", phrase: "ip" },
  { feature: "tech", value: "analog", phrase: "انالوگ" },
  { feature: "tech", value: "analog", phrase: "analog" },
  { feature: "tech", value: "analog", phrase: "ahd" },
  { feature: "tech", value: "analog", phrase: "tvi" },
  { feature: "tech", value: "analog", phrase: "cvi" },
  { feature: "tech", value: "analog", phrase: "hd-tvi" },
  { feature: "tech", value: "analog", phrase: "hdtvi" },
  { feature: "tech", value: "analog", phrase: "hd-cvi" },
  { feature: "tech", value: "analog", phrase: "hdcvi" },
  { feature: "tech", value: "analog", phrase: "cvbs" },
  // نوع هارد
  { feature: "hddkind", value: "internal", phrase: "اینترنال" },
  { feature: "hddkind", value: "internal", phrase: "internal" },
  { feature: "hddkind", value: "internal", phrase: "داخلی" },
  { feature: "hddkind", value: "external", phrase: "اکسترنال" },
  { feature: "hddkind", value: "external", phrase: "external" },
  { feature: "hddkind", value: "external", phrase: "پرتابل" },
  { feature: "hddkind", value: "external", phrase: "portable" },
  // محیط نصب
  { feature: "wireless", value: "yes", phrase: "وای فای" },
  { feature: "wireless", value: "yes", phrase: "wifi" },
  { feature: "wireless", value: "yes", phrase: "wi-fi" },
  { feature: "wireless", value: "yes", phrase: "بیسیم" },
  { feature: "wireless", value: "yes", phrase: "بی سیم" },
  { feature: "sim", value: "yes", phrase: "سیمکارتی" },
  { feature: "sim", value: "yes", phrase: "سیمکارته" },
  { feature: "sim", value: "yes", phrase: "سیمکارت" },
  // مدیریتی / غیرمدیریتی (سوییچ شبکه)
  { feature: "mgmt", value: "unmanaged", phrase: "غیر مدیریتی" },
  { feature: "mgmt", value: "unmanaged", phrase: "غیرمدیریتی" },
  { feature: "mgmt", value: "unmanaged", phrase: "unmanaged" },
  { feature: "mgmt", value: "managed", phrase: "مدیریتی" },
  { feature: "mgmt", value: "managed", phrase: "managed" },
  { feature: "mgmt", value: "smart", phrase: "اسمارت" },
  // ردهٔ واریانت (Pro / Plus / Ultra / Lite / Mini / Max / FE)
  { feature: "tier", value: "pro", phrase: "پرو" },
  { feature: "tier", value: "pro", phrase: "pro" },
  { feature: "tier", value: "plus", phrase: "پلاس" },
  { feature: "tier", value: "ultra", phrase: "اولترا" },
  { feature: "tier", value: "ultra", phrase: "ultra" },
  { feature: "tier", value: "lite", phrase: "لایت" },
  { feature: "tier", value: "lite", phrase: "lite" },
  { feature: "tier", value: "mini", phrase: "مینی" },
  { feature: "tier", value: "mini", phrase: "mini" },
  { feature: "tier", value: "max", phrase: "مکس" },
  { feature: "tier", value: "max", phrase: "max" },
  { feature: "tier", value: "fe", phrase: "fe" },
];

// Only interpret ambiguous English words as tiers immediately after a model.
export const MODEL_TIERS: ReadonlyMap<string, string> = new Map([
  ...FEATURE_DEFS.filter(({ feature }) => feature === "tier").map(({ phrase }) => [phrase, phrase] as const),
  ["light", "lite"],
  ["plus", "پلاس"],
]);

const FEATURE_INDEX = new Map<string, Array<{ tokens: string[]; def: FeatureDef }>>();
for (const def of FEATURE_DEFS) {
  const tokens = tokenize(normalizeText(def.phrase));
  if (!tokens.length) continue;
  const bucket = FEATURE_INDEX.get(tokens[0]) ?? [];
  bucket.push({ tokens, def });
  bucket.sort((a, b) => b.tokens.length - a.tokens.length);
  FEATURE_INDEX.set(tokens[0], bucket);
}

export function scanFeatures(tokens: string[], limitTo?: number): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  const end = limitTo ?? tokens.length;
  for (let i = 0; i < end; i++) {
    const bucket = FEATURE_INDEX.get(tokens[i]);
    if (!bucket) continue;
    for (const cand of bucket) {
      if (cand.tokens.every((t, k) => tokens[i + k] === t)) {
        (out[cand.def.feature] ??= new Set()).add(cand.def.value);
        i += cand.tokens.length - 1;
        break;
      }
    }
  }
  return out;
}

// ───────────────────────────── نشانگرها ─────────────────────────────

const phraseSet = (phrases: string[]): string[][] => phrases.map((p) => tokenize(normalizeText(p))).filter((t) => t.length);

/** نشانگر «سازگار با/مناسب برای» — پس از آن معمولاً دستگاه میزبان می‌آید */
export const COMPAT_MARKERS = phraseSet(["مناسب", "مخصوص", "ویژه", "برای", "سازگار", "جهت", "compatible", "for", "fits"]);
/** نشانگر «همراه با» — اقلام همراه */
export const COMPANION_MARKERS = phraseSet(["به همراه", "همراه", "بهمراه", "همراه با", "به علاوه", "بعلاوه", "plus", "with", "شامل"]);
export const PACK_WORDS = new Set(["پک", "بسته", "ست", "کیت", "پکیج", "باندل", "pack", "kit", "set", "bundle", "combo", "کمبو", "جفت", "pair"]);
export const QTY_UNIT_WORDS = new Set(["عددی", "تایی", "عدد", "دستگاهی", "دانه", "تکی", "pcs", "pc", "جفت", "جفتی", "pair", "پک", "بسته", "حلقه", "رول"]);

export const USED_PHRASES = phraseSet([
  "استوک",
  "کارکرده",
  "کار کرده",
  "دست دوم",
  "دستدوم",
  "ریفربیش",
  "ریفرب",
  "refurbished",
  "refurb",
  "renewed",
  "used",
  "second hand",
  "secondhand",
  "open box",
  "openbox",
  "اپن باکس",
  "بازبسته",
  "مرجوعی",
  "درجه 2",
  "درجه دو",
  "در حد نو",
  "ویترینی",
  "نمایشگاهی",
  "مستعمل",
  "بدون جعبه",
  "فاقد جعبه",
  "ریپک",
  "repack",
]);

export const COUNTERFEIT_PHRASES = phraseSet([
  "های کپی",
  "هایکپی",
  "highcopy",
  "کپی برابر اصل",
  "کپی اصلی",
  "کپی درجه یک",
  "کپی درجه 1",
  "طرح اصل",
  "طرح اصلی",
  "مشابه اصل",
  "مشابه اصلی",
  "تقلبی",
  "غیر اصل",
  "غیراصل",
  "غیر اصلی",
  "غیراصلی",
  "غیر اورجینال",
  "غیراورجینال",
  "فیک",
  "fake",
  "replica",
  "imitation",
  "clone",
]);

export const DEFECTIVE_PHRASES = phraseSet([
  "خراب",
  "سوخته",
  "معیوب",
  "تعمیری",
  "تعمیر شده",
  "تعمیرشده",
  "سرویس شده",
  "ریبال",
  "ریبال شده",
  "اوراقی",
  "ایراد دار",
  "ایرادی",
  "ضربه خورده",
  "شکسته",
  "نیم سوز",
  "برد خراب",
  "برای قطعات",
  "جهت قطعات",
]);

/** واژه‌های توقف/بی‌اثر (هیچ اطلاعات هویتی ندارند) */
export const STOPWORDS = new Set(
  [
    "و", "یا", "در", "به", "از", "با", "تا", "برای", "که", "این", "آن", "را", "هم", "یک", "دارای", "بدون", "مدل", "کد", "برند", "نوع", "طرح",
    "مشخصات", "قیمت", "خرید", "فروش", "فروشگاه", "ارسال", "فوری", "رایگان", "موجود", "پیش", "تحویل", "همراه", "بهمراه",
    "اصلی", "اصل", "اورجینال", "اصالت", "سلامت", "فیزیکی", "جدید", "جدیدترین", "نسخه", "نو", "اکبند", "پلمپ", "گارانتی", "ضمانت", "تضمینی",
    "شرکتی", "رسمی", "ماهه", "ساله", "سال", "ماه", "کیفیت", "عالی", "ظرفیت", "رزولوشن", "فرکانس", "طول", "اندازه", "سایز", "کد", "مناسب", "ویژه", "مخصوص", "جهت", "سازگار",
    "of", "the", "and", "for", "with", "new", "original", "model", "code", "series", "ser",
  ].map((w) => normalizeText(w)),
);

/** کلمات عمومی دسته‌بندی (به‌تنهایی هویتی نیستند) */
export const GENERIC_WORDS = new Set(
  [
    "دوربین", "مداربسته", "دستگاه", "دیجیتال", "شبکه", "تحت", "امنیتی", "سیستم", "پکیج", "تصویر", "دید", "شب", "رنگی", "فلزی", "پلاستیکی",
    "بولت", "دام", "بزرگ", "کوچک", "نسل", "سنسور", "چشمی", "هوشمند", "بیسیم", "بی", "سیم", "وارم", "وارملایت", "warmlight", "ضد", "اب", "پشتیبانی", "قابلیت",
    "باسیم", "سیمکارتی", "سیمکارته",
    "میکروفون", "میکروفن", "داخلی", "خارجی", "صدا", "ضبط", "ویدیو", "ویدئو", "کننده", "هارد", "دیسک", "اینترنال", "اکسترنال", "کارت", "حافظه",
    "سوییچ", "روتر", "کابل", "منبع", "تغذیه", "ip", "poe", "cctv", "camera", "dvr", "nvr", "xvr", "hdd", "switch", "router", "port", "gigabit",
    // معادل‌های انگلیسیِ توصیفی (عنوان انگلیسی ترب اغلب ترجمهٔ همان عنوان فارسی است و نشانهٔ «سری/نسخهٔ متفاوت» نیست)
    "network", "networking", "cable", "cables", "wireless", "wired", "internal", "external", "hard", "drive", "disk", "disc", "memory", "cards",
    "cameras", "dome", "bullet", "indoor", "outdoor", "surveillance", "security", "system", "power", "supply", "adapter", "adaptor", "wall",
    "bracket", "ethernet", "fixed", "kit", "black", "white", "original", "genuine", "new", "with", "for", "and", "the", "series", "model", "type",
    "access", "point", "wifi", "video", "recorder", "digital", "analog", "analogue", "hybrid", "channel", "channels", "ports", "modem",
    "storage", "flash", "connector", "cord", "patch", "remote", "control", "controller", "door", "gate", "opener", "automatic", "battery",
    "charger", "unit", "device", "mount", "ceiling", "desktop", "rack", "full", "high", "definition", "resolution", "night", "vision",
    "waterproof", "weatherproof", "metal", "plastic", "internal", "speed", "class", "capacity", "size", "length", "meter", "meters", "mouse",
  ].map((w) => normalizeText(w)),
);

/** واژه‌های نوع‌ساز: وجودشان فقط در یک طرف یعنی واریانت متفاوت (مدیریتی ≠ ساده ، پرو ≠ معمولی) */
export const VARIANT_WORDS = new Set(
  [
    "مدیریتی", "غیرمدیریتی", "پرو", "پلاس", "مینی", "لایت", "مکس", "اکستریم", "اولترا", "رکمونت", "دسکتاپ", "سقفی",
    "حرفه ای", "حرفهای", "اکسترنال", "اینترنال", "پرتابل", "بنفش", "قرمز", "مشکی", "سفید", "آبی",
    "pro", "plus", "mini", "lite", "max", "ultra", "extreme", "fe", "se", "managed", "unmanaged", "rackmount",
  ].map((w) => normalizeText(w)),
);
