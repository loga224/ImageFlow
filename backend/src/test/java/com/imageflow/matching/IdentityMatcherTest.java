package com.imageflow.matching;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** Decision-table tests (PATIENT_IDENTITY_RULES.md §5) on the pure rule engine with a FICTIONAL fixture. */
class IdentityMatcherTest {

    static final FixtureRegistry REG = new FixtureRegistry(
            List.of(new IdentityMatcher.Patient("p1", "NH10025", "IMAGEFLOW-DEMO", "KUMAR", "RAVI", "1981-03-14", "M"),
                    new IdentityMatcher.Patient("p2", "NH10026", "IMAGEFLOW-DEMO", "SHAH", "ANIL", "1970-01-01", "M"),
                    new IdentityMatcher.Patient("d1", "NH20000", "IMAGEFLOW-DEMO", "DUP", "ONE", "1970-01-01", "M"),
                    new IdentityMatcher.Patient("d2", "NH20000", "IMAGEFLOW-DEMO", "DUP", "TWO", "1970-01-01", "M")),
            List.of(new IdentityMatcher.Order("ORD-5001", "ACC-5001", "p1", "CT", "SCHEDULED"),
                    new IdentityMatcher.Order("ORD-5002", "ACC-5002", "p2", "CT", "SCHEDULED"),
                    new IdentityMatcher.Order("ORD-5009", "ACC-5009", "p1", "CT", "CANCELLED"),
                    new IdentityMatcher.Order("ORD-5010", "ACC-5010", "p1", "CT", "SCHEDULED")));

    @ParameterizedTest(name = "{0}")
    @CsvSource(nullValues = "-", value = {
        // row,                 pid,        issuer,          acc,        name,         dob,       sex, mod, intra, collision,            linked,   outcome,   reason
        "D1 exact match,        NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    MATCHED,   -",
        "D2 demographics absent,NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   -,            -,         -,   CT,  false, -,                    false,    MATCHED,   -",
        "D3 wrong patient id,   NH10052,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, UNKNOWN_PATIENT",
        "D4 other reg patient,  NH10026,    IMAGEFLOW-DEMO,  ACC-5001,   SHAH^ANIL,    19700101,  M,   CT,  false, -,                    false,    CONFLICT,  ACCESSION_PATIENT_MISMATCH",
        "D5 missing issuer,     NH10025,    -,               ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, MISSING_ISSUER",
        "D6 different issuer,   NH10025,    OTHER-HOSP,      ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, UNKNOWN_PATIENT",
        "D7 case differs,       nh10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, UNKNOWN_PATIENT",
        "D9 missing patient id, -,          IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, MISSING_PATIENT_ID",
        "D10 missing accession, NH10025,    IMAGEFLOW-DEMO,  -,          KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, MISSING_ACCESSION",
        "D11 unknown accession, NH10025,    IMAGEFLOW-DEMO,  ACC-9999,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    UNMATCHED, UNKNOWN_ACCESSION",
        "D12 others accession,  NH10025,    IMAGEFLOW-DEMO,  ACC-5002,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    CONFLICT,  ACCESSION_PATIENT_MISMATCH",
        "D13 name conflict,     NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAJ,    19810314,  M,   CT,  false, -,                    false,    CONFLICT,  DEMOGRAPHIC_MISMATCH",
        "D14 dob conflict,      NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19820314,  M,   CT,  false, -,                    false,    CONFLICT,  DEMOGRAPHIC_MISMATCH",
        "D15 sex conflict,      NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  F,   CT,  false, -,                    false,    CONFLICT,  DEMOGRAPHIC_MISMATCH",
        "D16 invalid dob,       NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   1981-13-45,M,   CT,  false, -,                    false,    CONFLICT,  DEMOGRAPHIC_MISMATCH",
        "D17 modality mismatch, NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   MR,  false, -,                    false,    CONFLICT,  MODALITY_MISMATCH",
        "D18 order cancelled,   NH10025,    IMAGEFLOW-DEMO,  ACC-5009,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    false,    CONFLICT,  ORDER_CANCELLED",
        "D19 order linked,      NH10025,    IMAGEFLOW-DEMO,  ACC-5010,   KUMAR^RAVI,   19810314,  M,   CT,  false, -,                    true,     CONFLICT,  ORDER_ALREADY_LINKED",
        "D20 intra-study,       NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  true,  -,                    false,    CONFLICT,  INTRA_STUDY_INCONSISTENCY",
        "D21 study uid collide, NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, STUDY_UID_COLLISION,  false,    CONFLICT,  STUDY_UID_COLLISION",
        "D22 sop uid collide,   NH10025,    IMAGEFLOW-DEMO,  ACC-5001,   KUMAR^RAVI,   19810314,  M,   CT,  false, SOP_UID_COLLISION,    false,    CONFLICT,  SOP_UID_COLLISION",
        "D23 duplicate reg id,  NH20000,    IMAGEFLOW-DEMO,  ACC-5001,   DUP^ONE,      19700101,  M,   CT,  false, -,                    false,    CONFLICT,  DUPLICATE_PATIENT_IDENTIFIER",
    })
    void decisionTable(String row, String pid, String issuer, String acc, String name, String dob, String sex, String mod, boolean intra,
                       String collision, boolean linked, String outcome, String reason) {
        var d = new IdentityMatcher(REG).evaluate(new IdentityMatcher.DicomIdentity(pid, issuer, acc, name, dob, sex, Set.of(mod), intra, collision), o -> linked);
        assertEquals(outcome, d.outcome().name(), row);
        assertEquals(reason, d.reason(), row);
    }

    @org.junit.jupiter.api.Test
    void trailingPaddingNormalizedOnly() {  // D8
        var d = new IdentityMatcher(REG).evaluate(new IdentityMatcher.DicomIdentity("NH10025 ", "IMAGEFLOW-DEMO", "ACC-5001 ", "KUMAR^RAVI", "19810314", "M", Set.of("CT"), false, null), o -> false);
        assertEquals(IdentityMatcher.Outcome.MATCHED, d.outcome());
        assertEquals("ORD-5001", d.orderNumber());
    }

    @org.junit.jupiter.api.Test
    void nameNeverCreatesAMatch() {  // same name, unknown identifier -> no patient associated
        var d = new IdentityMatcher(REG).evaluate(new IdentityMatcher.DicomIdentity("XX999", "IMAGEFLOW-DEMO", "ACC-5001", "KUMAR^RAVI", "19810314", "M", Set.of("CT"), false, null), o -> false);
        assertEquals(IdentityMatcher.Outcome.UNMATCHED, d.outcome());
        assertEquals(null, d.patientKey());
    }
}
