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
import java.util.List;
import java.util.Collections;

final class StoreBilling {
    private static final String PRODUCT = "com.tarik.dadoplayer.unlock";
    private final GameActivity activity;
    private final BillingClient client;
    private ProductDetails product;
    private ProductDetails.OneTimePurchaseOfferDetails offer;
    private boolean connecting;
    private boolean closed;
    private boolean buyWhenReady;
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
                        if (purchases != null) report(purchases, false);
                        refresh();
                    } else if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                        refresh();
                    } else if (result.getResponseCode() != BillingClient.BillingResponseCode.USER_CANCELED) {
                        state(6, "");
                    }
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
        if (closed) return;
        if (!client.isReady()) {
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override public void onBillingSetupFinished(BillingResult result) {
                    activity.runOnUiThread(() -> {
                        connecting = false;
                        if (closed) return;
                        if (ok(result)) refresh();
                        else { buyWhenReady = false; state(6, ""); }
                    });
                }

                @Override public void onBillingServiceDisconnected() {
                    activity.runOnUiThread(() -> connecting = false);
                }
            });
            return;
        }

        final int request = ++refreshId;
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder()
                .setProductType(BillingClient.ProductType.INAPP).build(), (result, purchases) ->
                activity.runOnUiThread(() -> {
                    if (closed || refreshId != request) return;
                    if (ok(result)) report(purchases, true);
                    else state(6, "");
                }));
        QueryProductDetailsParams.Product item = QueryProductDetailsParams.Product.newBuilder()
                .setProductId(PRODUCT).setProductType(BillingClient.ProductType.INAPP).build();
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder()
                .setProductList(Collections.singletonList(item)).build(), (result, details) ->
                activity.runOnUiThread(() -> {
                    if (closed || refreshId != request) return;
                    product = ok(result) && !details.getProductDetailsList().isEmpty()
                            ? details.getProductDetailsList().get(0) : null;
                    offer = product == null ? null : product.getOneTimePurchaseOfferDetails();
                    state(offer == null ? 6 : 2, "");
                    if (buyWhenReady) {
                        buyWhenReady = false;
                        if (offer != null) buy();
                    }
                }));
    }

    private void report(List<Purchase> purchases, boolean completeSnapshot) {
        boolean pending = false;
        for (Purchase purchase : purchases) {
            if (!purchase.getProducts().contains(PRODUCT)) continue;
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PURCHASED) {
                state(3, purchase.getPurchaseToken());
                return;
            }
            if (purchase.getPurchaseState() == Purchase.PurchaseState.PENDING) pending = true;
        }
        if (completeSnapshot) state(5, "");
        if (pending) state(4, "");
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
        if (!ok(result)) state(6, "");
    }

    void close() {
        closed = true;
        client.endConnection();
    }
}
