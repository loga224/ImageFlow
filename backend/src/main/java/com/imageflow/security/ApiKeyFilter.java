package com.imageflow.security;

import com.imageflow.config.AppProperties;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.List;

/** Authenticates the simulator service principal on /api/v1/transmissions/** (stateless, header X-ImageFlow-Api-Key). */
@Component
public class ApiKeyFilter extends OncePerRequestFilter {

    public static final String HEADER = "X-ImageFlow-Api-Key";
    private final byte[] expected;

    public ApiKeyFilter(AppProperties props) {
        String k = props.simulatorApiKey();
        this.expected = (k == null || k.length() < 16) ? null : k.getBytes(StandardCharsets.UTF_8);
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/v1/transmissions");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        String key = req.getHeader(HEADER);
        if (expected != null && key != null && MessageDigest.isEqual(expected, key.getBytes(StandardCharsets.UTF_8))) {
            var auth = new UsernamePasswordAuthenticationToken("simulator", null, List.of(new SimpleGrantedAuthority("ROLE_SIMULATOR")));
            SecurityContextHolder.getContext().setAuthentication(auth);
        }
        chain.doFilter(req, res);
    }
}
