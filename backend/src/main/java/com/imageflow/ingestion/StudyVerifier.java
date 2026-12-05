package com.imageflow.ingestion;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.imageflow.orthanc.OrthancClient;
import com.imageflow.orthanc.OrthancException;

import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Builds a verification report for one Study Instance UID from the integration store, manifests and Orthanc. */
public final class StudyVerifier {

    private final OrthancClient orthanc;
    private final IngestionStore store;
    private final ManifestSource manifests;

    public StudyVerifier(OrthancClient orthanc, IngestionStore store, ManifestSource manifests) {
        this.orthanc = orthanc; this.store = store; this.manifests = manifests;
    }

    public Map<String, Object> verify(String studyUid, boolean deep) {
        Map<String, Object> rep = new LinkedHashMap<>();
        rep.put("studyInstanceUid", studyUid);
        List<Map<String, Object>> studies = store.query("SELECT * FROM study_ref WHERE study_uid=?", studyUid);
        if (studies.isEmpty()) { rep.put("status", "NOT_DETECTED"); return rep; }
        if (studies.size() > 1) rep.put("warning", "Study UID present in " + studies.size() + " Orthanc studies (collision)");
        Map<String, Object> s = studies.get(0);
        String orthancStudyId = (String) s.get("orthanc_study_id");
        rep.put("orthancStudyId", orthancStudyId);
        rep.put("identity", Map.of("state", s.get("identity_state"), "reason", String.valueOf(s.get("identity_reason")),
                "dicomPatientId", String.valueOf(s.get("dicom_patient_id")), "dicomIssuer", String.valueOf(s.get("dicom_issuer")),
                "dicomAccession", String.valueOf(s.get("dicom_accession")), "patientKey", String.valueOf(s.get("patient_key")),
                "orderNumber", String.valueOf(s.get("order_number"))));
        rep.put("completeness", Map.of("state", s.get("completeness_state"), "reason", String.valueOf(s.get("completeness_reason")),
                "flags", s.get("flags")));
        var manifest = manifests.findByStudyUid(studyUid);
        List<Map<String, Object>> inst = store.query("SELECT orthanc_instance_id, sop_uid, series_uid FROM instance_ref WHERE orthanc_study_id=?", orthancStudyId);
        Map<String, String> sopToOrthanc = new LinkedHashMap<>();
        for (Map<String, Object> r : inst) sopToOrthanc.put((String) r.get("sop_uid"), (String) r.get("orthanc_instance_id"));
        rep.put("receivedInstances", inst.size());
        // cross-check against Orthanc right now (not only our references)
        try {
            JsonNode live = orthanc.studyInstances(orthancStudyId);
            rep.put("orthancInstancesNow", live.size());
        } catch (OrthancException e) {
            rep.put("orthancInstancesNow", "unavailable: " + e.getMessage());
        }
        if (manifest.isPresent()) {
            var exp = manifest.get().expected();
            List<String> missing = new ArrayList<>();
            for (String sop : exp.sopToSeries().keySet()) if (!sopToOrthanc.containsKey(sop)) missing.add(sop);
            List<String> unexpected = new ArrayList<>();
            for (String sop : sopToOrthanc.keySet()) if (!exp.sopToSeries().containsKey(sop)) unexpected.add(sop);
            rep.put("manifestId", exp.manifestId());
            rep.put("expectedInstances", exp.sopToSeries().size());
            rep.put("expectedSopUidsVerifiedInOrthanc", exp.sopToSeries().size() - missing.size());
            rep.put("missingSopUids", missing);
            rep.put("unexpectedSopUids", unexpected);
            rep.put("simulatorReportedFailures", exp.reportedFailures());
            if (deep) rep.put("contentCheck", contentCheck(manifest.get().pixelSha256(), sopToOrthanc));
        } else {
            rep.put("manifestId", null);
            rep.put("note", "No manifest for this study: it cannot be VERIFIED_COMPLETE automatically");
        }
        rep.put("status", s.get("completeness_state"));
        return rep;
    }

    /** Compares the PixelData hash recorded by the simulator with the PixelData stored in Orthanc. */
    private Map<String, Object> contentCheck(Map<String, String> expectedPixel, Map<String, String> sopToOrthanc) {
        Map<String, Object> out = new LinkedHashMap<>();
        int checked = 0, mismatched = 0;
        List<String> mismatches = new ArrayList<>();
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (var e : expectedPixel.entrySet()) {
                String id = sopToOrthanc.get(e.getKey());
                if (id == null) continue;
                byte[] pixel = orthanc.instanceFrameRaw(id, 0); // single-frame native pixel data == PixelData value
                String got = HexFormat.of().formatHex(md.digest(pixel));
                checked++;
                if (!got.equals(e.getValue())) { mismatched++; if (mismatches.size() < 10) mismatches.add(e.getKey()); }
            }
            out.put("checked", checked); out.put("mismatched", mismatched); out.put("mismatchedSopUids", mismatches);
        } catch (Exception ex) {
            out.put("error", "content check unavailable: " + ex.getMessage());
        }
        return out;
    }

    /** Server-side DICOMweb verification (QIDO-RS + WADO-RS). Not a browser-facing endpoint. */
    public Map<String, Object> dicomWebCheck(String studyUid) {
        Map<String, Object> out = new LinkedHashMap<>();
        ObjectMapper json = new ObjectMapper();
        try {
            var q = orthanc.dicomWeb("/studies?StudyInstanceUID=" + studyUid, "application/dicom+json");
            JsonNode studies = json.readTree(q.body());
            out.put("qidoStudies", Map.of("status", q.status(), "contentType", q.contentType(), "matches", studies.size(), "ms", q.millis()));
            var qs = orthanc.dicomWeb("/studies/" + studyUid + "/series", "application/dicom+json");
            JsonNode series = json.readTree(qs.body());
            out.put("qidoSeries", Map.of("status", qs.status(), "contentType", qs.contentType(), "matches", series.size(), "ms", qs.millis()));
            String seriesUid = series.get(0).path("0020000E").path("Value").get(0).asText();
            var qi = orthanc.dicomWeb("/studies/" + studyUid + "/series/" + seriesUid + "/instances", "application/dicom+json");
            JsonNode insts = json.readTree(qi.body());
            out.put("qidoInstances", Map.of("status", qi.status(), "contentType", qi.contentType(), "matches", insts.size(), "ms", qi.millis()));
            var md = orthanc.dicomWeb("/studies/" + studyUid + "/metadata", "application/dicom+json");
            out.put("wadoMetadata", Map.of("status", md.status(), "contentType", md.contentType(), "instances", json.readTree(md.body()).size(),
                    "bytes", md.body().length, "ms", md.millis()));
            String sop = insts.get(0).path("00080018").path("Value").get(0).asText();
            var obj = orthanc.dicomWeb("/studies/" + studyUid + "/series/" + seriesUid + "/instances/" + sop, "multipart/related; type=\"application/dicom\"");
            boolean hasDicm = indexOf(obj.body(), "DICM".getBytes()) >= 0;
            out.put("wadoInstance", Map.of("status", obj.status(), "contentType", obj.contentType(), "bytes", obj.body().length,
                    "containsDicomPart10", hasDicm, "ms", obj.millis()));
            out.put("ok", q.status() == 200 && studies.size() == 1 && md.status() == 200 && obj.status() == 200 && hasDicm);
        } catch (Exception e) {
            out.put("ok", false);
            out.put("error", e.getClass().getSimpleName() + ": " + e.getMessage());
        }
        return out;
    }

    private static int indexOf(byte[] hay, byte[] needle) {
        outer:
        for (int i = 0; i + needle.length <= hay.length; i++) {
            for (int j = 0; j < needle.length; j++) if (hay[i + j] != needle[j]) continue outer;
            return i;
        }
        return -1;
    }
}
