package com.imageflow.api;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MvcResult;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Application API against REAL embedded PostgreSQL and a MOCK Orthanc (fixture in {@link ApiTestBase}). */
class ApiIntegrationTest extends ApiTestBase {
    // ------------------------------------------------------------------ authentication
    @Test void unauthenticatedIs401AndBadPasswordAudited() throws Exception {
        assertEquals(401, mvc.perform(get("/api/v1/patients")).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"rad\",\"password\":\"wrong-password\"}"))
                .andReturn().getResponse().getStatus());
        assertEquals(1L, jdbc.sql("SELECT count(*) FROM audit_event WHERE action='LOGIN_FAILURE'").query(Long.class).single());
    }

    @Test void lockoutAfterFiveFailures() throws Exception {
        for (int i = 0; i < 5; i++) mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"rad\",\"password\":\"nope-nope-nope\"}"));
        int status = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"rad\",\"password\":\"" + PW + "\"}"))
                .andReturn().getResponse().getStatus();
        assertEquals(401, status, "correct password must be refused while locked (same response as a wrong password: no username oracle)");
    }

    @Test void logoutInvalidatesSessionAndPasswordsAreHashed() throws Exception {
        MockHttpSession s = login("rad");
        call(get("/api/v1/auth/me"), s, 200);
        call(post("/api/v1/auth/logout"), s, 204);
        assertEquals(401, mvc.perform(get("/api/v1/auth/me").session(s)).andReturn().getResponse().getStatus());
        assertTrue(jdbc.sql("SELECT password_hash FROM app_user WHERE username='rad'").query(String.class).single().startsWith("{bcrypt}"));
    }

    @Test void csrfRequiredForStateChanges() throws Exception {
        MockHttpSession s = login("tech");
        int st = mvc.perform(post("/api/v1/patients").session(s).contentType(MediaType.APPLICATION_JSON)
                .content("{\"identifier\":\"X1\",\"familyName\":\"A\",\"givenName\":\"B\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}")).andReturn().getResponse().getStatus();
        assertEquals(403, st);
    }

    // ------------------------------------------------------------------ role-based authorization (server-side)
    @Test void roleRestrictionsEnforcedByBackend() throws Exception {
        call(post("/api/v1/patients").content("{\"identifier\":\"X1\",\"familyName\":\"A\",\"givenName\":\"B\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}"), login("rad"), 403);
        call(get("/api/v1/users"), login("refdoc"), 403);
        call(get("/api/v1/system/status"), login("refdoc"), 403);
        call(get("/api/v1/users"), login("admin"), 200);
    }

    // ------------------------------------------------------------------ patients & orders
    @Test void patientRegistrationValidationAndDuplicates() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        assertEquals("IMAGEFLOW-DEMO", p.get("issuer").asText());
        JsonNode dup = call(post("/api/v1/patients").content("{\"identifier\":\"NH10025\",\"familyName\":\"X\",\"givenName\":\"Y\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}"), tech, 409);
        assertEquals("duplicate-identifier", dup.get("code").asText());
        JsonNode bad = call(post("/api/v1/patients").content("{\"identifier\":\"NH 1\",\"familyName\":\"K^X\",\"givenName\":\"\",\"birthDate\":\"2999-01-01\",\"sex\":\"Z\"}"), tech, 400);
        assertTrue(bad.get("errors").size() >= 4);
        assertEquals(1, call(get("/api/v1/patients?q=kum"), tech, 200).get("totalItems").asInt());
    }

    @Test void orderNumbersGeneratedAndReferringScope() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        JsonNode o = createOrder(tech, p.get("id").asText(), "CT_CHEST", "refdoc");
        assertEquals("ORD-5001", o.get("orderNumber").asText());
        assertEquals("ACC-5001", o.get("accessionNumber").asText());
        assertEquals("CT", o.get("modality").asText());
        call(post("/api/v1/orders").content("{\"patientId\":\"" + p.get("id").asText() + "\",\"examCode\":\"CT_CHEST\"}"), tech, 400); // requester required
        assertEquals(1, call(get("/api/v1/orders"), login("refdoc"), 200).get("totalItems").asInt());
        assertEquals(0, call(get("/api/v1/orders"), login("refdoc2"), 200).get("totalItems").asInt());
        call(get("/api/v1/patients/" + p.get("id").asText()), login("refdoc2"), 404);
        JsonNode job = call(get("/api/v1/orders/" + o.get("id").asText() + "/simulator-job"), tech, 200);
        assertEquals("NH10025", job.get("patientId").asText());
        assertEquals("ACC-5001", job.get("accessionNumber").asText());
    }

    // ------------------------------------------------------------------ ingestion, matching, completeness
    @Test void studyDetectedMatchedAndVerifiedComplete() throws Exception {
        String[] ids = verifiedStudy("st1", "1.2.840.99.1");
        Map<String, Object> s = study("st1");
        assertEquals("MATCHED", s.get("identity_state"));
        assertEquals("VERIFIED_COMPLETE", s.get("completeness_state"));
        assertEquals(ids[1], s.get("order_number"));
        assertEquals("IMAGES_AVAILABLE", jdbc.sql("SELECT status FROM imaging_order WHERE order_number=?").param(ids[1]).query(String.class).single());
        JsonNode wl = call(get("/api/v1/studies?view=ready"), login("rad"), 200);
        assertEquals(1, wl.get("totalItems").asInt());
        // duplicate change events are idempotent
        long refs = jdbc.sql("SELECT count(*) FROM instance_ref").query(Long.class).single();
        jdbc.sql("UPDATE integration_checkpoint SET last_seq = 0").update();
        poll();
        assertEquals(refs, jdbc.sql("SELECT count(*) FROM instance_ref").query(Long.class).single());
    }

    @Test void incompleteStudyIsNotReportableNorOnWorklist() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        JsonNode o = createOrder(tech, p.get("id").asText(), "CT_CHEST", "refdoc");
        announce("1.2.840.99.2", 3, true);
        storeCt("st2", "1.2.840.99.2", 2, "NH10025", "IMAGEFLOW-DEMO", o.get("accessionNumber").asText());  // one instance missing
        poll();
        assertEquals("RECEIVING", study("st2").get("completeness_state"));
        assertEquals(0, call(get("/api/v1/studies?view=ready"), login("rad"), 200).get("totalItems").asInt());
        call(post("/api/v1/studies/st2/report"), login("rad"), 404);       // not visible to radiologists
        JsonNode launch = call(post("/api/v1/studies/st2/viewer-launch"), tech, 200);   // technician preview with warning
        assertTrue(launch.get("warning").asText().contains("NOT verified"));
    }

    @Test void missingIssuerGoesToReconciliationAndManualLinkHolds() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        JsonNode o = createOrder(tech, p.get("id").asText(), "CT_CHEST", "refdoc");
        storeCt("st3", "1.2.840.99.3", 2, "NH10025", null, o.get("accessionNumber").asText());
        poll();
        assertEquals("MISSING_ISSUER", study("st3").get("identity_reason"));
        assertEquals(1, call(get("/api/v1/studies?view=reconciliation"), tech, 200).get("totalItems").asInt());
        call(get("/api/v1/studies/st3"), login("rad"), 404);
        // wrong order/patient pairing is refused
        JsonNode p2 = registerPatient(tech, "NH20000", "Other", "Person");
        call(post("/api/v1/studies/st3/reconciliation/link").content("{\"patientId\":\"" + p2.get("id").asText() + "\",\"orderNumber\":\"" + o.get("orderNumber").asText()
                + "\",\"reason\":\"testing a wrong pairing\"}"), tech, 409);
        call(post("/api/v1/studies/st3/reconciliation/link").content("{\"patientId\":\"" + p.get("id").asText() + "\",\"orderNumber\":\"" + o.get("orderNumber").asText()
                + "\",\"reason\":\"issuer missing at modality; ID and accession verified\"}"), tech, 200);
        poll();
        Map<String, Object> s = study("st3");
        assertEquals("MATCHED", s.get("identity_state"));
        assertEquals("MANUAL", s.get("identity_method"));
        assertEquals(1L, jdbc.sql("SELECT count(*) FROM audit_event WHERE action='RECONCILIATION_LINKED'").query(Long.class).single());
        call(post("/api/v1/studies/st3/reconciliation/link").content("{\"patientId\":\"" + p.get("id").asText() + "\",\"orderNumber\":\"x\",\"reason\":\"by radiologist??\"}"), login("rad"), 403);
    }

    @Test void accessionConflictAndNameNeverMatches() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        JsonNode p2 = registerPatient(tech, "NH10031", "Sharma", "Priya");
        JsonNode o2 = createOrder(tech, p2.get("id").asText(), "CT_CHEST", "refdoc");
        storeCt("st4", "1.2.840.99.4", 1, "NH10025", "IMAGEFLOW-DEMO", o2.get("accessionNumber").asText());
        storeCt("st5", "1.2.840.99.5", 1, "NH99999", "IMAGEFLOW-DEMO", o2.get("accessionNumber").asText());  // same name as Kumar, unknown ID
        poll();
        assertEquals("ACCESSION_PATIENT_MISMATCH", study("st4").get("identity_reason"));
        assertEquals("UNKNOWN_PATIENT", study("st5").get("identity_reason"));
        assertNull(study("st5").get("patient_key"));
        assertNotNull(p.get("id"));
    }

    // ------------------------------------------------------------------ reports
    @Test void reportLifecycle() throws Exception {
        verifiedStudy("st6", "1.2.840.99.6");
        MockHttpSession rad = login("rad");
        JsonNode r = call(post("/api/v1/studies/st6/report"), rad, 201);
        String rid = r.get("id").asText();
        call(get("/api/v1/studies/st6/report"), login("refdoc"), 404);                       // drafts hidden
        call(post("/api/v1/reports/" + rid + "/finalize").content("{\"version\":0}"), rad, 400);    // empty fields
        call(put("/api/v1/reports/" + rid).content("{\"findings\":\"x\",\"impression\":\"y\",\"version\":0}"), login("rad2"), 403); // not author
        JsonNode saved = call(put("/api/v1/reports/" + rid).content("{\"findings\":\"Demo findings\",\"impression\":\"Demo impression\",\"version\":0}"), rad, 200);
        call(put("/api/v1/reports/" + rid).content("{\"findings\":\"stale\",\"impression\":\"stale\",\"version\":0}"), rad, 409);   // optimistic lock
        call(post("/api/v1/reports/" + rid + "/finalize").content("{\"version\":" + saved.get("version").asInt() + "}"), rad, 200);
        call(put("/api/v1/reports/" + rid).content("{\"findings\":\"changed\",\"impression\":\"changed\",\"version\":2}"), rad, 409);   // final is immutable
        assertEquals("FINAL", call(get("/api/v1/studies/st6/report"), login("refdoc"), 200).get("status").asText());
        call(get("/api/v1/studies/st6/report"), login("refdoc2"), 404);                     // other doctor
        assertEquals("REPORTED", jdbc.sql("SELECT status FROM imaging_order WHERE order_number='ORD-5001'").query(String.class).single());
        assertThrows(Exception.class, () -> jdbc.sql("UPDATE report SET findings='tamper' WHERE id = ?").param(UUID.fromString(rid)).update()); // DB trigger
    }

    // ------------------------------------------------------------------ authorized DICOMweb gateway
    @Test void gatewayAuthorizesStudySeriesAndInstance() throws Exception {
        verifiedStudy("st7", "1.2.840.99.7");
        MockHttpSession rad = login("rad");
        MvcResult ok = mvc.perform(get("/dicom-web/studies").param("StudyInstanceUID", "1.2.840.99.7").session(rad)).andReturn();
        assertEquals(200, ok.getResponse().getStatus());
        assertFalse(ok.getResponse().getContentAsString().contains(ORTHANC.url()), "internal Orthanc URL must be rewritten");
        assertTrue(ok.getResponse().getContentAsString().contains("\"/dicom-web/studies/x/bulk/7fe00010\""));
        MvcResult frame = mvc.perform(get("/dicom-web/studies/1.2.840.99.7/series/1.2.840.99.7.1/instances/1.2.840.99.7.1.1/frames/1").session(rad)).andReturn();
        assertEquals(200, frame.getResponse().getStatus());
        assertArrayEquals(new byte[] {1, 2, 3, 4}, frame.getResponse().getContentAsByteArray());
        // unscoped query, foreign series/instance, traversal, writes, wrong users
        assertEquals(403, mvc.perform(get("/dicom-web/studies").session(rad)).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/series/9.9.9/metadata").session(rad)).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/series/1.2.840.99.7.1/instances/9.9.9/frames/1").session(rad)).andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/..%2F..%2Fsystem").session(rad)).andReturn().getResponse().getStatus());
        assertEquals(405, mvc.perform(post("/dicom-web/studies").session(rad).with(csrf())).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/metadata").session(login("refdoc2"))).andReturn().getResponse().getStatus());
        assertEquals(200, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/metadata").session(login("refdoc"))).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/metadata").session(login("admin"))).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(get("/dicom-web/studies/1.2.840.99.7/metadata")).andReturn().getResponse().getStatus());
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.404/metadata").session(rad)).andReturn().getResponse().getStatus());
        assertTrue(jdbc.sql("SELECT count(*) FROM audit_event WHERE action='ACCESS_DENIED'").query(Long.class).single() >= 2);
    }

    @Test void viewerLaunchAuditedAndUnmatchedNeverViewable() throws Exception {
        verifiedStudy("st8", "1.2.840.99.8");
        JsonNode l = call(post("/api/v1/studies/st8/viewer-launch"), login("rad"), 200);
        assertEquals("/ohif/viewer?StudyInstanceUIDs=1.2.840.99.8", l.get("viewerUrl").asText());
        assertEquals(1L, jdbc.sql("SELECT count(*) FROM audit_event WHERE action='STUDY_VIEWED'").query(Long.class).single());
        storeCt("st9", "1.2.840.99.9", 1, "NH77777", "IMAGEFLOW-DEMO", "ACC-0");
        poll();
        assertEquals(404, mvc.perform(get("/dicom-web/studies/1.2.840.99.9/metadata").session(login("tech"))).andReturn().getResponse().getStatus());
    }

    // ------------------------------------------------------------------ simulator manifest API
    @Test void transmissionApiRequiresKeyValidatesAndIsIdempotent() throws Exception {
        String bad = "{\"schema\":\"imageflow.transmission/v1\",\"jobId\":\"" + UUID.randomUUID() + "\",\"studyInstanceUid\":\"1.2\",\"expected\":{\"count\":2,\"series\":[]}}";
        assertEquals(401, mvc.perform(post("/api/v1/transmissions").contentType(MediaType.APPLICATION_JSON).content(bad)).andReturn().getResponse().getStatus());
        assertEquals(401, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", "wrong-key-wrong-key").contentType(MediaType.APPLICATION_JSON).content(bad))
                .andReturn().getResponse().getStatus());
        assertEquals(400, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON).content(bad))
                .andReturn().getResponse().getStatus());
        String jobId = UUID.randomUUID().toString();
        String good = "{\"schema\":\"imageflow.transmission/v1\",\"jobId\":\"" + jobId + "\",\"studyInstanceUid\":\"1.2\",\"expected\":{\"count\":1,\"series\":[{\"seriesInstanceUid\":\"1.2.1\",\"instances\":[{\"sopInstanceUid\":\"1.2.1.1\"}]}]}}";
        assertEquals(201, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON).content(good)).andReturn().getResponse().getStatus());
        assertEquals(200, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON).content(good)).andReturn().getResponse().getStatus());
        assertEquals(409, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON)
                .content(good.replace("1.2.1.1", "1.2.1.2"))).andReturn().getResponse().getStatus());
        // a logged-in user (no API key) cannot post manifests
        assertEquals(403, mvc.perform(post("/api/v1/transmissions").session(login("tech")).with(csrf()).contentType(MediaType.APPLICATION_JSON).content(good))
                .andReturn().getResponse().getStatus());
    }
}
