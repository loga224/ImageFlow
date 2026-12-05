package com.imageflow.orthanc;

import com.imageflow.testsupport.FakeOrthanc;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.time.Duration;

import static org.junit.jupiter.api.Assertions.*;

/** Unit tests against the MOCK FakeOrthanc (not real Orthanc). */
class OrthancClientTest {

    FakeOrthanc fake;

    @BeforeEach void start() throws Exception { fake = new FakeOrthanc(); }
    @AfterEach void stop() { fake.close(); }

    OrthancClient client(String password, int retries) {
        return new OrthancClient(new OrthancClient.Config(fake.url(), FakeOrthanc.USER, password, Duration.ofSeconds(2), Duration.ofSeconds(5), retries, Duration.ofMillis(10)));
    }

    @Test void authenticatedRequestSucceeds() {
        assertEquals("IMAGEFLOW_PACS", client(FakeOrthanc.PASSWORD, 0).system().path("DicomAet").asText());
    }

    @Test void wrongPasswordIsUnauthorizedAndNotRetried() {
        var c = client("wrong", 3);
        var e = assertThrows(OrthancException.Unauthorized.class, c::system);
        assertEquals(1, fake.requests.get());
        assertFalse(e.getMessage().contains("wrong"), "credentials must not appear in messages");
    }

    @Test void missingCredentialsRejected() {
        assertThrows(OrthancException.Unauthorized.class, () -> client(null, 0).system());
    }

    @Test void transientServerErrorsRetriedWithinBound() {
        fake.fail5xx.set(2);
        assertEquals("FAKE", client(FakeOrthanc.PASSWORD, 2).system().path("Name").asText());
        assertEquals(3, fake.requests.get());
    }

    @Test void persistentServerErrorsGiveUp() {
        fake.fail5xx.set(10);
        assertThrows(OrthancException.Unavailable.class, () -> client(FakeOrthanc.PASSWORD, 1).system());
        assertEquals(2, fake.requests.get());
    }

    @Test void unreachableServerIsUnavailable() {
        String url = fake.url();
        fake.close();
        var c = new OrthancClient(new OrthancClient.Config(url, FakeOrthanc.USER, FakeOrthanc.PASSWORD, Duration.ofMillis(500), Duration.ofSeconds(1), 1, Duration.ofMillis(10)));
        var e = assertThrows(OrthancException.Unavailable.class, c::system);
        assertTrue(e.getMessage().contains("after 2 attempt(s)"));
    }

    @Test void notFoundMapped() {
        assertThrows(OrthancException.NotFound.class, () -> client(FakeOrthanc.PASSWORD, 0).instanceSimplifiedTags("does-not-exist"));
    }

    @Test void identifiersAreValidated() {
        var c = client(FakeOrthanc.PASSWORD, 0);
        assertThrows(IllegalArgumentException.class, () -> c.instance("../../system"));
        assertThrows(IllegalArgumentException.class, () -> c.lookup("1.2.3; DROP"));
    }

    @Test void changesParsed() {
        fake.addInstance("st1", "i1", "1.2.3", "1.2.3.1", "1.2.3.1.1", "NH1", "ISS", "ACC", "A^B", "19800101", "M", "CT");
        var page = client(FakeOrthanc.PASSWORD, 0).changes(0, 100);
        assertEquals(1, page.changes().size());
        assertEquals("NewInstance", page.changes().get(0).changeType());
        assertTrue(page.done());
        assertEquals(1, page.last());
    }
}
