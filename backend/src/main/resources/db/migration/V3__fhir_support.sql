-- Phase 9 (FHIR R4 read API): keep the DICOM values FHIR ImagingStudy needs. Values come from the received DICOM headers.
ALTER TABLE study_ref ADD COLUMN study_date VARCHAR(8);     -- DICOM StudyDate (YYYYMMDD) as received
ALTER TABLE study_ref ADD COLUMN study_time VARCHAR(16);    -- DICOM StudyTime as received
ALTER TABLE instance_ref ADD COLUMN modality VARCHAR(16);   -- DICOM Modality of the instance's series
ALTER TABLE instance_ref ADD COLUMN series_number INT;
ALTER TABLE instance_ref ADD COLUMN instance_number INT;

-- Fix: a BEFORE DELETE trigger must return OLD; returning NEW (NULL) silently skipped deletes of DRAFT reports.
-- FINAL reports stay immutable (update and delete raise).
CREATE OR REPLACE FUNCTION forbid_final_report_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF OLD.status = 'FINAL' THEN
        RAISE EXCEPTION 'final report % is immutable', OLD.id USING ERRCODE = 'check_violation';
    END IF;
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END $$;
