package com.imageflow.fhir;

import org.hl7.fhir.r4.model.OperationOutcome.IssueType;
import org.springframework.http.HttpStatus;

/** Error returned to FHIR clients as an OperationOutcome with the given HTTP status and issue type. */
public class FhirException extends RuntimeException {

    private final HttpStatus status;
    private final IssueType issue;

    public FhirException(HttpStatus status, IssueType issue, String message) {
        super(message);
        this.status = status;
        this.issue = issue;
    }

    public HttpStatus status() { return status; }
    public IssueType issue() { return issue; }

    /** Same response for "does not exist" and "not permitted" (no existence oracle). */
    public static FhirException notFound(String type, String id) {
        return new FhirException(HttpStatus.NOT_FOUND, IssueType.NOTFOUND, "Resource " + type + "/" + safe(id) + " is not known");
    }

    public static FhirException invalid(String message) { return new FhirException(HttpStatus.BAD_REQUEST, IssueType.INVALID, message); }

    static String safe(String s) {
        if (s == null) return "";
        String t = s.length() > 64 ? s.substring(0, 64) : s;
        return t.replaceAll("[^A-Za-z0-9.\\-]", "?");
    }
}
