-- ============================================================================
-- KAWAL v3.0 — MIGRASI AKUN TEKNISI EKSISTING & AUTO-PROVISION MENU TEKNISI
-- ============================================================================
-- Mencakup:
-- 1. Pastikan GRANT tabel v3.0 & helper RLS aktif (aman diulang).
-- 2. Helper slugify username untuk teknisi yang belum memiliki NIK.
-- 3. 4 RPC khusus pengelolaan akun teknisi (dapat diakses oleh ADMIN & SERVICE AREA):
--    - list_technician_accounts()
--    - provision_technician_account(p_teknisi_id, p_login_id, p_password)
--    - sync_technician_account_status(p_teknisi_id, p_full_name, p_service_area, p_is_active)
--    - reset_technician_password(p_teknisi_id, p_new_password)
-- 4. Migrasi massal otomatis seluruh teknisi aktif di public.master_teknisi:
--    - Punya NIK   -> login <NIK>@prov.com (cukup ketik NIK di halaman Login)
--    - Belum NIK   -> login <nama.username>@prov.com (cukup ketik username)
--    - Password awal default: Kawal@2026 (wajib ganti password saat login pertama)
--
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. PASTIKAN GRANT TABEL & HELPER RLS AKTIF
-- ----------------------------------------------------------------------------
GRANT USAGE ON SCHEMA public TO authenticated, service_role;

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

-- ----------------------------------------------------------------------------
-- 2. HELPER SLUGIFY USERNAME DARI NAMA (UNTUK TEKNISI TANPA NIK)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.kawal_slugify_login(p_raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT regexp_replace(
    regexp_replace(lower(btrim(COALESCE(p_raw, ''))), '[^a-z0-9]+', '.', 'g'),
    '^\.+|\.+$',
    '',
    'g'
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. RPC: list_technician_accounts (Admin: semua SA, Service Area: SA sendiri)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.list_technician_accounts();

CREATE OR REPLACE FUNCTION public.list_technician_accounts()
RETURNS TABLE (
  teknisi_id TEXT,
  user_id UUID,
  email TEXT,
  is_active BOOLEAN,
  must_change_password BOOLEAN,
  last_sign_in_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role TEXT := public.kawal_current_role();
  v_sa TEXT := public.kawal_current_sa();
BEGIN
  IF v_role NOT IN ('admin', 'service_area') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    p.teknisi_id::TEXT,
    u.id AS user_id,
    u.email::TEXT,
    COALESCE(p.is_active, TRUE) AS is_active,
    COALESCE(p.must_change_password, FALSE) AS must_change_password,
    u.last_sign_in_at
  FROM public.user_profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.role = 'teknisi'
    AND p.teknisi_id IS NOT NULL
    AND (
      v_role = 'admin'
      OR upper(btrim(COALESCE(p.service_area, ''))) = upper(btrim(COALESCE(v_sa, '')))
    );
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. RPC: provision_technician_account (Admin & Service Area sesuai SA)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.provision_technician_account(TEXT, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.provision_technician_account(
  p_teknisi_id TEXT,
  p_login_id TEXT DEFAULT NULL,
  p_password TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_role TEXT := public.kawal_current_role();
  v_sa TEXT := public.kawal_current_sa();
  v_tek RECORD;
  v_existing RECORD;
  v_raw_login TEXT;
  v_base_local TEXT;
  v_candidate_email TEXT;
  v_suffix INT := 2;
  v_password TEXT;
  v_user_id UUID;
  v_encrypted_pw TEXT;
  v_tek_active BOOLEAN;
BEGIN
  IF v_role NOT IN ('admin', 'service_area') THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin atau Service Area yang dapat membuat akun teknisi.';
  END IF;

  SELECT id::TEXT AS id_txt, nik, nama, service_area, COALESCE(is_active, TRUE) AS is_active
  INTO v_tek
  FROM public.master_teknisi
  WHERE id::TEXT = btrim(COALESCE(p_teknisi_id, ''))
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Data teknisi tidak ditemukan di master_teknisi.';
  END IF;

  IF v_role = 'service_area'
     AND upper(btrim(COALESCE(v_tek.service_area, ''))) <> upper(btrim(COALESCE(v_sa, ''))) THEN
    RAISE EXCEPTION 'Akses ditolak: Anda hanya dapat mengelola akun teknisi pada %.', v_sa;
  END IF;

  -- Cek apakah teknisi sudah memiliki akun tertaut
  SELECT p.id, u.email
  INTO v_existing
  FROM public.user_profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.teknisi_id = v_tek.id_txt
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Teknisi % sudah memiliki akun login (%).', v_tek.nama, v_existing.email;
  END IF;

  -- Tentukan login email: p_login_id -> NIK -> username dari nama
  v_raw_login := lower(btrim(COALESCE(p_login_id, '')));
  IF v_raw_login <> '' THEN
    IF position('@' IN v_raw_login) > 0 THEN
      v_candidate_email := v_raw_login;
    ELSE
      v_base_local := regexp_replace(v_raw_login, '[^a-z0-9._-]+', '', 'g');
      IF v_base_local = '' THEN
        RAISE EXCEPTION 'Format NIK / Username tidak valid.';
      END IF;
      v_candidate_email := v_base_local || '@prov.com';
    END IF;
    IF EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_candidate_email) THEN
      RAISE EXCEPTION 'Login ID % sudah digunakan akun lain.', regexp_replace(v_candidate_email, '@prov\.com$', '', 'i');
    END IF;
  ELSE
    v_base_local := regexp_replace(lower(btrim(COALESCE(v_tek.nik, ''))), '[^a-z0-9._-]+', '', 'g');
    IF v_base_local = '' THEN
      v_base_local := public.kawal_slugify_login(v_tek.nama);
    END IF;
    IF v_base_local = '' THEN
      v_base_local := 'teknisi.' || substr(replace(v_tek.id_txt, '-', ''), 1, 6);
    END IF;

    v_candidate_email := v_base_local || '@prov.com';
    WHILE EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_candidate_email) LOOP
      v_candidate_email := v_base_local || v_suffix::TEXT || '@prov.com';
      v_suffix := v_suffix + 1;
    END LOOP;
  END IF;

  v_password := COALESCE(NULLIF(btrim(COALESCE(p_password, '')), ''), 'Kawal@2026');
  IF length(v_password) < 8 THEN
    RAISE EXCEPTION 'Password minimal 8 karakter.';
  END IF;

  v_tek_active := v_tek.is_active;
  v_user_id := gen_random_uuid();
  v_encrypted_pw := crypt(v_password, gen_salt('bf'));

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
    banned_until,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at
  ) VALUES (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_candidate_email,
    v_encrypted_pw,
    now(),
    '',
    '',
    '',
    '',
    CASE WHEN v_tek_active THEN NULL ELSE '2099-12-31 00:00:00+00'::timestamptz END,
    jsonb_build_object(
      'provider', 'email',
      'providers', ARRAY['email'],
      'role', 'teknisi',
      'service_area', v_tek.service_area
    ),
    jsonb_build_object(
      'full_name', btrim(v_tek.nama),
      'role', 'teknisi',
      'service_area', v_tek.service_area,
      'teknisi_id', v_tek.id_txt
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
    jsonb_build_object('sub', v_user_id::TEXT, 'email', v_candidate_email),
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
    btrim(v_tek.nama),
    'teknisi',
    v_tek.service_area,
    v_tek.id_txt,
    v_tek_active,
    TRUE
  )
  ON CONFLICT (id) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    role = 'teknisi',
    service_area = EXCLUDED.service_area,
    teknisi_id = EXCLUDED.teknisi_id,
    is_active = EXCLUDED.is_active,
    must_change_password = TRUE;

  RETURN jsonb_build_object(
    'user_id', v_user_id,
    'email', v_candidate_email,
    'login_id', regexp_replace(v_candidate_email, '@prov\.com$', '', 'i'),
    'password', v_password,
    'teknisi_id', v_tek.id_txt
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 5. RPC: sync_technician_account_status (sinkron otomatis saat Edit Teknisi)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.sync_technician_account_status(TEXT, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.sync_technician_account_status(
  p_teknisi_id TEXT,
  p_full_name TEXT,
  p_service_area TEXT,
  p_is_active BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_role TEXT := public.kawal_current_role();
  v_sa TEXT := public.kawal_current_sa();
  v_uid UUID;
  v_cur_sa TEXT;
BEGIN
  IF v_role NOT IN ('admin', 'service_area') THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;

  SELECT id, service_area
  INTO v_uid, v_cur_sa
  FROM public.user_profiles
  WHERE teknisi_id = btrim(COALESCE(p_teknisi_id, ''))
    AND role = 'teknisi'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF v_role = 'service_area'
     AND upper(btrim(COALESCE(v_cur_sa, ''))) <> upper(btrim(COALESCE(v_sa, ''))) THEN
    RAISE EXCEPTION 'Akses ditolak: teknisi di luar Service Area Anda.';
  END IF;

  UPDATE public.user_profiles
  SET
    full_name = btrim(COALESCE(p_full_name, full_name)),
    service_area = NULLIF(btrim(COALESCE(p_service_area, service_area)), ''),
    is_active = COALESCE(p_is_active, TRUE)
  WHERE id = v_uid;

  UPDATE auth.users
  SET
    banned_until = CASE WHEN COALESCE(p_is_active, TRUE) THEN NULL ELSE '2099-12-31 00:00:00+00'::timestamptz END,
    raw_app_meta_data = COALESCE(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('service_area', NULLIF(btrim(COALESCE(p_service_area, '')), '')),
    raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb)
      || jsonb_build_object(
        'full_name', btrim(COALESCE(p_full_name, '')),
        'service_area', NULLIF(btrim(COALESCE(p_service_area, '')), '')
      ),
    updated_at = now()
  WHERE id = v_uid;

  IF COALESCE(p_is_active, TRUE) = FALSE THEN
    BEGIN
      DELETE FROM auth.sessions WHERE user_id = v_uid;
    EXCEPTION WHEN OTHERS THEN
      NULL;
    END;
  END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 6. RPC: reset_technician_password (Admin & Service Area sesuai SA)
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.reset_technician_password(TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.reset_technician_password(
  p_teknisi_id TEXT,
  p_new_password TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, extensions
AS $$
DECLARE
  v_role TEXT := public.kawal_current_role();
  v_sa TEXT := public.kawal_current_sa();
  v_prof RECORD;
  v_email TEXT;
  v_pw TEXT;
BEGIN
  IF v_role NOT IN ('admin', 'service_area') THEN
    RAISE EXCEPTION 'Akses ditolak.';
  END IF;

  SELECT p.id, p.service_area, u.email
  INTO v_prof
  FROM public.user_profiles p
  JOIN auth.users u ON u.id = p.id
  WHERE p.teknisi_id = btrim(COALESCE(p_teknisi_id, ''))
    AND p.role = 'teknisi'
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Akun login untuk teknisi ini belum dibuat.';
  END IF;

  IF v_role = 'service_area'
     AND upper(btrim(COALESCE(v_prof.service_area, ''))) <> upper(btrim(COALESCE(v_sa, ''))) THEN
    RAISE EXCEPTION 'Akses ditolak: Anda hanya dapat mereset password teknisi pada %.', v_sa;
  END IF;

  v_pw := COALESCE(NULLIF(btrim(COALESCE(p_new_password, '')), ''), 'Kawal@2026');
  IF length(v_pw) < 8 THEN
    RAISE EXCEPTION 'Password minimal 8 karakter.';
  END IF;

  v_email := v_prof.email;

  UPDATE auth.users
  SET
    encrypted_password = crypt(v_pw, gen_salt('bf')),
    updated_at = now()
  WHERE id = v_prof.id;

  UPDATE public.user_profiles
  SET must_change_password = TRUE
  WHERE id = v_prof.id;

  BEGIN
    DELETE FROM auth.sessions WHERE user_id = v_prof.id;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;

  RETURN jsonb_build_object(
    'email', v_email,
    'login_id', regexp_replace(v_email, '@prov\.com$', '', 'i'),
    'password', v_pw
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.list_technician_accounts() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.provision_technician_account(TEXT, TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sync_technician_account_status(TEXT, TEXT, TEXT, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reset_technician_password(TEXT, TEXT) TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. MIGRASI MASSAL TEKNISI EKSISTING DARI public.master_teknisi
--    - Punya NIK  -> <NIK>@prov.com (login cukup ketik NIK)
--    - Belum NIK  -> <username>@prov.com (misal imam.khaerul, ari.huzaeni, johan.arifin)
--    - Password awal: Kawal@2026 (wajib ganti password saat login pertama)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  t RECORD;
  v_base_local TEXT;
  v_email TEXT;
  v_suffix INT;
  v_existing_uid UUID;
  v_user_id UUID;
  v_default_pw CONSTANT TEXT := 'Kawal@2026';
  v_encrypted_pw TEXT;
BEGIN
  v_encrypted_pw := extensions.crypt(v_default_pw, extensions.gen_salt('bf'));

  FOR t IN
    SELECT id::TEXT AS id_txt, nik, nama, service_area, COALESCE(is_active, TRUE) AS is_active
    FROM public.master_teknisi
    WHERE COALESCE(is_active, TRUE) = TRUE
    ORDER BY created_at ASC, nama ASC
  LOOP
    -- Lewati jika sudah tertaut di user_profiles
    IF EXISTS (SELECT 1 FROM public.user_profiles WHERE teknisi_id = t.id_txt) THEN
      CONTINUE;
    END IF;

    v_base_local := regexp_replace(lower(btrim(COALESCE(t.nik, ''))), '[^a-z0-9._-]+', '', 'g');
    IF v_base_local = '' THEN
      v_base_local := public.kawal_slugify_login(t.nama);
    END IF;
    IF v_base_local = '' THEN
      v_base_local := 'teknisi.' || substr(replace(t.id_txt, '-', ''), 1, 6);
    END IF;

    v_email := v_base_local || '@prov.com';

    -- Jika email sudah pernah dibuat manual dengan role teknisi & belum ditautkan, tautkan saja
    SELECT u.id INTO v_existing_uid
    FROM auth.users u
    JOIN public.user_profiles p ON p.id = u.id
    WHERE lower(u.email) = v_email
      AND p.role = 'teknisi'
      AND p.teknisi_id IS NULL
    LIMIT 1;

    IF v_existing_uid IS NOT NULL THEN
      UPDATE public.user_profiles
      SET teknisi_id = t.id_txt,
          service_area = COALESCE(service_area, t.service_area),
          full_name = COALESCE(NULLIF(btrim(full_name), ''), btrim(t.nama))
      WHERE id = v_existing_uid;
      CONTINUE;
    END IF;

    -- Pastikan email unik
    v_suffix := 2;
    WHILE EXISTS (SELECT 1 FROM auth.users WHERE lower(email) = v_email) LOOP
      v_email := v_base_local || v_suffix::TEXT || '@prov.com';
      v_suffix := v_suffix + 1;
    END LOOP;

    v_user_id := gen_random_uuid();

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
        'role', 'teknisi',
        'service_area', t.service_area
      ),
      jsonb_build_object(
        'full_name', btrim(t.nama),
        'role', 'teknisi',
        'service_area', t.service_area,
        'teknisi_id', t.id_txt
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
      btrim(t.nama),
      'teknisi',
      t.service_area,
      t.id_txt,
      TRUE,
      TRUE
    )
    ON CONFLICT (id) DO UPDATE SET
      full_name = EXCLUDED.full_name,
      role = 'teknisi',
      service_area = EXCLUDED.service_area,
      teknisi_id = EXCLUDED.teknisi_id,
      is_active = TRUE,
      must_change_password = TRUE;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

-- Tampilkan ringkasan seluruh akun teknisi yang sudah siap login
SELECT
  regexp_replace(u.email::TEXT, '@prov\.com$', '', 'i') AS login_id,
  p.full_name AS nama_teknisi,
  p.service_area,
  CASE WHEN t.nik IS NULL OR btrim(t.nik) = '' THEN 'Username (Belum NIK)' ELSE 'NIK' END AS tipe_login,
  'Kawal@2026' AS password_awal,
  p.is_active
FROM public.user_profiles p
JOIN auth.users u ON u.id = p.id
LEFT JOIN public.master_teknisi t ON t.id::TEXT = p.teknisi_id
WHERE p.role = 'teknisi'
ORDER BY p.service_area, p.full_name;
