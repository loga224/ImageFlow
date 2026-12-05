package com.imageflow.security;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.util.UUID;

/** Loads users and applies the lockout policy (5 failures -> 15 minutes, FR-SEC-005). */
@Service
public class UserAccountService implements UserDetailsService {

    public static final int MAX_FAILURES = 5;
    private final JdbcClient jdbc;

    public UserAccountService(JdbcClient jdbc) { this.jdbc = jdbc; }

    @Override
    public AppUser loadUserByUsername(String username) {
        return jdbc.sql("SELECT * FROM app_user WHERE lower(username) = lower(?)").param(username).query(UserAccountService::map).optional()
                .orElseThrow(() -> new UsernameNotFoundException("unknown user"));
    }

    public AppUser byId(UUID id) {
        return jdbc.sql("SELECT * FROM app_user WHERE id = ?").param(id).query(UserAccountService::map).optional().orElse(null);
    }

    public void recordFailure(String username) {
        jdbc.sql("UPDATE app_user SET failed_login_count = failed_login_count + 1, updated_at = now(),"
                + " locked_until = CASE WHEN failed_login_count + 1 >= ? THEN now() + interval '15 minutes' ELSE locked_until END"
                + " WHERE lower(username) = lower(?)").param(MAX_FAILURES).param(username).update();
    }

    public void recordSuccess(UUID id) {
        jdbc.sql("UPDATE app_user SET failed_login_count = 0, locked_until = NULL, last_login_at = now(), updated_at = now() WHERE id = ?").param(id).update();
    }

    static AppUser map(ResultSet rs, int n) throws SQLException {
        Timestamp locked = rs.getTimestamp("locked_until");
        return new AppUser(rs.getObject("id", UUID.class), rs.getString("username"), rs.getString("display_name"),
                AppUser.Role.valueOf(rs.getString("role")), rs.getString("password_hash"), rs.getBoolean("enabled"),
                locked == null ? null : locked.toInstant());
    }
}
