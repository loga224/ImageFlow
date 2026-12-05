package com.imageflow.orthanc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Objects;

/**
 * Authenticated Orthanc REST + DICOMweb client (server-side only; never exposed to browsers).
 * Retries are bounded and only for transport errors and HTTP 5xx; 4xx are never retried.
 */
public class OrthancClient {

    public record Config(String baseUrl, String username, String password, Duration connectTimeout, Duration requestTimeout,
                         int maxRetries, Duration retryBackoff) {
        public Config {
            Objects.requireNonNull(baseUrl, "baseUrl");
            if (maxRetries < 0 || maxRetries > 5) throw new IllegalArgumentException("maxRetries must be 0-5");
            baseUrl = baseUrl.endsWith("/") ? baseUrl.substring(0, baseUrl.length() - 1) : baseUrl;
        }

        /** Reads ORTHANC_URL, ORTHANC_USER, ORTHANC_PASSWORD (password never logged). */
        public static Config fromEnvironment() {
            String url = env("ORTHANC_URL", "http://127.0.0.1:8042");
            return new Config(url, env("ORTHANC_USER", "imageflow-backend"), System.getenv("ORTHANC_PASSWORD"),
                    Duration.ofSeconds(3), Duration.ofSeconds(30), 2, Duration.ofMillis(500));
        }

        private static String env(String k, String d) { String v = System.getenv(k); return v == null || v.isBlank() ? d : v; }
    }

    public record Change(long seq, String changeType, String resourceType, String id) { }
    public record ChangesPage(List<Change> changes, boolean done, long last) { }
    public record Response(int status, String contentType, byte[] body, long millis) { }

    private final Config cfg;
    private final HttpClient http;
    private final ObjectMapper json = new ObjectMapper();
    private final String authHeader;

    public OrthancClient(Config cfg) {
        this.cfg = cfg;
        this.http = HttpClient.newBuilder().connectTimeout(cfg.connectTimeout()).build();
        this.authHeader = cfg.password() == null ? null
                : "Basic " + Base64.getEncoder().encodeToString((cfg.username() + ":" + cfg.password()).getBytes(StandardCharsets.UTF_8));
    }

    // ------------------------------------------------------------------ REST resources
    public JsonNode system() { return getJson("/system"); }

    public ChangesPage changes(long since, int limit) {
        JsonNode n = getJson("/changes?since=" + since + "&limit=" + limit);
        List<Change> list = new ArrayList<>();
        for (JsonNode c : n.path("Changes")) {
            list.add(new Change(c.path("Seq").asLong(), c.path("ChangeType").asText(), c.path("ResourceType").asText(), c.path("ID").asText()));
        }
        return new ChangesPage(list, n.path("Done").asBoolean(), n.path("Last").asLong());
    }

    public JsonNode instance(String id) { return getJson("/instances/" + seg(id)); }
    public JsonNode instanceSimplifiedTags(String id) { return getJson("/instances/" + seg(id) + "/simplified-tags"); }
    public JsonNode instanceParentStudy(String id) { return getJson("/instances/" + seg(id) + "/study"); }
    public JsonNode study(String id) { return getJson("/studies/" + seg(id)); }
    public JsonNode studyInstances(String id) { return getJson("/studies/" + seg(id) + "/instances"); }
    public JsonNode series(String id) { return getJson("/series/" + seg(id)); }
    public JsonNode patient(String id) { return getJson("/patients/" + seg(id)); }

    public List<String> studyIds() {
        List<String> ids = new ArrayList<>();
        getJson("/studies").forEach(n -> ids.add(n.asText()));
        return ids;
    }

    /** Orthanc /tools/lookup: DICOM UID (study/series/SOP instance) -> Orthanc resources. */
    public JsonNode lookup(String dicomUid) {
        if (!dicomUid.matches("[0-9.]{1,64}")) throw new IllegalArgumentException("not a DICOM UID");
        Response r = send(HttpRequest.newBuilder(uri("/tools/lookup")).POST(HttpRequest.BodyPublishers.ofString(dicomUid)), "POST /tools/lookup");
        return parse(r, "/tools/lookup");
    }

    /** Raw value of an attribute, e.g. PixelData "7fe0-0010" (used for content verification). */
    public byte[] instanceContent(String id, String tagPath) {
        return send(get("/instances/" + seg(id) + "/content/" + tagPath), "GET content").body();
    }

    /** Raw bytes of one frame (verified on Orthanc 1.13.1: /content/7fe0-0010 returns a fragment list, not pixel bytes). */
    public byte[] instanceFrameRaw(String id, int frame) {
        return send(get("/instances/" + seg(id) + "/frames/" + frame + "/raw"), "GET frame").body();
    }

    public byte[] instanceFile(String id) { return send(get("/instances/" + seg(id) + "/file"), "GET file").body(); }

    // ------------------------------------------------------------------ DICOMweb (server-side verification only)
    public Response dicomWeb(String pathAndQuery, String accept) {
        HttpRequest.Builder b = get("/dicom-web" + pathAndQuery);
        if (accept != null) b.header("Accept", accept);
        return send(b, "DICOMweb");
    }

    // ------------------------------------------------------------------ plumbing
    public JsonNode getJson(String path) { return parse(send(get(path), "GET " + stripQuery(path)), path); }

    private HttpRequest.Builder get(String path) { return HttpRequest.newBuilder(uri(path)).GET(); }

    private URI uri(String path) { return URI.create(cfg.baseUrl() + path); }

    private static String seg(String id) {
        if (!id.matches("[A-Za-z0-9-]{1,64}")) throw new IllegalArgumentException("invalid Orthanc identifier");
        return URLEncoder.encode(id, StandardCharsets.UTF_8);
    }

    private static String stripQuery(String p) { int i = p.indexOf('?'); return i < 0 ? p : p.substring(0, i); }

    private JsonNode parse(Response r, String what) {
        try {
            return json.readTree(r.body());
        } catch (IOException e) {
            throw new OrthancException("invalid JSON from Orthanc for " + stripQuery(what), e);
        }
    }

    Response send(HttpRequest.Builder builder, String what) {
        builder.timeout(cfg.requestTimeout());
        if (authHeader != null) builder.header("Authorization", authHeader);
        HttpRequest req = builder.build();
        long backoff = cfg.retryBackoff().toMillis();
        Exception last = null;
        for (int attempt = 0; attempt <= cfg.maxRetries(); attempt++) {
            long t0 = System.nanoTime();
            try {
                HttpResponse<byte[]> resp = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
                long ms = (System.nanoTime() - t0) / 1_000_000;
                int sc = resp.statusCode();
                if (sc == 401 || sc == 403) throw new OrthancException.Unauthorized("Orthanc rejected the credentials (HTTP " + sc + ") for " + what);
                if (sc == 404) throw new OrthancException.NotFound("Orthanc resource not found (" + what + ")");
                if (sc >= 500) { last = new IOException("HTTP " + sc); }
                else if (sc >= 400) throw new OrthancException("Orthanc returned HTTP " + sc + " for " + what);
                else return new Response(sc, resp.headers().firstValue("Content-Type").orElse(""), resp.body(), ms);
            } catch (IOException e) {
                last = e;
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                throw new OrthancException.Unavailable("interrupted while calling Orthanc", e);
            }
            if (attempt < cfg.maxRetries()) {
                try { Thread.sleep(backoff); } catch (InterruptedException ie) { Thread.currentThread().interrupt(); break; }
                backoff *= 2;
            }
        }
        throw new OrthancException.Unavailable("Orthanc unavailable at " + cfg.baseUrl() + " (" + what + ") after "
                + (cfg.maxRetries() + 1) + " attempt(s): " + (last == null ? "unknown" : last.getClass().getSimpleName() + " " + last.getMessage()), last);
    }

    public Config config() { return cfg; }
}
