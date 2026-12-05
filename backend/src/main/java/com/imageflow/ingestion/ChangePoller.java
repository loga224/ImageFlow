package com.imageflow.ingestion;

import com.fasterxml.jackson.databind.JsonNode;
import com.imageflow.matching.IdentityMatcher;
import com.imageflow.orthanc.OrthancClient;
import com.imageflow.orthanc.OrthancException;

import java.sql.Connection;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;

import static com.imageflow.ingestion.IngestionStore.eventOnce;
import static com.imageflow.ingestion.IngestionStore.rows;
import static com.imageflow.ingestion.IngestionStore.ts;
import static com.imageflow.ingestion.IngestionStore.update;

/**
 * Orthanc change-log polling (D-008): reads /changes from a persisted checkpoint, processes each change
 * idempotently and commits its effects together with the new checkpoint in ONE transaction.
 */
public final class ChangePoller {

    public record PollResult(int processed, long checkpoint, boolean done, boolean regression, boolean gap, int errors) { }

    private final OrthancClient orthanc;
    private final IngestionStore store;
    private final IdentityMatcher matcher;
    private final ManifestSource manifests;
    private final CompletenessEvaluator evaluator;
    private final Clock clock;
    private final int batch;
    private final int maxAttempts;

    public ChangePoller(OrthancClient orthanc, IngestionStore store, IdentityMatcher matcher, ManifestSource manifests,
                        CompletenessEvaluator evaluator, Clock clock, int batch, int maxAttempts) {
        this.orthanc = orthanc; this.store = store; this.matcher = matcher; this.manifests = manifests;
        this.evaluator = evaluator; this.clock = clock; this.batch = batch; this.maxAttempts = maxAttempts;
    }

    /** One polling round. Throws OrthancException.Unavailable if Orthanc is down (checkpoint unchanged). */
    public PollResult pollOnce() {
        long cp = store.checkpoint();
        OrthancClient.ChangesPage page = orthanc.changes(cp, batch);
        if (page.last() < cp) {
            // Orthanc index reset/restored to an older state: replay from 0 (idempotent) and sweep.
            store.tx(c -> { eventOnce(c, "CHECKPOINT_REGRESSION_DETECTED", "orthanc_changes", cp + "->" + page.last()); IngestionStore.setCheckpoint(c, 0); return null; });
            sweep();
            return new PollResult(0, 0, false, true, false, 0);
        }
        boolean gap = cp > 0 && !page.changes().isEmpty() && page.changes().get(0).seq() > cp + 1;
        if (gap) {
            long first = page.changes().get(0).seq();
            store.tx(c -> eventOnce(c, "CHANGE_HISTORY_GAP_DETECTED", "orthanc_changes", (cp + 1) + ".." + (first - 1)));
        }
        int processed = 0, errors = 0;
        for (OrthancClient.Change ch : page.changes()) {
            Exception last = null;
            boolean ok = false;
            for (int attempt = 1; attempt <= maxAttempts && !ok; attempt++) {
                try {
                    store.tx(c -> { handle(c, ch); IngestionStore.setCheckpoint(c, ch.seq()); return null; });
                    ok = true;
                } catch (OrthancException.Unavailable | OrthancException.Unauthorized e) {
                    throw e; // stop here; checkpoint stays at the last committed change
                } catch (OrthancException.NotFound e) {
                    store.tx(c -> { eventOnce(c, "RESOURCE_GONE", ch.id(), ch.changeType() + "@" + ch.seq()); IngestionStore.setCheckpoint(c, ch.seq()); return null; });
                    ok = true;
                } catch (RuntimeException e) {
                    last = e;
                }
            }
            if (!ok) {
                final String msg = last == null ? "unknown" : last.getClass().getSimpleName() + ": " + last.getMessage();
                store.tx(c -> {
                    update(c, "INSERT INTO ingestion_error(change_seq, change_type, resource_id, error, attempts) VALUES (?,?,?,?,?)",
                            ch.seq(), ch.changeType(), ch.id(), msg.length() > 1000 ? msg.substring(0, 1000) : msg, maxAttempts);
                    IngestionStore.setCheckpoint(c, ch.seq());
                    return null;
                });
                errors++;
            }
            processed++;
        }
        if (gap) sweep();
        reevaluateAll(); // time-based transitions (grace period) need no new change
        return new PollResult(processed, store.checkpoint(), page.done(), false, gap, errors);
    }

    private void handle(Connection c, OrthancClient.Change ch) throws SQLException {
        switch (ch.changeType()) {
            case "NewInstance" -> ingestInstance(c, ch.id());
            case "StableStudy" -> {
                if (rows(c, "SELECT 1 FROM study_ref WHERE orthanc_study_id=?", ch.id()).isEmpty()) ingestStudy(c, ch.id());
                update(c, "UPDATE study_ref SET stable_at=COALESCE(stable_at, ?) WHERE orthanc_study_id=?", ts(now()), ch.id());
                evaluate(c, ch.id());
            }
            default -> { /* other change types only advance the checkpoint */ }
        }
    }

    /** Idempotent: an instance already referenced is a no-op (duplicate events, replays, retransmissions). */
    void ingestInstance(Connection c, String instanceId) throws SQLException {
        if (!rows(c, "SELECT 1 FROM instance_ref WHERE orthanc_instance_id=?", instanceId).isEmpty()) return;
        JsonNode tags = orthanc.instanceSimplifiedTags(instanceId);
        String studyId = orthanc.instanceParentStudy(instanceId).path("ID").asText();
        String studyUid = tags.path("StudyInstanceUID").asText(), seriesUid = tags.path("SeriesInstanceUID").asText(), sop = tags.path("SOPInstanceUID").asText();
        Instant now = now();
        String modality = text(tags, "Modality");
        update(c, "INSERT INTO instance_ref(orthanc_instance_id, orthanc_study_id, series_uid, sop_uid, sop_class_uid, received_at, modality, series_number, instance_number)"
                        + " VALUES (?,?,?,?,?,?,?,?,?)",
                instanceId, studyId, seriesUid, sop, tags.path("SOPClassUID").asText(null), ts(now), trunc(modality, 16),
                intOrNull(text(tags, "SeriesNumber")), intOrNull(text(tags, "InstanceNumber")));
        String pid = text(tags, "PatientID"), issuer = text(tags, "IssuerOfPatientID"), acc = text(tags, "AccessionNumber");
        List<Map<String, Object>> existing = rows(c, "SELECT * FROM study_ref WHERE orthanc_study_id=?", studyId);
        if (existing.isEmpty()) {
            String studyDate = text(tags, "StudyDate");
            update(c, "INSERT INTO study_ref(orthanc_study_id, study_uid, dicom_patient_id, dicom_issuer, dicom_accession, dicom_patient_name, dicom_birth_date,"
                            + " dicom_sex, study_description, modalities, first_received_at, last_received_at, completeness_state, identity_state, updated_at, study_date, study_time)"
                            + " VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'RECEIVING','PENDING',?,?,?)",
                    studyId, studyUid, pid, issuer, acc, text(tags, "PatientName"), text(tags, "PatientBirthDate"), text(tags, "PatientSex"),
                    trunc(text(tags, "StudyDescription"), 128), modality == null ? "" : modality, ts(now), ts(now), ts(now),
                    studyDate != null && studyDate.matches("\\d{8}") ? studyDate : null, trunc(text(tags, "StudyTime"), 16));
            eventOnce(c, "STUDY_DETECTED", studyId, "");
        } else {
            Map<String, Object> s = existing.get(0);
            boolean differs = !Objects.equals(s.get("dicom_patient_id"), pid) || !Objects.equals(s.get("dicom_issuer"), issuer) || !Objects.equals(s.get("dicom_accession"), acc);
            Set<String> mods = new TreeSet<>(Arrays.asList(((String) s.get("modalities")).split(",")));
            mods.remove("");
            if (modality != null) mods.add(modality);
            update(c, "UPDATE study_ref SET last_received_at=?, modalities=?, intra_inconsistent=(intra_inconsistent OR ?) WHERE orthanc_study_id=?",
                    ts(now), String.join(",", mods), differs, studyId);
            if (differs) eventOnce(c, "INTRA_STUDY_INCONSISTENCY", studyId, sop);
        }
        // collision checks (FR-PACS-012/013): never silently discard conflicting data
        for (Map<String, Object> other : rows(c, "SELECT DISTINCT orthanc_study_id FROM instance_ref WHERE sop_uid=? AND orthanc_instance_id<>?", sop, instanceId)) {
            markCollision(c, (String) other.get("orthanc_study_id"), "SOP_UID_COLLISION");
            markCollision(c, studyId, "SOP_UID_COLLISION");
        }
        for (Map<String, Object> other : rows(c, "SELECT orthanc_study_id FROM study_ref WHERE study_uid=? AND orthanc_study_id<>?", studyUid, studyId)) {
            markCollision(c, (String) other.get("orthanc_study_id"), "STUDY_UID_COLLISION");
            markCollision(c, studyId, "STUDY_UID_COLLISION");
        }
        evaluate(c, studyId);
    }

    private void markCollision(Connection c, String studyId, String reason) throws SQLException {
        update(c, "UPDATE study_ref SET collision_reason=COALESCE(collision_reason, ?) WHERE orthanc_study_id=?", reason, studyId);
        eventOnce(c, reason, studyId, "");
        evaluate(c, studyId);
    }

    /** Ingests every instance of an Orthanc study (used by the sweep and when a StableStudy precedes our events). */
    void ingestStudy(Connection c, String studyId) throws SQLException {
        for (JsonNode inst : orthanc.studyInstances(studyId)) ingestInstance(c, inst.path("ID").asText());
    }

    /** Re-evaluates identity + completeness of one study, keeps order status in step, records state changes once. */
    public void evaluate(Connection c, String studyId) throws SQLException {
        List<Map<String, Object>> found = rows(c, "SELECT * FROM study_ref WHERE orthanc_study_id=?", studyId);
        if (found.isEmpty()) return;
        Map<String, Object> s = found.get(0);
        String studyUid = (String) s.get("study_uid");
        Map<String, String> received = new LinkedHashMap<>();
        for (Map<String, Object> r : rows(c, "SELECT sop_uid, series_uid FROM instance_ref WHERE orthanc_study_id=?", studyId))
            received.put((String) r.get("sop_uid"), (String) r.get("series_uid"));
        String collision = (String) s.get("collision_reason");
        boolean intra = Boolean.TRUE.equals(s.get("intra_inconsistent"));
        // A manual reconciliation decision stands unless NEW conflicting evidence (collision / inconsistency) appears.
        boolean keepManual = "MANUAL".equals(s.get("identity_method")) && collision == null && !intra
                && ("MATCHED".equals(s.get("identity_state")) || "REJECTED".equals(s.get("identity_state")));
        String idState, idReason, patientKey, orderNumber, method;
        if (keepManual) {
            idState = (String) s.get("identity_state"); idReason = (String) s.get("identity_reason");
            patientKey = (String) s.get("patient_key"); orderNumber = (String) s.get("order_number"); method = "MANUAL";
        } else {
            Set<String> mods = new HashSet<>(Arrays.asList(((String) s.get("modalities")).split(",")));
            var identity = new IdentityMatcher.DicomIdentity((String) s.get("dicom_patient_id"), (String) s.get("dicom_issuer"), (String) s.get("dicom_accession"),
                    (String) s.get("dicom_patient_name"), (String) s.get("dicom_birth_date"), (String) s.get("dicom_sex"), mods, intra, collision);
            IdentityMatcher.Decision d = matcher.evaluate(identity, order -> {
                try { return !rows(c, "SELECT 1 FROM study_ref WHERE order_number=? AND identity_state='MATCHED' AND orthanc_study_id<>?", order, studyId).isEmpty(); }
                catch (SQLException e) { throw new IllegalStateException(e); }
            });
            boolean matched = d.outcome() == IdentityMatcher.Outcome.MATCHED;
            idState = d.outcome().name(); idReason = d.reason();
            patientKey = matched ? d.patientKey() : null; orderNumber = matched ? d.orderNumber() : null; method = "AUTO";
        }
        var manifest = manifests.findByStudyUid(studyUid);
        CompletenessEvaluator.Result cr;
        if (Boolean.TRUE.equals(s.get("missing_in_pacs"))) {
            cr = new CompletenessEvaluator.Result(CompletenessEvaluator.State.MISSING_IN_PACS, "SWEEP", 0, 0, 0, List.of(), List.of(), List.of(), List.of());
        } else {
            var rec = new CompletenessEvaluator.Received(studyUid, received, IngestionStore.inst(s.get("last_received_at")), s.get("stable_at") != null, collision != null);
            cr = evaluator.evaluate(manifest.map(ManifestSource.Manifest::expected).orElse(null), rec, now());
        }
        update(c, "UPDATE study_ref SET identity_state=?, identity_reason=?, identity_method=?, patient_key=?, order_number=?, completeness_state=?,"
                        + " completeness_reason=?, manifest_id=?, flags=?, expected_count=?, matched_count=?, updated_at=? WHERE orthanc_study_id=?",
                idState, idReason, method, patientKey, orderNumber, cr.state().name(), cr.reason(),
                manifest.map(m -> m.expected().manifestId()).orElse(null), String.join(",", cr.flags()), manifest.isPresent() ? cr.expected() : null,
                cr.matched(), ts(now()), studyId);
        eventOnce(c, "IDENTITY_DECISION", studyId, idState + (idReason == null ? "" : ":" + idReason));
        eventOnce(c, "COMPLETENESS_STATE", studyId, cr.state() + (cr.reason() == null ? "" : ":" + cr.reason()));
        syncOrderStatus(c, orderNumber, "MATCHED".equals(idState), cr.state());
    }

    /** Order lifecycle (STUDY_LIFECYCLE §6.3): IN_PROGRESS while matched-not-complete, IMAGES_AVAILABLE when verified, back to SCHEDULED if unlinked. */
    static void syncOrderStatus(Connection c, String orderNumber, boolean matched, CompletenessEvaluator.State completeness) throws SQLException {
        if (matched && orderNumber != null) {
            String target = completeness == CompletenessEvaluator.State.VERIFIED_COMPLETE ? "IMAGES_AVAILABLE" : "IN_PROGRESS";
            update(c, "UPDATE imaging_order SET status=?, updated_at=now() WHERE order_number=? AND status IN ('SCHEDULED','IN_PROGRESS','IMAGES_AVAILABLE') AND status<>?",
                    target, orderNumber, target);
        }
        update(c, "UPDATE imaging_order o SET status='SCHEDULED', updated_at=now() WHERE status IN ('IN_PROGRESS','IMAGES_AVAILABLE')"
                + " AND NOT EXISTS (SELECT 1 FROM study_ref s WHERE s.order_number=o.order_number AND s.identity_state='MATCHED')");
    }

    public void reevaluateAll() {
        store.tx(c -> {
            for (Map<String, Object> r : rows(c, "SELECT orthanc_study_id FROM study_ref")) evaluate(c, (String) r.get("orthanc_study_id"));
            return null;
        });
    }

    /** Periodic full reconciliation (FR-PACS-014): ingest unknown Orthanc studies, flag references missing in Orthanc. */
    public Map<String, Integer> sweep() {
        List<String> inOrthanc = orthanc.studyIds();
        Set<String> orthancSet = new HashSet<>(inOrthanc);
        return store.tx(c -> {
            int ingested = 0, missing = 0, reappeared = 0;
            Set<String> known = new HashSet<>();
            for (Map<String, Object> r : rows(c, "SELECT orthanc_study_id, missing_in_pacs FROM study_ref")) {
                String id = (String) r.get("orthanc_study_id");
                known.add(id);
                boolean wasMissing = Boolean.TRUE.equals(r.get("missing_in_pacs"));
                if (!orthancSet.contains(id) && !wasMissing) {
                    update(c, "UPDATE study_ref SET missing_in_pacs=TRUE WHERE orthanc_study_id=?", id);
                    eventOnce(c, "STUDY_MISSING_IN_PACS", id, "");
                    evaluate(c, id);
                    missing++;
                } else if (orthancSet.contains(id) && wasMissing) {
                    update(c, "UPDATE study_ref SET missing_in_pacs=FALSE WHERE orthanc_study_id=?", id);
                    evaluate(c, id);
                    reappeared++;
                }
            }
            for (String id : inOrthanc) {
                if (!known.contains(id)) { ingestStudy(c, id); ingested++; }
                else {
                    int before = rows(c, "SELECT 1 FROM instance_ref WHERE orthanc_study_id=?", id).size();
                    JsonNode insts = orthanc.studyInstances(id);
                    if (insts.size() != before) ingestStudy(c, id);
                }
            }
            Map<String, Integer> out = new LinkedHashMap<>();
            out.put("orthancStudies", inOrthanc.size()); out.put("ingestedStudies", ingested); out.put("missingInPacs", missing); out.put("reappeared", reappeared);
            return out;
        });
    }

    private Instant now() { return clock.instant(); }

    private static String trunc(String s, int n) { return s == null || s.length() <= n ? s : s.substring(0, n); }

    private static Integer intOrNull(String s) {
        if (s == null) return null;
        try { return Integer.valueOf(s.trim()); } catch (NumberFormatException e) { return null; }
    }

    private static String text(JsonNode n, String field) {
        JsonNode v = n.get(field);
        if (v == null || v.isNull()) return null;
        String s = v.asText();
        return s.isEmpty() ? null : s;
    }

    /** Snapshot of study references for reporting. */
    public List<Map<String, Object>> studies() {
        return new ArrayList<>(store.query("SELECT orthanc_study_id, study_uid, dicom_patient_id, dicom_issuer, dicom_accession, modalities, identity_state, identity_reason,"
                + " patient_key, order_number, completeness_state, completeness_reason, expected_count, matched_count, flags, collision_reason FROM study_ref ORDER BY first_received_at"));
    }
}
