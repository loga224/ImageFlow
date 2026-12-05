package com.imageflow.ingestion;

import java.util.Map;
import java.util.Optional;

/** Where expected-instance manifests come from (simulator files for the harness, the transmission table for the app). */
public interface ManifestSource {

    record Manifest(CompletenessEvaluator.Expected expected, Map<String, String> pixelSha256, String patientId, String issuer, String accession) { }

    Optional<Manifest> findByStudyUid(String studyUid);
}
