package com.imageflow.ingestion;

import org.junit.jupiter.api.Test;

import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import static com.imageflow.ingestion.CompletenessEvaluator.State.*;
import static org.junit.jupiter.api.Assertions.*;

/** Pure-logic tests for completeness verification (no I/O). */
class CompletenessEvaluatorTest {

    static final Instant T0 = Instant.parse("2026-12-03T10:00:00Z");
    final CompletenessEvaluator ev = new CompletenessEvaluator(Duration.ofMinutes(10));

    static Map<String, String> sops(String series, String... uids) {
        Map<String, String> m = new LinkedHashMap<>();
        for (String u : uids) m.put(u, series);
        return m;
    }

    static CompletenessEvaluator.Expected exp(Map<String, String> m, boolean reported, int failures) {
        return new CompletenessEvaluator.Expected("man-1", "1.2.3", m, reported, failures, T0, reported ? T0.plusSeconds(5) : null);
    }

    static CompletenessEvaluator.Received rec(Map<String, String> m, boolean stable) {
        return new CompletenessEvaluator.Received("1.2.3", m, T0.plusSeconds(4), stable, false);
    }

    @Test void allExpectedPresentIsVerifiedComplete() {
        var r = ev.evaluate(exp(sops("S", "a", "b", "c"), true, 0), rec(sops("S", "a", "b", "c"), false), T0.plusSeconds(6));
        assertEquals(VERIFIED_COMPLETE, r.state());
        assertEquals(3, r.matched());
    }

    @Test void matchingCountWithWrongUidsIsNotComplete() {
        var r = ev.evaluate(exp(sops("S", "a", "b", "c"), true, 0), rec(sops("S", "a", "b", "x"), false), T0.plusSeconds(6));
        assertNotEquals(VERIFIED_COMPLETE, r.state());
        assertEquals(java.util.List.of("c"), r.missing());
        assertEquals(java.util.List.of("x"), r.unexpected());
    }

    @Test void stableWithoutManifestNeverComplete() {
        var r = ev.evaluate(null, rec(sops("S", "a"), true), T0.plus(Duration.ofDays(1)));
        assertEquals(AWAITING_VERIFICATION, r.state());
        assertEquals(RECEIVING, ev.evaluate(null, rec(sops("S", "a"), false), T0).state());
    }

    @Test void stableWithMissingInstancesIsNotComplete() {
        var r = ev.evaluate(exp(sops("S", "a", "b"), true, 0), rec(sops("S", "a"), true), T0.plusSeconds(30));
        assertEquals(AWAITING_VERIFICATION, r.state());
    }

    @Test void graceExpiryReasons() {
        var later = T0.plus(Duration.ofMinutes(11));
        assertEquals("TRANSMISSION_FAILED", ev.evaluate(exp(sops("S", "a", "b"), true, 1), rec(sops("S", "a"), false), later).reason());
        assertEquals("TRANSMISSION_ABANDONED", ev.evaluate(exp(sops("S", "a", "b"), false, 0), rec(sops("S", "a"), false), later).reason());
        assertEquals("MISSING_INSTANCES", ev.evaluate(exp(sops("S", "a", "b"), true, 0), rec(sops("S", "a"), false), later).reason());
        var two = new LinkedHashMap<>(sops("S1", "a")); two.putAll(sops("S2", "b"));
        var r = ev.evaluate(exp(two, true, 0), rec(sops("S1", "a"), false), later);
        assertEquals(INCOMPLETE, r.state()); assertEquals("MISSING_SERIES", r.reason());
    }

    @Test void withinGraceStillReceiving() {
        assertEquals(RECEIVING, ev.evaluate(exp(sops("S", "a", "b"), true, 1), rec(sops("S", "a"), false), T0.plusSeconds(60)).state());
    }

    @Test void reportedFailureButPresentIsCompleteWithFlag() {
        var r = ev.evaluate(exp(sops("S", "a", "b"), true, 1), rec(sops("S", "a", "b"), false), T0.plusSeconds(6));
        assertEquals(VERIFIED_COMPLETE, r.state());
        assertTrue(r.flags().contains("TRANSMISSION_STATUS_MISMATCH"));
    }

    @Test void unexpectedInstanceNeedsVerification() {
        var r = ev.evaluate(exp(sops("S", "a"), true, 0), rec(sops("S", "a", "zz"), false), T0.plusSeconds(6));
        assertEquals(AWAITING_VERIFICATION, r.state());
        assertTrue(r.flags().contains("UNEXPECTED_INSTANCE"));
    }

    @Test void seriesMismatchAndCollisionAreConflicts() {
        assertEquals(CONFLICT, ev.evaluate(exp(sops("S1", "a"), true, 0), rec(sops("S2", "a"), false), T0).state());
        var col = new CompletenessEvaluator.Received("1.2.3", sops("S", "a"), T0, false, true);
        assertEquals(CONFLICT, ev.evaluate(exp(sops("S", "a"), true, 0), col, T0).state());
        var otherStudy = new CompletenessEvaluator.Received("9.9.9", sops("S", "a"), T0, false, false);
        assertEquals("STUDY_UID_MISMATCH", ev.evaluate(exp(sops("S", "a"), true, 0), otherStudy, T0).reason());
    }
}
