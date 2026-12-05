package com.imageflow.ingestion;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Integration persistence on the ImageFlow PostgreSQL database (schema managed by Flyway, V1__core_schema.sql).
 * Every unit of ingestion work runs in ONE transaction on a dedicated connection; the change-log checkpoint is
 * written inside the same transaction as the effects (exactly-once effects over at-least-once delivery).
 */
public final class IngestionStore {

    public interface Work<T> { T run(Connection c) throws SQLException; }

    private final DataSource dataSource;

    public IngestionStore(DataSource dataSource) { this.dataSource = dataSource; }

    /**
     * Runs work in one transaction; commits on success, rolls back on any failure. If a Spring-managed transaction is
     * already active (e.g. a reconciliation request), the work joins it instead of opening a second connection —
     * otherwise the second connection would wait on row locks held by the first (deadlock).
     */
    public <T> T tx(Work<T> work) {
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive()) {
            Connection bound = org.springframework.jdbc.datasource.DataSourceUtils.getConnection(dataSource);
            try {
                return work.run(bound);
            } catch (SQLException e) {
                throw new IllegalStateException("integration store error: " + e.getMessage(), e);
            } finally {
                org.springframework.jdbc.datasource.DataSourceUtils.releaseConnection(bound, dataSource);
            }
        }
        try (Connection c = dataSource.getConnection()) {
            boolean auto = c.getAutoCommit();
            c.setAutoCommit(false);
            try {
                T r = work.run(c);
                c.commit();
                return r;
            } catch (SQLException | RuntimeException e) {
                c.rollback();
                if (e instanceof RuntimeException re) throw re;
                throw new IllegalStateException("integration store error: " + e.getMessage(), e);
            } finally {
                c.setAutoCommit(auto);
            }
        } catch (SQLException e) {
            throw new IllegalStateException("integration store unavailable: " + e.getMessage(), e);
        }
    }

    public long checkpoint() {
        return tx(c -> { try (ResultSet rs = c.createStatement().executeQuery("SELECT last_seq FROM integration_checkpoint WHERE name='orthanc_changes'")) { rs.next(); return rs.getLong(1); } });
    }

    public static void setCheckpoint(Connection c, long seq) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("UPDATE integration_checkpoint SET last_seq=?, updated_at=now() WHERE name='orthanc_changes'")) {
            ps.setLong(1, seq); ps.executeUpdate();
        }
    }

    /** Inserts a workflow event once; returns false if an identical event already exists (idempotency). */
    public static boolean eventOnce(Connection c, String type, String objectId, String detail) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement("INSERT INTO workflow_event(event_type, object_id, detail) VALUES (?,?,?) ON CONFLICT DO NOTHING")) {
            ps.setString(1, type); ps.setString(2, objectId); ps.setString(3, detail == null ? "" : detail);
            return ps.executeUpdate() == 1;
        }
    }

    public static Timestamp ts(Instant i) { return i == null ? null : Timestamp.from(i); }

    public static Instant inst(Object o) {
        if (o == null) return null;
        if (o instanceof OffsetDateTime odt) return odt.toInstant();
        if (o instanceof Timestamp t) return t.toInstant();
        throw new IllegalArgumentException("not a timestamp: " + o.getClass());
    }

    public List<Map<String, Object>> query(String sql, Object... args) { return tx(c -> rows(c, sql, args)); }

    public static List<Map<String, Object>> rows(Connection c, String sql, Object... args) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
            try (ResultSet rs = ps.executeQuery()) {
                List<Map<String, Object>> out = new ArrayList<>();
                int n = rs.getMetaData().getColumnCount();
                while (rs.next()) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    for (int k = 1; k <= n; k++) {
                        Object v = rs.getObject(k);
                        if (v instanceof Timestamp t) v = t.toInstant().atOffset(java.time.ZoneOffset.UTC);
                        m.put(rs.getMetaData().getColumnLabel(k).toLowerCase(), v);
                    }
                    out.add(m);
                }
                return out;
            }
        }
    }

    public static int update(Connection c, String sql, Object... args) throws SQLException {
        try (PreparedStatement ps = c.prepareStatement(sql)) {
            for (int i = 0; i < args.length; i++) ps.setObject(i + 1, args[i]);
            return ps.executeUpdate();
        }
    }

    public long count(String table) {
        if (!table.matches("[a-z_]+")) throw new IllegalArgumentException(table);
        return tx(c -> { try (ResultSet rs = c.createStatement().executeQuery("SELECT COUNT(*) FROM " + table)) { rs.next(); return rs.getLong(1); } });
    }
}
