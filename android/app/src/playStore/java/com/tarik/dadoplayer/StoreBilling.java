package com.tarik.dadoplayer;

import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import android.os.Handler;
import android.os.Looper;
import java.util.List;
import java.util.Collections;

final class StoreBilling {
    private static final String PRODUCT = "com.tarik.dadoplayer.unlock";
    // Google Play can restart during a purchase and report it only a little later.
    private static final long[] RETRY_MS = {2_000, 5_000, 15_000, 30_000, 60_000};
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable retry = this::query;
    private final GameActivity activity;
    private final BillingClient client;
    private ProductDetails product;
    private ProductDetails.OneTimePurchaseOfferDetails offer;
    private boolean connecting;
    private boolean closed;
    private boolean buyWhenReady;
    private boolean purchaseExpected;
    private int retries;
    private int refreshId;

    StoreBilling(GameActivity activity) {
        this.activity = activity;
        activity.storeState(1, "", "");
        client = BillingClient.newBuilder(activity)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection()
                .setListener((result, purchases) -> activity.runOnUiThread(() -> {
                    if (closed) return;
                    if (ok(result)) {
                        if (purchases != null) report(purchases);
                    } else if (result.getResponseCode() != BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED
                            && result.getResponseCode() != BillingClient.BillingResponseCode.USER_CANCELED) {
                        state(6, "");
                    }
                    recover();
                }))
                .build();
    }

    private static boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private void state(int state, String token) {
        activity.storeState(state, offer == null ? "" : offer.getFormattedPrice(), token);
    }

    void refresh() {
        retries = 0;
        query();
    }

    /** Looks for a purchase that Google Play may only report after a delay. */
    void recover() {
        purchaseExpected = true;
        refresh();
    }

    private boolean retryLater() {
        if (closed || retries >= RETRY_MS.length) return false;
        handler.removeCallbacks(retry);
        handler.postDelayed(retry, RETRY_MS[retries++]);
        return true;
    }

    private void unavailable() {
        buyWhenReady = false;
        state(6, "");
        retryLater();
    }

    private void query() {
        handler.removeCallbacks(retry);
        if (closed) return;
        if (!client.isReady()) {
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult result) {
                    activity.runOnUiThread(() -> {
                        connecting = false;
                        if (closed) return;
                        if (ok(result)) query();
                        else unavailable();
                    });
                }

                @Override public void onBillingServiceDisconnected() {
                    activity.runOnUiThread(() -> {
                        if (!connecting) return;
                        connecting = false;
                        unavailable();
                    });
                }
            });
            return;
        }

        final int request = ++refreshId;
        QueryProductDetailsParams.Product item = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(PRODUCT).setProductType(BillingClient.ProductType.INAPP).build();
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(item)).build(), (result, details) ->
                activity.runOnUiThread(() -> {
                    if (closed || refreshId != request) return;
                    product = ok(result) && !details.getProductDetailsList().isEmpty()
                            ? details.getProductDetailsList().get(0) : null;
                    offer = product == null ? null : product.getOneTimePurchaseOfferDetails();
                    state(2, "");
                    queryPurchases(request);
                }));
    }

    private void queryPurchases(int request) {
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.INAPP).build(), (result, purchases) ->
                activity.runOnUiThread(() -> {
                    if (closed || refreshId != request) return;
                    if (!ok(result)) {
                        unavailable();
                        return;
                    }
                    boolean buyNow = buyWhenReady;
                    buyWhenReady = false;
                    if (report(purchases)) {
                        purchaseExpected = false;
                        return;
                    }
                    if (buyNow && offer != null) {
                        buy();
                        return;
                    }
                    // An empty list right after a purchase attempt is not final yet.
                    if (purchaseExpected && retryLater()) return;
                    purchaseExpected = false;
                    state(5, "");
                    if (offer == null) unavailable();
                }));
    }

    /** Returns whether Google Play knows a completed or pending purchase. */
    private boolean report(List<Purchase> purchases) {
        boolean pending = false;
        for (Purchase purchase : purchases) {
            if (!purchase.getProducts().contains(PRODUCT)) continue;
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                state(3, purchase.getPurchaseToken());
                return true;
            }
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) pending = true;
        }
        if (pending) {
            state(5, "");
            state(4, "");
        }
        return pending;
    }

    void buy() {
        if (closed) return;
        if (!client.isReady() || product == null || offer == null) {
            buyWhenReady = true;
            refresh();
            return;
        }
        BillingFlowParams.ProductDetailsParams selected = BillingFlowParams.ProductDetailsParams.newBuilder()
                .setProductDetails(product).setOfferToken(offer.getOfferToken()).build();
        BillingResult result = client.launchBillingFlow(activity, BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(selected)).build());
        if (ok(result)) return;
        if (result.getResponseCode() != BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) state(6, "");
        recover();
    }

    void close() {
        closed = true;
        handler.removeCallbacks(retry);
        client.endConnection();
    }
}
