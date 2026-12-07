package com.imageflow.api;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationContext;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.ViewResolver;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Evidence + guard for three Spring Framework 6.2.x advisories that have no open-source fix on the 6.2 line
 * (fixed in 7.0.9; 6.2.20 is enterprise-only). Each test asserts that the vendor's precondition is absent from
 * ImageFlow, so the assessment "not reachable" fails loudly if a future change introduces the feature:
 *  - CVE-2026-47884 (GHSA-pc63-qcmh-9cmg): requires XsltView rendering.
 *  - CVE-2026-47890 (GHSA-j9f9-w8pj-32f8): requires sending view fragments over Server-Sent Events.
 *  - CVE-2026-59281 (GHSA-549f-4rpc-3rw9): requires an HTML-escaping Errors instance (EscapedErrors) rendered through
 *    the no-argument getFieldErrors()/getFieldError() accessors in a rendered view.
 */
class SpringAdvisoryGuardTest extends ApiTestBase {

    @Autowired ApplicationContext ctx;
    @Autowired @org.springframework.beans.factory.annotation.Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping handlers;

    /** CVE-2026-47884: no XSLT view or view resolver exists in the running application context. */
    @Test void noXsltViewRendering() {
        for (Map.Entry<String, ViewResolver> e : ctx.getBeansOfType(ViewResolver.class).entrySet())
            assertFalse(e.getValue().getClass().getName().contains("Xslt"), "XSLT view resolver present: " + e.getKey());
        assertTrue(ctx.getBeanNamesForType(org.springframework.web.servlet.view.xslt.XsltView.class).length == 0);
        // the framework error page's fixed view name "error" resolves to Boot's built-in (non-XSLT) error view
        org.springframework.web.servlet.View errorView = null;
        for (ViewResolver r : ctx.getBeansOfType(ViewResolver.class).values()) {
            try { errorView = r.resolveViewName("error", java.util.Locale.ROOT); } catch (Exception ignored) { }
            if (errorView != null) break;
        }
        if (errorView != null) assertFalse(errorView.getClass().getName().contains("Xslt"), errorView.getClass().getName());
        assertTrue(ctx.getBeanNamesForType(org.springframework.web.servlet.view.xslt.XsltViewResolver.class).length == 0);
    }

    /** CVE-2026-47890 and CVE-2026-47884: no handler streams SSE / fragments or renders a view chosen at runtime. */
    @Test void noSseNoFragmentsAndOnlyExplicitViewNames() {
        List<String> viewHandlers = new ArrayList<>();
        for (Map.Entry<?, HandlerMethod> e : handlers.getHandlerMethods().entrySet()) {
            HandlerMethod h = e.getValue();
            Class<?> rt = h.getReturnType().getParameterType();
            String name = h.getBeanType().getSimpleName() + "." + h.getMethod().getName();
            assertFalse(org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter.class.isAssignableFrom(rt), "SSE/streaming emitter: " + name);
            assertFalse(rt.getName().contains("Fragment") || rt.getName().contains("ServerSentEvent") || rt.getName().contains("Flux"), "fragments/SSE: " + name);
            if (org.springframework.web.servlet.ModelAndView.class.isAssignableFrom(rt)) {
                // only Spring Boot's HTML error page renders a ModelAndView, with the fixed view name "error"
                assertEquals("BasicErrorController.errorHtml", name, "unexpected ModelAndView rendering: " + name);
                continue;
            }
            boolean responseBody = h.hasMethodAnnotation(org.springframework.web.bind.annotation.ResponseBody.class)
                    || h.getBeanType().isAnnotationPresent(org.springframework.web.bind.annotation.RestController.class);
            if (rt == String.class && !responseBody) viewHandlers.add(name);
        }
        // the only view-returning handler is the SPA shell, and its view name is a fixed forward (never derived from the request)
        assertEquals(List.of("SpaController.index"), viewHandlers);
        assertEquals("forward:/index.html", new com.imageflow.web.SpaController().index());
    }

    /** CVE-2026-59281 and the two above: ImageFlow's own bytecode references none of the affected APIs. */
    @Test void noReferencesToAffectedApisInImageFlowCode() throws IOException {
        Path classes = Paths.get("target", "classes", "com", "imageflow");
        List<String> forbidden = List.of("org/springframework/web/servlet/support/RequestContext", "org/springframework/validation/support/EscapedErrors",
                "org/springframework/web/servlet/view/xslt/", "SseEmitter", "FragmentsRendering", "org/springframework/web/servlet/ModelAndView");
        List<String> hits = new ArrayList<>();
        int scanned = 0;
        try (Stream<Path> s = Files.walk(classes)) {
            for (Path p : s.filter(f -> f.toString().endsWith(".class")).toList()) {
                scanned++;
                String text = new String(Files.readAllBytes(p), StandardCharsets.ISO_8859_1);
                for (String f : forbidden) if (text.contains(f)) hits.add(classes.relativize(p) + " -> " + f);
            }
        }
        assertTrue(scanned > 50, "scan found too few classes (" + scanned + "): the guard would be vacuous");
        assertTrue(hits.isEmpty(), "affected Spring APIs referenced: " + hits);
    }

    /** Validation errors are returned as JSON with fixed messages: user input is never echoed (no reflected XSS surface). */
    @Test void validationErrorsNeverEchoInput() throws Exception {
        var tech = login("tech");
        String payload = "<script>alert(1)</script>";
        var body = call(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post("/api/v1/patients")
                .content("{\"identifier\":\"" + payload + "\",\"familyName\":\"" + payload + "\",\"givenName\":\"X\",\"birthDate\":\"1990-01-01\",\"sex\":\"F\"}"), tech, 400);
        assertFalse(body.toString().contains("<script>"), body.toString());
    }
}
