# ImageFlow Modality Simulator (`imageflow_sim`)

The simulator prepares **fictional** studies from synthetic or approved DICOM data and sends them with **real DICOM C-STORE**.

- It does not simulate imaging physics.
- It never declares a study complete. Completeness is verified against the PACS by the integration component.

**Non-clinical.**

## Setup (user-level; no admin rights needed)
```powershell
cd "D:\Image Flow\simulator"
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python -m pip install -e .
```

## Commands
Run these from `simulator\`. Use `.venv\Scripts\python -m imageflow_sim <command> -h` for full help.

| Command | Purpose |
|---|---|
| `env --config configs\destination.local.json` | Show versions and the effective destination |
| `generate --modality CT\|MR\|DX --out DIR [--count N --size PX]` | Create synthetic phantom test objects, marked as synthetic |
| `validate --source DIR [--modality CT]` | Recursive discovery; checks SOP class and transfer syntax; reports malformed files, duplicates and the study/series summary |
| `prepare --source DIR --job configs\jobs\demo-ct.json [--runs runs]` | Applies the fictional identity, remaps UIDs consistently, verifies the prepared copies and writes step-1 `manifest.json` |
| `echo [--config ... \| --host --port --called-aet --calling-aet]` | Real C-ECHO |
| `send --run runs\<id> [--abort-after N]` | Real C-STORE of all instances. Every response is recorded in `result.json` |
| `retry --run runs\<id>` | Resends only instances without a SUCCESS or WARNING response, using the same UIDs |
| `status --run runs\<id> [--json]` | Shows the recorded results |

**Exit codes:**

| Code | Meaning |
|---|---|
| 0 | OK |
| 1 | Warnings, failures or instances not sent |
| 2 | Association not established |
| 3 | Validation or preparation error |
| 4 | Configuration or usage error |

The default destination is `IMAGEFLOW_PACS@127.0.0.1:4242`. The calling AE title defaults to `IFSIM_<modality>`.

## Tests
```powershell
.venv\Scripts\python -m pytest -rs
```

| Group | What it does |
|---|---|
| Unit tests | Mocked where marked. No networking. |
| `localscp` | **Real DICOM over loopback** against an in-process pynetdicom test SCP. This is **not Orthanc**. |
| `orthanc` | Real Orthanc integration. Skipped unless Orthanc is running (`scripts\start-orthanc.ps1`). |

`tools\local_test_scp.py` is a standalone pynetdicom test receiver for offline demos and measurements. It is not a PACS.

## Files written per run (`runs\<manifestId>\`)
All of these are fictional data, outside source control.
- `prepared\*.dcm`
- `manifest.json` (step 1: expected instances, with file and pixel SHA-256)
- `result.json` (step 2: per-instance outcome and DIMSE status, plus sessions)
- `uid-map.json`
- `job.json`
- `simulator.log.jsonl` (structured; contains no names, birth dates or credentials)
