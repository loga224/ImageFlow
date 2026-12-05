"""Two-step manifest registration with the ImageFlow backend (D-030).

Enabled when IMAGEFLOW_API_URL and IMAGEFLOW_API_KEY are set (never passed on the command line, so they stay out
of shell history). Step 1 is sent BEFORE any C-STORE; step 2 after the session (including partial sessions).
"""
from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request

from .manifest import RESULT_SCHEMA, Run


class ApiError(RuntimeError):
    pass


def configured() -> bool:
    return bool(os.environ.get("IMAGEFLOW_API_URL") and os.environ.get("IMAGEFLOW_API_KEY"))


def _call(method: str, path: str, body: dict, retries: int = 3) -> int:
    url = os.environ["IMAGEFLOW_API_URL"].rstrip("/") + path
    data = json.dumps(body).encode("utf-8")
    last = None
    for attempt in range(retries):
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={"Content-Type": "application/json", "X-ImageFlow-Api-Key": os.environ["IMAGEFLOW_API_KEY"]})
        try:
            with urllib.request.urlopen(req, timeout=10) as r:
                return r.status
        except urllib.error.HTTPError as e:
            if e.code < 500:
                raise ApiError(f"{method} {path} rejected: HTTP {e.code} {e.read()[:300].decode('utf-8', 'replace')}") from e
            last = e
        except (urllib.error.URLError, OSError) as e:
            last = e
        time.sleep(0.5 * (2 ** attempt))
    raise ApiError(f"{method} {path} failed after {retries} attempt(s): {last}")


def announce(run: Run) -> int:
    """Step 1. Idempotent (same jobId + identical payload -> 200)."""
    import copy
    a = copy.deepcopy({k: v for k, v in run.announcement.items() if k != "note"})   # never mutate the run's own manifest
    for s in a["expected"]["series"]:
        s["instances"] = [{k: i[k] for k in ("sopInstanceUid", "sopClassUid", "sha256", "pixelSha256") if k in i} for i in s["instances"]]
    return _call("POST", "/api/v1/transmissions", a)


def report(run: Run) -> int:
    """Step 2: per-instance outcomes so far."""
    body = {"schema": RESULT_SCHEMA, "jobId": run.announcement["jobId"],
            "instances": [{"sopInstanceUid": uid, "outcome": r["outcome"], "dimseStatus": r["dimseStatus"]} for uid, r in run.result["instances"].items()],
            "sessions": run.result["sessions"], "summary": run.summary()}
    return _call("PUT", f"/api/v1/transmissions/{run.announcement['jobId']}/result", body)
