package com.imageflow.studies;

import com.imageflow.audit.AuditService;
import com.imageflow.ingestion.ChangePoller;
import com.imageflow.ingestion.IngestionStore;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import com.imageflow.shared.ApiException;
import com.imageflow.shared.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Studies, worklists, viewer launch and reconciliation (FR-PACS, FR-REC, FR-VIEW-001/008). */
@RestController
public class StudyController {

    public record LinkRequest(@NotNull UUID patientId, @NotBlank @Size(max = 32) String orderNumber,
                              @NotBlank @Size(min = 10, max = 500, message = "reason must be 10-500 characters") String reason) { }
    public record RejectRequest(@NotBlank @Size(min = 10, max = 500, message = "reason must be 10-500 characters") String reason) { }

    static final String SELECT = "SELECT s.*, o.id AS order_id, o.exam_code, e.display AS exam, o.modality AS order_modality, o.status AS order_status, o.requesting_user_id,"
            + " p.id AS patient_uuid, p.family_name, p.given_name, p.birth_date, p.sex AS patient_sex, pi.value AS patient_identifier, pi.issuer AS patient_issuer,"
            + " r.id AS report_id, r.status AS report_status, r.author_id AS report_author,"
            + " (SELECT count(*) FROM instance_ref i WHERE i.orthanc_study_id = s.orthanc_study_id) AS received_count"
            + " FROM study_ref s LEFT JOIN imaging_order o ON o.order_number = s.order_number AND s.identity_state = 'MATCHED'"
            + " LEFT JOIN exam_type e ON e.code = o.exam_code LEFT JOIN patient p ON p.id = o.patient_id"
            + " LEFT JOIN patient_identifier pi ON pi.patient_id = p.id LEFT JOIN report r ON r.orthanc_study_id = s.orthanc_study_id ";

    private final JdbcClient jdbc;
    private final AccessPolicy policy;
    private final AuditService audit;
    private final IngestionStore store;
    private final ChangePoller poller;

    public StudyController(JdbcClient jdbc, AccessPolicy policy, AuditService audit, IngestionStore store, ChangePoller poller) {
        this.jdbc = jdbc; this.policy = policy; this.audit = audit; this.store = store; this.poller = poller;
    }

    /**
     * Worklists. view: ready | drafts | reported | available (radiologist), attention | receiving | awaiting | incomplete | all (technician/admin),
     * mine (referring doctor). Visibility is always filtered by AccessPolicy.
     */
    @GetMapping("/api/v1/studies")
    public PageResult<Map<String, Object>> list(@RequestParam(required = false) String view, @RequestParam(required = false) String q,
                                                @RequestParam(required = false) UUID patientId,
                                                @RequestParam(required = false) Integer page, @RequestParam(required = false) Integer size) {
        AppUser u = AccessPolicy.current();
        int sz = PageResult.size(size), pg = PageResult.page(page);
        String v = view == null ? "" : view;
        String where = switch (v) {
            case "ready" -> "s.identity_state='MATCHED' AND s.completeness_state='VERIFIED_COMPLETE' AND (r.status IS NULL OR r.status='DRAFT')";
            case "drafts" -> "r.status='DRAFT'";
            case "reported" -> "r.status='FINAL'";
            case "available" -> "s.identity_state='MATCHED' AND s.completeness_state='VERIFIED_COMPLETE'";
            case "attention" -> "(s.identity_state IN ('UNMATCHED','CONFLICT') OR s.completeness_state IN ('RECEIVING','AWAITING_VERIFICATION','INCOMPLETE','CONFLICT','MISSING_IN_PACS'))";
            case "receiving" -> "s.completeness_state='RECEIVING'";
            case "awaiting" -> "s.completeness_state='AWAITING_VERIFICATION'";
            case "incomplete" -> "s.completeness_state IN ('INCOMPLETE','MISSING_IN_PACS')";
            case "reconciliation" -> "s.identity_state IN ('UNMATCHED','CONFLICT')";
            case "", "all", "mine" -> "1=1";
            default -> throw ApiException.badRequest("validation", "unknown view");
        };
        List<Object> args = new ArrayList<>();
        StringBuilder w = new StringBuilder(" WHERE ").append(where);
        if (q != null && !q.isBlank()) {
            String t = q.trim();
            w.append(" AND (s.dicom_accession = ? OR s.dicom_patient_id = ? OR s.study_uid = ? OR lower(p.family_name) LIKE ?)");
            args.add(t); args.add(t); args.add(t); args.add(com.imageflow.shared.Sql.likePrefix(t));
        }
        if (patientId != null) { w.append(" AND p.id = ?"); args.add(patientId); }
        // role visibility, mirrored in SQL so pagination counts are correct (AccessPolicy.canSeeStudy)
        switch (u.role()) {
            case RADIOLOGIST -> w.append(" AND s.identity_state='MATCHED' AND s.completeness_state='VERIFIED_COMPLETE'");
            case REFERRING_DOCTOR -> { w.append(" AND s.identity_state='MATCHED' AND o.requesting_user_id = ?"); args.add(u.id()); }
            default -> { }
        }
        long total = jdbc.sql("SELECT count(*) FROM (" + SELECT + w + ") x").params(args).query(Long.class).single();
        List<Object> pa = new ArrayList<>(args); pa.add(sz); pa.add(pg * sz);
        var rows = jdbc.sql(SELECT + w + " ORDER BY s.last_received_at DESC NULLS LAST LIMIT ? OFFSET ?").params(pa).query().listOfRows();
        return PageResult.of(rows.stream().map(r -> summary(r, u)).toList(), pg, sz, total);
    }

    @GetMapping("/api/v1/studies/{id}")
    public Map<String, Object> detail(@PathVariable String id) {
        AppUser u = AccessPolicy.current();
        Map<String, Object> s = load(id, u);
        Map<String, Object> d = summary(s, u);
        // series: received vs expected (expected from the registered manifest)
        Map<String, Integer> expectedBySeries = new LinkedHashMap<>();
        Map<String, Object> transmission = null;
        var tx = jdbc.sql("SELECT job_id, status, announcement::text AS a, result::text AS r, announced_at, reported_at, expected_count FROM transmission"
                + " WHERE study_uid = ? ORDER BY announced_at DESC LIMIT 1").param(s.get("study_uid")).query().listOfRows();
        Integer transmitted = null;
        if (!tx.isEmpty()) {
            try {
                var om = new com.fasterxml.jackson.databind.ObjectMapper();
                for (var ser : om.readTree((String) tx.get(0).get("a")).path("expected").path("series"))
                    expectedBySeries.put(ser.path("seriesInstanceUid").asText(), ser.path("instances").size());
                if (tx.get(0).get("r") != null) {
                    int ok = 0;
                    for (var inst : om.readTree((String) tx.get(0).get("r")).path("instances")) {
                        String o = inst.path("outcome").asText();
                        if ("SUCCESS".equals(o) || "WARNING".equals(o)) ok++;
                    }
                    transmitted = ok;
                }
            } catch (Exception e) { throw new IllegalStateException("stored manifest unreadable", e); }
            transmission = new LinkedHashMap<>();
            transmission.put("jobId", tx.get(0).get("job_id")); transmission.put("status", tx.get(0).get("status"));
            transmission.put("announcedAt", tx.get(0).get("announced_at")); transmission.put("reportedAt", tx.get(0).get("reported_at"));
        }
        List<Map<String, Object>> series = new ArrayList<>();
        for (var r : jdbc.sql("SELECT series_uid, count(*) AS received FROM instance_ref WHERE orthanc_study_id = ? GROUP BY series_uid ORDER BY series_uid").param(id).query().listOfRows()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("seriesInstanceUid", r.get("series_uid")); m.put("received", r.get("received")); m.put("expected", expectedBySeries.get((String) r.get("series_uid")));
            series.add(m);
        }
        for (var e : expectedBySeries.entrySet())
            if (series.stream().noneMatch(m -> e.getKey().equals(m.get("seriesInstanceUid"))))
                series.add(new LinkedHashMap<>(Map.of("seriesInstanceUid", e.getKey(), "received", 0, "expected", e.getValue())));
        d.put("series", series);
        d.put("transmittedCount", transmitted);
        d.put("transmission", transmission);
        Map<String, Object> dicom = new LinkedHashMap<>();
        dicom.put("patientId", s.get("dicom_patient_id")); dicom.put("issuer", s.get("dicom_issuer")); dicom.put("accession", s.get("dicom_accession"));
        dicom.put("patientName", s.get("dicom_patient_name")); dicom.put("birthDate", s.get("dicom_birth_date")); dicom.put("sex", s.get("dicom_sex"));
        d.put("dicom", dicom);
        d.put("candidate", candidate(s));
        d.put("timeline", jdbc.sql("SELECT event_type, detail, created_at FROM workflow_event WHERE object_id = ? ORDER BY id").param(id).query().listOfRows());
        if (u.is(AppUser.Role.ADMIN) || u.is(AppUser.Role.TECHNICIAN))
            d.put("reconciliationHistory", jdbc.sql("SELECT a.action, a.reason, a.previous_state, a.order_number, a.created_at, u.display_name AS actor FROM reconciliation_action a"
                    + " JOIN app_user u ON u.id = a.actor_id WHERE a.orthanc_study_id = ? ORDER BY a.id").param(id).query().listOfRows());
        return d;
    }

    /** Exact-identifier candidate (never by name) to help reconciliation. */
    private Map<String, Object> candidate(Map<String, Object> s) {
        if ("MATCHED".equals(s.get("identity_state")) || s.get("dicom_patient_id") == null) return null;
        String issuer = s.get("dicom_issuer") == null ? "IMAGEFLOW-DEMO" : (String) s.get("dicom_issuer");
        var p = jdbc.sql("SELECT p.id, p.family_name, p.given_name, p.birth_date, p.sex, i.value, i.issuer FROM patient_identifier i JOIN patient p ON p.id = i.patient_id"
                + " WHERE i.value = ? AND i.issuer = ?").param(s.get("dicom_patient_id")).param(issuer).query().listOfRows();
        if (p.size() != 1) return null;
        Map<String, Object> c = new LinkedHashMap<>(p.get(0));
        c.put("birth_date", String.valueOf(c.get("birth_date"))); c.put("sex", String.valueOf(c.get("sex")).trim());
        c.put("basis", s.get("dicom_issuer") == null ? "Patient ID matches at the default issuer (issuer missing in DICOM)" : "Exact identifier and issuer");
        c.put("orders", jdbc.sql("SELECT order_number, accession_number, modality, status FROM imaging_order WHERE patient_id = ? ORDER BY created_at DESC").param(p.get(0).get("id")).query().listOfRows());
        return c;
    }

    @PostMapping("/api/v1/studies/{id}/viewer-launch")
    @Transactional
    public Map<String, Object> viewerLaunch(@PathVariable String id) {
        AppUser u = AccessPolicy.current();
        Map<String, Object> s = load(id, u);
        if (!policy.canViewImages(u, s)) {
            audit.record(u.username(), u.role().name(), "ACCESS_DENIED", "STUDY", id, "DENIED", "viewer-launch");
            throw ApiException.notFound("Study images");
        }
        audit.record(u.username(), u.role().name(), "STUDY_VIEWED", "STUDY", id, "SUCCESS", null);
        boolean verified = "VERIFIED_COMPLETE".equals(s.get("completeness_state"));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("viewerUrl", "/ohif/viewer?StudyInstanceUIDs=" + URLEncoder.encode((String) s.get("study_uid"), StandardCharsets.UTF_8));
        m.put("warning", verified ? null : "Preview of a study that is NOT verified complete (" + s.get("completeness_state") + "). Images may be missing.");
        return m;
    }

    @PostMapping("/api/v1/studies/{id}/reconciliation/link")
    @Transactional
    public Map<String, Object> link(@PathVariable String id, @Valid @RequestBody LinkRequest b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN, AppUser.Role.TECHNICIAN);
        Map<String, Object> s = policy.studyByOrthancId(id).orElseThrow(() -> ApiException.notFound("Study"));
        String state = (String) s.get("identity_state");
        if (!"UNMATCHED".equals(state) && !"CONFLICT".equals(state)) throw ApiException.conflict("not-reconcilable", "Only unmatched or conflicting studies can be linked.");
        if (s.get("collision_reason") != null || Boolean.TRUE.equals(s.get("intra_inconsistent")))
            throw ApiException.conflict("uid-conflict", "Studies with UID collisions or inconsistent instances cannot be linked; reject the study instead.");
        var order = jdbc.sql("SELECT patient_id, modality, status FROM imaging_order WHERE order_number = ?").param(b.orderNumber()).query().listOfRows();
        if (order.isEmpty()) throw ApiException.badRequest("unknown-order", "Order not found.");
        var o = order.get(0);
        if (!b.patientId().equals(o.get("patient_id"))) throw ApiException.conflict("order-patient-mismatch", "The order belongs to a different patient.");
        if ("CANCELLED".equals(o.get("status"))) throw ApiException.conflict("order-cancelled", "The order is cancelled.");
        if (!List.of(((String) s.get("modalities")).split(",")).contains((String) o.get("modality")))
            throw ApiException.conflict("modality-mismatch", "Study modality " + s.get("modalities") + " does not match order modality " + o.get("modality") + ".");
        if (jdbc.sql("SELECT count(*) FROM study_ref WHERE order_number = ? AND identity_state = 'MATCHED'").param(b.orderNumber()).query(Long.class).single() > 0)
            throw ApiException.conflict("order-already-linked", "The order is already linked to another study.");
        jdbc.sql("UPDATE study_ref SET identity_state='MATCHED', identity_reason='RECONCILED', identity_method='MANUAL', patient_key=?, order_number=?,"
                        + " flags = CASE WHEN flags = '' THEN 'RECONCILED_HEADER_MISMATCH' ELSE flags || ',RECONCILED_HEADER_MISMATCH' END, updated_at=now() WHERE orthanc_study_id=?")
                .param(b.patientId().toString()).param(b.orderNumber()).param(id).update();
        jdbc.sql("INSERT INTO reconciliation_action(orthanc_study_id, action, patient_key, order_number, previous_state, reason, actor_id) VALUES (?,'LINK',?,?,?,?,?)")
                .param(id).param(b.patientId().toString()).param(b.orderNumber()).param(state + ":" + s.get("identity_reason")).param(b.reason()).param(u.id()).update();
        audit.record(u.username(), u.role().name(), "RECONCILIATION_LINKED", "STUDY", id, "SUCCESS", b.orderNumber() + "; " + b.reason());
        store.tx(c -> { poller.evaluate(c, id); return null; });  // recompute completeness + order status with the manual link
        return detail(id);
    }

    @PostMapping("/api/v1/studies/{id}/reconciliation/reject")
    @Transactional
    public Map<String, Object> reject(@PathVariable String id, @Valid @RequestBody RejectRequest b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN, AppUser.Role.TECHNICIAN);
        Map<String, Object> s = policy.studyByOrthancId(id).orElseThrow(() -> ApiException.notFound("Study"));
        String state = (String) s.get("identity_state");
        if (!"UNMATCHED".equals(state) && !"CONFLICT".equals(state)) throw ApiException.conflict("not-reconcilable", "Only unmatched or conflicting studies can be rejected.");
        jdbc.sql("UPDATE study_ref SET identity_state='REJECTED', identity_reason='REJECTED_BY_USER', identity_method='MANUAL', patient_key=NULL, order_number=NULL, updated_at=now()"
                + " WHERE orthanc_study_id=?").param(id).update();
        jdbc.sql("INSERT INTO reconciliation_action(orthanc_study_id, action, previous_state, reason, actor_id) VALUES (?,'REJECT',?,?,?)")
                .param(id).param(state + ":" + s.get("identity_reason")).param(b.reason()).param(u.id()).update();
        audit.record(u.username(), u.role().name(), "RECONCILIATION_REJECTED", "STUDY", id, "SUCCESS", b.reason());
        return detail(id);
    }

    /** Loads a study the user may see; otherwise 404 (+ audit), never 403, so UIDs/IDs cannot be probed. */
    Map<String, Object> load(String id, AppUser u) {
        if (!id.matches("[A-Za-z0-9-]{1,64}")) throw ApiException.notFound("Study");
        var rows = jdbc.sql(SELECT + "WHERE s.orthanc_study_id = ?").param(id).query().listOfRows();
        if (rows.isEmpty()) throw ApiException.notFound("Study");
        Map<String, Object> s = rows.get(0);
        if (!policy.canSeeStudy(u, s)) {
            audit.record(u.username(), u.role().name(), "ACCESS_DENIED", "STUDY", id, "DENIED", "study-detail");
            throw ApiException.notFound("Study");
        }
        return s;
    }

    Map<String, Object> summary(Map<String, Object> r, AppUser u) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.get("orthanc_study_id")); m.put("studyInstanceUid", r.get("study_uid"));
        m.put("description", r.get("study_description") != null ? r.get("study_description") : r.get("exam"));
        m.put("modalities", r.get("modalities")); m.put("accessionNumber", r.get("dicom_accession"));
        m.put("identityState", r.get("identity_state")); m.put("identityReason", r.get("identity_reason")); m.put("identityMethod", r.get("identity_method"));
        m.put("completenessState", r.get("completeness_state")); m.put("completenessReason", r.get("completeness_reason"));
        m.put("flags", r.get("flags")); m.put("collisionReason", r.get("collision_reason"));
        m.put("available", "MATCHED".equals(r.get("identity_state")) && "VERIFIED_COMPLETE".equals(r.get("completeness_state")));
        m.put("expectedCount", r.get("expected_count")); m.put("verifiedCount", r.get("matched_count")); m.put("receivedCount", r.get("received_count"));
        m.put("firstReceivedAt", r.get("first_received_at")); m.put("lastReceivedAt", r.get("last_received_at"));
        m.put("dicomPatientId", r.get("dicom_patient_id")); m.put("dicomIssuer", r.get("dicom_issuer")); m.put("dicomPatientName", r.get("dicom_patient_name"));
        if (r.get("patient_uuid") != null) {
            Map<String, Object> p = new LinkedHashMap<>();
            p.put("id", r.get("patient_uuid")); p.put("familyName", r.get("family_name")); p.put("givenName", r.get("given_name"));
            p.put("identifier", r.get("patient_identifier")); p.put("issuer", r.get("patient_issuer"));
            p.put("birthDate", String.valueOf(r.get("birth_date"))); p.put("sex", String.valueOf(r.get("patient_sex")).trim());
            m.put("patient", p);
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("id", r.get("order_id")); o.put("orderNumber", r.get("order_number")); o.put("exam", r.get("exam")); o.put("status", r.get("order_status"));
            m.put("order", o);
        }
        m.put("reportId", r.get("report_id")); m.put("reportStatus", r.get("report_status"));
        m.put("canViewImages", policy.canViewImages(u, r));
        m.put("canReport", u.is(AppUser.Role.RADIOLOGIST) && Boolean.TRUE.equals(m.get("available")));
        m.put("canReconcile", (u.is(AppUser.Role.ADMIN) || u.is(AppUser.Role.TECHNICIAN)) && List.of("UNMATCHED", "CONFLICT").contains(r.get("identity_state")));
        return m;
    }
}
