package com.imageflow.fhir;

import com.imageflow.security.AppUser;
import org.hl7.fhir.r4.model.Attachment;
import org.hl7.fhir.r4.model.CodeableConcept;
import org.hl7.fhir.r4.model.Coding;
import org.hl7.fhir.r4.model.DateTimeType;
import org.hl7.fhir.r4.model.DateType;
import org.hl7.fhir.r4.model.DiagnosticReport;
import org.hl7.fhir.r4.model.Enumerations.AdministrativeGender;
import org.hl7.fhir.r4.model.HumanName;
import org.hl7.fhir.r4.model.Identifier;
import org.hl7.fhir.r4.model.ImagingStudy;
import org.hl7.fhir.r4.model.InstantType;
import org.hl7.fhir.r4.model.Narrative;
import org.hl7.fhir.r4.model.Patient;
import org.hl7.fhir.r4.model.Reference;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * Maps ImageFlow records to FHIR R4 resources and applies exactly the same visibility rules as the application
 * (AccessPolicy). Visibility is applied in SQL so that search totals and paging never reveal hidden records.
 *
 * Exposed scope:
 *  - Patient: registered patients the user may see (referring doctors: only patients with their own orders).
 *  - ImagingStudy: only studies that are MATCHED to an order AND VERIFIED_COMPLETE (status "available"); unmatched,
 *    conflicting, incomplete or rejected studies are never exposed.
 *  - DiagnosticReport: only FINAL reports, only for radiologists and the requesting doctor (as in the application).
 */
@Service
public class FhirService {

    public static final String PATIENT_ID_SYSTEM_PREFIX = "urn:imageflow:patient-id:";   // + issuer (assigning authority)
    public static final String ACCESSION_SYSTEM = "urn:imageflow:accession";
    public static final String ORDER_SYSTEM = "urn:imageflow:order";
    public static final String DICOM_UID_SYSTEM = "urn:dicom:uid";
    static final String DCM = "http://dicom.nema.org/resources/ontology/DCM";
    static final String V2_0203 = "http://terminology.hl7.org/CodeSystem/v2-0203";
    static final String V2_0074 = "http://terminology.hl7.org/CodeSystem/v2-0074";
    static final String LOINC = "http://loinc.org";

    public record Result<T>(List<T> items, long total) { }

    /** Parsed token search value: system may be null (any system) or "" (no system). */
    public record Token(String system, String value) {
        static Token parse(String raw) {
            if (raw == null || raw.isBlank()) throw FhirException.invalid("Empty token parameter");
            if (raw.length() > 200) throw FhirException.invalid("Token parameter too long");
            int bar = raw.indexOf('|');
            if (bar < 0) return new Token(null, raw);
            return new Token(raw.substring(0, bar), raw.substring(bar + 1));
        }
    }

    private final JdbcClient jdbc;

    public FhirService(JdbcClient jdbc) { this.jdbc = jdbc; }

    // ================================================================== Patient
    static final String P_SELECT = "SELECT p.id, p.family_name, p.given_name, p.birth_date, p.sex, p.updated_at, i.value AS identifier, i.issuer"
            + " FROM patient p JOIN patient_identifier i ON i.patient_id = p.id ";

    public Result<Patient> searchPatients(AppUser u, String id, Token identifier, String family, String name, int count, int offset) {
        StringBuilder w = new StringBuilder("WHERE 1=1");
        List<Object> a = new ArrayList<>();
        if (id != null) { UUID x = uuid(id); if (x == null) return new Result<>(List.of(), 0); w.append(" AND p.id = ?"); a.add(x); }
        if (identifier != null) {
            w.append(" AND i.value = ?"); a.add(identifier.value());
            if (identifier.system() != null) {
                if (!identifier.system().startsWith(PATIENT_ID_SYSTEM_PREFIX)) return new Result<>(List.of(), 0);
                w.append(" AND i.issuer = ?"); a.add(identifier.system().substring(PATIENT_ID_SYSTEM_PREFIX.length()));
            }
        }
        if (family != null) { w.append(" AND lower(p.family_name) LIKE ? ESCAPE '\\'"); a.add(prefix(family)); }
        if (name != null) { w.append(" AND (lower(p.family_name) LIKE ? ESCAPE '\\' OR lower(p.given_name) LIKE ? ESCAPE '\\')"); a.add(prefix(name)); a.add(prefix(name)); }
        if (u.is(AppUser.Role.REFERRING_DOCTOR)) {
            w.append(" AND EXISTS (SELECT 1 FROM imaging_order o WHERE o.patient_id = p.id AND o.requesting_user_id = ?)");
            a.add(u.id());
        }
        long total = jdbc.sql("SELECT count(*) FROM patient p JOIN patient_identifier i ON i.patient_id = p.id " + w).params(a).query(Long.class).single();
        List<Object> pa = new ArrayList<>(a); pa.add(count); pa.add(offset);
        var rows = jdbc.sql(P_SELECT + w + " ORDER BY p.family_name, p.given_name, p.id LIMIT ? OFFSET ?").params(pa).query().listOfRows();
        return new Result<>(rows.stream().map(FhirService::patient).toList(), total);
    }

    public Patient readPatient(AppUser u, String id) {
        var r = searchPatients(u, id, null, null, null, 1, 0);
        if (r.items().isEmpty()) throw FhirException.notFound("Patient", id);
        return r.items().get(0);
    }

    static Patient patient(Map<String, Object> r) {
        Patient p = new Patient();
        p.setId(r.get("id").toString());
        p.getMeta().setLastUpdated(date(r.get("updated_at")));
        String issuer = (String) r.get("issuer");
        Identifier id = p.addIdentifier().setUse(Identifier.IdentifierUse.USUAL).setSystem(PATIENT_ID_SYSTEM_PREFIX + issuer).setValue((String) r.get("identifier"));
        id.setType(new CodeableConcept(new Coding(V2_0203, "MR", "Medical record number")));
        id.getAssigner().setDisplay(issuer);
        p.setActive(true);
        p.addName().setUse(HumanName.NameUse.OFFICIAL).setFamily((String) r.get("family_name")).addGiven((String) r.get("given_name"));
        p.setGender(switch (String.valueOf(r.get("sex")).trim()) {
            case "M" -> AdministrativeGender.MALE;
            case "F" -> AdministrativeGender.FEMALE;
            case "O" -> AdministrativeGender.OTHER;
            default -> AdministrativeGender.UNKNOWN;
        });
        p.setBirthDateElement(new DateType(r.get("birth_date").toString()));
        p.setText(narrative("<p><b>" + esc(r.get("family_name") + ", " + r.get("given_name")) + "</b> (fictional)</p><p>Identifier: " + esc(r.get("identifier"))
                + " (" + esc(issuer) + ")</p><p>Born " + esc(r.get("birth_date")) + ", sex " + esc(String.valueOf(r.get("sex")).trim()) + "</p>"));
        return p;
    }

    // ================================================================== ImagingStudy
    static final String S_FROM = " FROM study_ref s JOIN imaging_order o ON o.order_number = s.order_number JOIN exam_type e ON e.code = o.exam_code"
            + " JOIN patient p ON p.id = o.patient_id ";
    static final String S_SELECT = "SELECT s.orthanc_study_id, s.study_uid, s.dicom_accession, s.study_description, s.modalities, s.study_date, s.study_time,"
            + " s.first_received_at, s.updated_at, o.order_number, o.accession_number, e.display AS exam, p.id AS patient_id, p.family_name, p.given_name" + S_FROM;
    /** Only matched, verified-complete studies are ever represented (never incomplete or conflicting ones). */
    static final String S_EXPOSED = "WHERE s.identity_state = 'MATCHED' AND s.completeness_state = 'VERIFIED_COMPLETE'";

    public Result<ImagingStudy> searchStudies(AppUser u, String id, String patientId, Token identifier, int count, int offset) {
        StringBuilder w = new StringBuilder(S_EXPOSED);
        List<Object> a = new ArrayList<>();
        if (id != null) { w.append(" AND s.orthanc_study_id = ?"); a.add(id); }
        if (patientId != null) { UUID x = uuid(patientId); if (x == null) return new Result<>(List.of(), 0); w.append(" AND p.id = ?"); a.add(x); }
        if (identifier != null) {
            String sys = identifier.system(), v = identifier.value();
            String uid = v.startsWith("urn:oid:") ? v.substring(8) : v;
            if (sys == null) { w.append(" AND (s.study_uid = ? OR o.accession_number = ?)"); a.add(uid); a.add(v); }
            else if (DICOM_UID_SYSTEM.equals(sys)) { w.append(" AND s.study_uid = ?"); a.add(uid); }
            else if (ACCESSION_SYSTEM.equals(sys)) { w.append(" AND o.accession_number = ?"); a.add(v); }
            else return new Result<>(List.of(), 0);
        }
        roleFilter(u, w, a, false);
        long total = jdbc.sql("SELECT count(*)" + S_FROM + w).params(a).query(Long.class).single();
        List<Object> pa = new ArrayList<>(a); pa.add(count); pa.add(offset);
        var rows = jdbc.sql(S_SELECT + w + " ORDER BY s.first_received_at DESC, s.orthanc_study_id LIMIT ? OFFSET ?").params(pa).query().listOfRows();
        return new Result<>(rows.stream().map(this::study).toList(), total);
    }

    public ImagingStudy readStudy(AppUser u, String id) {
        var r = searchStudies(u, id, null, null, 1, 0);
        if (r.items().isEmpty()) throw FhirException.notFound("ImagingStudy", id);
        return r.items().get(0);
    }

    ImagingStudy study(Map<String, Object> r) {
        String sid = (String) r.get("orthanc_study_id");
        ImagingStudy st = new ImagingStudy();
        st.setId(sid);
        st.getMeta().setLastUpdated(date(r.get("updated_at")));
        st.addIdentifier().setSystem(DICOM_UID_SYSTEM).setValue("urn:oid:" + r.get("study_uid"));
        Identifier acc = st.addIdentifier().setSystem(ACCESSION_SYSTEM).setValue((String) r.get("accession_number"));
        acc.setType(new CodeableConcept(new Coding(V2_0203, "ACSN", "Accession ID")));
        st.setStatus(ImagingStudy.ImagingStudyStatus.AVAILABLE);
        st.setSubject(new Reference("Patient/" + r.get("patient_id")).setDisplay(r.get("family_name") + ", " + r.get("given_name")));
        DateTimeType started = studyDate((String) r.get("study_date"));
        if (started != null) st.setStartedElement(started);
        st.setDescription(r.get("study_description") != null ? (String) r.get("study_description") : (String) r.get("exam"));

        // series and instances exactly as received in the PACS
        Map<String, ImagingStudy.ImagingStudySeriesComponent> series = new LinkedHashMap<>();
        var inst = jdbc.sql("SELECT series_uid, sop_uid, sop_class_uid, modality, series_number, instance_number FROM instance_ref WHERE orthanc_study_id = ?"
                + " ORDER BY series_number NULLS LAST, series_uid, instance_number NULLS LAST, sop_uid").param(sid).query().listOfRows();
        String studyModalities = (String) r.get("modalities");
        for (var i : inst) {
            ImagingStudy.ImagingStudySeriesComponent se = series.computeIfAbsent((String) i.get("series_uid"), k -> {
                ImagingStudy.ImagingStudySeriesComponent c = new ImagingStudy.ImagingStudySeriesComponent();
                c.setUid(k);
                if (i.get("series_number") != null) c.setNumber((Integer) i.get("series_number"));
                String m = i.get("modality") != null ? (String) i.get("modality") : (studyModalities != null && !studyModalities.contains(",") ? studyModalities : null);
                c.setModality(new Coding(DCM, m == null ? "OT" : m, null));
                return c;
            });
            ImagingStudy.ImagingStudySeriesInstanceComponent ic = se.addInstance();
            ic.setUid((String) i.get("sop_uid"));
            ic.setSopClass(new Coding("urn:ietf:rfc:3986", "urn:oid:" + (i.get("sop_class_uid") == null ? "1.2.840.10008.5.1.4.1.1.7" : i.get("sop_class_uid")), null));
            if (i.get("instance_number") != null) ic.setNumber((Integer) i.get("instance_number"));
        }
        for (var se : series.values()) { se.setNumberOfInstances(se.getInstance().size()); st.addSeries(se); }
        st.setNumberOfSeries(series.size());
        st.setNumberOfInstances(inst.size());
        series.values().stream().map(se -> se.getModality().getCode()).distinct().forEach(m -> st.addModality(new Coding(DCM, m, null)));
        st.setText(narrative("<p><b>" + esc(st.getDescription()) + "</b></p><p>Accession " + esc(r.get("accession_number")) + "; " + series.size()
                + " series, " + inst.size() + " instances; verified complete in the PACS</p>"));
        return st;
    }

    // ================================================================== DiagnosticReport
    static final String R_FROM = " FROM report r JOIN study_ref s ON s.orthanc_study_id = r.orthanc_study_id JOIN imaging_order o ON o.order_number = s.order_number"
            + " JOIN exam_type e ON e.code = o.exam_code JOIN patient p ON p.id = o.patient_id JOIN app_user a ON a.id = r.finalized_by ";
    static final String R_SELECT = "SELECT r.id, r.findings, r.impression, r.finalized_at, r.updated_at, s.orthanc_study_id, s.study_date, s.first_received_at,"
            + " o.order_number, e.display AS exam, p.id AS patient_id, p.family_name, p.given_name, a.display_name AS interpreter" + R_FROM;
    /** Drafts are never exposed; a final report always belongs to a matched, verified study. */
    static final String R_EXPOSED = "WHERE r.status = 'FINAL' AND s.identity_state = 'MATCHED' AND s.completeness_state = 'VERIFIED_COMPLETE'";

    public Result<DiagnosticReport> searchReports(AppUser u, String id, String patientId, String status, int count, int offset) {
        StringBuilder w = new StringBuilder(R_EXPOSED);
        List<Object> a = new ArrayList<>();
        if (status != null && !"final".equals(status)) return new Result<>(List.of(), 0);
        if (id != null) { UUID x = uuid(id); if (x == null) return new Result<>(List.of(), 0); w.append(" AND r.id = ?"); a.add(x); }
        if (patientId != null) { UUID x = uuid(patientId); if (x == null) return new Result<>(List.of(), 0); w.append(" AND p.id = ?"); a.add(x); }
        roleFilter(u, w, a, true);
        long total = jdbc.sql("SELECT count(*)" + R_FROM + w).params(a).query(Long.class).single();
        List<Object> pa = new ArrayList<>(a); pa.add(count); pa.add(offset);
        var rows = jdbc.sql(R_SELECT + w + " ORDER BY r.finalized_at DESC, r.id LIMIT ? OFFSET ?").params(pa).query().listOfRows();
        return new Result<>(rows.stream().map(FhirService::report).toList(), total);
    }

    public DiagnosticReport readReport(AppUser u, String id) {
        var r = searchReports(u, id, null, null, 1, 0);
        if (r.items().isEmpty()) throw FhirException.notFound("DiagnosticReport", id);
        return r.items().get(0);
    }

    static DiagnosticReport report(Map<String, Object> r) {
        DiagnosticReport d = new DiagnosticReport();
        d.setId(r.get("id").toString());
        d.getMeta().setLastUpdated(date(r.get("updated_at")));
        d.addIdentifier().setSystem(ORDER_SYSTEM).setValue((String) r.get("order_number"))
                .setType(new CodeableConcept(new Coding(V2_0203, "FILL", "Filler Identifier")));
        d.setStatus(DiagnosticReport.DiagnosticReportStatus.FINAL);
        d.addCategory(new CodeableConcept(new Coding(V2_0074, "RAD", "Radiology")));
        d.setCode(new CodeableConcept(new Coding(LOINC, "18748-4", "Diagnostic imaging study")).setText((String) r.get("exam")));
        d.setSubject(new Reference("Patient/" + r.get("patient_id")).setDisplay(r.get("family_name") + ", " + r.get("given_name")));
        d.addImagingStudy(new Reference("ImagingStudy/" + r.get("orthanc_study_id")));
        DateTimeType eff = studyDate((String) r.get("study_date"));
        d.setEffective(eff != null ? eff : new DateTimeType(date(r.get("first_received_at"))));
        d.setIssuedElement(new InstantType(date(r.get("finalized_at"))));
        d.addResultsInterpreter(new Reference().setDisplay((String) r.get("interpreter")));
        d.setConclusion((String) r.get("impression"));
        String text = "FINDINGS\n" + r.get("findings") + "\n\nIMPRESSION\n" + r.get("impression") + "\n\nDemonstration report - not a clinical diagnosis. Fictional data.";
        d.addPresentedForm(new Attachment().setContentType("text/plain; charset=utf-8").setLanguage("en").setTitle("Radiology report (demonstration)")
                .setData(text.getBytes(StandardCharsets.UTF_8)));
        d.setText(narrative("<p><b>Findings</b></p><p>" + esc(r.get("findings")) + "</p><p><b>Impression</b></p><p>" + esc(r.get("impression"))
                + "</p><p><i>Demonstration report - not a clinical diagnosis. Fictional data.</i></p>"));
        return d;
    }

    // ================================================================== shared
    /** Role visibility, mirroring AccessPolicy.canSeeStudy (studies) and ReportController (reports). */
    private static void roleFilter(AppUser u, StringBuilder w, List<Object> a, boolean reports) {
        switch (u.role()) {
            case ADMIN, TECHNICIAN -> { if (reports) w.append(" AND 1=0"); }   // reports are not visible to admin/technician in ImageFlow
            case RADIOLOGIST -> { }
            case REFERRING_DOCTOR -> { w.append(" AND o.requesting_user_id = ?"); a.add(u.id()); }
        }
    }

    static DateTimeType studyDate(String yyyymmdd) {
        if (yyyymmdd == null || !yyyymmdd.matches("\\d{8}")) return null;
        // DICOM StudyDate/Time carry no time zone; FHIR requires a zone when a time is given, so date precision is used.
        return new DateTimeType(yyyymmdd.substring(0, 4) + "-" + yyyymmdd.substring(4, 6) + "-" + yyyymmdd.substring(6));
    }

    static Date date(Object o) {
        if (o == null) return null;
        if (o instanceof Timestamp t) return new Date(t.getTime());
        if (o instanceof OffsetDateTime t) return Date.from(t.toInstant());
        if (o instanceof Instant t) return Date.from(t);
        if (o instanceof Date d) return d;
        return Date.from(OffsetDateTime.parse(o.toString()).toInstant());
    }

    static UUID uuid(String s) {
        try { return UUID.fromString(s); } catch (IllegalArgumentException e) { return null; }
    }

    private static String prefix(String s) {
        if (s.length() > 64) throw FhirException.invalid("Search string too long");
        return com.imageflow.shared.Sql.likePrefix(s);
    }

    static Narrative narrative(String xhtmlBody) {
        Narrative n = new Narrative();
        n.setStatus(Narrative.NarrativeStatus.GENERATED);
        n.setDivAsString("<div xmlns=\"http://www.w3.org/1999/xhtml\">" + xhtmlBody + "</div>");
        return n;
    }

    /** XML escaping for narrative text (user-entered report text can never inject markup). */
    static String esc(Object o) {
        String s = String.valueOf(o);
        StringBuilder b = new StringBuilder(s.length());
        for (char c : s.toCharArray()) {
            switch (c) {
                case '&' -> b.append("&amp;");
                case '<' -> b.append("&lt;");
                case '>' -> b.append("&gt;");
                case '"' -> b.append("&quot;");
                case '\'' -> b.append("&#39;");
                case '\n' -> b.append("<br/>");
                case '\r' -> { }
                default -> b.append(c < 0x20 && c != '\t' ? ' ' : c);
            }
        }
        return b.toString();
    }
}
