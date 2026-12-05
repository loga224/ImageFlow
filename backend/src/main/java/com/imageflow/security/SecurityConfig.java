package com.imageflow.security;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.factory.PasswordEncoderFactories;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.security.web.authentication.www.BasicAuthenticationFilter;
import org.springframework.security.web.context.HttpSessionSecurityContextRepository;
import org.springframework.security.web.context.SecurityContextRepository;
import org.springframework.security.web.csrf.CookieCsrfTokenRepository;
import org.springframework.security.web.csrf.CsrfToken;
import org.springframework.security.web.csrf.CsrfTokenRequestAttributeHandler;
import org.springframework.security.web.header.writers.ReferrerPolicyHeaderWriter;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;
import java.util.Map;

/**
 * Same-origin session-cookie authentication (D-015) with CSRF protection, deny-by-default authorization, and a
 * stateless API-key chain for the simulator. Object-level (study/patient/report) checks live in AccessPolicy.
 */
@Configuration
public class SecurityConfig {

    static final String APP_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
            + "font-src 'self' data:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";

    @Bean
    PasswordEncoder passwordEncoder() { return PasswordEncoderFactories.createDelegatingPasswordEncoder(); }

    @Bean
    AuthenticationManager authenticationManager(UserAccountService users, PasswordEncoder encoder) {
        DaoAuthenticationProvider p = new DaoAuthenticationProvider(users);
        p.setPasswordEncoder(encoder);
        return new ProviderManager(p);
    }

    @Bean
    SecurityContextRepository securityContextRepository() { return new HttpSessionSecurityContextRepository(); }

    @Bean
    SecurityFilterChain filterChain(HttpSecurity http, ApiKeyFilter apiKeyFilter, SecurityContextRepository repo, ObjectMapper json,
                                    org.springframework.jdbc.core.simple.JdbcClient jdbc) throws Exception {
        CookieCsrfTokenRepository csrfRepo = CookieCsrfTokenRepository.withHttpOnlyFalse();
        csrfRepo.setCookieCustomizer(c -> c.sameSite("Strict").path("/"));
        http
            .csrf(c -> c.csrfTokenRepository(csrfRepo).csrfTokenRequestHandler(new CsrfTokenRequestAttributeHandler())
                    .ignoringRequestMatchers("/api/v1/auth/login", "/api/v1/transmissions/**"))
            .addFilterAfter(new CsrfCookieFilter(), BasicAuthenticationFilter.class)
            .addFilterBefore(apiKeyFilter, UsernamePasswordAuthenticationFilter.class)
            .addFilterAfter(new SessionRevalidationFilter(jdbc), org.springframework.security.web.context.SecurityContextHolderFilter.class)
            .securityContext(s -> s.securityContextRepository(repo))
            .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.IF_REQUIRED).sessionFixation(f -> f.changeSessionId()))
            .authorizeHttpRequests(a -> a
                .requestMatchers("/api/v1/auth/login", "/api/v1/auth/csrf", "/actuator/health", "/ohif/manifest.json", "/ohif/assets/**").permitAll()
                .requestMatchers("/api/v1/transmissions/**").hasRole("SIMULATOR")
                .requestMatchers("/api/v1/users/**", "/api/v1/audit/**").hasRole("ADMIN")
                .requestMatchers("/api/v1/**", "/dicom-web/**", "/ohif/**", "/fhir", "/fhir/**").hasAnyRole("ADMIN", "TECHNICIAN", "RADIOLOGIST", "REFERRING_DOCTOR")
                .requestMatchers(HttpMethod.GET, "/**").permitAll()   // static SPA shell only; all data is behind /api, /dicom-web, /ohif
                .anyRequest().denyAll())
            .exceptionHandling(e -> e
                .authenticationEntryPoint((req, res, ex) -> {
                    if (isFhir(req)) writeOutcome(res, 401, "login", "Authentication required");
                    else writeProblem(res, json, 401, "unauthenticated", "Sign in to continue.");
                })
                .accessDeniedHandler((req, res, ex) -> {
                    if (isFhir(req)) writeOutcome(res, 403, "forbidden", "Not permitted");
                    else writeProblem(res, json, 403, "forbidden", "You do not have permission for this action.");
                }))
            .headers(h -> h
                .contentSecurityPolicy(csp -> csp.policyDirectives(APP_CSP))
                .frameOptions(f -> f.sameOrigin())
                .referrerPolicy(r -> r.policy(ReferrerPolicyHeaderWriter.ReferrerPolicy.SAME_ORIGIN)))
            .formLogin(f -> f.disable())
            .httpBasic(b -> b.disable())
            .logout(l -> l.disable());
        return http.build();
    }

    static void writeProblem(HttpServletResponse res, ObjectMapper json, int status, String code, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/problem+json");
        json.writeValue(res.getOutputStream(), Map.of("type", "urn:imageflow:problem:" + code, "status", status, "detail", detail, "code", code));
    }

    static boolean isFhir(HttpServletRequest req) {
        String p = req.getRequestURI();
        return p.equals("/fhir") || p.startsWith("/fhir/");
    }

    static void writeOutcome(HttpServletResponse res, int status, String code, String detail) throws IOException {
        res.setStatus(status);
        res.setContentType("application/fhir+json;charset=UTF-8");
        res.getWriter().write(com.imageflow.fhir.FhirExceptionHandler.outcomeJson(code, detail));
    }

    /** Ensures the XSRF-TOKEN cookie is issued so the SPA can echo it in X-XSRF-TOKEN. */
    static final class CsrfCookieFilter extends OncePerRequestFilter {
        @Override
        protected void doFilterInternal(HttpServletRequest req, HttpServletResponse res, FilterChain chain) throws ServletException, IOException {
            CsrfToken token = (CsrfToken) req.getAttribute(CsrfToken.class.getName());
            if (token != null) token.getToken();
            chain.doFilter(req, res);
        }
    }
}
