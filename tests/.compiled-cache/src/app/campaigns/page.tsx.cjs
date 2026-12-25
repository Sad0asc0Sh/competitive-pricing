"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.dynamic = void 0;
exports.default = CampaignsPage;
const jsx_runtime_1 = require("react/jsx-runtime");
const index_ts_1 = require("../../db/index.ts");
const schema_1 = require("../../db/schema");
const campaign_editor_1 = require("@/components/campaign-editor");
const bootstrap_1 = require("../../lib/services/bootstrap");
const drizzle_orm_1 = require("drizzle-orm");
exports.dynamic = "force-dynamic";
async function CampaignsPage() {
    await (0, bootstrap_1.ensureDefaults)();
    const rows = await index_ts_1.db.select().from(schema_1.discountCampaigns).orderBy((0, drizzle_orm_1.desc)(schema_1.discountCampaigns.priority));
    return ((0, jsx_runtime_1.jsx)("div", { className: "space-y-5 sm:space-y-6", children: (0, jsx_runtime_1.jsx)(campaign_editor_1.CampaignEditor, { campaigns: rows }) }));
}
