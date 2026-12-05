package com.tarik.dadoplayer.tv;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.Enumeration;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

final class TvDeviceIdentity {
    private TvDeviceIdentity() {}

    static WebResourceResponse response(Context context) {
        String id = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
        JSONObject data = new JSONObject();
        try {
            // Fire OS sticks do not always expose a usable ANDROID_ID. Fall back to a
            // host-generated id stored on the device instead of leaving the app without
            // any identity, which used to block the viewer behind the license screen.
            String source = "android-id";
            if (id == null || !id.matches("(?i)[0-9a-f]{16}") || id.equalsIgnoreCase("9774d56d682e549c")) {
                id = hostIdentity(context);
                source = id == null ? "unavailable" : "host-fallback";
            }
            if (id != null) data.put("id", id.toLowerCase(Locale.ROOT));
            data.put("source", source);
            data.put("mac", mac());
        } catch (JSONException ignored) {
            // Fixed keys and value types.
        }
        WebResourceResponse response = new WebResourceResponse("application/json", "UTF-8",
                new ByteArrayInputStream(data.toString().getBytes(StandardCharsets.UTF_8)));
        response.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-store"));
        return response;
    }

    private static String hostIdentity(Context context) {
        try {
            SharedPreferences preferences = context.getSharedPreferences("dado-device", Context.MODE_PRIVATE);
            String saved = preferences.getString("host_id", null);
            if (saved != null && saved.matches("(?i)[0-9a-f]{16}")) return saved;
            byte[] raw = new byte[8];
            new java.security.SecureRandom().nextBytes(raw);
            StringBuilder hex = new StringBuilder(16);
            for (byte value : raw) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            String created = hex.toString();
            preferences.edit().putString("host_id", created).apply();
            return created;
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static String mac() {
        try {
            Enumeration<NetworkInterface> adapters = NetworkInterface.getNetworkInterfaces();
            String ethernet = null;
            while (adapters != null && adapters.hasMoreElements()) {
                NetworkInterface adapter = adapters.nextElement();
                String name = adapter.getName();
                if ((!name.startsWith("wlan") && !name.startsWith("eth")) || !adapter.isUp()) continue;
                byte[] address = adapter.getHardwareAddress();
                if (address == null || address.length != 6 || (address[0] & 1) != 0) continue;
                StringBuilder hex = new StringBuilder(17);
                for (byte value : address) {
                    if (hex.length() > 0) hex.append(':');
                    hex.append(String.format(Locale.ROOT, "%02X", value & 0xff));
                }
                String formatted = hex.toString();
                if (formatted.equals("00:00:00:00:00:00") || formatted.equals("02:00:00:00:00:00")) continue;
                if (name.startsWith("wlan")) return formatted;
                ethernet = formatted;
            }
            return ethernet;
        } catch (java.net.SocketException | SecurityException ignored) {
            return null;
        }
    }
}
