package com.imageflow.fhir;

import ca.uhn.fhir.context.FhirContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class FhirConfig {
    /** One shared, thread-safe R4 context (expensive to create). */
    @Bean
    FhirContext fhirContext() { return FhirContext.forR4Cached(); }
}
