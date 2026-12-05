package com.imageflow.security;

import com.imageflow.config.AppProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.UUID;

/**
 * Local demonstration accounts (FICTIONAL people). Created only when imageflow.demo.seed=true AND the user table is
 * empty. The password comes from the local .env (IMAGEFLOW_DEMO_PASSWORD) — nothing is hard-coded.
 */
@Component
public class DemoSeeder implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoSeeder.class);
    private final AppProperties props;
    private final JdbcClient jdbc;
    private final PasswordEncoder encoder;

    public DemoSeeder(AppProperties props, JdbcClient jdbc, PasswordEncoder encoder) { this.props = props; this.jdbc = jdbc; this.encoder = encoder; }

    @Override
    public void run(ApplicationArguments args) {
        if (props.demo() == null || !props.demo().seed()) return;
        if (jdbc.sql("SELECT count(*) FROM app_user").query(Long.class).single() > 0) return;
        String pw = props.demo().password();
        if (pw == null || pw.length() < 12) throw new IllegalStateException("IMAGEFLOW_DEMO_PASSWORD must be set (>= 12 chars) to seed demo accounts");
        String hash = encoder.encode(pw);
        record U(String username, String name, String role) { }
        for (U u : List.of(new U("admin", "Asha Menon", "ADMIN"), new U("tech", "Vikram Rao", "TECHNICIAN"), new U("rad", "Dr. Meera Iyer", "RADIOLOGIST"),
                new U("refdoc", "Dr. Arjun Shah", "REFERRING_DOCTOR"), new U("refdoc2", "Dr. Kavya Nair", "REFERRING_DOCTOR"))) {
            jdbc.sql("INSERT INTO app_user(id, username, display_name, password_hash, role) VALUES (?,?,?,?,?)")
                    .param(UUID.randomUUID()).param(u.username()).param(u.name()).param(hash).param(u.role()).update();
        }
        log.info("Demo accounts created (admin, tech, rad, refdoc, refdoc2); password from IMAGEFLOW_DEMO_PASSWORD");
    }
}
