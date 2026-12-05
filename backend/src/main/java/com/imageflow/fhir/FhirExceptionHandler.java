package com.imageflow.fhir;

import ca.uhn.fhir.context.FhirContext;
import com.imageflow.shared.ApiException;
import org.hl7.fhir.r4.model.OperationOutcome;
import org.hl7.fhir.r4.model.OperationOutcome.IssueType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

import java.util.UUID;

/** Errors from the FHIR API are returned as OperationOutcome (never stack traces, SQL or internal URLs). */
@RestControllerAdvice(assignableTypes = FhirController.class)
@Order(Ordered.HIGHEST_PRECEDENCE)
public class FhirExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(FhirExceptionHandler.class);
    private final FhirContext ctx;

    public FhirExceptionHandler(FhirContext ctx) { this.ctx = ctx; }

    @ExceptionHandler(FhirException.class)
    ResponseEntity<String> fhir(FhirException e) { return outcome(ctx, e.status(), e.issue(), e.getMessage()); }

    @ExceptionHandler(ApiException.class)
    ResponseEntity<String> api(ApiException e) {
        IssueType t = switch (e.status()) {
            case UNAUTHORIZED -> IssueType.LOGIN;
            case FORBIDDEN -> IssueType.FORBIDDEN;
            case NOT_FOUND -> IssueType.NOTFOUND;
            default -> IssueType.INVALID;
        };
        return outcome(ctx, e.status(), t, e.getMessage());
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<String> unexpected(Exception e) {
        String id = UUID.randomUUID().toString();
        log.error("unexpected FHIR error {}", id, e);
        return outcome(ctx, HttpStatus.INTERNAL_SERVER_ERROR, IssueType.EXCEPTION, "Unexpected error. Reference " + id);
    }

    static ResponseEntity<String> outcome(FhirContext ctx, HttpStatus status, IssueType type, String message) {
        OperationOutcome oo = new OperationOutcome();
        oo.addIssue().setSeverity(OperationOutcome.IssueSeverity.ERROR).setCode(type).setDiagnostics(message);
        return ResponseEntity.status(status).contentType(FhirController.FHIR_JSON).header("Cache-Control", "no-store")
                .body(ctx.newJsonParser().encodeResourceToString(oo));
    }

    /** Minimal OperationOutcome for the security layer (401/403 before any controller runs). */
    public static String outcomeJson(String code, String message) {
        return "{\"resourceType\":\"OperationOutcome\",\"issue\":[{\"severity\":\"error\",\"code\":\"" + code + "\",\"diagnostics\":\""
                + message.replace("\\", "\\\\").replace("\"", "\\\"") + "\"}]}";
    }
}
