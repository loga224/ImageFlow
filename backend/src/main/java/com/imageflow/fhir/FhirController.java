package com.imageflow.fhir;

import ca.uhn.fhir.context.FhirContext;
import com.imageflow.audit.AuditService;
import com.imageflow.config.AppProperties;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import jakarta.servlet.http.HttpServletRequest;
import org.hl7.fhir.instance.model.api.IBaseResource;
import org.hl7.fhir.r4.model.Bundle;
import org.hl7.fhir.r4.model.CapabilityStatement;
import org.hl7.fhir.r4.model.CapabilityStatement.CapabilityStatementRestResourceComponent;
import org.hl7.fhir.r4.model.Enumerations;
import org.hl7.fhir.r4.model.OperationOutcome.IssueType;
import org.hl7.fhir.r4.model.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.MultiValueMap;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * Read-only HL7 FHIR R4 API at /fhir (Patient, ImagingStudy, DiagnosticReport) over ImageFlow's own data.
 * Same session authentication as the application; object-level visibility is applied in {@link FhirService}.
 * Not a complete FHIR server and not a conformance claim: only what the CapabilityStatement lists is implemented.
 */
@RestController
@RequestMapping("/fhir")
public class FhirController {

    public static final MediaType FHIR_JSON = MediaType.parseMediaType("application/fhir+json;charset=UTF-8");
    public static final String VERSION = "1.0.0-rc1";
    static final int DEFAULT_COUNT = 20, MAX_COUNT = 100, MAX_OFFSET = 10_000;
    static final Set<String> RESULT_PARAMS = Set.of("_count", "_offset", "_format", "_pretty");
    static final Set<String> PATIENT_PARAMS = Set.of("_id", "identifier", "family", "name");
    static final Set<String> STUDY_PARAMS = Set.of("_id", "patient", "subject", "identifier");
    static final Set<String> REPORT_PARAMS = Set.of("_id", "patient", "subject", "status");

    private final FhirContext ctx;
    private final FhirService fhir;
    private final AuditService audit;
    private final String base;

    public FhirController(FhirContext ctx, FhirService fhir, AuditService audit, AppProperties props) {
        this.ctx = ctx; this.fhir = fhir; this.audit = audit;
        this.base = props.publicBaseUrl().replaceAll("/+$", "") + "/fhir";
    }

    // ------------------------------------------------------------------ capability
    @GetMapping("/metadata")
    public ResponseEntity<String> metadata(@RequestParam MultiValueMap<String, String> q) {
        AccessPolicy.current();
        checkParams(q, Set.of("mode"));
        return ok(capability(), pretty(q));
    }

    // ------------------------------------------------------------------ Patient
    @GetMapping("/Patient/{id}")
    public ResponseEntity<String> readPatient(@PathVariable String id, @RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        checkParams(q, Set.of());
        return read(u, "Patient", id, () -> fhir.readPatient(u, id), pretty(q));
    }

    @GetMapping("/Patient")
    public ResponseEntity<String> searchPatients(@RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        Map<String, String> p = checkParams(q, PATIENT_PARAMS);
        int count = count(q), offset = offset(q);
        var r = fhir.searchPatients(u, p.get("_id"), p.containsKey("identifier") ? FhirService.Token.parse(p.get("identifier")) : null,
                nonEmpty(p, "family"), nonEmpty(p, "name"), count, offset);
        return search(u, "Patient", p, r, count, offset, pretty(q));
    }

    // ------------------------------------------------------------------ ImagingStudy
    @GetMapping("/ImagingStudy/{id}")
    public ResponseEntity<String> readStudy(@PathVariable String id, @RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        checkParams(q, Set.of());
        return read(u, "ImagingStudy", id, () -> fhir.readStudy(u, id), pretty(q));
    }

    @GetMapping("/ImagingStudy")
    public ResponseEntity<String> searchStudies(@RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        Map<String, String> p = checkParams(q, STUDY_PARAMS);
        int count = count(q), offset = offset(q);
        var r = fhir.searchStudies(u, p.get("_id"), patientRef(p), p.containsKey("identifier") ? FhirService.Token.parse(p.get("identifier")) : null, count, offset);
        return search(u, "ImagingStudy", p, r, count, offset, pretty(q));
    }

    // ------------------------------------------------------------------ DiagnosticReport
    @GetMapping("/DiagnosticReport/{id}")
    public ResponseEntity<String> readReport(@PathVariable String id, @RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        checkParams(q, Set.of());
        return read(u, "DiagnosticReport", id, () -> fhir.readReport(u, id), pretty(q));
    }

    @GetMapping("/DiagnosticReport")
    public ResponseEntity<String> searchReports(@RequestParam MultiValueMap<String, String> q) {
        AppUser u = AccessPolicy.current();
        Map<String, String> p = checkParams(q, REPORT_PARAMS);
        int count = count(q), offset = offset(q);
        var r = fhir.searchReports(u, p.get("_id"), patientRef(p), nonEmpty(p, "status"), count, offset);
        return search(u, "DiagnosticReport", p, r, count, offset, pretty(q));
    }

    // ------------------------------------------------------------------ everything else under /fhir
    @RequestMapping({"", "/", "/**"})
    public ResponseEntity<String> unsupported(HttpServletRequest req) {
        AccessPolicy.current();
        if (!"GET".equals(req.getMethod()))
            throw new FhirException(HttpStatus.METHOD_NOT_ALLOWED, IssueType.NOTSUPPORTED, "This FHIR API is read-only; " + req.getMethod() + " is not supported");
        throw new FhirException(HttpStatus.NOT_FOUND, IssueType.NOTSUPPORTED, "Resource type or operation not supported. See /fhir/metadata");
    }

    // ================================================================== helpers
    private ResponseEntity<String> read(AppUser u, String type, String id, java.util.function.Supplier<Resource> fn, boolean pretty) {
        if (!id.matches("[A-Za-z0-9\\-.]{1,64}")) throw FhirException.notFound(type, id);
        try {
            Resource r = fn.get();
            audit.record(u.username(), u.role().name(), "FHIR_READ", type.toUpperCase(), id, "SUCCESS", null);
            return ok(r, pretty);
        } catch (FhirException e) {
            if (e.status() == HttpStatus.NOT_FOUND) audit.record(u.username(), u.role().name(), "FHIR_READ", type.toUpperCase(), id, "DENIED", "not found or not permitted");
            throw e;
        }
    }

    private <T extends Resource> ResponseEntity<String> search(AppUser u, String type, Map<String, String> params, FhirService.Result<T> r, int count, int offset, boolean pretty) {
        Bundle b = new Bundle();
        b.setType(Bundle.BundleType.SEARCHSET);
        b.setTotal((int) Math.min(Integer.MAX_VALUE, r.total()));
        b.getMeta().setLastUpdated(new Date());
        // links are rebuilt only from validated parameters; following them re-applies the same authorization
        b.addLink().setRelation("self").setUrl(link(type, params, count, offset));
        if (offset + count < r.total()) b.addLink().setRelation("next").setUrl(link(type, params, count, offset + count));
        if (offset > 0) b.addLink().setRelation("previous").setUrl(link(type, params, count, Math.max(0, offset - count)));
        for (T res : r.items()) {
            b.addEntry().setFullUrl(base + "/" + type + "/" + res.getIdElement().getIdPart()).setResource(res)
                    .getSearch().setMode(Bundle.SearchEntryMode.MATCH);
        }
        audit.record(u.username(), u.role().name(), "FHIR_SEARCH", type.toUpperCase(), null, "SUCCESS",
                "params=" + params.keySet() + " results=" + r.items().size() + "/" + r.total());
        return ok(b, pretty);
    }

    private String link(String type, Map<String, String> params, int count, int offset) {
        String qs = params.entrySet().stream().map(e -> enc(e.getKey()) + "=" + enc(e.getValue())).collect(Collectors.joining("&"));
        return base + "/" + type + "?" + (qs.isEmpty() ? "" : qs + "&") + "_count=" + count + "&_offset=" + offset;
    }

    private ResponseEntity<String> ok(IBaseResource r, boolean pretty) {
        return ResponseEntity.ok().contentType(FHIR_JSON).header("Cache-Control", "no-store")
                .body(ctx.newJsonParser().setPrettyPrint(pretty).encodeResourceToString(r));
    }

    /** Rejects unknown or repeated parameters (no silent widening of a search) and non-JSON formats. */
    static Map<String, String> checkParams(MultiValueMap<String, String> q, Set<String> allowed) {
        Map<String, String> out = new LinkedHashMap<>();
        for (var e : q.entrySet()) {
            String k = e.getKey();
            if (!allowed.contains(k) && !RESULT_PARAMS.contains(k))
                throw new FhirException(HttpStatus.BAD_REQUEST, IssueType.NOTSUPPORTED, "Unknown or unsupported search parameter: " + FhirException.safe(k));
            if (e.getValue().size() > 1) throw FhirException.invalid("Repeated parameter not supported: " + k);
            String v = e.getValue().get(0);
            if (v != null && v.length() > 256) throw FhirException.invalid("Parameter value too long: " + k);
            if (k.equals("_format") && !Set.of("json", "application/fhir+json", "application/json").contains(v))
                throw new FhirException(HttpStatus.NOT_ACCEPTABLE, IssueType.NOTSUPPORTED, "Only JSON is supported");
            if (allowed.contains(k)) out.put(k, v == null ? "" : v);
        }
        return out;
    }

    static int count(MultiValueMap<String, String> q) { return intParam(q, "_count", DEFAULT_COUNT, 1, MAX_COUNT); }
    static int offset(MultiValueMap<String, String> q) { return intParam(q, "_offset", 0, 0, MAX_OFFSET); }
    static boolean pretty(MultiValueMap<String, String> q) { return "true".equals(q.getFirst("_pretty")); }

    private static int intParam(MultiValueMap<String, String> q, String name, int def, int min, int max) {
        String v = q.getFirst(name);
        if (v == null) return def;
        try {
            int n = Integer.parseInt(v.trim());
            if (n < min || n > max) throw FhirException.invalid(name + " must be between " + min + " and " + max);
            return n;
        } catch (NumberFormatException e) { throw FhirException.invalid(name + " must be an integer"); }
    }

    private static String nonEmpty(Map<String, String> p, String k) {
        String v = p.get(k);
        if (v == null) return null;
        if (v.isBlank()) throw FhirException.invalid("Empty value for " + k);
        return v.trim();
    }

    /** patient=<id> | Patient/<id> ; subject=Patient/<id> (only Patient subjects exist here). */
    private static String patientRef(Map<String, String> p) {
        String patient = nonEmpty(p, "patient"), subject = nonEmpty(p, "subject");
        if (patient != null && subject != null) throw FhirException.invalid("Use either patient or subject, not both");
        String v = patient != null ? patient : subject;
        if (v == null) return null;
        if (v.contains("/")) {
            String[] parts = v.split("/");
            if (parts.length != 2 || !"Patient".equals(parts[0])) throw FhirException.invalid("Only Patient references are supported");
            return parts[1];
        }
        if (subject != null) throw FhirException.invalid("subject must be a typed reference such as Patient/<id>");
        return v;
    }

    private static String enc(String s) { return URLEncoder.encode(s, StandardCharsets.UTF_8); }

    // ================================================================== CapabilityStatement
    private CapabilityStatement capability() {
        CapabilityStatement cs = new CapabilityStatement();
        cs.setId("imageflow-fhir");
        cs.setUrl(base + "/metadata");
        cs.setVersion(VERSION);
        cs.setName("ImageFlowFhirReadApi");
        cs.setTitle("ImageFlow FHIR R4 read-only API (non-clinical demonstration)");
        cs.setStatus(Enumerations.PublicationStatus.ACTIVE);
        cs.setExperimental(true);
        cs.setDate(new Date());
        cs.setPublisher("ImageFlow portfolio project");
        cs.setDescription("Read-only access to fictional patients, verified imaging studies and final demonstration reports held by ImageFlow. "
                + "Only the interactions and search parameters listed here are implemented. This is not a claim of conformance to any implementation guide.");
        cs.setKind(CapabilityStatement.CapabilityStatementKind.INSTANCE);
        cs.getSoftware().setName("ImageFlow").setVersion(VERSION);
        cs.getImplementation().setDescription("ImageFlow FHIR R4 endpoint").setUrl(base);
        cs.setFhirVersion(Enumerations.FHIRVersion._4_0_1);
        cs.addFormat("json");
        var rest = cs.addRest().setMode(CapabilityStatement.RestfulCapabilityMode.SERVER);
        rest.setDocumentation("Results use searchset Bundles with _count (1-" + MAX_COUNT + ", default " + DEFAULT_COUNT + ") and _offset paging. "
                + "Unknown or repeated search parameters are rejected with an OperationOutcome.");
        rest.getSecurity().setCors(false).setDescription("Same-origin session authentication of the ImageFlow application (roles: administrator, technician, "
                + "radiologist, referring doctor). Object-level authorization identical to the application; resources a user may not see are reported as not found.");
        resource(rest.addResource(), "Patient", List.of(
                sp("_id", Enumerations.SearchParamType.TOKEN, "Logical id"),
                sp("identifier", Enumerations.SearchParamType.TOKEN, "Patient identifier: [" + FhirService.PATIENT_ID_SYSTEM_PREFIX + "<issuer>]|<value>"),
                sp("family", Enumerations.SearchParamType.STRING, "Family name (starts with, case-insensitive)"),
                sp("name", Enumerations.SearchParamType.STRING, "Family or given name (starts with, case-insensitive)")));
        resource(rest.addResource(), "ImagingStudy", List.of(
                sp("_id", Enumerations.SearchParamType.TOKEN, "Logical id"),
                sp("patient", Enumerations.SearchParamType.REFERENCE, "Patient id or Patient/<id>"),
                sp("subject", Enumerations.SearchParamType.REFERENCE, "Patient/<id>"),
                sp("identifier", Enumerations.SearchParamType.TOKEN, FhirService.DICOM_UID_SYSTEM + "|urn:oid:<StudyInstanceUID> or " + FhirService.ACCESSION_SYSTEM + "|<accession>")));
        resource(rest.addResource(), "DiagnosticReport", List.of(
                sp("_id", Enumerations.SearchParamType.TOKEN, "Logical id"),
                sp("patient", Enumerations.SearchParamType.REFERENCE, "Patient id or Patient/<id>"),
                sp("subject", Enumerations.SearchParamType.REFERENCE, "Patient/<id>"),
                sp("status", Enumerations.SearchParamType.TOKEN, "Only 'final' reports are exposed")));
        return cs;
    }

    private record Sp(String name, Enumerations.SearchParamType type, String doc) { }
    private static Sp sp(String n, Enumerations.SearchParamType t, String d) { return new Sp(n, t, d); }

    private static void resource(CapabilityStatementRestResourceComponent r, String type, List<Sp> params) {
        r.setType(type).setProfile("http://hl7.org/fhir/StructureDefinition/" + type);
        r.addInteraction().setCode(CapabilityStatement.TypeRestfulInteraction.READ);
        r.addInteraction().setCode(CapabilityStatement.TypeRestfulInteraction.SEARCHTYPE);
        r.setVersioning(CapabilityStatement.ResourceVersionPolicy.NOVERSION).setReadHistory(false).setUpdateCreate(false)
                .setConditionalCreate(false).setConditionalUpdate(false).setConditionalDelete(CapabilityStatement.ConditionalDeleteStatus.NOTSUPPORTED);
        for (Sp p : params) r.addSearchParam().setName(p.name()).setType(p.type()).setDocumentation(p.doc());
    }
}
