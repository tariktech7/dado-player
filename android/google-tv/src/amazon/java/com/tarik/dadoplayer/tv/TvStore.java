package com.tarik.dadoplayer.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.amazon.device.iap.PurchasingListener;
import com.amazon.device.iap.PurchasingService;
import com.amazon.device.iap.model.FulfillmentResult;
import com.amazon.device.iap.model.Product;
import com.amazon.device.iap.model.ProductDataResponse;
import com.amazon.device.iap.model.ProductType;
import com.amazon.device.iap.model.PurchaseResponse;
import com.amazon.device.iap.model.PurchaseUpdatesResponse;
import com.amazon.device.iap.model.Receipt;
import com.amazon.device.iap.model.RequestId;
import com.amazon.device.iap.model.UserData;
import com.amazon.device.iap.model.UserDataResponse;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

final class TvStore implements PurchasingListener {
    private static final String SKU = "com.tarik.dadoplayer.tv.unlock";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final SharedPreferences saved;
    private Runnable changed;
    private final Set<String> fulfilled = new HashSet<>();
    private JSONObject receipts;
    private String account;
    private String price = "";
    private String status;
    private boolean pending;
    private RequestId purchaseRequest;
    private RequestId updateRequest;
    private final Runnable poll = () -> restore(false);
    private final Runnable updateTimeout = () -> finishRestore(false);
    private final Runnable purchaseTimeout = () -> {
        purchaseRequest = null;
        if ("purchasing".equals(status)) status = "purchaseFailed";
        publish();
    };
    private volatile String snapshot = "{}";
    private boolean foreground;

    TvStore(Context context, Runnable changed) {
        this.changed = changed;
        saved = context.getSharedPreferences("amazon-iap", Context.MODE_PRIVATE);
        account = saved.getString("account", "");
        receipts = readReceipts(saved.getString("receipts", "{}"));
        pending = saved.getBoolean("pending", false);
        status = pending ? "pending" : "idle";
        publish();
        PurchasingService.registerListener(context, this);
        PurchasingService.enablePendingPurchases();
    }

    private static JSONObject readReceipts(String json) {
        try {
            return new JSONObject(json);
        } catch (JSONException ignored) {
            return new JSONObject();
        }
    }

    String snapshot() { return snapshot; }

    void resume() {
        foreground = true;
        PurchasingService.getProductData(Collections.singleton(SKU));
        restore(false);
    }

    void pause() {
        foreground = false;
        main.removeCallbacks(poll);
    }

    void close() {
        foreground = false;
        changed = null;
        main.removeCallbacksAndMessages(null);
    }

    void command(String command, JSONObject data) {
        switch (command) {
            case "amazon-buy" -> {
                if (price.isEmpty() || purchaseRequest != null) return;
                status = "purchasing";
                purchaseRequest = PurchasingService.purchase(SKU);
                main.postDelayed(purchaseTimeout, 180_000);
                publish();
            }
            case "amazon-restore" -> {
                PurchasingService.getProductData(Collections.singleton(SKU));
                restore(true);
            }
            case "amazon-fulfilled" -> {
                String receipt = data.optString("receiptId");
                if (account.equals(data.optString("userId")) && receipts.has(receipt)
                        && !receipts.optBoolean(receipt) && fulfilled.add(receipt)) {
                    PurchasingService.notifyFulfillment(receipt, FulfillmentResult.FULFILLED);
                }
            }
        }
    }

    private void restore(boolean manual) {
        main.removeCallbacks(poll);
        if (manual && purchaseRequest == null) {
            status = "restoring";
            publish();
        }
        if (updateRequest == null) requestUpdates(true);
    }

    private void requestUpdates(boolean reset) {
        updateRequest = PurchasingService.getPurchaseUpdates(reset);
        main.postDelayed(updateTimeout, 20_000);
    }

    private void finishRestore(boolean ok) {
        main.removeCallbacks(updateTimeout);
        updateRequest = null;
        if ("restoring".equals(status)) status = ok ? (pending ? "pending" : "restored") : "unavailable";
        publish();
        schedulePoll();
    }

    private void schedulePoll() {
        main.removeCallbacks(poll);
        if (foreground) main.postDelayed(poll, pending ? 60_000 : 600_000);
    }

    @Override public void onProductDataResponse(ProductDataResponse response) {
        main.post(() -> {
            Product product = response.getRequestStatus() == ProductDataResponse.RequestStatus.SUCCESSFUL
                    ? response.getProductData().get(SKU) : null;
            if (product != null && product.getProductType() == ProductType.ENTITLED) {
                price = product.getPrice();
                if (price == null) price = "";
                if (!price.isEmpty() && "unavailable".equals(status)) status = pending ? "pending" : "idle";
            } else if (response.getRequestStatus() != ProductDataResponse.RequestStatus.FAILED) {
                price = "";
            }
            if (price.isEmpty() && "idle".equals(status)) status = "unavailable";
            publish();
        });
    }

    @Override public void onUserDataResponse(UserDataResponse response) {}

    @Override public void onPurchaseResponse(PurchaseResponse response) {
        main.post(() -> {
            if (purchaseRequest != null && !purchaseRequest.equals(response.getRequestId())) return;
            purchaseRequest = null;
            main.removeCallbacks(purchaseTimeout);
            switch (response.getRequestStatus()) {
                case SUCCESSFUL -> {
                    if (selectAccount(response.getUserData())) remember(response.getReceipt());
                    status = "idle";
                }
                case PENDING -> {
                    // Pending responses can arrive before Appstore supplies a receipt.
                    selectAccount(response.getUserData());
                    pending = true;
                    status = "pending";
                }
                case ALREADY_PURCHASED -> {
                    restore(true);
                    return;
                }
                default -> status = pending ? "pending" : "purchaseFailed";
            }
            persist();
            publish();
            if (updateRequest == null) schedulePoll();
        });
    }

    @Override public void onPurchaseUpdatesResponse(PurchaseUpdatesResponse response) {
        main.post(() -> {
            if (!response.getRequestId().equals(updateRequest)) return;
            main.removeCallbacks(updateTimeout);
            if (response.getRequestStatus() != PurchaseUpdatesResponse.RequestStatus.SUCCESSFUL
                    || !selectAccount(response.getUserData())) {
                finishRestore(false);
                return;
            }
            for (Receipt receipt : response.getReceipts()) remember(receipt);
            if ("pending".equals(status) && !pending) status = "idle";
            persist();
            if (response.hasMore()) {
                publish();
                requestUpdates(false);
            } else finishRestore(true);
        });
    }

    private boolean selectAccount(UserData user) {
        if (user == null || user.getUserId() == null || user.getUserId().isEmpty()) return false;
        if (!account.equals(user.getUserId())) {
            if (!account.isEmpty()) pending = false;
            account = user.getUserId();
            receipts = new JSONObject();
            fulfilled.clear();
        }
        return true;
    }

    private void remember(Receipt receipt) {
        if (receipt == null || !SKU.equals(receipt.getSku()) || receipt.getProductType() != ProductType.ENTITLED) return;
        if (receipt.getReceiptId() == null || receipt.getReceiptId().isEmpty()) return;
        try {
            String id = receipt.getReceiptId();
            boolean canceled = receipt.isCanceled() || receipts.optBoolean(id);
            receipts.put(id, canceled);
            if (!canceled) pending = false;
        } catch (JSONException ignored) {}
    }

    private void persist() {
        saved.edit().putString("account", account).putString("receipts", receipts.toString())
                .putBoolean("pending", pending).apply();
    }

    private void publish() {
        JSONObject data = new JSONObject();
        JSONArray purchases = new JSONArray();
        try {
            Iterator<String> ids = receipts.keys();
            while (ids.hasNext()) {
                String id = ids.next();
                purchases.put(new JSONObject().put("receiptId", id).put("canceled", receipts.optBoolean(id)));
            }
            data.put("price", price).put("status", status).put("userId", account).put("receipts", purchases);
        } catch (JSONException ignored) {}
        snapshot = data.toString();
        if (changed != null) changed.run();
    }
}
