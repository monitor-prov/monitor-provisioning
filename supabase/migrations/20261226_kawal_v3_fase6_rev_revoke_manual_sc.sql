-- ============================================================================
-- KAWAL v3.0 — FASE 6: REVISI PARSIAL, BATAL ACT/REVOKE, TAMBAH SC MANUAL (HD/ADMIN)
-- ============================================================================
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.

ALTER TABLE public.dispatch_tickets
  ADD COLUMN IF NOT EXISTS revision_requested_fields TEXT[] NULL,
  ADD COLUMN IF NOT EXISTS revision_note TEXT NULL,
  ADD COLUMN IF NOT EXISTS revision_requested_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS revoked_by UUID NULL,
  ADD COLUMN IF NOT EXISTS revoked_by_name TEXT NULL,
  ADD COLUMN IF NOT EXISTS revoke_reason TEXT NULL;

-- Pastikan workflow_stage mendukung 'REVOKED' jika ada check constraint lama
ALTER TABLE public.dispatch_tickets
  DROP CONSTRAINT IF EXISTS dispatch_tickets_workflow_stage_check;

-- Pastikan role helpdesk & admin diizinkan INSERT order manual ke public.orders
DROP POLICY IF EXISTS "orders_insert_hd_admin" ON public.orders;
CREATE POLICY "orders_insert_hd_admin"
  ON public.orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.user_profiles up
      WHERE up.id = auth.uid()
        AND up.is_active IS DISTINCT FROM false
        AND lower(up.role) IN ('admin', 'helpdesk')
    )
  );

NOTIFY pgrst, 'reload schema';
