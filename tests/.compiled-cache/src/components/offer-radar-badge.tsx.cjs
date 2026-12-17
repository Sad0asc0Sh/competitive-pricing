"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.radarLabels = void 0;
exports.isExcludedStatus = isExcludedStatus;
exports.OfferRadarBadge = OfferRadarBadge;
const jsx_runtime_1 = require("react/jsx-runtime");
exports.radarLabels = {
    included: "بازار معتبر تحت رصد",
    own_shop: "فروشگاه خودمان",
    identity_review: "در انتظار تأیید هویت پنل یا فروشنده",
    market_excluded: "حذف بازاری",
    identity_mismatch: "عدم تطابق هویت",
};
const colors = {
    included: "bg-emerald-100 text-emerald-800",
    own_shop: "bg-indigo-100 text-indigo-800",
    identity_review: "bg-amber-100 text-amber-900",
    market_excluded: "bg-slate-200 text-slate-700",
    identity_mismatch: "bg-rose-100 text-rose-800",
};
function isExcludedStatus(status) {
    return status === "market_excluded" || status === "identity_mismatch";
}
function OfferRadarBadge({ status, reason }) {
    return ((0, jsx_runtime_1.jsxs)("div", { className: "max-w-xs whitespace-normal", children: [(0, jsx_runtime_1.jsx)("span", { className: `badge ${colors[status]}`, children: exports.radarLabels[status] }), status !== "own_shop" && status !== "included" && reason && ((0, jsx_runtime_1.jsx)("div", { className: "mt-1 text-xs leading-5 text-slate-600", children: reason }))] }));
}
