package com.imageflow.api;

import ca.uhn.fhir.context.FhirContext;
import ca.uhn.fhir.context.support.DefaultProfileValidationSupport;
import ca.uhn.fhir.validation.FhirValidator;
import ca.uhn.fhir.validation.ResultSeverityEnum;
import ca.uhn.fhir.validation.SingleValidationMessage;
import ca.uhn.fhir.validation.ValidationResult;
import com.fasterxml.jackson.databind.JsonNode;
import org.hl7.fhir.common.hapi.validation.support.CommonCodeSystemsTerminologyService;
import org.hl7.fhir.common.hapi.validation.support.InMemoryTerminologyServerValidationSupport;
import org.hl7.fhir.common.hapi.validation.support.ValidationSupportChain;
import org.hl7.fhir.common.hapi.validation.validator.FhirInstanceValidator;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;

/**
 * FHIR R4 read API on real embedded PostgreSQL data (mock Orthanc only supplies DICOM headers to the ingestion).
 * Every returned resource is checked with the official HAPI FHIR R4 instance validator (structure + invariants).
 */
class FhirApiTest extends ApiTestBase {

    static final FhirContext CTX = FhirContext.forR4Cached();
    static FhirValidator validator;

    @BeforeAll
    static void validator() {
        ValidationSupportChain chain = new ValidationSupportChain(new DefaultProfileValidationSupport(CTX),
                new InMemoryTerminologyServerValidationSupport(CTX), new CommonCodeSystemsTerminologyService(CTX));
        validator = CTX.newValidator().registerValidatorModule(new FhirInstanceValidator(chain));
    }

    // ------------------------------------------------------------------ helpers
    record Resp(int status, String contentType, String body, JsonNode json) { }

    Resp fhir(MockHttpServletRequestBuilder b, MockHttpSession s) throws Exception {
        if (s != null) b = b.session(s);
        MvcResult r = mvc.perform(b).andReturn();
        String body = r.getResponse().getContentAsString();
        return new Resp(r.getResponse().getStatus(), r.getResponse().getContentType(), body, body.isEmpty() ? null : json.readTree(body));
    }

    Resp ok(String url, MockHttpSession s) throws Exception {
        Resp r = fhir(get(java.net.URI.create(url)), s);   // URI form: the query is used as given (already encoded)
        assertEquals(200, r.status(), () -> url + " -> " + r.body());
        assertTrue(r.contentType().startsWith("application/fhir+json"), r.contentType());
        assertValid(r.body());
        return r;
    }

    void outcome(Resp r, int status, String code) {
        assertEquals(status, r.status(), r.body());
        assertTrue(r.contentType().startsWith("application/fhir+json"), r.contentType());
        assertEquals("OperationOutcome", r.json().get("resourceType").asText(), r.body());
        assertEquals(code, r.json().at("/issue/0/code").asText(), r.body());
        assertValid(r.body());
    }

    static void assertValid(String body) {
        ValidationResult v = validator.validateWithResult(body);
        List<SingleValidationMessage> errors = v.getMessages().stream()
                .filter(m -> m.getSeverity() == ResultSeverityEnum.ERROR || m.getSeverity() == ResultSeverityEnum.FATAL).toList();
        assertTrue(errors.isEmpty(), () -> "FHIR validation errors: " + errors.stream().map(m -> m.getLocationString() + " " + m.getMessage()).toList());
    }

    /** Negative control: the validator really rejects invalid R4 content (so the checks above are meaningful). */
    @Test void validatorRejectsInvalidResources() {
        assertThrows(AssertionError.class, () -> assertValid("{\"resourceType\":\"Patient\",\"gender\":\"robot\"}"));
        assertThrows(AssertionError.class, () -> assertValid("{\"resourceType\":\"ImagingStudy\",\"status\":\"available\"}"));   // subject is required
        assertThrows(AssertionError.class, () -> assertValid("{\"resourceType\":\"Bundle\",\"type\":\"searchset\",\"entry\":[{\"resource\":{\"resourceType\":\"Patient\",\"birthDate\":\"14-03-1981\"}}]}"));
    }

    // ------------------------------------------------------------------ CapabilityStatement, authentication, errors
    @Test void capabilityStatementValidAndOnlyImplementedScope() throws Exception {
        outcome(fhir(get("/fhir/metadata"), null), 401, "login");
        JsonNode cs = ok("/fhir/metadata", login("tech")).json();
        assertEquals("CapabilityStatement", cs.get("resourceType").asText());
        assertEquals("4.0.1", cs.get("fhirVersion").asText());
        assertEquals("instance", cs.get("kind").asText());
        JsonNode res = cs.at("/rest/0/resource");
        assertEquals(3, res.size());
        for (JsonNode r : res) {
            assertEquals(2, r.get("interaction").size(), "read + search-type only");
            assertTrue(List.of("Patient", "ImagingStudy", "DiagnosticReport").contains(r.get("type").asText()));
        }
    }

    @Test void errorsAreOperationOutcomes() throws Exception {
        MockHttpSession tech = login("tech");
        outcome(fhir(get("/fhir/Observation"), tech), 404, "not-supported");
        outcome(fhir(get("/fhir/Patient/does-not-exist"), tech), 404, "not-found");
        assertEquals(400, fhir(get(java.net.URI.create("/fhir/Patient/..%2F..%2Fapi")), tech).status());   // rejected by the HTTP firewall
        outcome(fhir(get("/fhir/Patient/a'b"), tech), 404, "not-found");
        outcome(fhir(get("/fhir/Patient").param("unknown", "x"), tech), 400, "not-supported");
        outcome(fhir(get("/fhir/Patient").param("name", "a").param("name", "b"), tech), 400, "invalid");
        outcome(fhir(get("/fhir/Patient").param("_count", "0"), tech), 400, "invalid");
        outcome(fhir(get("/fhir/Patient").param("_count", "abc"), tech), 400, "invalid");
        outcome(fhir(get("/fhir/Patient").param("_format", "xml"), tech), 406, "not-supported");
        outcome(fhir(post("/fhir/Patient").with(csrf()).content("{}"), tech), 405, "not-supported");
        outcome(fhir(post("/fhir/Patient").content("{}"), tech), 403, "forbidden");           // no CSRF token
        outcome(fhir(get("/fhir/ImagingStudy").param("subject", "Group/1"), tech), 400, "invalid");
    }

    // ------------------------------------------------------------------ Patient
    @Test void patientMappingSearchAndCrossPatientProtection() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        String pid = p.get("id").asText();
        createOrder(tech, pid, "CT_CHEST", "refdoc");
        registerPatient(tech, "NH20000", "Other", "Person");   // no order for refdoc

        JsonNode pat = ok("/fhir/Patient/" + pid, tech).json();
        assertEquals(pid, pat.get("id").asText());
        assertEquals("urn:imageflow:patient-id:IMAGEFLOW-DEMO", pat.at("/identifier/0/system").asText());
        assertEquals("NH10025", pat.at("/identifier/0/value").asText());
        assertEquals("IMAGEFLOW-DEMO", pat.at("/identifier/0/assigner/display").asText());
        assertEquals("Kumar", pat.at("/name/0/family").asText());
        assertEquals("Ravi", pat.at("/name/0/given/0").asText());
        assertEquals("male", pat.get("gender").asText());
        assertEquals("1981-03-14", pat.get("birthDate").asText());
        assertTrue(pat.get("active").asBoolean());
        assertFalse(pat.has("address") || pat.has("telecom"), "no invented demographics");

        JsonNode b = ok("/fhir/Patient?identifier=urn:imageflow:patient-id:IMAGEFLOW-DEMO%7CNH10025", tech).json();
        assertEquals("searchset", b.get("type").asText());
        assertEquals(1, b.get("total").asInt());
        assertEquals("http://127.0.0.1:8080/fhir/Patient/" + pid, b.at("/entry/0/fullUrl").asText());
        assertEquals(0, ok("/fhir/Patient?identifier=urn:other:system%7CNH10025", tech).json().get("total").asInt(), "issuer semantics preserved");
        assertEquals(1, ok("/fhir/Patient?family=kum", tech).json().get("total").asInt());
        assertEquals(2, ok("/fhir/Patient", tech).json().get("total").asInt());

        // referring doctors: only patients with their own orders; others look non-existent
        MockHttpSession refdoc = login("refdoc"), refdoc2 = login("refdoc2");
        assertEquals(1, ok("/fhir/Patient", refdoc).json().get("total").asInt());
        ok("/fhir/Patient/" + pid, refdoc);
        outcome(fhir(get("/fhir/Patient/" + pid), refdoc2), 404, "not-found");
        assertEquals(0, ok("/fhir/Patient?identifier=NH10025", refdoc2).json().get("total").asInt(), "no identifier enumeration");
        assertEquals(0, ok("/fhir/Patient?_id=" + pid, refdoc2).json().get("total").asInt());
        assertTrue(jdbc.sql("SELECT count(*) FROM audit_event WHERE action='FHIR_READ' AND outcome='DENIED'").query(Long.class).single() >= 1);
    }

    @Test void pagingLinksReapplyAuthorization() throws Exception {
        MockHttpSession tech = login("tech");
        for (String g : List.of("Ann", "Bea", "Cal")) registerPatient(tech, "NH3" + g, "Page", g);
        JsonNode b = ok("/fhir/Patient?family=page&_count=1", tech).json();
        assertEquals(3, b.get("total").asInt());
        assertEquals(1, b.get("entry").size());
        String next = null;
        for (JsonNode l : b.get("link")) if ("next".equals(l.get("relation").asText())) next = l.get("url").asText();
        assertNotNull(next);
        String path = next.substring("http://127.0.0.1:8080".length());
        assertTrue(path.contains("_offset=1"), path);
        JsonNode page2 = ok(path, tech).json();
        assertEquals(1, page2.get("entry").size());
        assertNotEquals(b.at("/entry/0/resource/id").asText(), page2.at("/entry/0/resource/id").asText());
        assertEquals(0, ok(path, login("refdoc2")).json().get("total").asInt(), "a copied paging link does not bypass authorization");
    }

    // ------------------------------------------------------------------ ImagingStudy
    @Test void imagingStudyMappingMatchesDicomAndOnlyVerifiedStudiesAreExposed() throws Exception {
        String[] ids = verifiedStudy("st1", "1.2.840.99.21");
        MockHttpSession rad = login("rad");
        JsonNode st = ok("/fhir/ImagingStudy/st1", rad).json();
        assertEquals("available", st.get("status").asText());
        assertEquals("urn:dicom:uid", st.at("/identifier/0/system").asText());
        assertEquals("urn:oid:1.2.840.99.21", st.at("/identifier/0/value").asText());
        assertEquals("urn:imageflow:accession", st.at("/identifier/1/system").asText());
        assertEquals(ids[2], st.at("/identifier/1/value").asText());
        assertEquals("ACSN", st.at("/identifier/1/type/coding/0/code").asText());
        assertEquals("Patient/" + ids[0], st.at("/subject/reference").asText());
        assertEquals("CT", st.at("/modality/0/code").asText());
        assertEquals("http://dicom.nema.org/resources/ontology/DCM", st.at("/modality/0/system").asText());
        assertEquals("2026-12-03", st.get("started").asText());
        assertEquals(1, st.get("numberOfSeries").asInt());
        assertEquals(3, st.get("numberOfInstances").asInt());
        assertEquals("1.2.840.99.21.1", st.at("/series/0/uid").asText());
        assertEquals(3, st.at("/series/0/numberOfInstances").asInt());
        assertEquals("1.2.840.99.21.1.1", st.at("/series/0/instance/0/uid").asText());
        assertEquals("urn:oid:1.2.840.10008.5.1.4.1.1.2", st.at("/series/0/instance/0/sopClass/code").asText());
        assertFalse(st.toString().contains(ORTHANC.url()) || st.toString().contains("8042") || st.has("endpoint"), "no Orthanc URLs");
        ok("/fhir/" + st.at("/subject/reference").asText(), rad);                         // reference resolves

        assertEquals(1, ok("/fhir/ImagingStudy?patient=Patient/" + ids[0], rad).json().get("total").asInt());
        assertEquals(1, ok("/fhir/ImagingStudy?subject=Patient/" + ids[0], rad).json().get("total").asInt());
        assertEquals(1, ok("/fhir/ImagingStudy?identifier=urn:dicom:uid%7Curn:oid:1.2.840.99.21", rad).json().get("total").asInt());
        assertEquals(1, ok("/fhir/ImagingStudy?identifier=urn:imageflow:accession%7C" + ids[2], rad).json().get("total").asInt());

        // requesting doctor yes, other doctor / admin-visible-but-other cases no
        ok("/fhir/ImagingStudy/st1", login("refdoc"));
        MockHttpSession refdoc2 = login("refdoc2");
        outcome(fhir(get("/fhir/ImagingStudy/st1"), refdoc2), 404, "not-found");
        assertEquals(0, ok("/fhir/ImagingStudy?identifier=urn:dicom:uid%7Curn:oid:1.2.840.99.21", refdoc2).json().get("total").asInt());
        assertEquals(0, ok("/fhir/ImagingStudy?patient=" + ids[0], refdoc2).json().get("total").asInt());
    }

    @Test void incompleteUnmatchedAndConflictingStudiesAreNeverRepresented() throws Exception {
        MockHttpSession tech = login("tech");
        JsonNode p = registerPatient(tech, "NH10025", "Kumar", "Ravi");
        JsonNode o = createOrder(tech, p.get("id").asText(), "CT_CHEST", "refdoc");
        announce("1.2.840.99.22", 3, true);
        storeCt("inc", "1.2.840.99.22", 2, "NH10025", "IMAGEFLOW-DEMO", o.get("accessionNumber").asText());    // one instance missing
        storeCt("unm", "1.2.840.99.23", 1, "NH10025", null, o.get("accessionNumber").asText());                 // missing issuer
        poll();
        assertEquals("RECEIVING", study("inc").get("completeness_state"));
        assertEquals("UNMATCHED", study("unm").get("identity_state"));
        outcome(fhir(get("/fhir/ImagingStudy/inc"), tech), 404, "not-found");
        outcome(fhir(get("/fhir/ImagingStudy/unm"), tech), 404, "not-found");
        assertEquals(0, ok("/fhir/ImagingStudy", tech).json().get("total").asInt());
        assertEquals(0, ok("/fhir/ImagingStudy", login("admin")).json().get("total").asInt());
    }

    // ------------------------------------------------------------------ DiagnosticReport
    @Test void onlyFinalReportsAreExposedWithResolvableReferences() throws Exception {
        String[] ids = verifiedStudy("st3", "1.2.840.99.24");
        MockHttpSession rad = login("rad");
        String rid = call(post("/api/v1/studies/st3/report"), rad, 201).get("id").asText();
        assertEquals(0, ok("/fhir/DiagnosticReport", rad).json().get("total").asInt(), "drafts are never exposed");
        outcome(fhir(get("/fhir/DiagnosticReport/" + rid), rad), 404, "not-found");
        assertEquals(1, jdbc.sql("DELETE FROM report WHERE id = ?").param(java.util.UUID.fromString(rid)).update(), "drafts can be deleted (trigger returns OLD)");

        String fid = finalReport("st3");
        assertThrows(Exception.class, () -> jdbc.sql("DELETE FROM report WHERE id = ?").param(java.util.UUID.fromString(fid)).update(), "final reports cannot be deleted");
        MockHttpSession refdoc = login("refdoc");
        JsonNode d = ok("/fhir/DiagnosticReport/" + fid, refdoc).json();
        assertEquals("final", d.get("status").asText());
        assertEquals("http://loinc.org", d.at("/code/coding/0/system").asText());
        assertEquals("18748-4", d.at("/code/coding/0/code").asText());
        assertEquals("RAD", d.at("/category/0/coding/0/code").asText());
        assertEquals("Patient/" + ids[0], d.at("/subject/reference").asText());
        assertEquals("ImagingStudy/st3", d.at("/imagingStudy/0/reference").asText());
        assertEquals("2026-12-03", d.get("effectiveDateTime").asText());
        assertFalse(d.get("issued").asText().isBlank());
        assertEquals("rad", d.at("/resultsInterpreter/0/display").asText());
        assertEquals("Demo impression", d.get("conclusion").asText());
        assertEquals(ids[1], d.at("/identifier/0/value").asText());
        assertTrue(d.at("/text/div").asText().contains("&lt;b&gt;x&lt;/b&gt;"), "report text is escaped in the narrative");
        ok("/fhir/" + d.at("/subject/reference").asText(), refdoc);
        ok("/fhir/" + d.at("/imagingStudy/0/reference").asText(), refdoc);

        assertEquals(1, ok("/fhir/DiagnosticReport?patient=" + ids[0], refdoc).json().get("total").asInt());
        assertEquals(1, ok("/fhir/DiagnosticReport?status=final", refdoc).json().get("total").asInt());
        assertEquals(0, ok("/fhir/DiagnosticReport?status=preliminary", refdoc).json().get("total").asInt());
        for (String u : List.of("refdoc2", "tech", "admin")) {
            MockHttpSession s = login(u);
            outcome(fhir(get("/fhir/DiagnosticReport/" + fid), s), 404, "not-found");
            assertEquals(0, ok("/fhir/DiagnosticReport?patient=" + ids[0], s).json().get("total").asInt(), u);
        }
    }
}
