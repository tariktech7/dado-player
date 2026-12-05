package com.tarik.dadoplayer.tv;

import android.content.Context;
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
            if (id != null && id.matches("(?i)[0-9a-f]{16}") && !id.equalsIgnoreCase("9774d56d682e549c"))
                data.put("id", id.toLowerCase(Locale.ROOT));
            data.put("mac", mac());
        } catch (JSONException ignored) {
            // Fixed keys and value types.
        }
        WebResourceResponse response = new WebResourceResponse("application/json", "UTF-8",
                new ByteArrayInputStream(data.toString().getBytes(StandardCharsets.UTF_8)));
        response.setResponseHeaders(Collections.singletonMap("Cache-Control", "no-store"));
        return response;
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
