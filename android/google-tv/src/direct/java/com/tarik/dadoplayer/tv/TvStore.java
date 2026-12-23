package com.tarik.dadoplayer.tv;

import android.content.Context;
import org.json.JSONObject;

final class TvStore {
    TvStore(Context context, Runnable changed) {}
    String snapshot() { return "{}"; }
    void resume() {}
    void pause() {}
    void close() {}
    void command(String command, JSONObject data) {}
}
