"""Writes the small part of Android and Play Billing that StoreBilling.java uses."""
import pathlib, sys

A = "package android.os;\n"
B = "package com.android.billingclient.api;\nimport java.util.*;\n"
FILES = {
"android/os/Looper": A + "public class Looper { public static Looper getMainLooper() { return null; } }",
"android/os/Handler": A + """import java.util.*;
public class Handler {
    static long now; static final TreeMap<Long, Runnable> jobs = new TreeMap<>();
    public Handler(Looper l) {}
    public static void reset() { now = 0; jobs.clear(); }
    public boolean postDelayed(Runnable r, long ms) { long t = now + ms; while (jobs.containsKey(t)) t++; jobs.put(t, r); return true; }
    public void removeCallbacks(Runnable r) { jobs.values().removeIf(x -> x == r); }
    public static void advance(long ms) { long end = now + ms;
        while (!jobs.isEmpty() && jobs.firstKey() <= end) { Map.Entry<Long, Runnable> e = jobs.pollFirstEntry(); now = e.getKey(); e.getValue().run(); }
        now = end; }
}""",
"BillingResult": B + "public class BillingResult { final int code; public BillingResult(int c) { code = c; } public int getResponseCode() { return code; } }",
"BillingClientStateListener": B + "public interface BillingClientStateListener { void onBillingSetupFinished(BillingResult r); void onBillingServiceDisconnected(); }",
"PurchasesUpdatedListener": B + "public interface PurchasesUpdatedListener { void onPurchasesUpdated(BillingResult r, List<Purchase> p); }",
"PurchasesResponseListener": B + "public interface PurchasesResponseListener { void onQueryPurchasesResponse(BillingResult r, List<Purchase> p); }",
"ProductDetailsResponseListener": B + "public interface ProductDetailsResponseListener { void onProductDetailsResponse(BillingResult r, QueryProductDetailsResult d); }",
"QueryProductDetailsResult": B + "public class QueryProductDetailsResult { public List<ProductDetails> getProductDetailsList() { return Collections.singletonList(new ProductDetails()); } }",
"Purchase": B + """public class Purchase { final int state; final String token; public Purchase(int s, String t) { state = s; token = t; }
    public static class PurchaseState { public static final int PURCHASED = 1, PENDING = 2; }
    public List<String> getProducts() { return Collections.singletonList("com.tarik.dadoplayer.unlock"); }
    public int getPurchaseState() { return state; } public String getPurchaseToken() { return token; } }""",
"ProductDetails": B + """public class ProductDetails { public OneTimePurchaseOfferDetails getOneTimePurchaseOfferDetails() { return new OneTimePurchaseOfferDetails(); }
    public static class OneTimePurchaseOfferDetails { public String getFormattedPrice() { return "12,00 \\u20ac"; } public String getOfferToken() { return ""; } } }""",
"PendingPurchasesParams": B + "public class PendingPurchasesParams { public static Builder newBuilder() { return new Builder(); } public static class Builder { public Builder enableOneTimeProducts() { return this; } public PendingPurchasesParams build() { return null; } } }",
"QueryPurchasesParams": B + "public class QueryPurchasesParams { public static Builder newBuilder() { return new Builder(); } public static class Builder { public Builder setProductType(String t) { return this; } public QueryPurchasesParams build() { return null; } } }",
"QueryProductDetailsParams": B + """public class QueryProductDetailsParams { public static Builder newBuilder() { return new Builder(); }
    public static class Builder { public Builder setProductList(List<Product> p) { return this; } public QueryProductDetailsParams build() { return null; } }
    public static class Product { public static PB newBuilder() { return new PB(); } }
    public static class PB { public PB setProductId(String s) { return this; } public PB setProductType(String s) { return this; } public Product build() { return null; } } }""",
"BillingFlowParams": B + """public class BillingFlowParams { public static Builder newBuilder() { return new Builder(); }
    public static class Builder { public Builder setProductDetailsParamsList(List<ProductDetailsParams> p) { return this; } public BillingFlowParams build() { return null; } }
    public static class ProductDetailsParams { public static PB newBuilder() { return new PB(); } }
    public static class PB { public PB setProductDetails(ProductDetails d) { return this; } public PB setOfferToken(String s) { return this; } public ProductDetailsParams build() { return null; } } }""",
"FakePlay": B + """public class FakePlay { public static boolean ready; public static int purchaseCode, launchCode, sheets, queries; public static List<Purchase> owned; public static PurchasesUpdatedListener listener;
    public static void reset() { ready = false; purchaseCode = launchCode = sheets = queries = 0; owned = Collections.emptyList(); } }""",
"BillingClient": B + """public class BillingClient {
    public static class BillingResponseCode { public static final int OK = 0, USER_CANCELED = 1, ITEM_ALREADY_OWNED = 7; }
    public static class ProductType { public static final String INAPP = "inapp"; }
    public static Builder newBuilder(Object c) { return new Builder(); }
    public static class Builder { public Builder enablePendingPurchases(PendingPurchasesParams p) { return this; } public Builder enableAutoServiceReconnection() { return this; }
        public Builder setListener(PurchasesUpdatedListener l) { FakePlay.listener = l; return this; } public BillingClient build() { return new BillingClient(); } }
    public boolean isReady() { return FakePlay.ready; }
    public void startConnection(BillingClientStateListener l) { FakePlay.ready = true; l.onBillingSetupFinished(new BillingResult(0)); }
    public void endConnection() { FakePlay.ready = false; }
    public void queryPurchasesAsync(QueryPurchasesParams p, PurchasesResponseListener l) { FakePlay.queries++; l.onQueryPurchasesResponse(new BillingResult(FakePlay.purchaseCode), FakePlay.owned); }
    public void queryProductDetailsAsync(QueryProductDetailsParams p, ProductDetailsResponseListener l) { l.onProductDetailsResponse(new BillingResult(0), new QueryProductDetailsResult()); }
    public BillingResult launchBillingFlow(Object a, BillingFlowParams p) { if (FakePlay.launchCode == 0) FakePlay.sheets++; return new BillingResult(FakePlay.launchCode); } }""",
}
root = pathlib.Path(sys.argv[1])
for name, text in FILES.items():
    path = root / (name if "/" in name else "com/android/billingclient/api/" + name)
    path = path.with_name(path.name + ".java")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")
