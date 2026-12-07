package com.imageflow.matching;

import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/** Test-only in-memory registry of FICTIONAL patients and orders for the identity-matching and poller unit tests. */
public final class FixtureRegistry implements IdentityMatcher.Registry {

    private final List<IdentityMatcher.Patient> patients = new ArrayList<>();
    private final List<IdentityMatcher.Order> orders = new ArrayList<>();

    public FixtureRegistry(List<IdentityMatcher.Patient> patients, List<IdentityMatcher.Order> orders) {
        this.patients.addAll(patients);
        this.orders.addAll(orders);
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
