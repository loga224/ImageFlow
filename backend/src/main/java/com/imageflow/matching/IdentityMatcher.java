package com.imageflow.matching;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.function.Predicate;

/**
 * Deterministic identity rules R0-R11 (docs/requirements/PATIENT_IDENTITY_RULES.md). Pure function: no I/O.
 * Names, birth date and sex are only used to DETECT conflicts, never to create a match.
 */
public final class IdentityMatcher {

    public enum Outcome { MATCHED, UNMATCHED, CONFLICT }

    public record DicomIdentity(String patientId, String issuer, String accession, String patientName, String birthDate,
                                String sex, Set<String> modalities, boolean intraStudyInconsistent, String collisionReason) { }

    public record Patient(String key, String identifier, String issuer, String familyName, String givenName, String birthDate, String sex) { }

    public record Order(String orderNumber, String accession, String patientKey, String modality, String status) { }

    public interface Registry {
        List<Patient> findByIdentifier(String identifier, String issuer);
        Optional<Order> findOrderByAccession(String accession);
    }

    public record Decision(Outcome outcome, String reason, String patientKey, String orderNumber, Map<String, String> ruleResults, List<String> warnings) { }

    private final Registry registry;

    public IdentityMatcher(Registry registry) { this.registry = registry; }

    /** @param orderLinkedElsewhere true if the order is already linked to a different study */
    public Decision evaluate(DicomIdentity d, Predicate<String> orderLinkedElsewhere) {
        Map<String, String> r = new LinkedHashMap<>();
        List<String> warnings = new ArrayList<>();
        if (d.collisionReason() != null) return done(Outcome.CONFLICT, d.collisionReason(), null, null, r, "R0", warnings);
        r.put("R0", "pass");
        if (d.intraStudyInconsistent()) return done(Outcome.CONFLICT, "INTRA_STUDY_INCONSISTENCY", null, null, r, "R1", warnings);
        r.put("R1", "pass");
        String pid = norm(d.patientId()), issuer = norm(d.issuer()), acc = norm(d.accession());
        if (pid.isEmpty()) return done(Outcome.UNMATCHED, "MISSING_PATIENT_ID", null, null, r, "R2", warnings);
        r.put("R2", "pass");
        if (issuer.isEmpty()) return done(Outcome.UNMATCHED, "MISSING_ISSUER", null, null, r, "R3", warnings);
        r.put("R3", "pass");
        List<Patient> found = registry.findByIdentifier(pid, issuer);
        if (found.isEmpty()) return done(Outcome.UNMATCHED, "UNKNOWN_PATIENT", null, null, r, "R4", warnings);
        if (found.size() > 1) return done(Outcome.CONFLICT, "DUPLICATE_PATIENT_IDENTIFIER", null, null, r, "R4", warnings);
        r.put("R4", "pass");
        Patient p = found.get(0);
        String demo = demographicConflict(d, p, warnings);
        if (demo != null) { r.put("R5", "fail:" + demo); return new Decision(Outcome.CONFLICT, "DEMOGRAPHIC_MISMATCH", p.key(), null, r, warnings); }
        r.put("R5", "pass");
        if (acc.isEmpty()) return done(Outcome.UNMATCHED, "MISSING_ACCESSION", p.key(), null, r, "R6", warnings);
        r.put("R6", "pass");
        Optional<Order> o = registry.findOrderByAccession(acc);
        if (o.isEmpty()) return done(Outcome.UNMATCHED, "UNKNOWN_ACCESSION", p.key(), null, r, "R7", warnings);
        r.put("R7", "pass");
        Order order = o.get();
        if (!order.patientKey().equals(p.key())) return done(Outcome.CONFLICT, "ACCESSION_PATIENT_MISMATCH", p.key(), order.orderNumber(), r, "R8", warnings);
        r.put("R8", "pass");
        if ("CANCELLED".equals(order.status())) return done(Outcome.CONFLICT, "ORDER_CANCELLED", p.key(), order.orderNumber(), r, "R9", warnings);
        if (orderLinkedElsewhere.test(order.orderNumber())) return done(Outcome.CONFLICT, "ORDER_ALREADY_LINKED", p.key(), order.orderNumber(), r, "R9", warnings);
        r.put("R9", "pass");
        if (d.modalities() == null || !d.modalities().contains(order.modality()))
            return done(Outcome.CONFLICT, "MODALITY_MISMATCH", p.key(), order.orderNumber(), r, "R10", warnings);
        r.put("R10", "pass");
        r.put("R11", "pass");
        return new Decision(Outcome.MATCHED, null, p.key(), order.orderNumber(), r, warnings);
    }

    private static Decision done(Outcome o, String reason, String pk, String on, Map<String, String> r, String rule, List<String> w) {
        r.put(rule, "fail:" + reason);
        return new Decision(o, reason, pk, on, r, w);
    }

    /** N-1: only DICOM trailing-space padding is removed; comparison is case-sensitive. */
    static String norm(String v) { return v == null ? "" : v.replaceAll(" +$", ""); }

    private static String demographicConflict(DicomIdentity d, Patient p, List<String> warnings) {
        String name = d.patientName() == null ? "" : d.patientName().trim();
        if (name.isEmpty()) warnings.add("DEMOGRAPHICS_ABSENT:name");
        else {
            String[] parts = name.split("\\^", -1);
            String fam = up(parts[0]), giv = parts.length > 1 ? up(parts[1]) : "";
            if (!fam.equals(up(p.familyName())) || !giv.equals(up(p.givenName()))) return "name";
        }
        String dob = d.birthDate() == null ? "" : d.birthDate().trim();
        if (dob.isEmpty()) warnings.add("DEMOGRAPHICS_ABSENT:birthDate");
        else if (!dob.matches("\\d{8}") || !dob.equals(p.birthDate().replace("-", ""))) return dob.matches("\\d{8}") ? "birthDate" : "birthDate:INVALID_DATE";
        String sex = d.sex() == null ? "" : d.sex().trim();
        if (sex.isEmpty()) warnings.add("DEMOGRAPHICS_ABSENT:sex");
        else if ("U".equals(p.sex())) warnings.add("REGISTERED_SEX_UNKNOWN");
        else if (!sex.equalsIgnoreCase(p.sex())) return "sex";
        return null;
    }

    private static String up(String s) { return s == null ? "" : s.trim().replaceAll("\\s+", " ").toUpperCase(Locale.ROOT); }
}
