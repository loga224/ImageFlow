package com.imageflow.security;

import org.springframework.stereotype.Component;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Limits failed sign-ins per client address (password spraying across many usernames), complementing the per-account
 * lockout. In-memory and single-instance by design (ImageFlow runs as one local process).
 */
@Component
public class LoginRateLimiter {

    static final int MAX_FAILURES = 20;
    static final long WINDOW_MS = 10 * 60 * 1000L;
    static final int MAX_TRACKED = 10_000;

    private final Map<String, Deque<Long>> failures = new ConcurrentHashMap<>();

    public boolean blocked(String client) {
        Deque<Long> d = failures.get(client);
        if (d == null) return false;
        synchronized (d) { prune(d); return d.size() >= MAX_FAILURES; }
    }

    public void failure(String client) {
        if (failures.size() > MAX_TRACKED) failures.clear();   // bounded memory
        Deque<Long> d = failures.computeIfAbsent(client, k -> new ArrayDeque<>());
        synchronized (d) { prune(d); d.addLast(System.currentTimeMillis()); }
    }

    /** Test support and administrative reset. */
    public void reset() { failures.clear(); }

    private static void prune(Deque<Long> d) {
        long cutoff = System.currentTimeMillis() - WINDOW_MS;
        while (!d.isEmpty() && d.peekFirst() < cutoff) d.removeFirst();
    }
}
