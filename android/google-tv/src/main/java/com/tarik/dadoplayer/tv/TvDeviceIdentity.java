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
        String id;
        try {
            id = normalizeAndroidId(Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID));
        } catch (RuntimeException ignored) {
            // A restricted provider must not turn the identity request into an error page.
            id = null;
        }
        JSONObject data = new JSONObject();
        try {
            // Fire OS sticks do not always expose a usable ANDROID_ID. Fall back to a
            // host-generated id stored on the device instead of leaving the app without
            // any identity, which used to block the viewer behind the license screen.
            String source = "android-id";
            String fallback = hostIdentity(context, false);
            if (id == null) {
                id = fallback != null ? fallback : hostIdentity(context, true);
                source = id == null ? "unavailable" : "host-fallback";
            }
            if (id != null) data.put("id", id.toLowerCase(Locale.ROOT));
            if (fallback != null && !fallback.equalsIgnoreCase(id)) data.put("fallbackId", fallback);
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

    static String normalizeAndroidId(String id) {
        if (id == null || !id.matches("(?i)[0-9a-f]{1,16}") || id.equalsIgnoreCase("9774d56d682e549c")) {
            return null;
        }
        return ("0000000000000000".substring(id.length()) + id).toLowerCase(Locale.ROOT);
    }

    private static synchronized String hostIdentity(Context context, boolean create) {
        try {
            SharedPreferences preferences = context.getSharedPreferences("dado-device", Context.MODE_PRIVATE);
            String saved = preferences.getString("host_id", null);
            if (saved != null && saved.matches("(?i)[0-9a-f]{16}")) return saved;
            if (!create) return null;
            byte[] raw = new byte[8];
            new java.security.SecureRandom().nextBytes(raw);
            StringBuilder hex = new StringBuilder(16);
            for (byte value : raw) hex.append(String.format(Locale.ROOT, "%02x", value & 0xff));
            String created = hex.toString();
            // commit() instead of apply(): the id must survive a power cut right
            // after the first start, otherwise the device code would change and
            // an approval would no longer match.
            if (preferences.edit().putString("host_id", created).commit()) return created;
            preferences.edit().remove("host_id").apply();
            return null;
        } catch (RuntimeException ignored) {
            return null;
        }
    }

    private static String mac() {
        try {
            Enumeration<NetworkInterface> adapters = NetworkInterface.getNetworkInterfaces();
            String wired = null;
            while (adapters != null && adapters.hasMoreElements()) {
                NetworkInterface adapter = adapters.nextElement();
                String name = adapter.getName();
                if (name == null || isVirtual(name)) continue;
                String formatted = hardware(adapter);
                if (formatted == null) continue;
                if (name.startsWith("wlan") || name.startsWith("ap")) return formatted;
                if (wired == null) wired = formatted;
            }
            return wired;
        } catch (java.net.SocketException | SecurityException ignored) {
            return null;
        }
    }

    private static boolean isVirtual(String name) {
        return name.startsWith("lo") || name.startsWith("p2p") || name.startsWith("tun")
                || name.startsWith("rmnet") || name.startsWith("dummy") || name.startsWith("sit")
                || name.startsWith("ip6tnl") || name.startsWith("v4-");
    }

    private static String hardware(NetworkInterface adapter) {
        String formatted = format(safeAddress(adapter));
        if (formatted != null) return formatted;
        // Android 10+ hides the hardware address from NetworkInterface. Fire OS
        // builds that still expose the sysfs entry are read directly. Plain
        // FileInputStream keeps this working below API 26.
        try (java.io.InputStream stream = new java.io.FileInputStream(
                "/sys/class/net/" + adapter.getName() + "/address")) {
            byte[] raw = new byte[32];
            int size = stream.read(raw);
            return size <= 0 ? null : format(new String(raw, 0, size, StandardCharsets.US_ASCII).trim());
        } catch (java.io.IOException | RuntimeException ignored) {
            return null;
        }
    }

    private static byte[] safeAddress(NetworkInterface adapter) {
        try {
            return adapter.getHardwareAddress();
        } catch (java.net.SocketException | SecurityException ignored) {
            return null;
        }
    }

    private static String format(byte[] address) {
        if (address == null || address.length != 6 || (address[0] & 1) != 0) return null;
        StringBuilder hex = new StringBuilder(17);
        for (byte value : address) {
            if (hex.length() > 0) hex.append(':');
            hex.append(String.format(Locale.ROOT, "%02X", value & 0xff));
        }
        String formatted = hex.toString();
        return formatted.equals("00:00:00:00:00:00") || formatted.equals("02:00:00:00:00:00") ? null : formatted;
    }

    private static String format(String address) {
        if (address == null || !address.matches("(?i)([0-9a-f]{2}:){5}[0-9a-f]{2}")) return null;
        String[] parts = address.split(":");
        byte[] raw = new byte[6];
        for (int index = 0; index < 6; index++) raw[index] = (byte) Integer.parseInt(parts[index], 16);
        return format(raw);
    }
}
