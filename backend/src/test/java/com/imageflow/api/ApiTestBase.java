package com.imageflow.api;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.imageflow.ingestion.ChangePoller;
import com.imageflow.testsupport.FakeOrthanc;
import com.imageflow.testsupport.TestDb;
import org.junit.jupiter.api.BeforeEach;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;

/**
 * Shared fixture: full application (Spring Security, controllers, Flyway schema, REAL embedded PostgreSQL) against a
 * MOCK Orthanc. Real-Orthanc behaviour is covered by the simulator's Orthanc tests and the end-to-end scripts.
 * One Spring context and one fake Orthanc are shared by all subclasses (the JVM ends the fake server).
 */
@SpringBootTest
@AutoConfigureMockMvc
abstract class ApiTestBase {

    static final FakeOrthanc ORTHANC;
    static final String API_KEY = "test-simulator-key-0123456789";
    static final String PW = "Test-Password-123";
    static { try { ORTHANC = new FakeOrthanc(); } catch (Exception e) { throw new IllegalStateException(e); } }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("spring.datasource.url", TestDb::jdbcUrl); r.add("spring.datasource.username", () -> "postgres"); r.add("spring.datasource.password", () -> "");
        r.add("spring.flyway.url", TestDb::jdbcUrl); r.add("spring.flyway.user", () -> "postgres"); r.add("spring.flyway.password", () -> "");
        r.add("imageflow.orthanc.url", ORTHANC::url); r.add("imageflow.orthanc.password", () -> FakeOrthanc.PASSWORD);
        r.add("imageflow.ingestion.enabled", () -> "false"); r.add("imageflow.simulator-api-key", () -> API_KEY);
        r.add("imageflow.frontend-dir", () -> System.getProperty("java.io.tmpdir"));
    }

    @Autowired MockMvc mvc;
    @Autowired JdbcClient jdbc;
    @Autowired PasswordEncoder encoder;
    @Autowired ChangePoller poller;
    @Autowired com.imageflow.security.LoginRateLimiter limiter;
    final ObjectMapper json = new ObjectMapper();

    @BeforeEach
    void seed() {
        TestDb.reset();
        limiter.reset();
        ORTHANC.changes.clear(); ORTHANC.instanceStudy.clear(); ORTHANC.instanceTags.clear();
        String hash = encoder.encode(PW);
        for (String[] u : new String[][] {{"admin", "ADMIN"}, {"tech", "TECHNICIAN"}, {"rad", "RADIOLOGIST"}, {"rad2", "RADIOLOGIST"}, {"refdoc", "REFERRING_DOCTOR"}, {"refdoc2", "REFERRING_DOCTOR"}})
            jdbc.sql("INSERT INTO app_user(id, username, display_name, password_hash, role) VALUES (?,?,?,?,?)").param(UUID.randomUUID()).param(u[0]).param(u[0]).param(hash).param(u[1]).update();
    }

    MockHttpSession login(String user) throws Exception {
        MvcResult r = mvc.perform(post("/api/v1/auth/login").contentType(MediaType.APPLICATION_JSON).content("{\"username\":\"" + user + "\",\"password\":\"" + PW + "\"}"))
                .andReturn();
        assertEquals(200, r.getResponse().getStatus(), "login " + user);
        return (MockHttpSession) r.getRequest().getSession(false);
    }

    JsonNode call(MockHttpServletRequestBuilder b, MockHttpSession s, int expectStatus) throws Exception {
        MvcResult r = mvc.perform(b.session(s).with(csrf()).contentType(MediaType.APPLICATION_JSON)).andReturn();
        String body = r.getResponse().getContentAsString();
        assertEquals(expectStatus, r.getResponse().getStatus(), () -> r.getRequest().getMethod() + " " + r.getRequest().getRequestURI() + " -> " + body);
        return body.isEmpty() ? null : json.readTree(body);
    }

    UUID userId(String name) { return jdbc.sql("SELECT id FROM app_user WHERE username = ?").param(name).query(UUID.class).single(); }

    JsonNode registerPatient(MockHttpSession s, String id, String fam, String giv) throws Exception {
        return call(post("/api/v1/patients").content("{\"identifier\":\"" + id + "\",\"issuer\":\"IMAGEFLOW-DEMO\",\"familyName\":\"" + fam + "\",\"givenName\":\"" + giv
                + "\",\"birthDate\":\"1981-03-14\",\"sex\":\"M\"}"), s, 201);
    }

    JsonNode createOrder(MockHttpSession s, String patientId, String exam, String requester) throws Exception {
        return call(post("/api/v1/orders").content("{\"patientId\":\"" + patientId + "\",\"examCode\":\"" + exam + "\",\"requestingUserId\":\"" + userId(requester) + "\"}"), s, 201);
    }

    void storeCt(String studyId, String studyUid, int n, String pid, String issuer, String acc) {
        for (int i = 1; i <= n; i++)
            ORTHANC.addInstance(studyId, studyId + "-i" + i, studyUid, studyUid + ".1", studyUid + ".1." + i, pid, issuer, acc, "KUMAR^RAVI", "19810314", "M", "CT");
    }

    void announce(String studyUid, int n, boolean withResult) throws Exception {
        StringBuilder inst = new StringBuilder();
        for (int i = 1; i <= n; i++) inst.append(i > 1 ? "," : "").append("{\"sopInstanceUid\":\"").append(studyUid).append(".1.").append(i).append("\"}");
        String jobId = UUID.randomUUID().toString();
        String a = "{\"schema\":\"imageflow.transmission/v1\",\"jobId\":\"" + jobId + "\",\"studyInstanceUid\":\"" + studyUid
                + "\",\"expected\":{\"count\":" + n + ",\"series\":[{\"seriesInstanceUid\":\"" + studyUid + ".1\",\"instances\":[" + inst + "]}]}}";
        assertEquals(201, mvc.perform(post("/api/v1/transmissions").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON).content(a)).andReturn().getResponse().getStatus());
        if (withResult) {
            String res = "{\"schema\":\"imageflow.transmission-result/v1\",\"jobId\":\"" + jobId + "\",\"instances\":[" + inst.toString().replace("\"}", "\",\"outcome\":\"SUCCESS\"}") + "]}";
            assertEquals(200, mvc.perform(put("/api/v1/transmissions/" + jobId + "/result").header("X-ImageFlow-Api-Key", API_KEY).contentType(MediaType.APPLICATION_JSON).content(res))
                    .andReturn().getResponse().getStatus());
        }
    }

    void poll() { ChangePoller.PollResult r; do { r = poller.pollOnce(); } while (!r.done()); }

    Map<String, Object> study(String id) { return jdbc.sql("SELECT * FROM study_ref WHERE orthanc_study_id = ?").param(id).query().singleRow(); }

    /** Registers a patient + CT order for refdoc, stores and announces a 3-instance study, polls. Returns [patientId, orderNumber, accession]. */
    String[] verifiedStudy(String studyId, String studyUid, String pid) throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, pid, "Kumar", "Ravi");
        JsonNode o = createOrder(tech, p.get("id").asText(), "CT_CHEST", "refdoc");
        announce(studyUid, 3, true);
        storeCt(studyId, studyUid, 3, pid, "IMAGEFLOW-DEMO", o.get("accessionNumber").asText());
        poll();
        return new String[] {p.get("id").asText(), o.get("orderNumber").asText(), o.get("accessionNumber").asText()};
    }

    String[] verifiedStudy(String studyId, String studyUid) throws Exception { return verifiedStudy(studyId, studyUid, "NH10025"); }

    /** Creates, fills and finalizes a report as "rad"; returns the report id. */
    String finalReport(String studyId) throws Exception {
        MockHttpSession rad = login("rad");
        String rid = call(post("/api/v1/studies/" + studyId + "/report"), rad, 201).get("id").asText();
        JsonNode saved = call(put("/api/v1/reports/" + rid).content("{\"findings\":\"Demo findings <b>x</b>\",\"impression\":\"Demo impression\",\"version\":0}"), rad, 200);
        call(post("/api/v1/reports/" + rid + "/finalize").content("{\"version\":" + saved.get("version").asInt() + "}"), rad, 200);
        return rid;
    }
}
