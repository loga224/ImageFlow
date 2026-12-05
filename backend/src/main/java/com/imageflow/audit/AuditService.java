package com.imageflow.audit;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * Append-only audit trail (FR-AUD). Called inside the business transaction; denials are recorded on their own.
 * Never records passwords, tokens, pixel data or full demographics.
 */
@Service
public class AuditService {

    private final JdbcClient jdbc;

    public AuditService(JdbcClient jdbc) { this.jdbc = jdbc; }

    public void record(String actor, String role, String action, String objectType, String objectId, String outcome, String detail) {
        jdbc.sql("INSERT INTO audit_event(actor, actor_role, action, object_type, object_id, outcome, detail, source_ip) VALUES (?,?,?,?,?,?,?,?)")
                .param(trim(actor, 64)).param(role).param(action).param(objectType).param(trim(objectId, 64)).param(outcome)
                .param(trim(detail, 400)).param(clientIp()).update();
    }

    private static String trim(String s, int n) { return s == null || s.length() <= n ? s : s.substring(0, n); }

    private static String clientIp() {
        if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes a) {
            HttpServletRequest r = a.getRequest();
            return r.getRemoteAddr();
        }
        return null;
    }
}
