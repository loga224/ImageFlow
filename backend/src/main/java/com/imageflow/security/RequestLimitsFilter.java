package com.imageflow.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

/**
 * Rejects oversized request bodies before they are parsed (the backend runs with a small heap; JSON bodies are read fully
 * by the parser). All ImageFlow write requests are small JSON documents; there is no file upload.
 * Bodies must declare a Content-Length (browsers and the simulator always do), so chunked uploads cannot bypass the limit.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestLimitsFilter extends OncePerRequestFilter {

    public static final long MAX_BODY_BYTES = 2L * 1024 * 1024;

    @Override
    protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
        long len = req.getContentLengthLong();
        String te = req.getHeader("Transfer-Encoding");
        if (len > MAX_BODY_BYTES) { reject(res, 413, "Request body too large"); return; }
        if (len < 0 && te != null && !te.equalsIgnoreCase("identity")) { reject(res, 411, "Content-Length required"); return; }
        res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=(), usb=()");
        res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
        res.setHeader("X-Permitted-Cross-Domain-Policies", "none");
        chain.doFilter(req, res);
    }

    private static void reject(HttpServletResponse res, int status, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/problem+json");
        res.getWriter().write("{\"status\":" + status + ",\"detail\":\"" + detail + "\",\"code\":\"request-rejected\"}");
    }
}
