-- ImageFlow core schema (MVP subset of docs/design/DATABASE_DESIGN.md). Orthanc stays authoritative for DICOM objects:
-- no pixel data is stored here. Runs as the schema owner (imageflow_owner); runtime uses imageflow_app (see V2).

CREATE TABLE app_user (
    id                  UUID PRIMARY KEY,
    username            VARCHAR(64)  NOT NULL,
    display_name        VARCHAR(128) NOT NULL,
    password_hash       VARCHAR(255) NOT NULL,
    role                VARCHAR(32)  NOT NULL CHECK (role IN ('ADMIN','TECHNICIAN','RADIOLOGIST','REFERRING_DOCTOR')),
    enabled             BOOLEAN      NOT NULL DEFAULT TRUE,
    failed_login_count  INT          NOT NULL DEFAULT 0,
    locked_until        TIMESTAMPTZ,
    last_login_at       TIMESTAMPTZ,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_app_user_username ON app_user (lower(username));

CREATE TABLE patient (
    id           UUID PRIMARY KEY,
    family_name  VARCHAR(64) NOT NULL,
    given_name   VARCHAR(64) NOT NULL,
    birth_date   DATE        NOT NULL CHECK (birth_date > DATE '1900-01-01'),
    sex          CHAR(1)     NOT NULL CHECK (sex IN ('M','F','O','U')),
    created_by   UUID REFERENCES app_user(id),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    version      INT         NOT NULL DEFAULT 0
);
CREATE INDEX ix_patient_name ON patient (lower(family_name) text_pattern_ops, lower(given_name) text_pattern_ops);

CREATE TABLE patient_identifier (
    id          UUID PRIMARY KEY,
    patient_id  UUID        NOT NULL REFERENCES patient(id) ON DELETE CASCADE,
    issuer      VARCHAR(64) NOT NULL,
    value       VARCHAR(64) NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT uq_patient_identifier UNIQUE (issuer, value)
);
CREATE INDEX ix_patient_identifier_patient ON patient_identifier (patient_id);

CREATE TABLE exam_type (
    code      VARCHAR(32)  PRIMARY KEY,
    display   VARCHAR(128) NOT NULL,
    modality  VARCHAR(4)   NOT NULL CHECK (modality IN ('CT','MR','DX')),
    active    BOOLEAN      NOT NULL DEFAULT TRUE
);
INSERT INTO exam_type (code, display, modality) VALUES ('CT_CHEST','CT Chest','CT'), ('MR_BRAIN','MR Brain','MR'), ('DX_CHEST','DX Chest','DX');

CREATE SEQUENCE order_number_seq START 5001;

CREATE TABLE imaging_order (
    id                  UUID PRIMARY KEY,
    order_number        VARCHAR(32) NOT NULL UNIQUE,
    accession_number    VARCHAR(16) NOT NULL UNIQUE,
    patient_id          UUID        NOT NULL REFERENCES patient(id),
    exam_code           VARCHAR(32) NOT NULL REFERENCES exam_type(code),
    modality            VARCHAR(4)  NOT NULL,
    requesting_user_id  UUID        NOT NULL REFERENCES app_user(id),
    status              VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
                        CHECK (status IN ('SCHEDULED','IN_PROGRESS','IMAGES_AVAILABLE','REPORTED','CANCELLED')),
    clinical_note       VARCHAR(500),
    cancel_reason       VARCHAR(500),
    created_by          UUID        NOT NULL REFERENCES app_user(id),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ix_order_status ON imaging_order (status, modality);
CREATE INDEX ix_order_requester ON imaging_order (requesting_user_id, status);
CREATE INDEX ix_order_patient ON imaging_order (patient_id);

-- ---------------------------------------------------------------- integration (Orthanc references, no pixel data)
CREATE TABLE integration_checkpoint (
    name        VARCHAR(32) PRIMARY KEY,
    last_seq    BIGINT      NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO integration_checkpoint (name, last_seq) VALUES ('orthanc_changes', 0);

CREATE TABLE study_ref (
    orthanc_study_id     VARCHAR(64) PRIMARY KEY,
    study_uid            VARCHAR(64) NOT NULL,
    dicom_patient_id     VARCHAR(64),
    dicom_issuer         VARCHAR(64),
    dicom_accession      VARCHAR(64),
    dicom_patient_name   VARCHAR(324),
    dicom_birth_date     VARCHAR(16),
    dicom_sex            VARCHAR(16),
    study_description    VARCHAR(128),
    modalities           VARCHAR(64) NOT NULL DEFAULT '',
    first_received_at    TIMESTAMPTZ,
    last_received_at     TIMESTAMPTZ,
    stable_at            TIMESTAMPTZ,
    intra_inconsistent   BOOLEAN     NOT NULL DEFAULT FALSE,
    collision_reason     VARCHAR(40),
    missing_in_pacs      BOOLEAN     NOT NULL DEFAULT FALSE,
    completeness_state   VARCHAR(24) CHECK (completeness_state IN ('RECEIVING','AWAITING_VERIFICATION','INCOMPLETE','VERIFIED_COMPLETE','CONFLICT','MISSING_IN_PACS')),
    completeness_reason  VARCHAR(40),
    identity_state       VARCHAR(16) CHECK (identity_state IN ('PENDING','MATCHED','UNMATCHED','CONFLICT','REJECTED')),
    identity_reason      VARCHAR(40),
    identity_method      VARCHAR(8)  NOT NULL DEFAULT 'AUTO' CHECK (identity_method IN ('AUTO','MANUAL')),
    patient_key          VARCHAR(64),
    order_number         VARCHAR(32),
    manifest_id          VARCHAR(64),
    flags                VARCHAR(256) NOT NULL DEFAULT '',
    expected_count       INT,
    matched_count        INT,
    updated_at           TIMESTAMPTZ,
    CONSTRAINT ck_link_requires_match CHECK ((identity_state = 'MATCHED') = (patient_key IS NOT NULL AND order_number IS NOT NULL) OR identity_state IS NULL)
);
CREATE INDEX ix_study_uid ON study_ref (study_uid);
CREATE INDEX ix_study_states ON study_ref (identity_state, completeness_state);
-- one study per order, enforced by the database (FR-REC-010)
CREATE UNIQUE INDEX uq_study_order_matched ON study_ref (order_number) WHERE identity_state = 'MATCHED';

CREATE TABLE instance_ref (
    orthanc_instance_id  VARCHAR(64) PRIMARY KEY,
    orthanc_study_id     VARCHAR(64) NOT NULL,
    series_uid           VARCHAR(64) NOT NULL,
    sop_uid              VARCHAR(64) NOT NULL,
    sop_class_uid        VARCHAR(64),
    received_at          TIMESTAMPTZ NOT NULL
);
CREATE INDEX ix_instance_sop ON instance_ref (sop_uid);
CREATE INDEX ix_instance_study ON instance_ref (orthanc_study_id);
CREATE INDEX ix_instance_series ON instance_ref (series_uid);

CREATE TABLE workflow_event (
    id          BIGSERIAL PRIMARY KEY,
    event_type  VARCHAR(48)  NOT NULL,
    object_id   VARCHAR(64)  NOT NULL,
    detail      VARCHAR(400) NOT NULL DEFAULT '',
    created_at  TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_event UNIQUE (event_type, object_id, detail)
);
CREATE INDEX ix_event_object ON workflow_event (object_id, created_at);

CREATE TABLE ingestion_error (
    id           BIGSERIAL PRIMARY KEY,
    change_seq   BIGINT,
    change_type  VARCHAR(32),
    resource_id  VARCHAR(64),
    error        VARCHAR(1000),
    attempts     INT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- simulator transmissions (two-step manifest)
CREATE TABLE transmission (
    job_id          VARCHAR(64) PRIMARY KEY,
    study_uid       VARCHAR(64) NOT NULL,
    status          VARCHAR(16) NOT NULL CHECK (status IN ('ANNOUNCED','REPORTED')),
    announcement    JSONB       NOT NULL,
    result          JSONB,
    expected_count  INT         NOT NULL,
    announced_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    reported_at     TIMESTAMPTZ
);
CREATE INDEX ix_transmission_study ON transmission (study_uid, announced_at DESC);

-- ---------------------------------------------------------------- reconciliation decisions (append-only)
CREATE TABLE reconciliation_action (
    id                BIGSERIAL PRIMARY KEY,
    orthanc_study_id  VARCHAR(64) NOT NULL REFERENCES study_ref(orthanc_study_id),
    action            VARCHAR(16) NOT NULL CHECK (action IN ('LINK','REJECT')),
    patient_key       VARCHAR(64),
    order_number      VARCHAR(32),
    previous_state    VARCHAR(40),
    reason            VARCHAR(500) NOT NULL,
    actor_id          UUID NOT NULL REFERENCES app_user(id),
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------- reports
CREATE TABLE report (
    id                UUID PRIMARY KEY,
    orthanc_study_id  VARCHAR(64) NOT NULL UNIQUE REFERENCES study_ref(orthanc_study_id),
    order_number      VARCHAR(32) NOT NULL REFERENCES imaging_order(order_number),
    status            VARCHAR(12) NOT NULL CHECK (status IN ('DRAFT','FINAL')),
    findings          TEXT        NOT NULL DEFAULT '',
    impression        TEXT        NOT NULL DEFAULT '',
    author_id         UUID        NOT NULL REFERENCES app_user(id),
    finalized_by      UUID REFERENCES app_user(id),
    finalized_at      TIMESTAMPTZ,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    version           INT         NOT NULL DEFAULT 0,
    CONSTRAINT ck_final_complete CHECK (status <> 'FINAL' OR (finalized_at IS NOT NULL AND length(trim(findings)) > 0 AND length(trim(impression)) > 0))
);

-- FINAL reports are immutable at the database level as well (defence in depth for FR-RPT-005)
CREATE FUNCTION forbid_final_report_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'FINAL' THEN
        RAISE EXCEPTION 'final report % is immutable', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trg_report_final_immutable BEFORE UPDATE OR DELETE ON report FOR EACH ROW EXECUTE FUNCTION forbid_final_report_update();

-- ---------------------------------------------------------------- audit (append-only via grants, see V2)
CREATE TABLE audit_event (
    id           BIGSERIAL PRIMARY KEY,
    occurred_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    actor        VARCHAR(64) NOT NULL,
    actor_role   VARCHAR(32),
    action       VARCHAR(48) NOT NULL,
    object_type  VARCHAR(32),
    object_id    VARCHAR(64),
    outcome      VARCHAR(8)  NOT NULL CHECK (outcome IN ('SUCCESS','DENIED','FAILURE')),
    detail       VARCHAR(400),
    source_ip    VARCHAR(64)
);
CREATE INDEX ix_audit_time ON audit_event (occurred_at DESC);
CREATE INDEX ix_audit_object ON audit_event (object_type, object_id);
CREATE INDEX ix_audit_action ON audit_event (action, occurred_at DESC);
