-- ============================================================================
-- KAWAL v3.0 — FASE 5: FIELD LOKASI/KONTAK/ALAMAT & AUDIT TRAIL APPROVAL
-- ============================================================================
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS latitude_ins DOUBLE PRECISION NULL,
  ADD COLUMN IF NOT EXISTS longitude_ins DOUBLE PRECISION NULL,
  ADD COLUMN IF NOT EXISTS contact_number TEXT NULL,
  ADD COLUMN IF NOT EXISTS address TEXT NULL,
  ADD COLUMN IF NOT EXISTS updated_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS updated_by_role TEXT NULL;

ALTER TABLE public.dispatch_tickets
  ADD COLUMN IF NOT EXISTS sa_reviewed_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS oc3_tif_reviewed_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS tsel_reviewed_by_name TEXT NULL;

NOTIFY pgrst, 'reload schema';
