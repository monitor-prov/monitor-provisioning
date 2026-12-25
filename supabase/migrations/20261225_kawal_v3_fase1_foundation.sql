-- ============================================================================
-- KAWAL v3.0 — FASE 1 DATABASE FOUNDATION MIGRATION
-- ============================================================================
-- Mencakup:
-- 1. Upgrade user_profiles: 8 Role (admin, service_area, teknisi, helpdesk,
--    oc3, tif, tsel, viewer) + kolom teknisi_id untuk tautan akun teknisi.
-- 2. Update RPC manajemen user (admin_list_users, admin_create_user,
--    admin_update_user_profile) agar mendukung 8 role & teknisi_id.
-- 3. Tabel telegram_groups (kelola Group Aktivasi & Group Kendala per SA).
-- 4. Tabel fondasi workflow dispatch v3.0 (siap untuk Fase 2-5):
--    - dispatch_tickets
--    - activation_submissions (+ RPC validasi unik BC DC sesuai aturan bisnis)
--    - ticket_evidences
--    - ticket_logs
--    - Atomic RPC hd_pickup_ticket & claim_ps_notification (anti-dobel)
-- 5. RLS Policy & Supabase Realtime publication.
--
-- Aman dijalankan ulang (idempotent). Jalankan di Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. UPGRADE public.user_profiles (8 ROLE + teknisi_id)
-- ----------------------------------------------------------------------------
ALTER TABLE public.user_profiles
  ADD COLUMN IF NOT EXISTS teknisi_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_user_profiles_teknisi_id
  ON public.user_profiles (teknisi_id)
  WHERE teknisi_id IS NOT NULL;

-- Hapus CHECK constraint lama pada kolom role (apa pun namanya), lalu buat baru
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'user_profiles'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_profiles DROP CONSTRAINT IF EXISTS %I', r.conname);
  END LOOP;
END $$;

ALTER TABLE public.user_profiles
  ADD CONSTRAINT user_profiles_role_check
  CHECK (role IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel', 'viewer'));

-- Helper functions SECURITY DEFINER agar RLS tidak rekursif
CREATE OR REPLACE FUNCTION public.kawal_current_role()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT lower(role) FROM public.user_profiles WHERE id = auth.uid() LIMIT 1),
    'viewer'
  );
$$;

CREATE OR REPLACE FUNCTION public.kawal_current_sa()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT service_area FROM public.user_profiles WHERE id = auth.uid() LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.kawal_is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT public.kawal_current_role() = 'admin';
$$;

-- ----------------------------------------------------------------------------
-- 2. UPDATE RPC MANAJEMEN USER (8 ROLE + teknisi_id)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_list_users();

CREATE OR REPLACE FUNCTION public.admin_list_users()
RETURNS TABLE (
  id UUID,
  email TEXT,
  full_name TEXT,
  role TEXT,
  service_area TEXT,
  teknisi_id TEXT,
  is_active BOOLEAN,
  must_change_password BOOLEAN,
  last_sign_in_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF NOT public.kawal_is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat melihat daftar user.';
  END IF;

  RETURN QUERY
  SELECT
    u.id,
    u.email::TEXT,
    COALESCE(p.full_name, u.raw_user_meta_data->>'full_name', split_part(u.email::TEXT, '@', 1))::TEXT AS full_name,
    COALESCE(p.role, u.raw_app_meta_data->>'role', 'viewer')::TEXT AS role,
    p.service_area::TEXT,
    p.teknisi_id::TEXT,
    COALESCE(p.is_active, TRUE) AS is_active,
    COALESCE(p.must_change_password, FALSE) AS must_change_password,
    u.last_sign_in_at,
    u.created_at
  FROM auth.users u
  LEFT JOIN public.user_profiles p ON p.id = u.id
  ORDER BY u.created_at DESC;
END;
$$;

-- Hapus overload lama 5 argumen jika ada agar tidak bentrok di PostgREST
DROP FUNCTION IF EXISTS public.admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.admin_create_user(
  p_email TEXT,
  p_password TEXT,
  p_full_name TEXT,
  p_role TEXT DEFAULT 'viewer',
  p_service_area TEXT DEFAULT NULL,
  p_teknisi_id TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_email TEXT;
  v_role TEXT;
  v_sa TEXT;
  v_tek_id TEXT;
  v_user_id UUID;
  v_encrypted_pw TEXT;
BEGIN
  IF NOT public.kawal_is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat membuat user.';
  END IF;

  v_email := lower(btrim(COALESCE(p_email, '')));
  IF v_email = '' OR position('@' IN v_email) = 0 THEN
    RAISE EXCEPTION 'Format email/login tidak valid.';
  END IF;

  IF length(COALESCE(p_password, '')) < 8 THEN
    RAISE EXCEPTION 'Password minimal 8 karakter.';
  END IF;

  v_role := lower(btrim(COALESCE(p_role, 'viewer')));
  IF v_role NOT IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel', 'viewer') THEN
    RAISE EXCEPTION 'Role tidak valid: %', v_role;
  END IF;

  IF v_role IN ('service_area', 'teknisi') THEN
    v_sa := NULLIF(btrim(COALESCE(p_service_area, '')), '');
  ELSE
    v_sa := NULL;
  END IF;

  IF v_role = 'teknisi' THEN
    v_tek_id := NULLIF(btrim(COALESCE(p_teknisi_id, '')), '');
  ELSE
    v_tek_id := NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) THEN
    RAISE EXCEPTION 'Akun dengan login % sudah terdaftar.', v_email;
  END IF;

  v_user_id := gen_random_uuid();
  v_encrypted_pw := crypt(p_password, gen_salt('bf'));

  INSERT INTO auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    confirmation_token,
    recovery_token,
    email_change_token_new,
    email_change,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    v_encrypted_pw,
    now(),
    '',
    '',
    '',
    '',
    jsonb_build_object(
      'provider', 'email',
      'providers', ARRAY['email'],
      'role', v_role,
      'service_area', v_sa
    ),
    jsonb_build_object(
      'full_name', btrim(COALESCE(p_full_name, '')),
      'role', v_role,
      'service_area', v_sa,
      'teknisi_id', v_tek_id
    ),
    now(),
    now()
  );

  INSERT INTO auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) VALUES (
    gen_random_uuid(),
    v_user_id,
    v_user_id::TEXT,
    jsonb_build_object('sub', v_user_id::TEXT, 'email', v_email),
    'email',
    now(),
    now(),
    now()
  );

  INSERT INTO public.user_profiles (
    id,
    full_name,
    role,
    service_area,
    teknisi_id,
    is_active,
    must_change_password
  ) VALUES (
    v_user_id,
    btrim(COALESCE(p_full_name, '')),
    v_role,
    v_sa,
    v_tek_id,
    TRUE,
    TRUE
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    service_area = EXCLUDED.service_area,
    teknisi_id = EXCLUDED.teknisi_id,
    is_active = TRUE,
    must_change_password = TRUE;

  RETURN jsonb_build_object('id', v_user_id, 'email', v_email, 'role', v_role);
END;
$$;

DROP FUNCTION IF EXISTS public.admin_update_user_profile(UUID, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.admin_update_user_profile(UUID, TEXT, TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.admin_update_user_profile(
  p_user_id UUID,
  p_full_name TEXT,
  p_role TEXT,
  p_service_area TEXT DEFAULT NULL,
  p_teknisi_id TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role TEXT;
  v_sa TEXT;
  v_tek_id TEXT;
BEGIN
  IF NOT public.kawal_is_admin() THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat memperbarui profil user.';
  END IF;

  v_role := lower(btrim(COALESCE(p_role, 'viewer')));
  IF v_role NOT IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel', 'viewer') THEN
    RAISE EXCEPTION 'Role tidak valid: %', v_role;
  END IF;

  IF v_role IN ('service_area', 'teknisi') THEN
    v_sa := NULLIF(btrim(COALESCE(p_service_area, '')), '');
  ELSE
    v_sa := NULL;
  END IF;

  IF v_role = 'teknisi' THEN
    v_tek_id := NULLIF(btrim(COALESCE(p_teknisi_id, '')), '');
  ELSE
    v_tek_id := NULL;
  END IF;

  INSERT INTO public.user_profiles (id, full_name, role, service_area, teknisi_id, is_active)
  VALUES (p_user_id, btrim(COALESCE(p_full_name, '')), v_role, v_sa, v_tek_id, TRUE)
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = EXCLUDED.role,
    service_area = EXCLUDED.service_area,
    teknisi_id = EXCLUDED.teknisi_id;

  UPDATE auth.users
  SET
    raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', v_role, 'service_area', v_sa),
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object(
        'full_name', btrim(COALESCE(p_full_name, '')),
        'role', v_role,
        'service_area', v_sa,
        'teknisi_id', v_tek_id
      ),
    updated_at = now()
  WHERE id = p_user_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_users() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_user(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_user_profile(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. TABEL public.telegram_groups (MENU ADMIN BOT & GROUP PER SERVICE AREA)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.telegram_groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  service_area TEXT NOT NULL,
  group_type TEXT NOT NULL CHECK (group_type IN ('AKTIVASI', 'KENDALA')),
  group_name TEXT NOT NULL,
  chat_id TEXT NOT NULL,
  message_thread_id BIGINT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT NULL,
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_telegram_groups_sa_type_chat
  ON public.telegram_groups (service_area, group_type, chat_id);

CREATE INDEX IF NOT EXISTS idx_telegram_groups_lookup
  ON public.telegram_groups (service_area, group_type, is_active);

ALTER TABLE public.telegram_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "telegram_groups_select_auth" ON public.telegram_groups;
CREATE POLICY "telegram_groups_select_auth"
  ON public.telegram_groups
  FOR SELECT
  TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "telegram_groups_admin_all" ON public.telegram_groups;
CREATE POLICY "telegram_groups_admin_all"
  ON public.telegram_groups
  FOR ALL
  TO authenticated
  USING (public.kawal_is_admin())
  WITH CHECK (public.kawal_is_admin());

-- ----------------------------------------------------------------------------
-- 4. TABEL FONDASI DISPATCH BERTINGKAT v3.0 (SIAP FASE 2 - FASE 5)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dispatch_tickets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_no TEXT NOT NULL UNIQUE,
  sc_normalized TEXT NOT NULL,
  wo_number TEXT NULL,
  service_area TEXT NOT NULL,
  ticket_type TEXT NOT NULL DEFAULT 'ASSIGNMENT'
    CHECK (ticket_type IN ('ASSIGNMENT', 'AKTIVASI', 'KENDALA')),
  workflow_stage TEXT NOT NULL DEFAULT 'ASSIGNED_TO_TECH'
    CHECK (workflow_stage IN (
      'ASSIGNED_TO_TECH',
      'KENDALA_REVIEW_SA',
      'RETURNED_TO_TECH',
      'ESCALATED_OC3_TIF',
      'ESCALATED_TSEL_CUST_IZIN',
      'ESCALATED_TSEL_JT',
      'ESCALATED_TSEL_CANCEL',
      'RETURNED_TO_SA',
      'CANCLWORK_RECOMMENDED',
      'REQ_AKTIVASI',
      'HD_IN_PROGRESS',
      'PS_COMPLETED'
    )),
  tim_id TEXT NULL,
  tim_nama TEXT NULL,
  mitra TEXT NULL,
  teknisi_1_id TEXT NULL,
  teknisi_1_nama TEXT NULL,
  teknisi_2_id TEXT NULL,
  teknisi_2_nama TEXT NULL,
  assigned_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  submitted_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_by_name TEXT NULL,
  submitted_at TIMESTAMPTZ NULL,
  kendala_kategori TEXT NULL,
  kendala_sub TEXT NULL,
  kendala_keterangan TEXT NULL,
  kendala_catatan TEXT NULL,
  jt_type TEXT NULL CHECK (jt_type IS NULL OR jt_type IN ('PT2', 'PT3', 'PT4')),
  sa_reviewed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  sa_reviewed_at TIMESTAMPTZ NULL,
  sa_review_note TEXT NULL,
  oc3_tif_reviewed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  oc3_tif_reviewed_role TEXT NULL,
  oc3_tif_reviewed_at TIMESTAMPTZ NULL,
  oc3_tif_note TEXT NULL,
  tsel_reviewed_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  tsel_reviewed_at TIMESTAMPTZ NULL,
  tsel_decision TEXT NULL,
  tsel_note TEXT NULL,
  picked_by_hd UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  picked_by_hd_name TEXT NULL,
  picked_at TIMESTAMPTZ NULL,
  ps_completed_at TIMESTAMPTZ NULL,
  ps_source TEXT NULL CHECK (ps_source IS NULL OR ps_source IN ('MANUAL_HD', 'BIMA', 'KPRO', 'XPRO')),
  ps_notified_at TIMESTAMPTZ NULL,
  telegram_group_id UUID NULL REFERENCES public.telegram_groups(id) ON DELETE SET NULL,
  telegram_chat_id TEXT NULL,
  telegram_message_id BIGINT NULL,
  unread_for_roles TEXT[] NOT NULL DEFAULT '{}',
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_dispatch_tickets_sc ON public.dispatch_tickets (sc_normalized);
CREATE INDEX IF NOT EXISTS idx_dispatch_tickets_stage ON public.dispatch_tickets (workflow_stage);
CREATE INDEX IF NOT EXISTS idx_dispatch_tickets_sa ON public.dispatch_tickets (service_area, workflow_stage);
CREATE INDEX IF NOT EXISTS idx_dispatch_tickets_tim ON public.dispatch_tickets (tim_id);
CREATE INDEX IF NOT EXISTS idx_dispatch_tickets_tg_msg ON public.dispatch_tickets (telegram_chat_id, telegram_message_id)
  WHERE telegram_message_id IS NOT NULL;

-- Parameter Aktivasi 24 Field + GPS + Validasi BC DC
CREATE TABLE IF NOT EXISTS public.activation_submissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL UNIQUE REFERENCES public.dispatch_tickets(id) ON DELETE CASCADE,
  sc_normalized TEXT NOT NULL,
  id_valins TEXT NOT NULL,
  jenis_order TEXT NULL,
  wonum TEXT NULL,
  odp_real TEXT NOT NULL,
  port_odp TEXT NOT NULL,
  sisa_port_idle INTEGER NOT NULL DEFAULT 0,
  bc_dc TEXT NOT NULL,
  bc_dc_normalized TEXT GENERATED ALWAYS AS (upper(btrim(bc_dc))) STORED,
  sn_ont_lama TEXT NULL,
  sn_ont_baru TEXT NOT NULL,
  stb_id TEXT NULL,
  ip_cam TEXT NULL,
  wifi_ext TEXT NULL,
  dc TEXT NULL,
  soc TEXT NULL,
  precon TEXT NULL,
  sclam TEXT NULL,
  breket TEXT NULL,
  otp TEXT NULL,
  prekso TEXT NULL,
  t7 TEXT NULL,
  ass_tiang TEXT NULL,
  nomor_smooa JSONB NOT NULL DEFAULT '[]'::jsonb,
  mitra TEXT NULL,
  nama_tim TEXT NULL,
  nama_teknisi_1 TEXT NULL,
  nama_teknisi_2 TEXT NULL,
  odp_lat DOUBLE PRECISION NULL,
  odp_lng DOUBLE PRECISION NULL,
  cust_lat DOUBLE PRECISION NULL,
  cust_lng DOUBLE PRECISION NULL,
  distance_meters INTEGER NULL,
  alamat TEXT NULL,
  created_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activation_sub_sc ON public.activation_submissions (sc_normalized);
CREATE INDEX IF NOT EXISTS idx_activation_sub_bcdc ON public.activation_submissions (bc_dc_normalized);

-- Eviden Foto & Video (tersimpan di Google Drive)
CREATE TABLE IF NOT EXISTS public.ticket_evidences (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.dispatch_tickets(id) ON DELETE CASCADE,
  sc_normalized TEXT NOT NULL,
  evidence_key TEXT NOT NULL,
  evidence_label TEXT NOT NULL,
  media_type TEXT NOT NULL DEFAULT 'image' CHECK (media_type IN ('image', 'video')),
  drive_file_id TEXT NULL,
  drive_url TEXT NULL,
  preview_url TEXT NULL,
  mime_type TEXT NULL,
  file_size_bytes BIGINT NULL,
  uploaded_by UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_evidences_ticket ON public.ticket_evidences (ticket_id);
CREATE INDEX IF NOT EXISTS idx_ticket_evidences_sc ON public.ticket_evidences (sc_normalized);

-- Log Percakapan 2 Arah & Audit Trail Perpindahan Stage
CREATE TABLE IF NOT EXISTS public.ticket_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id UUID NOT NULL REFERENCES public.dispatch_tickets(id) ON DELETE CASCADE,
  sc_normalized TEXT NOT NULL,
  action_type TEXT NOT NULL,
  from_stage TEXT NULL,
  to_stage TEXT NULL,
  actor_user_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  source_channel TEXT NOT NULL DEFAULT 'WEB' CHECK (source_channel IN ('WEB', 'TELEGRAM', 'SYSTEM')),
  message TEXT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  telegram_chat_id TEXT NULL,
  telegram_message_id BIGINT NULL,
  telegram_reply_to_id BIGINT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ticket_logs_ticket ON public.ticket_logs (ticket_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ticket_logs_tg_msg ON public.ticket_logs (telegram_chat_id, telegram_message_id)
  WHERE telegram_message_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 5. RPC VALIDASI UNIK BC DC & ATOMIC HD PICKUP / PS NOTIF ANTI-DOBEL
-- ----------------------------------------------------------------------------
-- Aturan BC DC:
-- Ditolak jika sudah dipakai order lain yang aktif/PS, tetapi DIIZINKAN dipakai ulang
-- jika order sebelumnya berstatus CANCELED, REVOKE, atau WORKFAIL (KENDALA).
CREATE OR REPLACE FUNCTION public.check_bc_dc_available(
  p_bc_dc TEXT,
  p_current_sc TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_norm TEXT := upper(btrim(COALESCE(p_bc_dc, '')));
  v_conflict RECORD;
BEGIN
  IF v_norm = '' THEN
    RETURN jsonb_build_object('available', FALSE, 'reason', 'BC DC wajib diisi.');
  END IF;

  SELECT
    a.sc_normalized,
    o.status_mapped,
    o.status_manual,
    o.status_kpro,
    o.status_xpro,
    o.xpro_kelompok_status
  INTO v_conflict
  FROM public.activation_submissions a
  LEFT JOIN public.orders o ON o.sc_normalized = a.sc_normalized
  WHERE a.bc_dc_normalized = v_norm
    AND (p_current_sc IS NULL OR a.sc_normalized <> p_current_sc)
    AND NOT (
      upper(COALESCE(o.status_manual, '')) IN ('CANCELED', 'KENDALA')
      OR upper(COALESCE(o.status_mapped, '')) IN ('CANCELED', 'KENDALA', 'WORKFAIL')
      OR upper(COALESCE(o.status_kpro, '')) IN ('CANCLWORK', 'WORKFAIL')
      OR upper(COALESCE(o.status_xpro, '')) IN ('CANCLWORK', 'WORKFAIL')
      OR upper(COALESCE(o.xpro_kelompok_status, '')) IN ('CANCEL', 'REVOKE', 'REJECT_FCC', 'FO_WFM', 'FO_ASAP')
    )
  LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'available', FALSE,
      'conflict_sc', v_conflict.sc_normalized,
      'reason', format('BC DC %s sudah terdaftar pada order %s.', v_norm, v_conflict.sc_normalized)
    );
  END IF;

  RETURN jsonb_build_object('available', TRUE);
END;
$$;

-- Atomic Pickup HD agar tidak bisa diklaim 2 HD bersamaan
CREATE OR REPLACE FUNCTION public.hd_pickup_ticket(p_ticket_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT := public.kawal_current_role();
  v_uid UUID := auth.uid();
  v_name TEXT;
  v_ticket public.dispatch_tickets%ROWTYPE;
BEGIN
  IF v_role NOT IN ('admin', 'helpdesk') THEN
    RAISE EXCEPTION 'Hanya Helpdesk atau Admin yang dapat mem-pickup tiket aktivasi.';
  END IF;

  SELECT COALESCE(full_name, 'Helpdesk') INTO v_name
  FROM public.user_profiles WHERE id = v_uid;

  UPDATE public.dispatch_tickets
  SET
    workflow_stage = 'HD_IN_PROGRESS',
    picked_by_hd = v_uid,
    picked_by_hd_name = v_name,
    picked_at = now(),
    unread_for_roles = array_remove(unread_for_roles, 'helpdesk'),
    last_activity_at = now(),
    updated_at = now()
  WHERE id = p_ticket_id
    AND workflow_stage = 'REQ_AKTIVASI'
    AND picked_by_hd IS NULL
  RETURNING * INTO v_ticket;

  IF NOT FOUND THEN
    SELECT * INTO v_ticket FROM public.dispatch_tickets WHERE id = p_ticket_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Tiket tidak ditemukan.';
    END IF;
    RAISE EXCEPTION 'Tiket % sudah diambil oleh %.', v_ticket.ticket_no, COALESCE(v_ticket.picked_by_hd_name, 'HD lain');
  END IF;

  INSERT INTO public.ticket_logs (
    ticket_id, sc_normalized, action_type, from_stage, to_stage,
    actor_user_id, actor_name, actor_role, source_channel, message
  ) VALUES (
    v_ticket.id, v_ticket.sc_normalized, 'HD_PICKUP', 'REQ_AKTIVASI', 'HD_IN_PROGRESS',
    v_uid, v_name, v_role, 'WEB',
    format('Tiket %s berhasil diambil oleh %s', v_ticket.ticket_no, v_name)
  );

  RETURN jsonb_build_object(
    'id', v_ticket.id,
    'ticket_no', v_ticket.ticket_no,
    'picked_by_hd_name', v_name,
    'telegram_chat_id', v_ticket.telegram_chat_id,
    'telegram_message_id', v_ticket.telegram_message_id
  );
END;
$$;

-- Atomic Claim PS Notification (First-Wins: mencegah double reply Telegram antara Manual HD vs BIMA/KPRO/XPRO)
CREATE OR REPLACE FUNCTION public.claim_ps_notification(
  p_ticket_id UUID,
  p_ps_source TEXT DEFAULT 'MANUAL_HD'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ticket public.dispatch_tickets%ROWTYPE;
BEGIN
  UPDATE public.dispatch_tickets
  SET
    workflow_stage = 'PS_COMPLETED',
    ps_completed_at = COALESCE(ps_completed_at, now()),
    ps_source = COALESCE(ps_source, p_ps_source),
    ps_notified_at = now(),
    unread_for_roles = '{}',
    last_activity_at = now(),
    updated_at = now()
  WHERE id = p_ticket_id
    AND ps_notified_at IS NULL
  RETURNING * INTO v_ticket;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('claimed', FALSE);
  END IF;

  RETURN jsonb_build_object(
    'claimed', TRUE,
    'ticket_no', v_ticket.ticket_no,
    'sc_normalized', v_ticket.sc_normalized,
    'wo_number', v_ticket.wo_number,
    'telegram_chat_id', v_ticket.telegram_chat_id,
    'telegram_message_id', v_ticket.telegram_message_id
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_bc_dc_available(TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.hd_pickup_ticket(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.claim_ps_notification(UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. RLS POLICIES UNTUK TABEL DISPATCH BARU
-- ----------------------------------------------------------------------------
ALTER TABLE public.dispatch_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activation_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_evidences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dispatch_tickets_select_auth" ON public.dispatch_tickets;
CREATE POLICY "dispatch_tickets_select_auth"
  ON public.dispatch_tickets FOR SELECT TO authenticated
  USING (
    public.kawal_current_role() IN ('admin', 'helpdesk', 'oc3', 'tif', 'tsel', 'viewer')
    OR (public.kawal_current_role() IN ('service_area', 'teknisi') AND service_area = public.kawal_current_sa())
  );

DROP POLICY IF EXISTS "dispatch_tickets_write_ops" ON public.dispatch_tickets;
CREATE POLICY "dispatch_tickets_write_ops"
  ON public.dispatch_tickets FOR ALL TO authenticated
  USING (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'))
  WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'));

DROP POLICY IF EXISTS "activation_submissions_select_auth" ON public.activation_submissions;
CREATE POLICY "activation_submissions_select_auth"
  ON public.activation_submissions FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "activation_submissions_write_ops" ON public.activation_submissions;
CREATE POLICY "activation_submissions_write_ops"
  ON public.activation_submissions FOR ALL TO authenticated
  USING (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'))
  WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk'));

DROP POLICY IF EXISTS "ticket_evidences_select_auth" ON public.ticket_evidences;
CREATE POLICY "ticket_evidences_select_auth"
  ON public.ticket_evidences FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "ticket_evidences_write_ops" ON public.ticket_evidences;
CREATE POLICY "ticket_evidences_write_ops"
  ON public.ticket_evidences FOR ALL TO authenticated
  USING (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'))
  WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'));

DROP POLICY IF EXISTS "ticket_logs_select_auth" ON public.ticket_logs;
CREATE POLICY "ticket_logs_select_auth"
  ON public.ticket_logs FOR SELECT TO authenticated
  USING (TRUE);

DROP POLICY IF EXISTS "ticket_logs_insert_ops" ON public.ticket_logs;
CREATE POLICY "ticket_logs_insert_ops"
  ON public.ticket_logs FOR INSERT TO authenticated
  WITH CHECK (public.kawal_current_role() IN ('admin', 'service_area', 'teknisi', 'helpdesk', 'oc3', 'tif', 'tsel'));

-- ----------------------------------------------------------------------------
-- 7. AKTIFKAN SUPABASE REALTIME UNTUK TABEL BARU
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['telegram_groups', 'dispatch_tickets', 'ticket_logs']
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;
