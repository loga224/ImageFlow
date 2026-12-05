package com.imageflow.security;

import com.imageflow.shared.ApiException;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;

import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Central object-level authorization (SECURITY_DESIGN §2). Lists and detail views use the same rules.
 * Denials are reported as 404 (no existence oracle, D-022).
 */
@Component
public class AccessPolicy {

    public static final Set<String> TECH_PREVIEW_STATES = Set.of("RECEIVING", "AWAITING_VERIFICATION", "VERIFIED_COMPLETE", "INCOMPLETE");

    private final JdbcClient jdbc;

    public AccessPolicy(JdbcClient jdbc) { this.jdbc = jdbc; }

    public static AppUser current() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a != null && a.getPrincipal() instanceof AppUser u) return u;
        throw new ApiException(org.springframework.http.HttpStatus.UNAUTHORIZED, "unauthenticated", "Sign in to continue.");
    }

    public static void require(AppUser u, AppUser.Role... roles) {
        for (AppUser.Role r : roles) if (u.role() == r) return;
        throw ApiException.forbidden("Your role does not permit this action.");
    }

    /** Requesting doctor of the order linked to a study (null when not linked). */
    public UUID requesterOf(String orderNumber) {
        if (orderNumber == null) return null;
        return jdbc.sql("SELECT requesting_user_id FROM imaging_order WHERE order_number = ?").param(orderNumber).query(UUID.class).optional().orElse(null);
    }

    /** Can the user see the study's metadata (worklists, details)? */
    public boolean canSeeStudy(AppUser u, Map<String, Object> s) {
        boolean matched = "MATCHED".equals(s.get("identity_state"));
        boolean verified = "VERIFIED_COMPLETE".equals(s.get("completeness_state"));
        return switch (u.role()) {
            case ADMIN, TECHNICIAN -> true;
            case RADIOLOGIST -> matched && verified;
            case REFERRING_DOCTOR -> matched && u.id().equals(requesterOf((String) s.get("order_number")));
        };
    }

    /** Can the user retrieve the study's images (gateway)? Technicians may preview matched, not-yet-verified studies (with a UI warning). */
    public boolean canViewImages(AppUser u, Map<String, Object> s) {
        boolean matched = "MATCHED".equals(s.get("identity_state"));
        String completeness = (String) s.get("completeness_state");
        boolean verified = "VERIFIED_COMPLETE".equals(completeness);
        return switch (u.role()) {
            case ADMIN -> false;
            case TECHNICIAN -> matched && TECH_PREVIEW_STATES.contains(completeness);
            case RADIOLOGIST -> matched && verified;
            case REFERRING_DOCTOR -> matched && verified && u.id().equals(requesterOf((String) s.get("order_number")));
        };
    }

    public Optional<Map<String, Object>> studyByOrthancId(String id) {
        return jdbc.sql("SELECT * FROM study_ref WHERE orthanc_study_id = ?").param(id).query().listOfRows().stream().findFirst();
    }

    /** Resolves a Study Instance UID to exactly one study; collisions resolve to nothing (never guess). */
    public Optional<Map<String, Object>> studyByUid(String uid) {
        var rows = jdbc.sql("SELECT * FROM study_ref WHERE study_uid = ?").param(uid).query().listOfRows();
        return rows.size() == 1 ? Optional.of(rows.get(0)) : Optional.empty();
    }

    /** Patients visible to the user (referring doctors: only patients with their orders). */
    public boolean canSeePatient(AppUser u, UUID patientId) {
        if (u.role() != AppUser.Role.REFERRING_DOCTOR) return true;
        return jdbc.sql("SELECT count(*) FROM imaging_order WHERE patient_id = ? AND requesting_user_id = ?").param(patientId).param(u.id()).query(Long.class).single() > 0;
    }
}
