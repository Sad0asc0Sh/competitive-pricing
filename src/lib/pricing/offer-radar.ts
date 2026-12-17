import type { OfferRadarStatus, TorobIdentityStatus, TorobPanelIdentityEvidence } from "./types";

/** Classify the final row for display only. Seller and panel evidence remain independent. */
export function offerRadarStatus(row: {
  own: boolean;
  included: boolean;
  identity?: TorobIdentityStatus;
  panel?: TorobPanelIdentityEvidence["status"];
}): OfferRadarStatus {
  if (row.own) return "own_shop";
  if (row.included) return "included";
  if (row.identity === "IDENTITY_MISMATCH" || row.panel === "rejected") return "identity_mismatch";
  if (row.identity === "REVIEW_REQUIRED" || row.identity === "EXTRACTION_INCOMPLETE" || row.panel === "ambiguous") {
    return "identity_review";
  }
  return "market_excluded";
}
