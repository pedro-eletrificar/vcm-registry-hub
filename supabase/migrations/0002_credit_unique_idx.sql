-- Partial unique index on credits to prevent duplicate rows from repeated
-- ingestion runs. Covers the most common case: credits with a serial number.
-- Credits without serial numbers (some ACR/CAR block serials) are handled
-- by the delete+insert strategy in the runner (no index needed).

CREATE UNIQUE INDEX IF NOT EXISTS credits_serial_uq
  ON credits (source_registry, source_project_id, serial_number)
  WHERE serial_number IS NOT NULL;
