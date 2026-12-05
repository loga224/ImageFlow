package com.imageflow.ingestion;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Completeness verification (DICOM_INTEGRATION_DESIGN.md §6, D-029). Pure function: no I/O.
 *
 * VERIFIED_COMPLETE requires every expected SOP Instance UID to be present in Orthanc under the expected study,
 * in the expected series. Matching counts alone are never sufficient. Orthanc's StableStudy is only a hint.
 */
public final class CompletenessEvaluator {

    public enum State { RECEIVING, AWAITING_VERIFICATION, INCOMPLETE, VERIFIED_COMPLETE, CONFLICT, MISSING_IN_PACS }

    /** Expected instance from the simulator manifest: SOP UID -> series UID. */
    public record Expected(String manifestId, String studyUid, Map<String, String> sopToSeries, boolean resultReported,
                           int reportedFailures, Instant announcedAt, Instant reportedAt) { }

    /** What Orthanc actually holds for the study: SOP UID -> series UID. */
    public record Received(String studyUid, Map<String, String> sopToSeries, Instant lastReceivedAt, boolean stable, boolean collision) { }

    public record Result(State state, String reason, int expected, int received, int matched, List<String> missing,
                         List<String> unexpected, List<String> seriesMismatch, List<String> flags) { }

    private final Duration grace;

    public CompletenessEvaluator(Duration grace) { this.grace = grace; }

    public Result evaluate(Expected exp, Received rec, Instant now) {
        List<String> flags = new ArrayList<>();
        int received = rec.sopToSeries().size();
        if (rec.collision()) return new Result(State.CONFLICT, "UID_COLLISION", exp == null ? 0 : exp.sopToSeries().size(), received, 0, List.of(), List.of(), List.of(), flags);
        if (exp == null) {
            // No manifest: never complete automatically (FR-PACS-008); manual technician confirmation is a separate, audited path.
            return new Result(rec.stable() ? State.AWAITING_VERIFICATION : State.RECEIVING, rec.stable() ? "NO_MANIFEST_STABLE" : "NO_MANIFEST",
                    0, received, 0, List.of(), List.of(), List.of(), flags);
        }
        if (!exp.studyUid().equals(rec.studyUid()))
            return new Result(State.CONFLICT, "STUDY_UID_MISMATCH", exp.sopToSeries().size(), received, 0, List.of(), List.of(), List.of(), flags);
        List<String> missing = new ArrayList<>(), mismatch = new ArrayList<>(), unexpected = new ArrayList<>();
        int matched = 0;
        for (Map.Entry<String, String> e : exp.sopToSeries().entrySet()) {
            String got = rec.sopToSeries().get(e.getKey());
            if (got == null) missing.add(e.getKey());
            else if (!got.equals(e.getValue())) mismatch.add(e.getKey());
            else matched++;
        }
        Set<String> expectedSops = new HashSet<>(exp.sopToSeries().keySet());
        for (String sop : rec.sopToSeries().keySet()) if (!expectedSops.contains(sop)) unexpected.add(sop);
        int expected = exp.sopToSeries().size();
        if (!mismatch.isEmpty())
            return new Result(State.CONFLICT, "SERIES_MISMATCH", expected, received, matched, missing, unexpected, mismatch, flags);
        if (missing.isEmpty()) {
            if (exp.reportedFailures() > 0) flags.add("TRANSMISSION_STATUS_MISMATCH"); // present anyway: PACS content wins
            if (!unexpected.isEmpty()) {
                flags.add("UNEXPECTED_INSTANCE");
                return new Result(State.AWAITING_VERIFICATION, "UNEXPECTED_INSTANCE", expected, received, matched, missing, unexpected, mismatch, flags);
            }
            return new Result(State.VERIFIED_COMPLETE, null, expected, received, matched, missing, unexpected, mismatch, flags);
        }
        Instant ref = exp.resultReported() && exp.reportedAt() != null ? exp.reportedAt() : exp.announcedAt();
        if (rec.lastReceivedAt() != null && rec.lastReceivedAt().isAfter(ref)) ref = rec.lastReceivedAt();
        boolean graceOver = ref != null && now.isAfter(ref.plus(grace));
        if (graceOver) {
            String reason = !exp.resultReported() ? "TRANSMISSION_ABANDONED" : exp.reportedFailures() > 0 ? "TRANSMISSION_FAILED"
                    : seriesMissing(exp, rec) ? "MISSING_SERIES" : "MISSING_INSTANCES";
            return new Result(State.INCOMPLETE, reason, expected, received, matched, missing, unexpected, mismatch, flags);
        }
        return new Result(rec.stable() ? State.AWAITING_VERIFICATION : State.RECEIVING, "WAITING_FOR_INSTANCES", expected, received, matched,
                missing, unexpected, mismatch, flags);
    }

    private static boolean seriesMissing(Expected exp, Received rec) {
        Set<String> got = new HashSet<>(rec.sopToSeries().values());
        return exp.sopToSeries().values().stream().anyMatch(s -> !got.contains(s));
    }
}
