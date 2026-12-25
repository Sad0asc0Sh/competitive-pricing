"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.viewport = exports.metadata = void 0;
exports.default = RootLayout;
const jsx_runtime_1 = require("react/jsx-runtime");
const app_shell_1 = require("@/components/app-shell");
const auth_1 = require("../lib/auth");
require("@fontsource-variable/vazirmatn");
require("./globals.css");
exports.metadata = {
    title: "سامانه قیمت‌گذاری هوشمند",
    description: "اتوماسیون قیمت‌گذاری رقابتی بر اساس بازار ترب",
};
exports.viewport = {
    width: "device-width",
    initialScale: 1,
    viewportFit: "cover",
    themeColor: "#5844dc",
};
function RootLayout({ children }) {
    return ((0, jsx_runtime_1.jsx)("html", { lang: "fa", dir: "rtl", children: (0, jsx_runtime_1.jsx)("body", { className: "min-h-dvh bg-[#f6f7fb] text-slate-900 antialiased", children: (0, jsx_runtime_1.jsx)(app_shell_1.AppShell, { authEnabled: (0, auth_1.isAuthEnabled)(), children: children }) }) }));
}
