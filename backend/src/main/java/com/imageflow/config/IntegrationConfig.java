package com.imageflow.config;

import com.imageflow.ingestion.ChangePoller;
import com.imageflow.ingestion.CompletenessEvaluator;
import com.imageflow.ingestion.DbManifestSource;
import com.imageflow.ingestion.IngestionStore;
import com.imageflow.ingestion.StudyVerifier;
import com.imageflow.matching.DbRegistry;
import com.imageflow.matching.IdentityMatcher;
import com.imageflow.orthanc.OrthancClient;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import javax.sql.DataSource;
import java.time.Clock;
import java.time.Duration;

/** Wires the (pre-existing, framework-free) integration component into the application. */
@Configuration
public class IntegrationConfig {

    @Bean
    OrthancClient orthancClient(AppProperties p) {
        if (p.orthanc().password() == null || p.orthanc().password().isBlank())
            throw new IllegalStateException("imageflow.orthanc.password (ORTHANC_PASSWORD) is required");
        return new OrthancClient(new OrthancClient.Config(p.orthanc().url(), p.orthanc().username(), p.orthanc().password(),
                Duration.ofSeconds(3), Duration.ofSeconds(60), 2, Duration.ofMillis(300)));
    }

    @Bean IngestionStore ingestionStore(DataSource ds) { return new IngestionStore(ds); }

    @Bean DbManifestSource manifestSource(IngestionStore store) { return new DbManifestSource(store); }

    @Bean Clock clock() { return Clock.systemUTC(); }

    @Bean
    ChangePoller changePoller(OrthancClient orthanc, IngestionStore store, DbManifestSource manifests, AppProperties p, Clock clock) {
        return new ChangePoller(orthanc, store, new IdentityMatcher(new DbRegistry(store)), manifests,
                new CompletenessEvaluator(Duration.ofSeconds(p.ingestion().graceSeconds())), clock, 100, 3);
    }

    @Bean StudyVerifier studyVerifier(OrthancClient orthanc, IngestionStore store, DbManifestSource manifests) {
        return new StudyVerifier(orthanc, store, manifests);
    }
}
