package app.linkalign;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Radio discovery (Ubiquiti discovery protocol, UDP 10001) and HTTPS access to radios.
 * Radios use self-signed certificates, so certificate checks are skipped for these requests only,
 * and only private / CGNAT / link-local addresses are allowed. See src/radionet.js.
 */
@CapacitorPlugin(name = "RadioNet")
public class RadioNetPlugin extends Plugin {
    private static final int PORT = 10001;
    private static final byte[] PROBE = {1, 0, 0, 0};

    static boolean isLocalTarget(String host) {
        if (host == null || !host.matches("\\d{1,3}(\\.\\d{1,3}){3}")) return false;
        String[] p = host.split("\\.");
        int a = Integer.parseInt(p[0]), b = Integer.parseInt(p[1]);
        return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168)
                || (a == 169 && b == 254) || (a == 100 && b >= 64 && b <= 127) || a == 127;
    }

    @PluginMethod
    public void scan(PluginCall call) {
        final int ms = Math.max(500, Math.min(15000, call.getInt("ms", 3000)));
        final JSArray targets = call.getArray("targets", new JSArray());
        new Thread(() -> {
            WifiManager wifi = (WifiManager) getContext().getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            WifiManager.MulticastLock lock = wifi != null ? wifi.createMulticastLock("linkalign-scan") : null;
            JSArray replies = new JSArray();
            try (DatagramSocket sock = new DatagramSocket()) {
                if (lock != null) lock.acquire();
                sock.setBroadcast(true);
                Set<String> own = new LinkedHashSet<>();
                Set<String> dests = new LinkedHashSet<>();
                dests.add("255.255.255.255");
                for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    if (!ni.isUp() || ni.isLoopback()) continue;
                    for (InterfaceAddress ia : ni.getInterfaceAddresses()) {
                        if (!(ia.getAddress() instanceof Inet4Address)) continue;
                        own.add(ia.getAddress().getHostAddress());
                        if (ia.getBroadcast() != null) dests.add(ia.getBroadcast().getHostAddress());
                    }
                }
                for (int i = 0; i < targets.length(); i++) { String t = targets.getString(i); if (isLocalTarget(t)) dests.add(t); }
                long end = System.currentTimeMillis() + ms;
                long[] sendAt = {0, 400, 1200};
                long start = System.currentTimeMillis();
                int sent = 0;
                byte[] buf = new byte[2048];
                while (System.currentTimeMillis() < end) {
                    if (sent < sendAt.length && System.currentTimeMillis() - start >= sendAt[sent]) {
                        for (String d : dests) {
                            try { sock.send(new DatagramPacket(PROBE, PROBE.length, InetAddress.getByName(d), PORT)); } catch (Exception ignored) { }
                        }
                        sent++;
                    }
                    sock.setSoTimeout(100);
                    try {
                        DatagramPacket pkt = new DatagramPacket(buf, buf.length);
                        sock.receive(pkt);
                        String from = pkt.getAddress().getHostAddress();
                        if (pkt.getLength() <= 4 || own.contains(from)) continue;
                        JSObject r = new JSObject();
                        r.put("ip", from);
                        r.put("data", Base64.encodeToString(pkt.getData(), 0, pkt.getLength(), Base64.NO_WRAP));
                        replies.put(r);
                    } catch (SocketTimeoutException ignored) { }
                }
                JSObject ret = new JSObject();
                ret.put("replies", replies);
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("scan failed: " + e.getMessage());
            } finally {
                if (lock != null && lock.isHeld()) lock.release();
            }
        }).start();
    }

    @PluginMethod
    public void http(PluginCall call) {
        new Thread(() -> {
            JSObject ret = new JSObject();
            HttpURLConnection c = null;
            try {
                URL url = java.net.URI.create(call.getString("url", "")).toURL();
                if (!url.getProtocol().equals("https") && !url.getProtocol().equals("http")) throw new Exception("only http/https");
                if (!isLocalTarget(url.getHost())) throw new Exception(url.getHost() + " is not a local network address");
                c = (HttpURLConnection) url.openConnection();
                if (c instanceof HttpsURLConnection) {
                    SSLContext ssl = SSLContext.getInstance("TLS");
                    ssl.init(null, new TrustManager[]{new X509TrustManager() {
                        public void checkClientTrusted(X509Certificate[] x, String a) { }
                        public void checkServerTrusted(X509Certificate[] x, String a) { }
                        public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                    }}, null);
                    ((HttpsURLConnection) c).setSSLSocketFactory(ssl.getSocketFactory());
                    ((HttpsURLConnection) c).setHostnameVerifier((h, s) -> true);
                }
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(8000);
                c.setReadTimeout(8000);
                c.setRequestMethod(call.getString("method", "GET"));
                JSObject headers = call.getObject("headers", new JSObject());
                for (Iterator<String> it = headers.keys(); it.hasNext(); ) { String k = it.next(); c.setRequestProperty(k, headers.getString(k)); }
                String body = call.getString("body");
                if (body != null) {
                    c.setDoOutput(true);
                    try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
                }
                int status = c.getResponseCode();
                JSObject h = new JSObject();
                JSArray cookies = new JSArray();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() == null) continue;
                    String k = e.getKey().toLowerCase();
                    if (k.equals("set-cookie")) { for (String v : e.getValue()) cookies.put(v); }
                    else h.put(k, String.join(", ", e.getValue()));
                }
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                if (in != null) {
                    byte[] b = new byte[8192]; int n;
                    while ((n = in.read(b)) > 0) { out.write(b, 0, n); if (out.size() > 4_000_000) throw new Exception("response too large"); }
                    in.close();
                }
                ret.put("status", status);
                ret.put("headers", h);
                ret.put("cookies", cookies);
                ret.put("body", out.toString("UTF-8"));
            } catch (Exception e) {
                ret.put("error", e.getMessage() != null ? e.getMessage() : e.toString());
            } finally {
                if (c != null) c.disconnect();
            }
            call.resolve(ret);
        }).start();
    }
}
