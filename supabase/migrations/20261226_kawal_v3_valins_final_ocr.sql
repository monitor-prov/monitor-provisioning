-- ============================================================================
-- KAWAL v3.0 — VALINS AKHIR + GEMINI OCR & MANUAL BYPASS
-- ============================================================================
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.

ALTER TABLE public.dispatch_tickets
  ADD COLUMN IF NOT EXISTS valins_final_status TEXT NOT NULL DEFAULT 'NONE',
  ADD COLUMN IF NOT EXISTS valins_final_requested_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS valins_final_requested_by UUID NULL,
  ADD COLUMN IF NOT EXISTS valins_final_ocr_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS valins_final_ocr_status TEXT NULL,
  ADD COLUMN IF NOT EXISTS valins_final_ocr_raw TEXT NULL,
  ADD COLUMN IF NOT EXISTS valins_final_verified_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS valins_final_bypassed_by UUID NULL,
  ADD COLUMN IF NOT EXISTS valins_final_bypassed_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS valins_final_bypass_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS valins_final_manual_id TEXT NULL;

NOTIFY pgrst, 'reload schema';
