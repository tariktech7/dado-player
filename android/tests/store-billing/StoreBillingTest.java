package com.tarik.dadoplayer;

import com.android.billingclient.api.*;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** Runs the real StoreBilling.java against a scripted Google Play. See run.sh. */
public final class StoreBillingTest {
    static final int OK = 0, CANCELED = 1, DISCONNECTED = -1, OWNED = 7;

    static StoreBilling start(GameActivity app) {
        FakePlay.reset();
        android.os.Handler.reset();
        StoreBilling billing = new StoreBilling(app);
        billing.refresh();
        return billing;
    }

    static void check(boolean ok, String what, GameActivity app) {
        if (!ok) throw new AssertionError(what + " - states: " + app.states);
        System.out.println("ok  " + what);
    }

    public static void main(String[] args) {
        GameActivity app = new GameActivity();
        StoreBilling billing = start(app);
        check(app.last().equals("5"), "no purchase leaves the app locked", app);
        check(app.states.contains("2:12,00 €"), "price is reported", app);

        // Play restarts during the purchase and lists it only later.
        app.states.clear();
        billing.buy();
        check(FakePlay.sheets == 1, "purchase sheet opens", app);
        FakePlay.listener.onPurchasesUpdated(new BillingResult(DISCONNECTED), null);
        check(app.last().startsWith("6") || app.states.contains("6"), "interruption is shown", app);
        android.os.Handler.advance(3_000);
        check(!app.states.contains("5"), "an empty list is not final right after the purchase", app);
        FakePlay.owned = Collections.singletonList(new Purchase(1, "late"));
        android.os.Handler.advance(6_000);
        check(app.last().equals("3:late"), "late purchase unlocks without another tap", app);

        // A delivered purchase must survive a stale list on resume.
        app = new GameActivity();
        billing = start(app);
        billing.buy();
        app.states.clear();
        FakePlay.listener.onPurchasesUpdated(new BillingResult(OK),
                Collections.singletonList(new Purchase(1, "fresh")));
        billing.refresh();
        check(app.states.contains("3:fresh") && !app.states.contains("5"),
                "stale list does not remove a fresh purchase", app);

        // Restore finds a purchase that Play reports with a delay.
        app = new GameActivity();
        billing = start(app);
        app.states.clear();
        billing.recover();
        FakePlay.owned = Collections.singletonList(new Purchase(1, "restored"));
        android.os.Handler.advance(3_000);
        check(app.last().equals("3:restored"), "restore keeps looking", app);

        // Already owned, reported directly by the launch.
        app = new GameActivity();
        billing = start(app);
        FakePlay.launchCode = OWNED;
        FakePlay.owned = Collections.singletonList(new Purchase(1, "owned"));
        billing.buy();
        check(app.last().equals("3:owned"), "already owned unlocks directly", app);

        // Failed purchase query stays visible, then recovers by itself.
        app = new GameActivity();
        FakePlay.reset();
        android.os.Handler.reset();
        FakePlay.purchaseCode = DISCONNECTED;
        billing = new StoreBilling(app);
        billing.refresh();
        check(app.last().equals("6"), "failed query is not masked by the price", app);
        FakePlay.purchaseCode = OK;
        FakePlay.owned = Collections.singletonList(new Purchase(1, "retry"));
        android.os.Handler.advance(3_000);
        check(app.last().equals("3:retry"), "failed query is retried", app);

        // Cancelling ends quietly, retries stop.
        app = new GameActivity();
        billing = start(app);
        billing.buy();
        FakePlay.listener.onPurchasesUpdated(new BillingResult(CANCELED), null);
        android.os.Handler.advance(600_000);
        check(app.last().equals("5"), "cancelled purchase ends locked", app);
        int queries = FakePlay.queries;
        android.os.Handler.advance(3_600_000);
        check(queries == FakePlay.queries, "retries stop", app);

        // A refund still removes the purchase.
        app = new GameActivity();
        billing = start(app);
        FakePlay.owned = Collections.singletonList(new Purchase(1, "refund"));
        billing.refresh();
        FakePlay.owned = Collections.emptyList();
        billing.refresh();
        check(app.last().equals("5"), "refund locks again", app);

        // Buying while disconnected: reconnect, but never charge an owner twice.
        app = new GameActivity();
        billing = start(app);
        FakePlay.ready = false;
        billing.buy();
        check(FakePlay.sheets == 1, "purchase continues after reconnecting", app);
        FakePlay.ready = false;
        FakePlay.owned = Collections.singletonList(new Purchase(1, "mine"));
        billing.buy();
        check(FakePlay.sheets == 1 && app.last().equals("3:mine"), "owner is not asked to pay again", app);

        // Pending payment.
        app = new GameActivity();
        billing = start(app);
        FakePlay.owned = Collections.singletonList(new Purchase(2, "wait"));
        billing.refresh();
        check(app.last().equals("4"), "pending payment is shown", app);

        billing.close();
        queries = FakePlay.queries;
        billing.recover();
        android.os.Handler.advance(600_000);
        check(queries == FakePlay.queries, "nothing runs after close", app);
    }
}

final class GameActivity {
    final List<String> states = new ArrayList<>();
    void runOnUiThread(Runnable action) { action.run(); }
    void storeState(int state, String price, String token) {
        states.add(state + (state == 3 ? ":" + token : state == 2 ? ":" + price : ""));
    }
    String last() { return states.get(states.size() - 1); }
}
