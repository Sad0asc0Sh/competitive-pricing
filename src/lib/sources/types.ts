import type { DescriptorPolicyConfig } from "@/lib/pricing/match/descriptors";
import type { SourceResult, SupplierQuote, SystemOneSupervisorConfig, TorobLinkConfirmation } from "@/lib/pricing/types";

export interface KnownPrkHint {
  prk: string;
  title?: string | null;
  identityStatus?: string | null;
  externalCompetitorCount?: number | null;
  ownStorePresent?: boolean | null;
  confidence?: number | null;
  lastVerifiedAt?: string | Date | null;
}

export interface SourceMatchConfig {
  rejectBelowPct?: number;
  approveAbovePct?: number;
  minSellerCount?: number;
  aiIdentityEnabled?: boolean;
  subqSupervisor?: SystemOneSupervisorConfig;
  subqIdentityConfig?: {
    enabled?: boolean;
    apiKey?: string;
    baseUrl: string;
    model: string;
    mode: SystemOneSupervisorConfig["mode"];
    rejectBelowPct?: number;
    approveAbovePct?: number;
  };
  discoveryMode?: "interactive" | "extended";
  ownShopNames?: string[];
  ownShopIds?: string[];
  preferBroadDiscovery?: boolean;
  hybridIndexEnabled?: boolean;
  multiPrkGraphEnabled?: boolean;
  singleFlightEnabled?: boolean;
  descriptorPolicy?: DescriptorPolicyConfig;
}

export interface SourceProduct {
  id: number;
  sku?: string | null;
  name: string;
  category?: string | null;
  sourceType: string;
  torobUrl?: string | null;
  torobPrk?: string | null;
  knownPrks?: string[];
  knownPrkHints?: KnownPrkHint[];
  torobDetailsUrl?: string | null;
  torobLinkConfirmation?: TorobLinkConfirmation | null;
  costPrice: number;
  /** Additional amounts to redact from catalog text before the identity request. */
  confidentialNumbers?: number[];
  supplierQuotes?: SupplierQuote[];
  currentFinalPrice?: number | null;
  matchConfig?: SourceMatchConfig;
}

/** اینترفیس آداپتور منبع قیمت — هر منبع جدید (ترب MCP، دیجی‌کالا، ایمالز، ...) فقط این را پیاده می‌کند */
export interface PriceSourceAdapter {
  readonly id: string;
  readonly label: string;
  fetchOffers(product: SourceProduct): Promise<SourceResult>;
}
