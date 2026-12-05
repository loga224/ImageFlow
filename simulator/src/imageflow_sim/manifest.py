"""Two-step transmission manifest (local implementation).

Step 1 (announcement, manifest.json) is written at preparation time.
Step 2 (result.json) is updated after every send/retry session.

LOCAL IMPLEMENTATION: the ImageFlow backend manifest API (POST /api/v1/transmissions,
PUT /api/v1/transmissions/{jobId}/result) does not exist yet. The schemas match
docs/design/DICOM_INTEGRATION_DESIGN.md §5 so they can be submitted once it exists.
"""
from __future__ import annotations

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

ANNOUNCEMENT_SCHEMA = "imageflow.transmission/v1"
RESULT_SCHEMA = "imageflow.transmission-result/v1"
OUTCOMES = ("PENDING", "SUCCESS", "WARNING", "FAILURE", "NOT_SENT")


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def write_json(path: Path, data: dict) -> None:
    """Atomic write (temp file + replace) so an interrupted run never leaves a half-written manifest."""
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=path.name, suffix=".tmp")
    with os.fdopen(fd, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=2)
    os.replace(tmp, path)


def read_json(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


class Run:
    """A prepared run directory: manifest.json (announcement) + result.json (step 2)."""

    def __init__(self, run_dir: str | Path):
        self.dir = Path(run_dir)
        if not (self.dir / "manifest.json").is_file():
            raise FileNotFoundError(f"not a prepared run (manifest.json missing): {self.dir}")
        self.announcement = read_json(self.dir / "manifest.json")
        if self.announcement.get("schema") != ANNOUNCEMENT_SCHEMA:
            raise ValueError(f"unexpected manifest schema: {self.announcement.get('schema')}")
        rp = self.dir / "result.json"
        self.result = read_json(rp) if rp.is_file() else self._empty_result()

    @property
    def manifest_id(self) -> str:
        return self.announcement["manifestId"]

    @property
    def study_uid(self) -> str:
        return self.announcement["studyInstanceUid"]

    def expected_instances(self) -> list[dict]:
        return [inst for s in self.announcement["expected"]["series"] for inst in s["instances"]]

    def _empty_result(self) -> dict:
        return {
            "schema": RESULT_SCHEMA,
            "jobId": self.announcement["jobId"],
            "manifestId": self.announcement["manifestId"],
            "studyInstanceUid": self.announcement["studyInstanceUid"],
            "instances": {i["sopInstanceUid"]: {"outcome": "PENDING", "dimseStatus": None, "attempts": 0, "lastAttemptAt": None, "detail": None}
                          for s in self.announcement["expected"]["series"] for i in s["instances"]},
            "sessions": [],
            "completenessVerified": False,
            "note": "Records C-STORE responses only. A successful response is a claim by the receiver; completeness must be verified in the PACS.",
        }

    def record(self, sop_uid: str, outcome: str, dimse_status: int | None, detail: str | None = None) -> None:
        if outcome not in OUTCOMES:
            raise ValueError(outcome)
        rec = self.result["instances"][sop_uid]
        if outcome != "NOT_SENT":
            rec["attempts"] += 1
            rec["lastAttemptAt"] = now_iso()
        rec["outcome"], rec["dimseStatus"], rec["detail"] = outcome, dimse_status, detail

    def add_session(self, session: dict) -> None:
        self.result["sessions"].append(session)

    def save(self) -> None:
        self.result["summary"] = self.summary()
        write_json(self.dir / "result.json", self.result)

    def summary(self) -> dict:
        counts = {o: 0 for o in OUTCOMES}
        for rec in self.result["instances"].values():
            counts[rec["outcome"]] += 1
        return {"expected": len(self.result["instances"]), "success": counts["SUCCESS"], "warning": counts["WARNING"],
                "failure": counts["FAILURE"], "notSent": counts["NOT_SENT"] + counts["PENDING"],
                "transmitted": counts["SUCCESS"] + counts["WARNING"]}

    def pending_for_retry(self) -> list[str]:
        """Instances whose latest outcome is not a non-failure response (FAILURE, NOT_SENT, PENDING)."""
        return [uid for uid, rec in self.result["instances"].items() if rec["outcome"] not in ("SUCCESS", "WARNING")]
