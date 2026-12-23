declare const DADO_AMAZON_STORE: boolean;

export const AMAZON_STORE = typeof DADO_AMAZON_STORE !== "undefined" && DADO_AMAZON_STORE;

export type AmazonStatus = "idle" | "purchasing" | "purchaseFailed" | "pending" | "restoring" | "restored" |
  "unavailable" | "verifying" | "received" | "rejected" | "canceled";

export type AmazonSnapshot = {
  price: string;
  status: AmazonStatus;
  userId: string;
  receipts: {receiptId: string; canceled: boolean}[];
};
