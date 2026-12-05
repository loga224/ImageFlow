package com.imageflow.security;

import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;

import java.io.Serial;
import java.io.Serializable;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

/** Authenticated ImageFlow user (one role per user in the MVP). Stored in the HTTP session. */
public record AppUser(UUID id, String username, String displayName, Role role, String passwordHash, boolean enabled, Instant lockedUntil)
        implements UserDetails, Serializable {

    @Serial private static final long serialVersionUID = 1L;

    public enum Role { ADMIN, TECHNICIAN, RADIOLOGIST, REFERRING_DOCTOR }

    @Override public Collection<? extends GrantedAuthority> getAuthorities() { return List.of(new SimpleGrantedAuthority("ROLE_" + role.name())); }
    @Override public String getPassword() { return passwordHash; }
    @Override public String getUsername() { return username; }
    @Override public boolean isEnabled() { return enabled; }
    @Override public boolean isAccountNonLocked() { return lockedUntil == null || lockedUntil.isBefore(Instant.now()); }

    /** Session copy without the password hash. */
    public AppUser withoutSecret() { return new AppUser(id, username, displayName, role, null, enabled, lockedUntil); }

    public boolean is(Role r) { return role == r; }
}
