-- ============================================================================
-- KAWAL v3.0 — PERBAIKAN RLS 8 ROLE (TEKNISI, HELPDESK, OC3, TIF, TSEL)
-- ============================================================================
-- Mengatasi kendala akun Teknisi (dan role baru lainnya) yang mendapat 0 baris
-- saat membaca master_teknisi / master_tim / tim_anggota / roster_harian / orders
-- karena policy RLS lama hanya mengizinkan admin / service_area / viewer.
--
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.
-- ============================================================================

GRANT USAGE ON SCHEMA public TO authenticated, service_role;

-- 1. Pastikan GRANT dasar untuk tabel operasional & master tersedia
GRANT SELECT ON TABLE
  public.user_profiles,
  public.master_teknisi,
  public.master_tim,
  public.tim_anggota,
  public.roster_harian,
  public.orders,
  public.order_workorders,
  public.order_tim_history,
  public.sync_metadata
TO authenticated, service_role;

GRANT UPDATE ON TABLE public.orders TO authenticated, service_role;
GRANT INSERT, UPDATE, DELETE ON TABLE public.order_tim_history TO authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
  public.telegram_groups,
  public.dispatch_tickets,
  public.activation_submissions,
  public.ticket_evidences,
  public.ticket_logs
TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.kawal_current_role() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kawal_current_sa() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.kawal_is_admin() TO authenticated, service_role;

-- 2. Pastikan user selalu dapat membaca profilnya sendiri di user_profiles
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'user_profiles'
  ) THEN
    DROP POLICY IF EXISTS "kawal_v3_user_profiles_self_select" ON public.user_profiles;
    CREATE POLICY "kawal_v3_user_profiles_self_select"
      ON public.user_profiles
      FOR SELECT
      TO authenticated
      USING (id = auth.uid() OR public.kawal_is_admin());
  END IF;
END $$;

-- 3. Tambahkan policy SELECT permisif untuk seluruh 8 role aktif pada tabel core
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'master_teknisi',
    'master_tim',
    'tim_anggota',
    'roster_harian',
    'orders',
    'order_workorders',
    'order_tim_history',
    'sync_metadata'
  ]
  LOOP
    IF EXISTS (
      SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = tbl
    ) THEN
      EXECUTE format('DROP POLICY IF EXISTS "kawal_v3_all_roles_select" ON public.%I', tbl);
      EXECUTE format(
        'CREATE POLICY "kawal_v3_all_roles_select" ON public.%I FOR SELECT TO authenticated USING (public.kawal_current_role() IN (''admin'',''service_area'',''teknisi'',''helpdesk'',''oc3'',''tif'',''tsel'',''viewer''))',
        tbl
      );
    END IF;
  END LOOP;
END $$;

-- 4. Izinkan role teknisi & helpdesk memperbarui orders & order_tim_history saat submit Aktivasi/Kendala/PS
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'orders') THEN
    DROP POLICY IF EXISTS "kawal_v3_ops_update_orders" ON public.orders;
    CREATE POLICY "kawal_v3_ops_update_orders"
      ON public.orders
      FOR UPDATE
      TO authenticated
      USING (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'))
      WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'));
  END IF;

  IF EXISTS (SELECT 1 FROM pg_tables WHERE schemaname = 'public' AND tablename = 'order_tim_history') THEN
    DROP POLICY IF EXISTS "kawal_v3_ops_write_tim_history" ON public.order_tim_history;
    CREATE POLICY "kawal_v3_ops_write_tim_history"
      ON public.order_tim_history
      FOR ALL
      TO authenticated
      USING (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'))
      WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'));
  END IF;
END $$;

-- 5. Backfill otomatis teknisi_id pada user_profiles bila ada akun teknisi yang belum tertaut
UPDATE public.user_profiles p
SET teknisi_id = t.id::TEXT,
    service_area = COALESCE(p.service_area, t.service_area)
FROM public.master_teknisi t
WHERE p.role = 'teknisi'
  AND (p.teknisi_id IS NULL OR btrim(p.teknisi_id) = '')
  AND (
    (t.nik IS NOT NULL AND btrim(t.nik) <> '' AND lower(regexp_replace(COALESCE(p.email, ''), '@prov\.com$', '', 'i')) = lower(btrim(t.nik)))
    OR upper(btrim(COALESCE(p.full_name, ''))) = upper(btrim(t.nama))
  );

NOTIFY pgrst, 'reload schema';

-- Verifikasi keterhubungan akun teknisi dengan tim & roster hari ini
SELECT
  regexp_replace(COALESCE(p.email, ''), '@prov\.com$', '', 'i') AS login_id,
  p.full_name,
  p.teknisi_id,
  t.nama AS master_nama,
  mt.nama_tim AS tim_mapping
FROM public.user_profiles p
LEFT JOIN public.master_teknisi t ON t.id::TEXT = p.teknisi_id
LEFT JOIN public.tim_anggota ta ON ta.teknisi_id::TEXT = p.teknisi_id
LEFT JOIN public.master_tim mt ON mt.id = ta.tim_id
WHERE p.role = 'teknisi'
ORDER BY p.full_name;
