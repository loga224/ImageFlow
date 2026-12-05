package com.imageflow.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Re-checks the signed-in user against the database on every request: a disabled account or a changed role ends the
 * session immediately instead of at session expiry. (Not a bean: registered only inside the security filter chain.)
 */
public class SessionRevalidationFilter extends OncePerRequestFilter {

    private final JdbcClient jdbc;

    public SessionRevalidationFilter(JdbcClient jdbc) { this.jdbc = jdbc; }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a != null && a.getPrincipal() instanceof AppUser u) {
            var row = jdbc.sql("SELECT enabled, role FROM app_user WHERE id = ?").param(u.id()).query().listOfRows();
            boolean valid = !row.isEmpty() && Boolean.TRUE.equals(row.get(0).get("enabled")) && u.role().name().equals(row.get(0).get("role"));
            if (!valid) {
                HttpSession s = req.getSession(false);
                if (s != null) s.invalidate();
                SecurityContextHolder.clearContext();
            }
        }
        chain.doFilter(req, res);
    }
}
