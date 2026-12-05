package com.imageflow.ingestion;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.imageflow.matching.FixtureRegistry;
import com.imageflow.matching.IdentityMatcher;
import com.imageflow.orthanc.OrthancClient;
import com.imageflow.orthanc.OrthancException;
import com.imageflow.testsupport.FakeOrthanc;
import com.imageflow.testsupport.TestDb;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/** Change-log polling against the MOCK FakeOrthanc + a REAL embedded PostgreSQL with the production schema (not real Orthanc). */
class ChangePollerTest {

    @TempDir Path tmp;
    FakeOrthanc fake;
    IngestionStore store;
    MutableClock clock;

    static final FixtureRegistry REG = new FixtureRegistry(
            List.of(new IdentityMatcher.Patient("p1", "NH10025", "IMAGEFLOW-DEMO", "KUMAR", "RAVI", "1981-03-14", "M")),
            List.of(new IdentityMatcher.Order("ORD-5001", "ACC-5001", "p1", "CT", "SCHEDULED")));

    static final class MutableClock extends Clock {
        Instant now = Instant.parse("2026-12-03T10:00:00Z");
        public ZoneOffset getZone() { return ZoneOffset.UTC; }
        public Clock withZone(java.time.ZoneId z) { return this; }
        public Instant instant() { return now; }
    }

    @BeforeEach void setUp() throws Exception {
        fake = new FakeOrthanc();
        TestDb.reset();
        store = new IngestionStore(TestDb.dataSource());
        clock = new MutableClock();
    }

    @AfterEach void tearDown() { fake.close(); }

    OrthancClient client() {
        return new OrthancClient(new OrthancClient.Config(fake.url(), FakeOrthanc.USER, FakeOrthanc.PASSWORD, Duration.ofSeconds(1), Duration.ofSeconds(3), 0, Duration.ofMillis(5)));
    }

    ChangePoller poller(IngestionStore s) {
        return new ChangePoller(client(), s, new IdentityMatcher(REG), new DbManifestSource(s),
                new CompletenessEvaluator(Duration.ofMinutes(10)), clock, 2, 2); // batch 2 exercises paging
    }

    void ct(String study, String inst, String studyUid, String sop) {
        fake.addInstance(study, inst, studyUid, studyUid + ".1", sop, "NH10025", "IMAGEFLOW-DEMO", "ACC-5001", "KUMAR^RAVI", "19810314", "M", "CT");
    }

    void drain(ChangePoller p) { ChangePoller.PollResult r; do { r = p.pollOnce(); } while (!r.done()); }

    /** Registers a simulator-style manifest (transmission row) announcing the given SOP UIDs. */
    void manifest(String studyUid, String seriesUid, List<String> sops, boolean withResult, int failures) throws Exception {
        ObjectMapper om = new ObjectMapper();
        ObjectNode a = om.createObjectNode();
        a.put("schema", "imageflow.transmission/v1"); a.put("jobId", "m-" + Math.abs(studyUid.hashCode())); a.put("studyInstanceUid", studyUid);
        a.put("patientId", "NH10025"); a.put("issuerOfPatientId", "IMAGEFLOW-DEMO"); a.put("accessionNumber", "ACC-5001");
        ObjectNode exp = a.putObject("expected"); exp.put("count", sops.size());
        ObjectNode ser = exp.putArray("series").addObject(); ser.put("seriesInstanceUid", seriesUid);
        ArrayNode insts = ser.putArray("instances");
        for (String s : sops) insts.addObject().put("sopInstanceUid", s);
        String result = null;
        if (withResult) {
            ObjectNode r = om.createObjectNode();
            ArrayNode ri = r.putArray("instances");
            for (int i = 0; i < sops.size(); i++) ri.addObject().put("sopInstanceUid", sops.get(i)).put("outcome", i < failures ? "FAILURE" : "SUCCESS");
            result = r.toString();
        }
        final String res = result;
        store.tx(c -> IngestionStore.update(c, "INSERT INTO transmission(job_id, study_uid, status, announcement, result, expected_count, announced_at, reported_at)"
                + " VALUES (?,?,?,CAST(? AS jsonb),CAST(? AS jsonb),?,?,?)", a.path("jobId").asText(), studyUid, res == null ? "ANNOUNCED" : "REPORTED",
                a.toString(), res, sops.size(), IngestionStore.ts(clock.now), res == null ? null : IngestionStore.ts(clock.now.plusSeconds(1))));
    }

    Map<String, Object> study(String id) { return store.query("SELECT * FROM study_ref WHERE orthanc_study_id=?", id).get(0); }

    @Test void detectsStudyAndVerifiesCompleteAgainstManifest() throws Exception {
        manifest("1.2.3", "1.2.3.1", List.of("s1", "s2", "s3"), true, 0);
        ct("st1", "i1", "1.2.3", "s1"); ct("st1", "i2", "1.2.3", "s2"); ct("st1", "i3", "1.2.3", "s3");
        drain(poller(store));
        Map<String, Object> s = study("st1");
        assertEquals("VERIFIED_COMPLETE", s.get("completeness_state"));
        assertEquals("MATCHED", s.get("identity_state"));
        assertEquals("ORD-5001", s.get("order_number"));
        assertEquals(3L, store.count("instance_ref"));
        assertEquals(3L, store.checkpoint());
    }

    @Test void replayIsIdempotent() {
        ct("st1", "i1", "1.2.3", "s1"); ct("st1", "i2", "1.2.3", "s2");
        ChangePoller p = poller(store);
        drain(p);
        long events = store.count("workflow_event"), inst = store.count("instance_ref");
        store.tx(c -> { IngestionStore.setCheckpoint(c, 0); return null; });  // replay entire change log
        drain(p);
        assertEquals(inst, store.count("instance_ref"));
        assertEquals(events, store.count("workflow_event"));
        assertEquals(1, store.query("SELECT * FROM workflow_event WHERE event_type='STUDY_DETECTED'").size());
    }

    @Test void checkpointSurvivesRestart() {
        ct("st1", "i1", "1.2.3", "s1"); ct("st1", "i2", "1.2.3", "s2"); ct("st1", "i3", "1.2.3", "s3");
        poller(store).pollOnce();                 // batch of 2 only
        assertEquals(2L, store.checkpoint());
        store = new IngestionStore(TestDb.dataSource());  // "restart": new component instance, state only from the database
        assertEquals(2L, store.checkpoint());
        drain(poller(store));
        assertEquals(3L, store.count("instance_ref"));
    }

    @Test void orthancUnavailableLeavesCheckpointUnchanged() {
        ct("st1", "i1", "1.2.3", "s1");
        drain(poller(store));
        ct("st1", "i2", "1.2.3", "s2");
        fake.fail5xx.set(100);
        assertThrows(OrthancException.Unavailable.class, () -> poller(store).pollOnce());
        assertEquals(1L, store.checkpoint());
        fake.fail5xx.set(0);
        drain(poller(store));
        assertEquals(2L, store.count("instance_ref"));
    }

    @Test void resourceDeletedBeforeProcessingIsSkippedNotBlocking() {
        ct("st1", "i1", "1.2.3", "s1");
        fake.deleteStudy("st1");   // change remains, resource gone -> 404
        ct("st2", "i2", "4.5.6", "s9");
        drain(poller(store));
        assertEquals(1L, store.count("instance_ref"));
        assertEquals(2L, store.checkpoint());
        assertEquals(1, store.query("SELECT * FROM workflow_event WHERE event_type='RESOURCE_GONE'").size());
    }

    @Test void indexRegressionResetsCheckpointAndSweeps() {
        ct("st1", "i1", "1.2.3", "s1"); ct("st1", "i2", "1.2.3", "s2");
        drain(poller(store));
        fake.forcedLast = 0L;
        var r = poller(store).pollOnce();
        assertTrue(r.regression());
        assertEquals(0L, store.checkpoint());
        assertEquals(1, store.query("SELECT * FROM workflow_event WHERE event_type='CHECKPOINT_REGRESSION_DETECTED'").size());
        fake.forcedLast = null;
        drain(poller(store));
        assertEquals(2L, store.count("instance_ref"));  // replay created no duplicates
    }

    @Test void historyGapDetectedAndSweptIn() {
        ct("st1", "i1", "1.2.3", "s1");
        drain(poller(store));
        ct("st1", "i2", "1.2.3", "s2");
        ct("st1", "i3", "1.2.3", "s3");
        fake.changes.remove(1);  // seq 2 lost from the change log (expired history)
        var r = poller(store).pollOnce();
        assertTrue(r.gap());
        assertEquals(3L, store.count("instance_ref"));  // i2 recovered by the full reconciliation sweep
    }

    @Test void stableStudyWithoutManifestAwaitsVerification() {
        ct("st1", "i1", "1.2.3", "s1");
        fake.addStable("st1");
        drain(poller(store));
        assertEquals("AWAITING_VERIFICATION", study("st1").get("completeness_state"));
        clock.now = clock.now.plus(Duration.ofDays(2));
        poller(store).reevaluateAll();
        assertEquals("AWAITING_VERIFICATION", study("st1").get("completeness_state"));
    }

    @Test void incompleteAfterGraceWhenInstanceMissing() throws Exception {
        manifest("1.2.3", "1.2.3.1", List.of("s1", "s2"), true, 1);
        ct("st1", "i1", "1.2.3", "s1");
        drain(poller(store));
        assertEquals("RECEIVING", study("st1").get("completeness_state"));
        clock.now = clock.now.plus(Duration.ofMinutes(11));
        poller(store).reevaluateAll();
        assertEquals("INCOMPLETE", study("st1").get("completeness_state"));
        assertEquals("TRANSMISSION_FAILED", study("st1").get("completeness_reason"));
        ct("st1", "i2", "1.2.3", "s2");     // retransmission of the missing instance
        drain(poller(store));
        assertEquals("VERIFIED_COMPLETE", study("st1").get("completeness_state"));
    }

    @Test void sopUidCollisionFlagsBothStudies() {
        ct("st1", "i1", "1.2.3", "dup-sop");
        ct("st2", "i2", "7.7.7", "dup-sop");
        drain(poller(store));
        assertEquals("CONFLICT", study("st1").get("identity_state"));
        assertEquals("SOP_UID_COLLISION", study("st2").get("identity_reason"));
        assertEquals("CONFLICT", study("st2").get("completeness_state"));
    }

    @Test void studyUidCollisionAcrossPatients() {
        ct("st1", "i1", "1.2.3", "s1");
        fake.addInstance("st2", "i2", "1.2.3", "1.2.3.1", "s2", "NH99999", "IMAGEFLOW-DEMO", "ACC-5001", "OTHER^PERSON", "19700101", "F", "CT");
        drain(poller(store));
        assertEquals("STUDY_UID_COLLISION", study("st1").get("identity_reason"));
        assertEquals("STUDY_UID_COLLISION", study("st2").get("identity_reason"));
        assertNull(study("st1").get("order_number"));
    }

    @Test void intraStudyInconsistencyUnlinksMatchedStudy() {
        ct("st1", "i1", "1.2.3", "s1");
        drain(poller(store));
        assertEquals("MATCHED", study("st1").get("identity_state"));
        fake.addInstance("st1", "i2", "1.2.3", "1.2.3.1", "s2", "NH77777", "IMAGEFLOW-DEMO", "ACC-5001", "KUMAR^RAVI", "19810314", "M", "CT");
        drain(poller(store));
        assertEquals("INTRA_STUDY_INCONSISTENCY", study("st1").get("identity_reason"));
        assertNull(study("st1").get("order_number"));
    }

    @Test void missingIssuerAndUnknownPatientFlagged() {
        fake.addInstance("st1", "i1", "1.2.3", "1.2.3.1", "s1", "NH10025", null, "ACC-5001", "KUMAR^RAVI", "19810314", "M", "CT");
        fake.addInstance("st2", "i2", "4.5.6", "4.5.6.1", "s2", "NH55555", "IMAGEFLOW-DEMO", "ACC-5001", "KUMAR^RAVI", "19810314", "M", "CT");
        drain(poller(store));
        assertEquals("MISSING_ISSUER", study("st1").get("identity_reason"));
        assertEquals("UNKNOWN_PATIENT", study("st2").get("identity_reason"));
    }

    @Test void secondStudyForSameOrderIsConflict() {
        ct("st1", "i1", "1.2.3", "s1");
        ct("st2", "i2", "8.8.8", "s2");
        drain(poller(store));
        assertEquals("MATCHED", study("st1").get("identity_state"));
        assertEquals("ORDER_ALREADY_LINKED", study("st2").get("identity_reason"));
    }

    @Test void sweepDetectsMissingAndUnknownStudies() {
        ct("st1", "i1", "1.2.3", "s1");
        drain(poller(store));
        fake.deleteStudy("st1");
        fake.instanceStudy.put("ix", "st9");                // stored while we were not polling (no change event)
        ObjectNode t = new ObjectMapper().createObjectNode();
        t.put("StudyInstanceUID", "9.9.9"); t.put("SeriesInstanceUID", "9.9.9.1"); t.put("SOPInstanceUID", "sx"); t.put("Modality", "CT");
        fake.instanceTags.put("ix", t);
        var r = poller(store).sweep();
        assertEquals(1, r.get("missingInPacs"));
        assertEquals(1, r.get("ingestedStudies"));
        assertEquals("MISSING_IN_PACS", study("st1").get("completeness_state"));
    }

    @Test void otherChangeTypesAdvanceCheckpoint() {
        fake.addOtherChange("series-x");
        drain(poller(store));
        assertEquals(1L, store.checkpoint());
        assertEquals(0L, store.count("study_ref"));
    }
}
