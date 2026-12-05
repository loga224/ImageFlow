package com.imageflow.reports;

import com.imageflow.audit.AuditService;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import com.imageflow.shared.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Demonstration radiology reports (FR-RPT). Only radiologists draft/finalize; finalization requires a MATCHED and
 * VERIFIED_COMPLETE study; FINAL reports are immutable (also enforced by a database trigger).
 */
@RestController
public class ReportController {

    public record SaveReport(@NotNull @Size(max = 20000) String findings, @NotNull @Size(max = 20000) String impression, @NotNull Integer version) { }
    public record Finalize(@NotNull Integer version) { }

    private final JdbcClient jdbc;
    private final AccessPolicy policy;
    private final AuditService audit;

    public ReportController(JdbcClient jdbc, AccessPolicy policy, AuditService audit) { this.jdbc = jdbc; this.policy = policy; this.audit = audit; }

    @GetMapping("/api/v1/studies/{studyId}/report")
    public Map<String, Object> get(@PathVariable String studyId) {
        AppUser u = AccessPolicy.current();
        Map<String, Object> s = study(studyId, u);
        var rows = jdbc.sql("SELECT r.*, a.display_name AS author_name, f.display_name AS finalizer_name FROM report r JOIN app_user a ON a.id = r.author_id"
                + " LEFT JOIN app_user f ON f.id = r.finalized_by WHERE r.orthanc_study_id = ?").param(studyId).query().listOfRows();
        if (rows.isEmpty()) throw ApiException.notFound("Report");
        Map<String, Object> r = rows.get(0);
        boolean draft = "DRAFT".equals(r.get("status"));
        if (draft && !u.is(AppUser.Role.RADIOLOGIST)) throw ApiException.notFound("Report");   // drafts are never visible to others
        if (u.is(AppUser.Role.ADMIN) || u.is(AppUser.Role.TECHNICIAN)) throw ApiException.notFound("Report");
        if (!draft) audit.record(u.username(), u.role().name(), "REPORT_VIEWED", "REPORT", r.get("id").toString(), "SUCCESS", null);
        return view(r, s);
    }

    @PostMapping("/api/v1/studies/{studyId}/report")
    @Transactional
    public ResponseEntity<Map<String, Object>> create(@PathVariable String studyId) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.RADIOLOGIST);
        Map<String, Object> s = study(studyId, u);
        requireReportable(s);
        if (jdbc.sql("SELECT count(*) FROM report WHERE orthanc_study_id = ?").param(studyId).query(Long.class).single() > 0)
            throw ApiException.conflict("report-exists", "A report already exists for this study.");
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO report(id, orthanc_study_id, order_number, status, author_id) VALUES (?,?,?, 'DRAFT', ?)")
                .param(id).param(studyId).param(s.get("order_number")).param(u.id()).update();
        audit.record(u.username(), u.role().name(), "REPORT_CREATED", "REPORT", id.toString(), "SUCCESS", "study=" + studyId);
        return ResponseEntity.status(HttpStatus.CREATED).body(get(studyId));
    }

    @PutMapping("/api/v1/reports/{id}")
    @Transactional
    public Map<String, Object> save(@PathVariable UUID id, @Valid @RequestBody SaveReport b) {
        AppUser u = AccessPolicy.current();
        Map<String, Object> r = own(id, u);
        if ("FINAL".equals(r.get("status"))) throw ApiException.conflict("report-final", "Final reports cannot be changed.");
        int n = jdbc.sql("UPDATE report SET findings = ?, impression = ?, updated_at = now(), version = version + 1 WHERE id = ? AND version = ? AND status = 'DRAFT'")
                .param(b.findings()).param(b.impression()).param(id).param(b.version()).update();
        if (n == 0) throw ApiException.conflict("stale-version", "The report was changed elsewhere. Reload and try again.");
        return get((String) r.get("orthanc_study_id"));
    }

    @PostMapping("/api/v1/reports/{id}/finalize")
    @Transactional
    public Map<String, Object> finalizeReport(@PathVariable UUID id, @Valid @RequestBody Finalize b) {
        AppUser u = AccessPolicy.current();
        Map<String, Object> r = own(id, u);
        if ("FINAL".equals(r.get("status"))) throw ApiException.conflict("report-final", "The report is already final.");
        String studyId = (String) r.get("orthanc_study_id");
        requireReportable(policy.studyByOrthancId(studyId).orElseThrow(() -> ApiException.notFound("Study")));
        if (((String) r.get("findings")).isBlank() || ((String) r.get("impression")).isBlank())
            throw ApiException.badRequest("report-incomplete", "Findings and impression are both required to finalize.");
        int n = jdbc.sql("UPDATE report SET status = 'FINAL', finalized_by = ?, finalized_at = now(), updated_at = now(), version = version + 1"
                + " WHERE id = ? AND version = ? AND status = 'DRAFT'").param(u.id()).param(id).param(b.version()).update();
        if (n == 0) throw ApiException.conflict("stale-version", "The report was changed elsewhere. Reload and try again.");
        jdbc.sql("UPDATE imaging_order SET status = 'REPORTED', updated_at = now() WHERE order_number = ?").param(r.get("order_number")).update();
        audit.record(u.username(), u.role().name(), "REPORT_FINALIZED", "REPORT", id.toString(), "SUCCESS", "study=" + studyId);
        return get(studyId);
    }

    private void requireReportable(Map<String, Object> s) {
        if (!"MATCHED".equals(s.get("identity_state")) || !"VERIFIED_COMPLETE".equals(s.get("completeness_state")))
            throw ApiException.conflict("study-not-verified", "Reports can only be written for matched studies whose completeness is verified.");
    }

    private Map<String, Object> own(UUID id, AppUser u) {
        AccessPolicy.require(u, AppUser.Role.RADIOLOGIST);
        var rows = jdbc.sql("SELECT * FROM report WHERE id = ?").param(id).query().listOfRows();
        if (rows.isEmpty()) throw ApiException.notFound("Report");
        if (!u.id().equals(rows.get(0).get("author_id"))) throw ApiException.forbidden("Only the author can change this report.");
        return rows.get(0);
    }

    private Map<String, Object> study(String studyId, AppUser u) {
        Map<String, Object> s = policy.studyByOrthancId(studyId).orElseThrow(() -> ApiException.notFound("Study"));
        if (!policy.canSeeStudy(u, s)) {
            audit.record(u.username(), u.role().name(), "ACCESS_DENIED", "STUDY", studyId, "DENIED", "report");
            throw ApiException.notFound("Study");
        }
        return s;
    }

    private static Map<String, Object> view(Map<String, Object> r, Map<String, Object> s) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.get("id")); m.put("studyId", r.get("orthanc_study_id")); m.put("orderNumber", r.get("order_number"));
        m.put("status", r.get("status")); m.put("findings", r.get("findings")); m.put("impression", r.get("impression"));
        m.put("authorId", r.get("author_id")); m.put("authorName", r.get("author_name")); m.put("finalizedBy", r.get("finalizer_name"));
        m.put("finalizedAt", r.get("finalized_at")); m.put("createdAt", r.get("created_at")); m.put("updatedAt", r.get("updated_at")); m.put("version", r.get("version"));
        m.put("studyVerified", "MATCHED".equals(s.get("identity_state")) && "VERIFIED_COMPLETE".equals(s.get("completeness_state")));
        m.put("disclaimer", "Demonstration report - not a clinical diagnosis. Fictional data.");
        return m;
    }
}
