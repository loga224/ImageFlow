package com.imageflow.system;

import com.imageflow.config.IngestionScheduler;
import com.imageflow.orthanc.OrthancClient;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Integration status, role-scoped dashboard counts and recent activity — all derived from real data. */
@RestController
public class SystemController {

    private final JdbcClient jdbc;
    private final OrthancClient orthanc;
    private final IngestionScheduler scheduler;

    public SystemController(JdbcClient jdbc, OrthancClient orthanc, IngestionScheduler scheduler) { this.jdbc = jdbc; this.orthanc = orthanc; this.scheduler = scheduler; }

    @GetMapping("/api/v1/system/status")
    public Map<String, Object> status() {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN, AppUser.Role.TECHNICIAN);
        Map<String, Object> m = new LinkedHashMap<>();
        Map<String, Object> pacs = new LinkedHashMap<>();
        try {
            long t0 = System.nanoTime();
            var sys = orthanc.system();
            var stats = orthanc.getJson("/statistics");
            pacs.put("status", "UP"); pacs.put("version", sys.path("Version").asText()); pacs.put("aet", sys.path("DicomAet").asText());
            pacs.put("dicomPort", sys.path("DicomPort").asInt()); pacs.put("latencyMs", (System.nanoTime() - t0) / 1_000_000);
            pacs.put("studies", stats.path("CountStudies").asLong()); pacs.put("instances", stats.path("CountInstances").asLong());
            pacs.put("diskMB", stats.path("TotalDiskSizeMB").asLong());
            pacs.put("lastChangeSeq", orthanc.getJson("/changes?last").path("Last").asLong());
        } catch (RuntimeException e) {
            pacs.put("status", "DOWN"); pacs.put("error", "PACS unreachable");
        }
        m.put("pacs", pacs);
        var st = scheduler.status();
        Map<String, Object> ing = new LinkedHashMap<>();
        ing.put("checkpoint", jdbc.sql("SELECT last_seq FROM integration_checkpoint WHERE name='orthanc_changes'").query(Long.class).single());
        ing.put("lastPollAt", st.lastPollAt()); ing.put("lastSuccessAt", st.lastSuccessAt()); ing.put("lastSweepAt", st.lastSweepAt());
        ing.put("lastError", st.lastError());
        ing.put("openErrors", jdbc.sql("SELECT count(*) FROM ingestion_error").query(Long.class).single());
        m.put("ingestion", ing);
        m.put("database", Map.of("status", "UP"));
        boolean up = "UP".equals(pacs.get("status")) && st.lastError() == null;
        m.put("overall", up ? "UP" : "DEGRADED");
        return m;
    }

    @GetMapping("/api/v1/dashboard")
    public Map<String, Object> dashboard() {
        AppUser u = AccessPolicy.current();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("role", u.role().name());
        switch (u.role()) {
            case ADMIN, TECHNICIAN -> {
                m.put("patients", count("SELECT count(*) FROM patient"));
                m.put("ordersOpen", count("SELECT count(*) FROM imaging_order WHERE status IN ('SCHEDULED','IN_PROGRESS','IMAGES_AVAILABLE')"));
                m.put("ordersScheduled", count("SELECT count(*) FROM imaging_order WHERE status = 'SCHEDULED'"));
                m.put("studiesReceived", count("SELECT count(*) FROM study_ref"));
                m.put("studiesVerified", count("SELECT count(*) FROM study_ref WHERE completeness_state = 'VERIFIED_COMPLETE'"));
                m.put("studiesReceiving", count("SELECT count(*) FROM study_ref WHERE completeness_state = 'RECEIVING'"));
                m.put("studiesAwaiting", count("SELECT count(*) FROM study_ref WHERE completeness_state = 'AWAITING_VERIFICATION'"));
                m.put("studiesIncomplete", count("SELECT count(*) FROM study_ref WHERE completeness_state IN ('INCOMPLETE','MISSING_IN_PACS')"));
                m.put("reconciliationQueue", count("SELECT count(*) FROM study_ref WHERE identity_state IN ('UNMATCHED','CONFLICT')"));
                m.put("reportsFinal", count("SELECT count(*) FROM report WHERE status = 'FINAL'"));
            }
            case RADIOLOGIST -> {
                m.put("readyToReport", count("SELECT count(*) FROM study_ref s LEFT JOIN report r ON r.orthanc_study_id = s.orthanc_study_id"
                        + " WHERE s.identity_state='MATCHED' AND s.completeness_state='VERIFIED_COMPLETE' AND (r.id IS NULL OR r.status='DRAFT')"));
                m.put("myDrafts", jdbc.sql("SELECT count(*) FROM report WHERE status='DRAFT' AND author_id = ?").param(u.id()).query(Long.class).single());
                m.put("finalizedToday", jdbc.sql("SELECT count(*) FROM report WHERE status='FINAL' AND finalized_by = ? AND finalized_at >= date_trunc('day', now())")
                        .param(u.id()).query(Long.class).single());
                m.put("reportsFinal", count("SELECT count(*) FROM report WHERE status = 'FINAL'"));
            }
            case REFERRING_DOCTOR -> {
                for (String s : List.of("SCHEDULED", "IN_PROGRESS", "IMAGES_AVAILABLE", "REPORTED"))
                    m.put("orders" + s, jdbc.sql("SELECT count(*) FROM imaging_order WHERE requesting_user_id = ? AND status = ?").param(u.id()).param(s).query(Long.class).single());
                m.put("ordersTotal", jdbc.sql("SELECT count(*) FROM imaging_order WHERE requesting_user_id = ?").param(u.id()).query(Long.class).single());
            }
        }
        return m;
    }

    /** Recent activity visible to the user (admins: audit trail; others: domain events within their visibility). */
    @GetMapping("/api/v1/activity")
    public List<Map<String, Object>> activity(@RequestParam(defaultValue = "12") int limit) {
        AppUser u = AccessPolicy.current();
        int n = Math.max(1, Math.min(50, limit));
        if (u.is(AppUser.Role.ADMIN))
            return jdbc.sql("SELECT occurred_at AS at, actor, action, object_type, object_id, outcome, detail FROM audit_event ORDER BY id DESC LIMIT ?").param(n).query().listOfRows();
        List<Map<String, Object>> out = new ArrayList<>();
        String vis = switch (u.role()) {
            case RADIOLOGIST -> " AND s.identity_state='MATCHED' AND s.completeness_state='VERIFIED_COMPLETE'";
            case REFERRING_DOCTOR -> " AND s.identity_state='MATCHED' AND o.requesting_user_id = ?";
            default -> "";
        };
        var stmt = jdbc.sql("SELECT e.created_at AS at, e.event_type AS action, e.detail, s.orthanc_study_id AS object_id, s.dicom_accession AS accession, s.study_description"
                + " FROM workflow_event e JOIN study_ref s ON s.orthanc_study_id = e.object_id LEFT JOIN imaging_order o ON o.order_number = s.order_number"
                + " WHERE e.event_type IN ('STUDY_DETECTED','COMPLETENESS_STATE','IDENTITY_DECISION')" + vis + " ORDER BY e.id DESC LIMIT ?");
        if (u.is(AppUser.Role.REFERRING_DOCTOR)) stmt = stmt.param(u.id());
        out.addAll(stmt.param(n).query().listOfRows());
        return out;
    }

    @GetMapping("/api/v1/audit")
    public List<Map<String, Object>> audit(@RequestParam(defaultValue = "100") int limit) {
        AccessPolicy.require(AccessPolicy.current(), AppUser.Role.ADMIN);
        return jdbc.sql("SELECT * FROM audit_event ORDER BY id DESC LIMIT ?").param(Math.max(1, Math.min(500, limit))).query().listOfRows();
    }

    private long count(String sql) { return jdbc.sql(sql).query(Long.class).single(); }
}
