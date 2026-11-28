package com.tarik.dadoplayer.tv;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.LinkedHashMap;
import java.util.Map;

/** Supplies IPTV data and media to the bundled, trusted client without provider CORS requirements. */
final class ProviderRequests {
    private static final String HOST = "provider.dado.invalid";
    private final String clientOrigin;

    ProviderRequests(String clientOrigin) {
        this.clientOrigin = clientOrigin;
    }

    WebResourceResponse intercept(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!HOST.equals(uri.getHost())) return null;
        String origin = header(request, "Origin");
        boolean media = "/media".equals(uri.getPath());
        boolean data = "/data".equals(uri.getPath());
        boolean frame = "/frame".equals(uri.getPath());
        // The provider origin remains distinct from the app's HTML and native bridge.
        if (!"https".equals(uri.getScheme()) || request.isForMainFrame() || (!media && !data && !frame)
                || (origin != null && !clientOrigin.equals(origin))) {
            return empty(403, "Forbidden");
        }
        if ("OPTIONS".equals(request.getMethod())) return empty(204, "No Content");
        if (!"GET".equals(request.getMethod())) return empty(405, "Method Not Allowed");
        if (!media && !clientOrigin.equals(origin)) return empty(403, "Forbidden");

        HttpURLConnection connection = null;
        try {
            URL url = parseHttpUrl(uri.getQueryParameter("url"));
            if (frame) {
                byte[] image = EpisodeFrames.capture(url, uri.getQueryParameter("times"));
                return image == null ? empty(204, "No Content") :
                        new WebResourceResponse("text/plain", "UTF-8", 200, "OK",
                                responseHeaders(), new ByteArrayInputStream(image));
            }
            int timeout = timeout(uri.getQueryParameter("timeout"));
            String range = media ? header(request, "Range") : null;
            for (int redirects = 0; redirects <= 5; redirects++) {
                connection = (HttpURLConnection) url.openConnection();
                connection.setConnectTimeout(timeout);
                connection.setReadTimeout(timeout);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                if (range != null) connection.setRequestProperty("Range", range);
                int status = connection.getResponseCode();
                if (status >= 300 && status < 400) {
                    String redirect = connection.getHeaderField("Location");
                    if (redirect == null) break;
                    url = parseHttpUrl(new URL(url, redirect).toExternalForm());
                    connection.disconnect();
                    connection = null;
                    continue;
                }
                if (status >= 400 || status < 200) return empty(502, "Provider Error");

                Map<String, String> headers = responseHeaders();
                for (String field : new String[] {"Content-Range", "Accept-Ranges", "Content-Length"}) {
                    String value = connection.getHeaderField(field);
                    if (value != null) headers.put(field, value);
                }
                String contentType = connection.getContentType();
                String mime = contentType == null ? "application/octet-stream" : contentType.split(";", 2)[0];
                HttpURLConnection active = connection;
                InputStream body = new FilterInputStream(active.getInputStream()) {
                    @Override public void close() throws IOException {
                        try { super.close(); } finally { active.disconnect(); }
                    }
                };
                connection = null; // The WebView owns and closes the response stream.
                return new WebResourceResponse(mime, null, status,
                        status == 206 ? "Partial Content" : "OK", headers, body);
            }
        } catch (IOException | IllegalArgumentException ignored) {
            // Provider URLs can contain passwords. Keep errors free of request data.
        } finally {
            if (connection != null) connection.disconnect();
        }
        return empty(502, "Provider Unavailable");
    }

    static URL parseHttpUrl(String value) throws IOException {
        if (value == null || value.length() > 32_768) throw new IOException("Invalid provider address");
        URL url = new URL(value);
        if ((!url.getProtocol().equals("http") && !url.getProtocol().equals("https"))
                || url.getHost().isEmpty() || url.getUserInfo() != null) {
            throw new IOException("Invalid provider address");
        }
        return url;
    }

    private static int timeout(String value) {
        try {
            return Math.max(5, Math.min(60, Integer.parseInt(value))) * 1000;
        } catch (NumberFormatException ignored) {
            return 15_000;
        }
    }

    private static String header(WebResourceRequest request, String key) {
        return request.getRequestHeaders().entrySet().stream()
                .filter(entry -> key.equalsIgnoreCase(entry.getKey()))
                .map(Map.Entry::getValue).findFirst().orElse(null);
    }

    private Map<String, String> responseHeaders() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Access-Control-Allow-Origin", clientOrigin);
        headers.put("Access-Control-Allow-Methods", "GET, OPTIONS");
        headers.put("Access-Control-Allow-Headers", "Range");
        headers.put("Access-Control-Expose-Headers", "Accept-Ranges, Content-Range");
        headers.put("Cache-Control", "no-store");
        headers.put("Content-Security-Policy", "sandbox; default-src 'none'");
        headers.put("X-Content-Type-Options", "nosniff");
        return headers;
    }

    private WebResourceResponse empty(int status, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", status, reason,
                responseHeaders(), new ByteArrayInputStream(new byte[0]));
    }
}
