package com.imageflow.users;

import com.imageflow.audit.AuditService;
import com.imageflow.security.AccessPolicy;
import com.imageflow.security.AppUser;
import com.imageflow.shared.ApiException;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Basic user management (ADMIN only, enforced in SecurityConfig and here). */
@RestController
@RequestMapping("/api/v1/users")
public class UserController {

    static final String ROLES = "^(ADMIN|TECHNICIAN|RADIOLOGIST|REFERRING_DOCTOR)$";

    public record CreateUser(@NotBlank @Pattern(regexp = "^[a-z0-9._-]{3,64}$", message = "3-64 lowercase letters, digits, '.', '_' or '-'") String username,
                             @NotBlank @Size(max = 128) String displayName, @NotBlank @Pattern(regexp = ROLES) String role,
                             @NotBlank @Size(min = 12, max = 128, message = "password must be at least 12 characters") String temporaryPassword) { }

    public record UpdateUser(@Size(max = 128) String displayName, @Pattern(regexp = ROLES) String role, Boolean enabled,
                             @Size(min = 12, max = 128, message = "password must be at least 12 characters") String newPassword) { }

    private final JdbcClient jdbc;
    private final PasswordEncoder encoder;
    private final AuditService audit;

    public UserController(JdbcClient jdbc, PasswordEncoder encoder, AuditService audit) { this.jdbc = jdbc; this.encoder = encoder; this.audit = audit; }

    @GetMapping
    public List<Map<String, Object>> list() {
        AccessPolicy.require(AccessPolicy.current(), AppUser.Role.ADMIN);
        return jdbc.sql("SELECT id, username, display_name, role, enabled, last_login_at, locked_until FROM app_user ORDER BY display_name").query().listOfRows();
    }

    @PostMapping
    @Transactional
    public ResponseEntity<Map<String, Object>> create(@Valid @RequestBody CreateUser b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN);
        if (jdbc.sql("SELECT count(*) FROM app_user WHERE lower(username) = lower(?)").param(b.username()).query(Long.class).single() > 0)
            throw ApiException.conflict("duplicate-username", "Username already exists.");
        UUID id = UUID.randomUUID();
        jdbc.sql("INSERT INTO app_user(id, username, display_name, password_hash, role) VALUES (?,?,?,?,?)")
                .param(id).param(b.username()).param(b.displayName()).param(encoder.encode(b.temporaryPassword())).param(b.role()).update();
        audit.record(u.username(), u.role().name(), "USER_CREATED", "USER", id.toString(), "SUCCESS", "role=" + b.role());
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }

    @PatchMapping("/{id}")
    @Transactional
    public Map<String, Object> update(@PathVariable UUID id, @Valid @RequestBody UpdateUser b) {
        AppUser u = AccessPolicy.current();
        AccessPolicy.require(u, AppUser.Role.ADMIN);
        if (u.id().equals(id) && (b.role() != null || Boolean.FALSE.equals(b.enabled())))
            throw ApiException.conflict("self-change", "You can't change your own role or disable your own account.");
        int n = jdbc.sql("UPDATE app_user SET display_name = COALESCE(?, display_name), role = COALESCE(?, role), enabled = COALESCE(?, enabled),"
                        + " password_hash = COALESCE(?, password_hash), failed_login_count = CASE WHEN ? THEN 0 ELSE failed_login_count END,"
                        + " locked_until = CASE WHEN ? THEN NULL ELSE locked_until END, updated_at = now() WHERE id = ?")
                .param(b.displayName()).param(b.role()).param(b.enabled()).param(b.newPassword() == null ? null : encoder.encode(b.newPassword()))
                .param(b.newPassword() != null).param(b.newPassword() != null).param(id).update();
        if (n == 0) throw ApiException.notFound("User");
        audit.record(u.username(), u.role().name(), "USER_UPDATED", "USER", id.toString(), "SUCCESS",
                (b.role() != null ? "role=" + b.role() + " " : "") + (b.enabled() != null ? "enabled=" + b.enabled() + " " : "") + (b.newPassword() != null ? "password-reset" : ""));
        return Map.of("id", id);
    }
}
