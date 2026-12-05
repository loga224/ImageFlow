package com.imageflow.testsupport;

import io.zonky.test.db.postgres.embedded.EmbeddedPostgres;
import org.flywaydb.core.Flyway;

import javax.sql.DataSource;
import java.io.IOException;
import java.sql.Connection;
import java.sql.SQLException;
import java.sql.Statement;

/**
 * A REAL PostgreSQL 16 server (zonky embedded binaries, same version as tools/postgres) shared by the test JVM,
 * migrated with the production Flyway scripts. Not a mock and not H2.
 */
public final class TestDb {

    private static EmbeddedPostgres pg;
    private static DataSource ds;

    private TestDb() { }

    public static synchronized DataSource dataSource() {
        if (pg == null) {
            try {
                pg = EmbeddedPostgres.builder().setServerConfig("shared_buffers", "16MB").setServerConfig("max_connections", "30").start();
            } catch (IOException e) {
                throw new IllegalStateException("cannot start embedded PostgreSQL", e);
            }
            ds = pg.getPostgresDatabase();
            Flyway.configure().dataSource(ds).load().migrate();
            Runtime.getRuntime().addShutdownHook(new Thread(() -> { try { pg.close(); } catch (IOException ignored) { } }));
        }
        return ds;
    }

    public static String jdbcUrl() { dataSource(); return pg.getJdbcUrl("postgres", "postgres"); }

    /** Empties all business tables (exam types and the checkpoint row are restored). */
    public static void reset() {
        try (Connection c = dataSource().getConnection(); Statement s = c.createStatement()) {
            s.execute("TRUNCATE report, reconciliation_action, transmission, audit_event, workflow_event, ingestion_error, instance_ref, study_ref,"
                    + " imaging_order, patient_identifier, patient, app_user RESTART IDENTITY CASCADE");
            s.execute("UPDATE integration_checkpoint SET last_seq = 0");
            s.execute("ALTER SEQUENCE order_number_seq RESTART WITH 5001");
        } catch (SQLException e) {
            throw new IllegalStateException(e);
        }
    }
}
