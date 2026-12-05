package com.imageflow.testsupport;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * MOCK Orthanc REST server for unit tests (JDK HttpServer). It mimics the documented shape of the Orthanc
 * endpoints used by the integration component. It is NOT Orthanc and proves nothing about Orthanc's real
 * behaviour (that requires the real-Orthanc integration tests).
 */
public final class FakeOrthanc implements AutoCloseable {

    public static final String USER = "imageflow-backend", PASSWORD = "test-secret-not-real";

    public record Change(long seq, String type, String resourceType, String id) { }

    private final ObjectMapper json = new ObjectMapper();
    private final HttpServer server;
    public final List<Change> changes = new ArrayList<>();
    public final Map<String, ObjectNode> instanceTags = new LinkedHashMap<>();
    public final Map<String, String> instanceStudy = new LinkedHashMap<>();
    public final Map<String, byte[]> pixel = new LinkedHashMap<>();
    public final AtomicInteger fail5xx = new AtomicInteger();   // next N requests return 500
    public final AtomicInteger requests = new AtomicInteger();
    public volatile Long forcedLast = null;                       // simulate index regression
    public volatile String lastDicomWebPath = null;               // what the gateway forwarded
    public volatile String lastAccept = null;
    private long seq = 0;

    public FakeOrthanc() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", this::handle);
        server.start();
    }

    public String url() { return "http://127.0.0.1:" + server.getAddress().getPort(); }

    public synchronized String addInstance(String studyId, String instanceId, String studyUid, String seriesUid, String sopUid,
                                           String patientId, String issuer, String accession, String name, String dob, String sex, String modality) {
        ObjectNode t = json.createObjectNode();
        t.put("StudyInstanceUID", studyUid); t.put("SeriesInstanceUID", seriesUid); t.put("SOPInstanceUID", sopUid);
        t.put("SOPClassUID", "1.2.840.10008.5.1.4.1.1.2");
        t.put("StudyDate", "20261203"); t.put("StudyTime", "101500"); t.put("SeriesNumber", "1");
        t.put("InstanceNumber", sopUid.substring(sopUid.lastIndexOf('.') + 1));
        if (patientId != null) t.put("PatientID", patientId);
        if (issuer != null) t.put("IssuerOfPatientID", issuer);
        if (accession != null) t.put("AccessionNumber", accession);
        if (name != null) t.put("PatientName", name);
        if (dob != null) t.put("PatientBirthDate", dob);
        if (sex != null) t.put("PatientSex", sex);
        t.put("Modality", modality);
        instanceTags.put(instanceId, t);
        instanceStudy.put(instanceId, studyId);
        changes.add(new Change(++seq, "NewInstance", "Instance", instanceId));
        return instanceId;
    }

    public synchronized void addStable(String studyId) { changes.add(new Change(++seq, "StableStudy", "Study", studyId)); }

    public synchronized void addOtherChange(String id) { changes.add(new Change(++seq, "NewSeries", "Series", id)); }

    public synchronized void deleteStudy(String studyId) {
        instanceStudy.entrySet().removeIf(e -> e.getValue().equals(studyId));
    }

    private void handle(HttpExchange ex) throws IOException {
        requests.incrementAndGet();
        String expected = "Basic " + Base64.getEncoder().encodeToString((USER + ":" + PASSWORD).getBytes(StandardCharsets.UTF_8));
        if (!expected.equals(ex.getRequestHeaders().getFirst("Authorization"))) { send(ex, 401, "{}"); return; }
        if (fail5xx.get() > 0) { fail5xx.decrementAndGet(); send(ex, 500, "{}"); return; }
        String path = ex.getRequestURI().getPath(), q = ex.getRequestURI().getQuery();
        synchronized (this) {
            if (path.equals("/system")) { send(ex, 200, "{\"Version\":\"fake\",\"Name\":\"FAKE\",\"DicomAet\":\"IMAGEFLOW_PACS\",\"DicomPort\":4242}"); return; }
            if (path.equals("/statistics")) { send(ex, 200, "{\"CountStudies\":" + instanceStudy.values().stream().distinct().count() + ",\"CountInstances\":" + instanceStudy.size() + ",\"TotalDiskSizeMB\":1}"); return; }
            if (path.equals("/changes") && "last".equals(q)) { send(ex, 200, "{\"Last\":" + seq + "}"); return; }
            if (path.startsWith("/dicom-web/")) {
                lastDicomWebPath = path + (q == null ? "" : "?" + q);
                lastAccept = ex.getRequestHeaders().getFirst("Accept");
                if (path.contains("/frames/")) { sendBytes(ex, new byte[] {1, 2, 3, 4}); return; }
                // mimic Orthanc: JSON containing an absolute internal BulkDataURI
                send(ex, 200, "[{\"7FE00010\":{\"vr\":\"OB\",\"BulkDataURI\":\"" + url() + "/dicom-web/studies/x/bulk/7fe00010\"}}]"); return;
            }
            if (path.equals("/changes")) {
                long since = Long.parseLong(param(q, "since", "0")); int limit = Integer.parseInt(param(q, "limit", "100"));
                ArrayNode arr = json.createArrayNode();
                long last = since;
                for (Change c : changes) {
                    if (c.seq() <= since) continue;
                    if (arr.size() >= limit) break;
                    ObjectNode n = arr.addObject();
                    n.put("Seq", c.seq()); n.put("ChangeType", c.type()); n.put("ResourceType", c.resourceType()); n.put("ID", c.id());
                    last = c.seq();
                }
                boolean done = changes.isEmpty() || last >= changes.get(changes.size() - 1).seq();
                if (arr.isEmpty()) last = changes.isEmpty() ? 0 : changes.get(changes.size() - 1).seq();
                ObjectNode r = json.createObjectNode(); r.set("Changes", arr); r.put("Done", done); r.put("Last", forcedLast != null ? forcedLast : last);
                send(ex, 200, r.toString()); return;
            }
            if (path.equals("/studies")) {
                ArrayNode a = json.createArrayNode(); instanceStudy.values().stream().distinct().forEach(a::add); send(ex, 200, a.toString()); return;
            }
            String[] p = path.split("/");
            if (p.length >= 3 && p[1].equals("instances")) {
                String id = p[2];
                if (!instanceStudy.containsKey(id)) { send(ex, 404, "{}"); return; }
                if (p.length == 4 && p[3].equals("simplified-tags")) { send(ex, 200, instanceTags.get(id).toString()); return; }
                if (p.length == 4 && p[3].equals("study")) { send(ex, 200, "{\"ID\":\"" + instanceStudy.get(id) + "\"}"); return; }
                if (p.length == 5 && p[3].equals("content")) { sendBytes(ex, pixel.getOrDefault(id, new byte[0])); return; }
            }
            if (p.length == 4 && p[1].equals("studies") && p[3].equals("instances")) {
                ArrayNode a = json.createArrayNode();
                instanceStudy.forEach((iid, sid) -> { if (sid.equals(p[2])) a.addObject().put("ID", iid); });
                if (a.isEmpty()) { send(ex, 404, "{}"); return; }
                send(ex, 200, a.toString()); return;
            }
        }
        send(ex, 404, "{}");
    }

    private static String param(String q, String k, String d) {
        if (q == null) return d;
        for (String kv : q.split("&")) { String[] x = kv.split("=", 2); if (x[0].equals(k) && x.length == 2) return x[1]; }
        return d;
    }

    private static void send(HttpExchange ex, int code, String body) throws IOException {
        byte[] b = body.getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().add("Content-Type", "application/json");
        ex.sendResponseHeaders(code, b.length);
        ex.getResponseBody().write(b);
        ex.close();
    }

    private static void sendBytes(HttpExchange ex, byte[] b) throws IOException {
        ex.sendResponseHeaders(200, b.length == 0 ? -1 : b.length);
        if (b.length > 0) ex.getResponseBody().write(b);
        ex.close();
    }

    @Override
    public void close() { server.stop(0); }
}
