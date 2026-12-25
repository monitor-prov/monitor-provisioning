-- ============================================================================
-- KAWAL — OPTIMASI SUPABASE EGRESS & REALTIME MESSAGES
-- ============================================================================
-- Tujuan:
-- 1. Menghentikan badai Realtime Messages (dari ~1.8 juta -> < 50 ribu/bulan)
--    dengan mencabut tabel bulk (orders, order_tim_history, master/roster)
--    dari publikasi supabase_realtime dan hanya mendengarkan sync_metadata
--    (1 pesan per upload BIMA/KPRO/XPRO) + Realtime Broadcast ringan antar user.
-- 2. Menambahkan trigger smart updated_at (IS DISTINCT FROM) agar upsert Python
--    yang tidak mengubah nilai baris TIDAK menggeser updated_at -> Delta Sync
--    hanya mengunduh baris yang benar-benar berubah.
-- 3. Menambahkan index kunci untuk query scoped SA/Tim, Delta Sync, dan
--    on-demand lookup order_tim_history per SC.
--
-- Aman dijalankan berulang kali (idempotent). Jalankan di Supabase SQL Editor.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. CABUT TABEL NOISY DARI PUBLIKASI REALTIME & TAMBAHKAN sync_metadata
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'orders',
    'order_workorders',
    'order_tim_history',
    'master_teknisi',
    'master_tim',
    'tim_anggota',
    'roster_harian'
  ]
  LOOP
    IF EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime DROP TABLE public.%I', tbl);
    END IF;
  END LOOP;

  -- Tambahkan sync_metadata: 1x upload BIMA/KPRO/XPRO = hanya 1 pesan Realtime!
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'sync_metadata'
  ) AND NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'sync_metadata'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.sync_metadata;
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. SMART updated_at TRIGGER (HANYA UPDATE TIMESTAMP BILA DATA BERUBAH)
-- ----------------------------------------------------------------------------
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

ALTER TABLE public.order_tim_history
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

CREATE OR REPLACE FUNCTION public.kawal_touch_updated_at_if_changed()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.updated_at := COALESCE(NEW.updated_at, now());
    RETURN NEW;
  END IF;

  -- Bandingkan seluruh isi baris kecuali updated_at.
  -- Jika upsert Python tidak mengubah nilai apa pun, pertahankan updated_at lama
  -- agar browser tidak mengunduh ulang baris tersebut saat Delta Sync!
  IF (to_jsonb(NEW) - 'updated_at') IS DISTINCT FROM (to_jsonb(OLD) - 'updated_at') THEN
    NEW.updated_at := now();
  ELSE
    NEW.updated_at := OLD.updated_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_smart_updated_at ON public.orders;
CREATE TRIGGER trg_orders_smart_updated_at
  BEFORE INSERT OR UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.kawal_touch_updated_at_if_changed();

DROP TRIGGER IF EXISTS trg_order_tim_history_smart_updated_at ON public.order_tim_history;
CREATE TRIGGER trg_order_tim_history_smart_updated_at
  BEFORE INSERT OR UPDATE ON public.order_tim_history
  FOR EACH ROW
  EXECUTE FUNCTION public.kawal_touch_updated_at_if_changed();

-- ----------------------------------------------------------------------------
-- 3. INDEX UNTUK DELTA SYNC, SCOPED SA/TIM, & ON-DEMAND ORDER TIM HISTORY
-- ----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_orders_updated_at_desc
  ON public.orders (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_workzone_date_created
  ON public.orders (workzone, date_created DESC);

CREATE INDEX IF NOT EXISTS idx_orders_tim_id
  ON public.orders (tim_id)
  WHERE tim_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_order_workorders_sc
  ON public.order_workorders (sc_normalized);

CREATE INDEX IF NOT EXISTS idx_order_tim_history_sc_tgl
  ON public.order_tim_history (sc_normalized, tanggal);

CREATE INDEX IF NOT EXISTS idx_order_tim_history_tgl
  ON public.order_tim_history (tanggal DESC);

CREATE INDEX IF NOT EXISTS idx_order_tim_history_updated_at
  ON public.order_tim_history (updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_roster_harian_tanggal
  ON public.roster_harian (tanggal DESC);

ANALYZE public.orders;
ANALYZE public.order_workorders;
ANALYZE public.order_tim_history;
ANALYZE public.roster_harian;
