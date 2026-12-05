"""Destination (PACS) configuration loading and validation."""
from __future__ import annotations

import json
import re
from dataclasses import asdict, dataclass
from pathlib import Path


class ConfigError(ValueError):
    """Invalid configuration supplied by the user."""


_AET_RE = re.compile(r"^[\x20-\x5B\x5D-\x7E]{1,16}$")  # printable ASCII without backslash, 1..16 chars


def validate_aet(value: str, field: str) -> str:
    if not isinstance(value, str) or not _AET_RE.match(value) or not value.strip():
        raise ConfigError(f"{field} must be 1-16 printable ASCII characters, not all spaces, without backslash (got {value!r})")
    return value.strip()


@dataclass(frozen=True)
class Destination:
    host: str = "127.0.0.1"
    port: int = 4242
    called_aet: str = "IMAGEFLOW_PACS"
    calling_aet: str = "IFSIM_CT"
    connection_timeout: float = 5.0
    acse_timeout: float = 10.0
    dimse_timeout: float = 30.0
    network_timeout: float = 30.0
    max_retries: int = 2          # extra association attempts after the first, for transient failures only
    retry_backoff: float = 1.0    # seconds, doubled per attempt

    def validated(self) -> "Destination":
        if not isinstance(self.host, str) or not self.host.strip():
            raise ConfigError("host must be a non-empty hostname or IP address")
        if not isinstance(self.port, int) or isinstance(self.port, bool) or not 1 <= self.port <= 65535:
            raise ConfigError(f"port must be an integer 1-65535 (got {self.port!r})")
        validate_aet(self.called_aet, "called_aet")
        validate_aet(self.calling_aet, "calling_aet")
        for name in ("connection_timeout", "acse_timeout", "dimse_timeout", "network_timeout"):
            v = getattr(self, name)
            if not isinstance(v, (int, float)) or v <= 0 or v > 600:
                raise ConfigError(f"{name} must be > 0 and <= 600 seconds (got {v!r})")
        if not isinstance(self.max_retries, int) or not 0 <= self.max_retries <= 5:
            raise ConfigError(f"max_retries must be 0-5 (got {self.max_retries!r})")
        if not isinstance(self.retry_backoff, (int, float)) or not 0 <= self.retry_backoff <= 30:
            raise ConfigError(f"retry_backoff must be 0-30 seconds (got {self.retry_backoff!r})")
        return self

    def to_dict(self) -> dict:
        return asdict(self)


def load_destination(path: str | Path | None = None, **overrides) -> Destination:
    data: dict = {}
    if path:
        p = Path(path)
        if not p.is_file():
            raise ConfigError(f"destination config not found: {p}")
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise ConfigError(f"destination config is not valid JSON: {exc}") from exc
        unknown = set(data) - set(Destination.__dataclass_fields__)
        if unknown:
            raise ConfigError(f"unknown destination config keys: {sorted(unknown)}")
    data.update({k: v for k, v in overrides.items() if v is not None})
    try:
        return Destination(**data).validated()
    except TypeError as exc:
        raise ConfigError(str(exc)) from exc
