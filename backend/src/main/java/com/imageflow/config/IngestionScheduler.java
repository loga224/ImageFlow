package com.imageflow.config;

import com.imageflow.ingestion.ChangePoller;
import com.imageflow.orthanc.OrthancException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.concurrent.atomic.AtomicReference;

/** Runs change-log polling (single thread) and the periodic reconciliation sweep; exposes the last outcome for health. */
@Component
public class IngestionScheduler {

    private static final Logger log = LoggerFactory.getLogger(IngestionScheduler.class);

    public record Status(Instant lastPollAt, Instant lastSuccessAt, String lastError, long checkpoint, Instant lastSweepAt) { }

    private final ChangePoller poller;
    private final AppProperties props;
    private final AtomicReference<Status> status = new AtomicReference<>(new Status(null, null, null, 0, null));
    private volatile Instant lastSweep = null;

    public IngestionScheduler(ChangePoller poller, AppProperties props) { this.poller = poller; this.props = props; }

    @Scheduled(initialDelayString = "${imageflow.ingestion.initial-delay-millis:3000}", fixedDelayString = "${imageflow.ingestion.poll-millis:5000}")
    public void tick() {
        if (!props.ingestion().enabled()) return;
        Instant now = Instant.now();
        try {
            if (lastSweep == null || now.isAfter(lastSweep.plusMillis(props.ingestion().sweepMillis()))) {
                poller.sweep();
                lastSweep = now;
            }
            ChangePoller.PollResult r;
            int rounds = 0;
            do { r = poller.pollOnce(); } while (!r.done() && r.processed() > 0 && ++rounds < 50);
            status.set(new Status(now, Instant.now(), null, r.checkpoint(), lastSweep));
        } catch (OrthancException e) {
            status.set(new Status(now, status.get().lastSuccessAt(), e.getMessage(), status.get().checkpoint(), lastSweep));
            log.warn("ingestion paused: {}", e.getMessage());
        } catch (RuntimeException e) {
            status.set(new Status(now, status.get().lastSuccessAt(), e.getClass().getSimpleName() + ": " + e.getMessage(), status.get().checkpoint(), lastSweep));
            log.error("ingestion error", e);
        }
    }

    public Status status() { return status.get(); }
}
