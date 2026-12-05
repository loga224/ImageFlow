package com.imageflow.patients;

import com.imageflow.audit.AuditService;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import com.imageflow.shared.ApiException;
import com.imageflow.shared.PageResult;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Past;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Fictional patient registry (FR-PAT). Identifiers are unique per issuer and matched exactly. */
@RestController
@RequestMapping("/api/v1/patients")
public class PatientController {

    static final String ID = "^[A-Za-z0-9._-]{1,64}$";
    static final String NAME = "^[A-Za-z][A-Za-z '\\-]{0,63}$";

    public record CreatePatient(
            @NotBlank @Pattern(regexp = ID, message = "letters, digits, '.', '_' or '-' only (max 64)") String identifier,
            @Pattern(regexp = ID, message = "letters, digits, '.', '_' or '-' only (max 64)") String issuer,
            @NotBlank @Pattern(regexp = NAME, message = "letters, spaces, apostrophes and hyphens only") String familyName,
            @NotBlank @Pattern(regexp = NAME, message = "letters, spaces, apostrophes and hyphens only") String givenName,
            @NotNull @Past(message = "must be in the past") LocalDate birthDate,
            @NotBlank @Pattern(regexp = "^[MFOU]$", message = "must be M, F, O or U") String sex) { }

    public record UpdatePatient(
            @Pattern(regexp = NAME, message = "letters, spaces, apostrophes and hyphens only") String familyName,
            @Pattern(regexp = NAME, message = "letters, spaces, apostrophes and hyphens only") String givenName,
            @Past LocalDate birthDate,
            @Pattern(regexp = "^[MFOU]$") String sex,
            @NotBlank @Size(min = 10, max = 500, message = "reason must be 10-500 characters") String reason) { }

    private final JdbcClient jdbc;
    private final AccessPolicy policy;
    private final AuditService audit;

    public PatientController(JdbcClient jdbc, AccessPolicy policy, AuditService audit) { this.jdbc = jdbc; this.policy = policy; this.audit = audit; }

    static final String SELECT = "SELECT p.id, p.family_name, p.given_name, p.birth_date, p.sex, p.created_at, i.value AS identifier, i.issuer,"
            + " (SELECT count(*) FROM imaging_order o WHERE o.patient_id = p.id) AS order_count,"
            + " (SELECT max(s.last_received_at) FROM study_ref s JOIN imaging_order o ON o.order_number = s.order_number WHERE o.patient_id = p.id AND s.identity_state='MATCHED') AS last_study_at"
            + " FROM patient p JOIN patient_identifier i ON i.patient_id = p.id ";

    @GetMapping
    public PageResult<Map<String, Object>> search(@RequestParam(required = false) String q, @RequestParam(required = false) Integer page,
                                                  @RequestParam(required = false) Integer size) {
        AppUser u = AccessPolicy.current();
        int sz = PageResult.size(size), pg = PageResult.page(page);
        StringBuilder where = new StringBuilder("WHERE 1=1");
        List<Object> args = new ArrayList<>();
        if (q != null && !q.isBlank()) {
            String t = q.trim();
            if (t.length() > 64) throw ApiException.badRequest("validation", "search text too long");
            where.append(" AND (i.value = ? OR lower(p.family_name) LIKE ? OR lower(p.given_name) LIKE ? OR lower(p.family_name || ', ' || p.given_name) LIKE ?)");
            String like = com.imageflow.shared.Sql.likePrefix(t);
            args.add(t); args.add(like); args.add(like); args.add(like);
        }
        if (u.is(AppUser.Role.REFERRING_DOCTOR)) {
            where.append(" AND EXISTS (SELECT 1 FROM imaging_order o WHERE o.patient_id = p.id AND o.requesting_user_id = ?)");
            args.add(u.id());
        }
        long total = jdbc.sql("SELECT count(*) FROM patient p JOIN patient_identifier i ON i.patient_id = p.id " + where).params(args).query(Long.class).single();
        List<Object> pageArgs = new ArrayList<>(args); pageArgs.add(sz); pageArgs.add(pg * sz);
        var items = jdbc.sql(SELECT + where + " ORDER BY p.family_name, p.given_name LIMIT ? OFFSET ?").params(pageArgs).query().listOfRows();
        return PageResult.of(items.stream().map(PatientController::view).toList(), pg, sz, total);
    }

    @PostMapping
    @Transactional
    public ResponseEntity<Map<String, Object>> create(@Valid @RequestBody CreatePatient b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN, AppUser.Role.TECHNICIAN);
        String issuer = b.issuer() == null || b.issuer().isBlank() ? "IMAGEFLOW-DEMO" : b.issuer().trim();
        if (jdbc.sql("SELECT count(*) FROM patient_identifier WHERE issuer = ? AND value = ?").param(issuer).param(b.identifier()).query(Long.class).single() > 0)
            throw ApiException.conflict("duplicate-identifier", b.identifier() + " is already registered at " + issuer + ".");
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO patient(id, family_name, given_name, birth_date, sex, created_by) VALUES (?,?,?,?,?,?)")
                .param(id).param(b.familyName().trim()).param(b.givenName().trim()).param(b.birthDate()).param(b.sex()).param(u.id()).update();
        jdbc.sql("INSERT INTO patient_identifier(id, patient_id, issuer, value) VALUES (?,?,?,?)").param(UUID.randomUUID()).param(id).param(issuer).param(b.identifier()).update();
        audit.record(u.username(), u.role().name(), "PATIENT_REGISTERED", "PATIENT", id.toString(), "SUCCESS", null);
        return ResponseEntity.status(HttpStatus.CREATED).body(get(id));
    }

    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable UUID id) {
        AppUser u = AccessPolicy.current();
        if (!policy.canSeePatient(u, id)) throw ApiException.notFound("Patient");
        var row = jdbc.sql(SELECT + "WHERE p.id = ?").param(id).query().listOfRows();
        if (row.isEmpty()) throw ApiException.notFound("Patient");
        Map<String, Object> p = view(row.get(0));
        p.put("version", jdbc.sql("SELECT version FROM patient WHERE id = ?").param(id).query(Integer.class).single());
        return p;
    }

    @PatchMapping("/{id}")
    @Transactional
    public Map<String, Object> update(@PathVariable UUID id, @Valid @RequestBody UpdatePatient b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN, AppUser.Role.TECHNICIAN);
        int n = jdbc.sql("UPDATE patient SET family_name = COALESCE(?, family_name), given_name = COALESCE(?, given_name), birth_date = COALESCE(?, birth_date),"
                        + " sex = COALESCE(?, sex), updated_at = now(), version = version + 1 WHERE id = ?")
                .param(b.familyName()).param(b.givenName()).param(b.birthDate()).param(b.sex()).param(id).update();
        if (n == 0) throw ApiException.notFound("Patient");
        List<String> fields = new ArrayList<>();
        if (b.familyName() != null) fields.add("familyName");
        if (b.givenName() != null) fields.add("givenName");
        if (b.birthDate() != null) fields.add("birthDate");
        if (b.sex() != null) fields.add("sex");
        // field names only (no demographic values) + reason; studies are never re-linked automatically by an edit
        audit.record(u.username(), u.role().name(), "PATIENT_UPDATED", "PATIENT", id.toString(), "SUCCESS", "fields=" + fields + "; reason=" + b.reason());
        return get(id);
    }

    static Map<String, Object> view(Map<String, Object> r) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", r.get("id")); m.put("identifier", r.get("identifier")); m.put("issuer", r.get("issuer"));
        m.put("familyName", r.get("family_name")); m.put("givenName", r.get("given_name"));
        m.put("birthDate", String.valueOf(r.get("birth_date"))); m.put("sex", String.valueOf(r.get("sex")).trim());
        m.put("orderCount", r.get("order_count")); m.put("lastStudyAt", r.get("last_study_at")); m.put("createdAt", r.get("created_at"));
        return m;
    }
}
