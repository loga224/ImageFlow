package com.imageflow.ingestion;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Manifests registered through the transmission API (table "transmission"). Manifests are claims, verified against Orthanc. */
public final class DbManifestSource implements ManifestSource {

    private final IngestionStore store;
    private final ObjectMapper json = new ObjectMapper();

    public DbManifestSource(IngestionStore store) { this.store = store; }

    @Override
    public Optional<Manifest> findByStudyUid(String studyUid) {
        List<Map<String, Object>> rows = store.query(
                "SELECT job_id, announcement::text AS a, result::text AS r, announced_at, reported_at FROM transmission WHERE study_uid=? ORDER BY announced_at DESC LIMIT 1", studyUid);
        if (rows.isEmpty()) return Optional.empty();
        Map<String, Object> row = rows.get(0);
        try {
            JsonNode a = json.readTree((String) row.get("a"));
            Map<String, String> sopToSeries = new LinkedHashMap<>(), pixel = new LinkedHashMap<>();
            for (JsonNode s : a.path("expected").path("series"))
                for (JsonNode i : s.path("instances")) {
                    sopToSeries.put(i.path("sopInstanceUid").asText(), s.path("seriesInstanceUid").asText());
                    if (i.hasNonNull("pixelSha256")) pixel.put(i.path("sopInstanceUid").asText(), i.path("pixelSha256").asText());
                }
            int failures = 0;
            boolean reported = row.get("r") != null;
            if (reported) {
                for (JsonNode inst : json.readTree((String) row.get("r")).path("instances")) {
                    String o = inst.path("outcome").asText();
                    if ("FAILURE".equals(o) || "NOT_SENT".equals(o) || "PENDING".equals(o)) failures++;
                }
            }
            var exp = new CompletenessEvaluator.Expected((String) row.get("job_id"), studyUid, sopToSeries, reported, failures,
                    IngestionStore.inst(row.get("announced_at")), IngestionStore.inst(row.get("reported_at")));
            return Optional.of(new Manifest(exp, pixel, a.path("patientId").asText(null), a.path("issuerOfPatientId").asText(null), a.path("accessionNumber").asText(null)));
        } catch (Exception e) {
            throw new IllegalStateException("invalid stored manifest for study " + studyUid, e);
        }
    }
}
