package com.imageflow.studies;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.imageflow.audit.AuditService;
import com.imageflow.shared.ApiException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/**
 * Simulator two-step manifest API (D-030), service principal SIMULATOR (API key). The manifest is a CLAIM:
 * completeness is decided only by comparing it with what Orthanc holds.
 */
@RestController
public class TransmissionController {

    static final String UID = "^[0-9]+(\\.[0-9]+)*$";
    private final JdbcClient jdbc;
    private final ObjectMapper json;
    private final AuditService audit;

    public TransmissionController(JdbcClient jdbc, ObjectMapper json, AuditService audit) { this.jdbc = jdbc; this.json = json; this.audit = audit; }

    @PostMapping("/api/v1/transmissions")
    @Transactional
    public ResponseEntity<Map<String, Object>> announce(@RequestBody JsonNode a) {
        if (!"imageflow.transmission/v1".equals(a.path("schema").asText())) throw ApiException.badRequest("schema", "unsupported manifest schema");
        String jobId = a.path("jobId").asText();
        String study = a.path("studyInstanceUid").asText();
        if (!jobId.matches("[0-9a-fA-F-]{8,64}") || !uid(study)) throw ApiException.badRequest("validation", "invalid jobId or studyInstanceUid");
        Set<String> sops = new HashSet<>();
        int count = 0;
        for (JsonNode s : a.path("expected").path("series")) {
            if (!uid(s.path("seriesInstanceUid").asText())) throw ApiException.badRequest("validation", "invalid seriesInstanceUid");
            for (JsonNode i : s.path("instances")) {
                String sop = i.path("sopInstanceUid").asText();
                if (!uid(sop) || !sops.add(sop)) throw ApiException.badRequest("validation", "invalid or duplicate sopInstanceUid");
                count++;
            }
        }
        if (count == 0 || count != a.path("expected").path("count").asInt(-1)) throw ApiException.badRequest("validation", "expected.count does not match the listed instances");
        String text = a.toString();
        var existing = jdbc.sql("SELECT announcement::text FROM transmission WHERE job_id = ?").param(jobId).query(String.class).optional();
        if (existing.isPresent()) {
            try {
                if (json.readTree(existing.get()).equals(a)) return ResponseEntity.ok(Map.of("jobId", jobId, "status", "ANNOUNCED", "idempotent", true));
            } catch (Exception ignored) { /* fall through */ }
            throw ApiException.conflict("manifest-conflict", "A different announcement already exists for this jobId.");
        }
        jdbc.sql("INSERT INTO transmission(job_id, study_uid, status, announcement, expected_count) VALUES (?,?, 'ANNOUNCED', CAST(? AS jsonb), ?)")
                .param(jobId).param(study).param(text).param(count).update();
        audit.record("simulator", "SERVICE", "MANIFEST_ANNOUNCED", "TRANSMISSION", jobId, "SUCCESS", "expected=" + count);
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("jobId", jobId, "status", "ANNOUNCED", "expected", count));
    }

    @PutMapping("/api/v1/transmissions/{jobId}/result")
    @Transactional
    public Map<String, Object> result(@PathVariable String jobId, @RequestBody JsonNode r) {
        if (!"imageflow.transmission-result/v1".equals(r.path("schema").asText())) throw ApiException.badRequest("schema", "unsupported result schema");
        var ann = jdbc.sql("SELECT announcement::text FROM transmission WHERE job_id = ?").param(jobId).query(String.class).optional()
                .orElseThrow(() -> ApiException.notFound("Transmission"));
        Set<String> expected = new HashSet<>();
        try {
            for (JsonNode s : json.readTree(ann).path("expected").path("series")) for (JsonNode i : s.path("instances")) expected.add(i.path("sopInstanceUid").asText());
        } catch (Exception e) { throw new IllegalStateException(e); }
        for (JsonNode i : r.path("instances")) {
            if (!expected.contains(i.path("sopInstanceUid").asText())) throw ApiException.conflict("instance-set-mismatch", "result lists an instance that was not announced");
        }
        jdbc.sql("UPDATE transmission SET result = CAST(? AS jsonb), status = 'REPORTED', reported_at = now() WHERE job_id = ?").param(r.toString()).param(jobId).update();
        audit.record("simulator", "SERVICE", "MANIFEST_RESULT", "TRANSMISSION", jobId, "SUCCESS", r.path("summary").toString());
        return Map.of("jobId", jobId, "status", "REPORTED");
    }

    private static boolean uid(String s) { return s != null && s.length() <= 64 && s.matches(UID); }
}
