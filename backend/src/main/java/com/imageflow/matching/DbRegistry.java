package com.imageflow.matching;

import com.imageflow.ingestion.IngestionStore;

import java.util.List;
import java.util.Map;
import java.util.Optional;

/** Patient/order registry backed by the ImageFlow database (exact identifier lookups only — never by name). */
public final class DbRegistry implements IdentityMatcher.Registry {

    private final IngestionStore store;

    public DbRegistry(IngestionStore store) { this.store = store; }

    @Override
    public List<IdentityMatcher.Patient> findByIdentifier(String identifier, String issuer) {
        return store.query("SELECT p.id::text AS id, i.value, i.issuer, p.family_name, p.given_name, p.birth_date::text AS dob, p.sex"
                        + " FROM patient_identifier i JOIN patient p ON p.id = i.patient_id WHERE i.value = ? AND i.issuer = ?", identifier, issuer)
                .stream().map(DbRegistry::patient).toList();
    }

    @Override
    public Optional<IdentityMatcher.Order> findOrderByAccession(String accession) {
        return store.query("SELECT order_number, accession_number, patient_id::text AS pid, modality, status FROM imaging_order WHERE accession_number = ?", accession)
                .stream().findFirst()
                .map(r -> new IdentityMatcher.Order((String) r.get("order_number"), (String) r.get("accession_number"), (String) r.get("pid"),
                        (String) r.get("modality"), (String) r.get("status")));
    }

    private static IdentityMatcher.Patient patient(Map<String, Object> r) {
        return new IdentityMatcher.Patient((String) r.get("id"), (String) r.get("value"), (String) r.get("issuer"), (String) r.get("family_name"),
                (String) r.get("given_name"), (String) r.get("dob"), String.valueOf(r.get("sex")).trim());
    }
}
