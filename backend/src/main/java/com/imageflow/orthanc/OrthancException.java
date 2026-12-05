package com.imageflow.orthanc;

/** Errors talking to Orthanc. Messages never contain credentials. */
public class OrthancException extends RuntimeException {
    public OrthancException(String message) { super(message); }
    public OrthancException(String message, Throwable cause) { super(message, cause); }

    /** Orthanc not reachable, timing out, or returning 5xx after bounded retries. */
    public static class Unavailable extends OrthancException {
        public Unavailable(String m, Throwable c) { super(m, c); }
    }

    /** HTTP 401/403: wrong or missing credentials. Never retried. */
    public static class Unauthorized extends OrthancException {
        public Unauthorized(String m) { super(m); }
    }

    /** HTTP 404 for a specific resource. */
    public static class NotFound extends OrthancException {
        public NotFound(String m) { super(m); }
    }
}
