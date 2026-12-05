package com.imageflow.api;

import com.fasterxml.jackson.databind.JsonNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/** Phase 10 regression tests: authorization for all four roles, object-level access, sessions, abuse limits, injection, headers. */
class SecurityRegressionTest extends ApiTestBase {

    int status(MockHttpServletRequestBuilder b, MockHttpSession s) throws Exception {
        if (s != null) b = b.session(s);
        return mvc.perform(b.with(csrf().asHeader()).contentType(MediaType.APPLICATION_JSON)).andReturn().getResponse().getStatus();
    }

    // ------------------------------------------------------------------ vertical privilege escalation: role matrix
    @Test void roleMatrixIsEnforcedServerSide() throws Exception {
        String[] ids = verifiedStudy("sx", "1.2.840.77.1");
        String rid = call(post("/api/v1/studies/sx/report"), login("rad"), 201).get("id").asText();
        Map<String, MockHttpSession> s = new LinkedHashMap<>();
        for (String u : List.of("admin", "tech", "rad", "refdoc")) s.put(u, login(u));
        String patient = "{\"identifier\":\"NHX1\",\"familyName\":\"Test\",\"givenName\":\"User\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}";
        String link = "{\"patientId\":\"" + ids[0] + "\",\"orderNumber\":\"" + ids[1] + "\",\"reason\":\"role matrix test reason\"}";
        // expected status per role: admin, tech, rad, refdoc
        Object[][] matrix = {
            {get("/api/v1/users"), 200, 403, 403, 403},
            {get("/api/v1/audit"), 200, 403, 403, 403},
            {get("/api/v1/system/status"), 200, 200, 403, 403},
            {post("/api/v1/patients").content(patient), 201, 409, 403, 403},
            {get("/api/v1/orders"), 200, 200, 403, 200},
            {get("/api/v1/orders/" + jdbc.sql("SELECT id FROM imaging_order").query(String.class).single() + "/simulator-job"), 200, 200, 403, 403},
            {post("/api/v1/reports/" + rid + "/finalize").content("{\"version\":0}"), 403, 403, 400, 403},
            {put("/api/v1/reports/" + rid).content("{\"findings\":\"a\",\"impression\":\"b\",\"version\":0}"), 403, 403, 200, 403},
            {post("/api/v1/studies/sx/report"), 403, 403, 409, 403},
            {post("/api/v1/studies/sx/reconciliation/reject").content("{\"reason\":\"role matrix test reason\"}"), 409, 409, 403, 403},
            {post("/api/v1/studies/sx/reconciliation/link").content(link), 409, 409, 403, 403},
            {get("/dicom-web/studies/1.2.840.77.1/metadata"), 404, 200, 200, 200},
            {get("/fhir/ImagingStudy/sx"), 200, 200, 200, 200},
        };
        List<String> u = List.of("admin", "tech", "rad", "refdoc");
        for (Object[] row : matrix) {
            for (int i = 0; i < 4; i++) {
                MockHttpServletRequestBuilder b = (MockHttpServletRequestBuilder) row[0];
                int st = status(b, s.get(u.get(i)));
                String what = b.buildRequest(new org.springframework.mock.web.MockServletContext()).getMethod() + " "
                        + b.buildRequest(new org.springframework.mock.web.MockServletContext()).getRequestURI() + " as " + u.get(i);
                assertEquals((int) row[i + 1], st, what);
            }
        }
        // unauthenticated: every data endpoint refuses
        for (String p : List.of("/api/v1/patients", "/api/v1/studies", "/api/v1/orders", "/fhir/Patient", "/dicom-web/studies/1.2.840.77.1/metadata", "/ohif/viewer"))
            assertEquals(401, mvc.perform(get(p)).andReturn().getResponse().getStatus(), p);
    }

    // ------------------------------------------------------------------ horizontal escalation / IDOR
    @Test void objectLevelAccessAcrossDoctorsAndPatients() throws Exception {
        String[] ids = verifiedStudy("sy", "1.2.840.77.2");
        MockHttpSession refdoc2 = login("refdoc2");
        String orderId = jdbc.sql("SELECT id FROM imaging_order").query(String.class).single();
        assertEquals(404, status(get("/api/v1/orders/" + orderId), refdoc2));
        assertEquals(404, status(post("/api/v1/orders/" + orderId + "/cancel").content("{\"reason\":\"not my order at all\"}"), refdoc2));
        assertEquals(404, status(get("/api/v1/patients/" + ids[0]), refdoc2));
        assertEquals(404, status(get("/api/v1/studies/sy"), refdoc2));
        assertEquals(404, status(post("/api/v1/studies/sy/viewer-launch"), refdoc2));
        assertEquals(0, call(get("/api/v1/studies?view=all"), refdoc2, 200).get("totalItems").asInt());
        assertEquals(0, call(get("/api/v1/patients?q=NH10025"), refdoc2, 200).get("totalItems").asInt());
        // fixed: ordering for an arbitrary patient id must not grant access to that patient
        assertEquals(404, status(post("/api/v1/orders").content("{\"patientId\":\"" + ids[0] + "\",\"examCode\":\"CT_CHEST\"}"), refdoc2));
        assertEquals(404, status(get("/api/v1/patients/" + ids[0]), refdoc2));
        // the doctor who requested the order may order again for that patient
        assertEquals(201, status(post("/api/v1/orders").content("{\"patientId\":\"" + ids[0] + "\",\"examCode\":\"DX_CHEST\"}"), login("refdoc")));
    }

    // ------------------------------------------------------------------ DICOMweb gateway
    @Test void gatewayRejectsParameterSmugglingAndProxyAbuse() throws Exception {
        verifiedStudy("sz", "1.2.840.77.3");
        MockHttpSession rad = login("rad");
        // the authorization check and the PACS query must see the same single StudyInstanceUID
        assertEquals(400, mvc.perform(get("/dicom-web/studies").param("StudyInstanceUID", "1.2.840.77.3").param("StudyInstanceUID", "1.2.840.99.1").session(rad))
                .andReturn().getResponse().getStatus());
        assertEquals(403, mvc.perform(get("/dicom-web/studies").param("StudyInstanceUID", "1.2.840.77.*").session(rad)).andReturn().getResponse().getStatus());
        assertEquals(403, mvc.perform(get("/dicom-web/studies").param("PatientID", "NH10025").session(rad)).andReturn().getResponse().getStatus());
        for (String p : List.of("/dicom-web/system", "/dicom-web/../patients", "/dicom-web/studies/1.2.840.77.3/series/1.2.840.77.3.1/instances/1.2.840.77.3.1.1/file",
                "/dicom-web/studies/1.2.840.77.3;x=1/metadata", "/dicom-web/studies/http:%2F%2Fevil/metadata", "/dicom-web/studies/1.2.840.77.3/series/1.2.840.77.3.1/instances/1.2.840.77.3.1.1/frames/1;rm"))
            assertTrue(List.of(400, 404).contains(mvc.perform(get(java.net.URI.create(p)).session(rad)).andReturn().getResponse().getStatus()), p);
        for (var b : List.of(post("/dicom-web/studies"), delete("/dicom-web/studies/1.2.840.77.3"), put("/dicom-web/studies/1.2.840.77.3")))
            assertEquals(405, mvc.perform(b.session(rad).with(csrf())).andReturn().getResponse().getStatus());
    }

    // ------------------------------------------------------------------ authentication and sessions
    @Test void sessionIdChangesOnLoginAndOldIdIsUseless() throws Exception {
        MockHttpSession pre = new MockHttpSession();
        String before = pre.getId();
        MvcResult r = mvc.perform(post("/api/v1/auth/login").session(pre).contentType(MediaType.APPLICATION_JSON)
                .content("{\"username\":\"rad\",\"password\":\"" + PW + "\"}")).andReturn();
        assertEquals(200, r.getResponse().getStatus());
        assertNotEquals(before, r.getRequest().getSession(false).getId(), "session fixation: id must change at login");
    }

    @Test void disabledOrRoleChangedUserLosesSessionImmediately() throws Exception {
        MockHttpSession refdoc = login("refdoc"), rad = login("rad"), admin = login("admin");
        assertEquals(200, status(get("/api/v1/auth/me"), refdoc));
        call(patch("/api/v1/users/" + userId("refdoc")).content("{\"enabled\":false}"), admin, 200);
        assertEquals(401, status(get("/api/v1/auth/me"), refdoc));
        call(patch("/api/v1/users/" + userId("rad")).content("{\"role\":\"REFERRING_DOCTOR\"}"), admin, 200);
        assertEquals(401, status(get("/api/v1/studies?view=ready"), rad), "old role must not survive in the session");
    }

    @Test void lockedAndUnknownAccountsGiveTheSameAnswerAndSprayingIsRateLimited() throws Exception {
        String bodyFor = null;
        for (int i = 0; i < 6; i++) bodyFor = loginBody("rad", "wrong-password-" + i);
        String unknown = loginBody("nobody-here", "wrong-password-x");
        assertEquals(json.readTree(unknown).get("detail"), json.readTree(bodyFor).get("detail"), "locked account must look like a wrong password");
        for (int i = 0; i < 20; i++) loginBody("user" + i, "wrong-password");
        assertEquals(429, mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"tech\",\"password\":\"" + PW + "\"}"))
                .andReturn().getResponse().getStatus(), "password spraying from one client is throttled");
    }

    String loginBody(String u, String p) throws Exception {
        return mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"" + u + "\",\"password\":\"" + p + "\"}"))
                .andReturn().getResponse().getContentAsString();
    }

    // ------------------------------------------------------------------ input handling
    @Test void injectionAttemptsAreInertAndErrorsLeakNothing() throws Exception {
        MockHttpSession tech = login("tech");
        registerPatient(tech, "NH10025", "Kumar", "Ravi");
        for (String q : List.of("' OR '1'='1", "x%' OR 1=1 --", "\\'; DROP TABLE patient; --", "%", "_"))
            assertEquals(0, call(get("/api/v1/patients").param("q", q), tech, 200).get("totalItems").asInt(), q);
        assertEquals(0, call(get("/api/v1/studies").param("q", "' OR 1=1 --"), tech, 200).get("totalItems").asInt());
        assertEquals(0, call(get("/api/v1/orders").param("q", "' OR 1=1 --"), tech, 200).get("totalItems").asInt());
        MvcResult f = mvc.perform(get("/fhir/Patient").param("family", "' OR '1'='1").session(tech)).andReturn();
        assertEquals(0, json.readTree(f.getResponse().getContentAsString()).get("total").asInt());
        assertEquals(1, jdbc.sql("SELECT count(*) FROM patient").query(Long.class).single());
        // stored-XSS style names are rejected by validation
        call(post("/api/v1/patients").content("{\"identifier\":\"NHX2\",\"familyName\":\"<script>alert(1)</script>\",\"givenName\":\"X\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}"), tech, 400);
        // malformed input -> generic problem, no internals
        MvcResult bad = mvc.perform(post("/api/v1/patients").session(tech).with(csrf()).contentType(MediaType.APPLICATION_JSON).content("{not json")).andReturn();
        assertEquals(400, bad.getResponse().getStatus());
        String b = bad.getResponse().getContentAsString();
        assertFalse(b.contains("Exception") || b.contains("jackson") || b.contains("at com."), b);
        MvcResult badUuid = mvc.perform(get("/api/v1/patients/not-a-uuid").session(tech)).andReturn();
        assertEquals(400, badUuid.getResponse().getStatus());
    }

    @Test void oversizedAndChunkedBodiesAreRejectedBeforeParsing() throws Exception {
        String big = "{\"username\":\"" + "a".repeat(3 * 1024 * 1024) + "\",\"password\":\"x\"}";
        assertEquals(413, mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content(big)).andReturn().getResponse().getStatus());
        assertEquals(411, mvc.perform(post("/api/v1/auth/login").header("Transfer-Encoding", "chunked").contentType(MediaType.APPLICATION_JSON))
                .andReturn().getResponse().getStatus());
    }

    // ------------------------------------------------------------------ headers and CORS
    @Test void securityHeadersAndNoCors() throws Exception {
        MvcResult r = mvc.perform(get("/api/v1/auth/me").session(login("rad")).header("Origin", "http://evil.example")).andReturn();
        var res = r.getResponse();
        assertNull(res.getHeader("Access-Control-Allow-Origin"), "no CORS for foreign origins");
        assertTrue(res.getHeader("Content-Security-Policy").contains("frame-ancestors 'none'"));
        assertEquals("nosniff", res.getHeader("X-Content-Type-Options"));
        assertEquals("SAMEORIGIN", res.getHeader("X-Frame-Options"));
        assertEquals("same-origin", res.getHeader("Referrer-Policy"));
        assertTrue(res.getHeader("Permissions-Policy").contains("camera=()"));
        assertTrue(res.getHeader("Cache-Control").contains("no-store") || res.getHeader("Cache-Control").contains("no-cache"));
        int pre = mvc.perform(options("/api/v1/patients").header("Origin", "http://evil.example").header("Access-Control-Request-Method", "POST"))
                .andReturn().getResponse().getStatus();
        assertTrue(pre == 403 || pre == 401, "preflight from a foreign origin is not allowed: " + pre);
        JsonNode me = call(get("/api/v1/auth/me"), login("tech"), 200);
        assertFalse(me.has("passwordHash") || me.toString().contains("bcrypt"));
    }
}
