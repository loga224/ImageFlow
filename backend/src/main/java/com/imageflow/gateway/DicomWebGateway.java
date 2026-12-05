package com.imageflow.gateway;

import com.imageflow.audit.AuditService;
import com.imageflow.config.AppProperties;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * Authorized DICOMweb gateway (SECURITY_DESIGN §4): Browser -> ImageFlow (session) -> Orthanc DICOMweb (server credentials).
 * Not a generic proxy: only an allow-list of read-only QIDO-RS/WADO-RS paths scoped to ONE authorized study, with every
 * series and instance UID verified to belong to that study. Pixel data is streamed, never buffered.
 */
@RestController
public class DicomWebGateway {

    static final Pattern UID = Pattern.compile("^[0-9]+(\\.[0-9]+)*$");
    static final Set<String> STUDY_TAILS = Set.of("metadata", "rendered", "thumbnail");
    static final Set<String> SERIES_TAILS = Set.of("metadata", "rendered", "thumbnail");
    static final Set<String> INSTANCE_TAILS = Set.of("metadata", "rendered", "thumbnail", "frames", "bulk");
    static final Set<String> QUERY_PARAMS = Set.of("includefield", "limit", "offset", "StudyInstanceUID");
    static final long JSON_LIMIT = 20L * 1024 * 1024;
    static final String SESSION_CACHE = "imageflow.dicomweb.authorized";

    private final JdbcClient jdbc;
    private final AccessPolicy policy;
    private final AuditService audit;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    private final String orthancBase;
    private final String authHeader;

    public DicomWebGateway(JdbcClient jdbc, AccessPolicy policy, AuditService audit, AppProperties props) {
        this.jdbc = jdbc; this.policy = policy; this.audit = audit;
        this.orthancBase = props.orthanc().url().replaceAll("/$", "");
        this.authHeader = "Basic " + Base64.getEncoder().encodeToString((props.orthanc().username() + ":" + props.orthanc().password()).getBytes(StandardCharsets.UTF_8));
    }

    /** Anything that is not GET/HEAD is refused (no STOW-RS, no DELETE). */
    @RequestMapping(value = "/dicom-web/**", method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.DELETE, RequestMethod.PATCH})
    public void refuseWrites(HttpServletResponse res) throws IOException { deny(res, 405, "Read-only gateway"); }

    @GetMapping("/dicom-web/**")
    public void get(HttpServletRequest req, HttpServletResponse res) throws IOException {
        AppUser u = AccessPolicy.current();
        String raw = req.getRequestURI().substring("/dicom-web".length());
        String lower = raw.toLowerCase();
        if (raw.isEmpty() || raw.contains("..") || raw.contains("//") || lower.contains("%2f") || lower.contains("%5c") || lower.contains("%2e") || raw.contains("\\") || raw.contains(";")) {
            deny(res, 400, "Invalid path"); return;
        }
        String[] seg = raw.substring(1).split("/");
        if (!"studies".equals(seg[0])) { deny(res, 404, "Not found"); return; }
        // every forwarded parameter must be single-valued: the authorization decision and the PACS query must see the same value
        for (var e : req.getParameterMap().entrySet()) {
            if (QUERY_PARAMS.contains(e.getKey()) && e.getValue().length > 1) { deny(res, 400, "Repeated query parameter"); return; }
        }
        String studyUid;
        if (seg.length == 1) {
            // Study-level QIDO is only allowed for exactly one requested study (no study browsing)
            studyUid = req.getParameter("StudyInstanceUID");
            if (studyUid == null || !valid(studyUid)) { deny(res, 403, "Study-level queries must name one StudyInstanceUID"); return; }
        } else {
            studyUid = seg[1];
            if (!valid(studyUid) || !shapeOk(seg)) { deny(res, 404, "Not found"); return; }
        }
        Map<String, Object> study = authorizedStudy(u, studyUid, req.getSession(false));
        if (study == null) {
            audit.record(u.username(), u.role().name(), "ACCESS_DENIED", "STUDY_UID", studyUid, "DENIED", "dicomweb " + (raw.length() > 120 ? raw.substring(0, 120) : raw));
            deny(res, 404, "Not found"); return;
        }
        String orthancStudyId = (String) study.get("orthanc_study_id");
        if (seg.length >= 4 && !seriesBelongs(orthancStudyId, seg[3])) { deny(res, 404, "Not found"); return; }
        if (seg.length >= 6 && !instanceBelongs(orthancStudyId, seg[3], seg[5])) { deny(res, 404, "Not found"); return; }
        forward(raw, req, res, seg.length == 1 ? studyUid : null);
    }

    /** /studies/{s}[/(series|metadata|rendered|thumbnail)[/{se}[/(instances|metadata|...)[/{i}[/tail...]]]]] */
    static boolean shapeOk(String[] s) {
        if (s.length == 2) return true;
        if (s.length == 3) return "series".equals(s[2]) || STUDY_TAILS.contains(s[2]);
        if (!"series".equals(s[2]) || !valid(s[3])) return false;
        if (s.length == 4) return true;
        if (s.length == 5) return "instances".equals(s[4]) || SERIES_TAILS.contains(s[4]);
        if (!"instances".equals(s[4]) || !valid(s[5])) return false;
        if (s.length == 6) return true;
        if (!INSTANCE_TAILS.contains(s[6])) return false;
        if ("frames".equals(s[6])) return s.length == 8 && s[7].matches("^[0-9]+(,[0-9]+)*$");
        if ("bulk".equals(s[6])) return s.length >= 8 && s.length <= 10 && java.util.Arrays.stream(s, 7, s.length).allMatch(x -> x.matches("^[0-9A-Fa-f.]{1,16}$"));
        return s.length == 7;
    }

    static boolean valid(String uid) { return uid != null && uid.length() <= 64 && UID.matcher(uid).matches(); }

    @SuppressWarnings("unchecked")
    private Map<String, Object> authorizedStudy(AppUser u, String studyUid, HttpSession session) {
        Map<String, Long> cache = session == null ? null : (Map<String, Long>) session.getAttribute(SESSION_CACHE);
        var study = policy.studyByUid(studyUid);   // exactly one, or none (collisions never resolve)
        if (study.isEmpty() || !policy.canViewImages(u, study.get())) return null;
        if (session != null) {
            if (cache == null) { cache = new HashMap<>(); session.setAttribute(SESSION_CACHE, cache); }
            cache.put(studyUid, System.currentTimeMillis());
        }
        return study.get();
    }

    private boolean seriesBelongs(String orthancStudyId, String seriesUid) {
        return jdbc.sql("SELECT count(*) FROM instance_ref WHERE orthanc_study_id = ? AND series_uid = ?").param(orthancStudyId).param(seriesUid).query(Long.class).single() > 0;
    }

    private boolean instanceBelongs(String orthancStudyId, String seriesUid, String sopUid) {
        return jdbc.sql("SELECT count(*) FROM instance_ref WHERE orthanc_study_id = ? AND series_uid = ? AND sop_uid = ?")
                .param(orthancStudyId).param(seriesUid).param(sopUid).query(Long.class).single() > 0;
    }

    /** @param studyFilter for study-level QIDO: the one authorized StudyInstanceUID, forwarded as the only study filter */
    private void forward(String path, HttpServletRequest req, HttpServletResponse res, String studyFilter) throws IOException {
        StringBuilder q = new StringBuilder();
        for (var e : req.getParameterMap().entrySet()) {
            if (!QUERY_PARAMS.contains(e.getKey()) || "StudyInstanceUID".equals(e.getKey())) continue;
            String v = e.getValue()[0];
            if (v.length() > 256) continue;
            q.append(q.isEmpty() ? "?" : "&").append(URLEncoder.encode(e.getKey(), StandardCharsets.UTF_8)).append('=').append(URLEncoder.encode(v, StandardCharsets.UTF_8));
        }
        if (studyFilter != null) q.append(q.isEmpty() ? "?" : "&").append("StudyInstanceUID=").append(studyFilter);   // UID charset already validated
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(orthancBase + "/dicom-web" + path + q)).timeout(Duration.ofSeconds(60))
                .header("Authorization", authHeader).GET();
        String accept = req.getHeader("Accept");
        if (accept != null && accept.length() < 512) b.header("Accept", accept);
        HttpResponse<InputStream> up;
        try {
            up = http.send(b.build(), HttpResponse.BodyHandlers.ofInputStream());
        } catch (IOException e) {
            deny(res, 502, "PACS unavailable"); return;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt(); deny(res, 503, "Interrupted"); return;
        }
        try (InputStream in = up.body()) {
            if (up.statusCode() >= 400) { in.transferTo(OutputStream.nullOutputStream()); deny(res, up.statusCode() == 404 ? 404 : 502, up.statusCode() == 404 ? "Not found" : "PACS error"); return; }
            String ct = up.headers().firstValue("Content-Type").orElse("application/octet-stream");
            res.setStatus(up.statusCode());
            res.setContentType(ct);
            res.setHeader("Cache-Control", "private, no-store");
            if (ct.startsWith("application/dicom+json") || ct.startsWith("application/json")) {
                byte[] body = in.readNBytes((int) JSON_LIMIT + 1);
                if (body.length > JSON_LIMIT) { res.reset(); deny(res, 502, "Response too large"); return; }
                // never leak the internal Orthanc address: rewrite absolute BulkDataURIs to the gateway path
                String text = new String(body, StandardCharsets.UTF_8).replace(orthancBase + "/dicom-web/", "/dicom-web/");
                byte[] out = text.getBytes(StandardCharsets.UTF_8);
                res.setContentLength(out.length);
                res.getOutputStream().write(out);
            } else {
                up.headers().firstValueAsLong("Content-Length").ifPresent(res::setContentLengthLong);
                in.transferTo(res.getOutputStream());   // streamed (8 KB chunks), not held in memory
            }
        }
    }

    static void deny(HttpServletResponse res, int status, String detail) throws IOException {
        if (res.isCommitted()) return;
        res.setStatus(status);
        res.setContentType("application/problem+json");
        res.getWriter().write("{\"status\":" + status + ",\"detail\":\"" + detail.replace("\"", "'") + "\"}");
    }
}
