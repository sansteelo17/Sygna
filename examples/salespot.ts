import { createSygnaClient } from "@sygna/sdk";

export interface SaleSpotAnalyticsOptions {
  apiUrl: string;
  ingestKey?: string;
}

export interface WaitlistContext {
  channel: string;
  campaign?: string;
}

export interface ShopContext {
  shopSlug?: string;
  section?: string;
}

export interface CheckoutContext {
  cartValue?: number;
  itemCount?: number;
}

let sygna = createSygnaClient({
  projectKey: "salespot",
  projectName: "SaleSpot",
  apiUrl: "http://localhost:4000",
  autoPageviews: true,
  onError(error) {
    console.error("SaleSpot analytics failed", error);
  }
});

export function initSaleSpotAnalytics(options: SaleSpotAnalyticsOptions): void {
  sygna.destroy();
  sygna = createSygnaClient({
    projectKey: "salespot",
    projectName: "SaleSpot",
    apiUrl: options.apiUrl,
    ingestKey: options.ingestKey,
    autoPageviews: true,
    onError(error) {
      console.error("SaleSpot analytics failed", error);
    }
  });

  sygna.init();
}

export function trackSaleSpotPageView(): Promise<void> {
  return sygna.trackPageView();
}

export function trackVendorWaitlistSubmitted(context: WaitlistContext): Promise<void> {
  return sygna.trackEvent("vendor_waitlist_submitted", {
    channel: context.channel,
    campaign: context.campaign
  });
}

export function trackShopViewed(context: ShopContext = {}): Promise<void> {
  return sygna.trackEvent("shop_viewed", {
    shopSlug: context.shopSlug,
    section: context.section
  });
}

export function trackCheckoutStarted(context: CheckoutContext = {}): Promise<void> {
  return sygna.trackEvent("checkout_started", {
    cartValue: context.cartValue,
    itemCount: context.itemCount
  });
}
