package com.imageflow.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.DefaultValue;

@ConfigurationProperties("imageflow")
public record AppProperties(
        Orthanc orthanc,
        Ingestion ingestion,
        String simulatorApiKey,
        Demo demo,
        @DefaultValue("../frontend/dist") String frontendDir,
        /** Absolute base URL used in FHIR fullUrl / Bundle links (never derived from the Host header). */
        @DefaultValue("http://127.0.0.1:8080") String publicBaseUrl) {

    public record Orthanc(@DefaultValue("http://127.0.0.1:8042") String url, @DefaultValue("imageflow-backend") String username, String password) { }

    public record Ingestion(@DefaultValue("true") boolean enabled, @DefaultValue("5000") long pollMillis, @DefaultValue("900000") long sweepMillis,
                            @DefaultValue("600") long graceSeconds) { }

    public record Demo(@DefaultValue("false") boolean seed, String password) { }
}
