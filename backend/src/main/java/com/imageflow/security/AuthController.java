package com.imageflow.security;

import com.imageflow.audit.AuditService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.DisabledException;
import org.springframework.security.authentication.LockedException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.core.context.SecurityContext;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

@RestController
@RequestMapping("/api/v1/auth")
public class AuthController {

    public record LoginRequest(@NotBlank @Size(max = 64) String username, @NotBlank @Size(max = 128) String password) { }

    private final AuthenticationManager authManager;
    private final SecurityContextRepository contextRepo;
    private final UserAccountService users;
    private final AuditService audit;
    private final LoginRateLimiter limiter;

    public AuthController(AuthenticationManager authManager, SecurityContextRepository contextRepo, UserAccountService users, AuditService audit,
                          LoginRateLimiter limiter) {
        this.authManager = authManager; this.contextRepo = contextRepo; this.users = users; this.audit = audit; this.limiter = limiter;
    }

    @GetMapping("/csrf")
    public Map<String, String> csrf(CsrfToken token) { return Map.of("headerName", token.getHeaderName(), "token", token.getToken()); }

    @PostMapping("/login")
    public ResponseEntity<?> login(@Valid @RequestBody LoginRequest body, HttpServletRequest req, HttpServletResponse res) {
        String client = req.getRemoteAddr();
        if (limiter.blocked(client)) {
            audit.record(body.username(), null, "LOGIN_FAILURE", "USER", null, "DENIED", "RATE_LIMITED");
            return problem(HttpStatus.TOO_MANY_REQUESTS, "too-many-attempts", "Too many failed sign-in attempts. Try again later.");
        }
        try {
            var auth = authManager.authenticate(UsernamePasswordAuthenticationToken.unauthenticated(body.username(), body.password()));
            AppUser u = (AppUser) auth.getPrincipal();
            users.recordSuccess(u.id());
            AppUser safe = u.withoutSecret();
            var authenticated = UsernamePasswordAuthenticationToken.authenticated(safe, null, safe.getAuthorities());
            HttpSession old = req.getSession(false);
            if (old != null) req.changeSessionId(); else req.getSession(true);
            SecurityContext ctx = SecurityContextHolder.createEmptyContext();
            ctx.setAuthentication(authenticated);
            SecurityContextHolder.setContext(ctx);
            contextRepo.saveContext(ctx, req, res);
            audit.record(safe.username(), safe.role().name(), "LOGIN_SUCCESS", "USER", safe.id().toString(), "SUCCESS", null);
            return ResponseEntity.ok(me(safe));
        } catch (LockedException e) {
            // same response as a wrong password: the lock state must not reveal which usernames exist
            limiter.failure(client);
            audit.record(body.username(), null, "LOGIN_FAILURE", "USER", null, "DENIED", "ACCOUNT_LOCKED");
            return badCredentials();
        } catch (DisabledException e) {
            limiter.failure(client);
            audit.record(body.username(), null, "LOGIN_FAILURE", "USER", null, "DENIED", "ACCOUNT_DISABLED");
            return badCredentials();
        } catch (BadCredentialsException e) {
            limiter.failure(client);
            users.recordFailure(body.username());
            audit.record(body.username(), null, "LOGIN_FAILURE", "USER", null, "DENIED", "BAD_CREDENTIALS");
            return badCredentials();
        } catch (AuthenticationException e) {
            limiter.failure(client);
            audit.record(body.username(), null, "LOGIN_FAILURE", "USER", null, "DENIED", e.getClass().getSimpleName());
            return badCredentials();
        }
    }

    static final String BAD_CREDENTIALS = "Username or password is incorrect, or the account is temporarily locked after repeated failures.";

    private static ResponseEntity<?> badCredentials() { return problem(HttpStatus.UNAUTHORIZED, "bad-credentials", BAD_CREDENTIALS); }

    @PostMapping("/logout")
    public ResponseEntity<Void> logout(HttpServletRequest req) {
        AppUser u = AccessPolicy.current();
        audit.record(u.username(), u.role().name(), "LOGOUT", "USER", u.id().toString(), "SUCCESS", null);
        HttpSession s = req.getSession(false);
        if (s != null) s.invalidate();
        SecurityContextHolder.clearContext();
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/me")
    public Map<String, Object> me() { return me(AccessPolicy.current()); }

    static Map<String, Object> me(AppUser u) {
        return Map.of("id", u.id(), "username", u.username(), "displayName", u.displayName(), "role", u.role().name());
    }

    private static ResponseEntity<?> problem(HttpStatus status, String code, String detail) {
        return ResponseEntity.status(status).header("Content-Type", "application/problem+json")
                .body(Map.of("type", "urn:imageflow:problem:" + code, "status", status.value(), "detail", detail, "code", code));
    }
}
