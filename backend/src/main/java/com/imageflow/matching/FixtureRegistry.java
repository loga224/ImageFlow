package com.imageflow.matching;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * TEST FIXTURE registry of FICTIONAL patients and orders (integrations/fixtures/registry.demo.json).
 * Stand-in until production patient registration and orders exist (Phase 7). Not production data.
 */
public final class FixtureRegistry implements IdentityMatcher.Registry {

    private final List<IdentityMatcher.Patient> patients = new ArrayList<>();
    private final List<IdentityMatcher.Order> orders = new ArrayList<>();

    public FixtureRegistry(List<IdentityMatcher.Patient> patients, List<IdentityMatcher.Order> orders) {
        this.patients.addAll(patients);
        this.orders.addAll(orders);
    }

    public static FixtureRegistry load(Path file) {
        try {
            JsonNode n = new ObjectMapper().readTree(file.toFile());
            List<IdentityMatcher.Patient> ps = new ArrayList<>();
            for (JsonNode p : n.path("patients")) {
                ps.add(new IdentityMatcher.Patient(p.path("key").asText(), p.path("identifier").asText(), p.path("issuer").asText(),
                        p.path("familyName").asText(), p.path("givenName").asText(), p.path("birthDate").asText(), p.path("sex").asText()));
            }
            List<IdentityMatcher.Order> os = new ArrayList<>();
            for (JsonNode o : n.path("orders")) {
                os.add(new IdentityMatcher.Order(o.path("orderNumber").asText(), o.path("accession").asText(), o.path("patientKey").asText(),
                        o.path("modality").asText(), o.path("status").asText()));
            }
            return new FixtureRegistry(ps, os);
        } catch (IOException e) {
            throw new IllegalStateException("cannot read registry fixture " + file, e);
        }
    }

    @Override
    public List<IdentityMatcher.Patient> findByIdentifier(String identifier, String issuer) {
        return patients.stream().filter(p -> p.identifier().equals(identifier) && p.issuer().equals(issuer)).toList();
    }

    @Override
    public Optional<IdentityMatcher.Order> findOrderByAccession(String accession) {
        return orders.stream().filter(o -> o.accession().equals(accession)).findFirst();
    }
}
