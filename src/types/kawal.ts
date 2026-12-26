export type UserRole =
  | 'admin'
  | 'service_area'
  | 'teknisi'
  | 'helpdesk'
  | 'oc3'
  | 'tif'
  | 'tsel'
  | 'viewer';

export type ServiceAreaName =
  | 'SA BREBES'
  | 'SA TEGAL'
  | 'SA PEKALONGAN'
  | 'SA PEMALANG'
  | 'LAINNYA';

export type OrderCategory = 'PSB' | 'MO' | 'PDA' | 'DO' | 'ORBIT' | 'LAINNYA';
export type OrderCategoryTab = OrderCategory | 'ALL';

export type PsBucket =
  | 'INDIHOME'
  | 'HSI'
  | 'DATIN'
  | 'TIF'
  | 'ORBIT'
  | 'PDA'
  | 'MO'
  | 'DO'
  | 'LAINNYA';

export type EffectiveStatus =
  | 'OPEN'
  | 'OGP'
  | 'PS'
  | 'KENDALA'
  | 'BELUM PI'
  | 'CANCELED';

export type StatusSource = 'BIMA' | 'KPRO' | 'XPRO' | 'Manual';

export type RosterStatus = 'HADIR' | 'BACKUP' | 'IZIN' | 'SAKIT' | 'CUTI' | 'OFF';

export type TeamRosterCode = 'FULL' | 'SOLO' | 'ABSEN' | 'BELUM' | 'KOSONG';

export interface UserProfile {
  id?: string;
  email?: string;
  full_name: string;
  role: UserRole;
  service_area: string | null;
  teknisi_id?: string | null;
  is_active: boolean;
  must_change_password: boolean;
}

export interface ManagedUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  service_area: string | null;
  teknisi_id?: string | null;
  is_active: boolean;
  must_change_password: boolean;
  last_sign_in_at: string | null;
  created_at?: string | null;
}

export type TelegramGroupType = 'AKTIVASI' | 'KENDALA';
export type ValinsFinalStatus = 'NONE' | 'REQUESTED' | 'VERIFIED' | 'MISMATCH' | 'BYPASSED';

export interface TelegramGroupRecord {
  id: string;
  service_area: string;
  group_type: TelegramGroupType;
  group_name: string;
  chat_id: string;
  message_thread_id?: number | null;
  is_active: boolean;
  notes?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export type WorkflowStage =
  | 'ASSIGNED_TO_TECH'
  | 'KENDALA_REVIEW_SA'
  | 'RETURNED_TO_TECH'
  | 'ESCALATED_OC3_TIF'
  | 'ESCALATED_TSEL_CUST_IZIN'
  | 'ESCALATED_TSEL_JT'
  | 'ESCALATED_TSEL_CANCEL'
  | 'RETURNED_TO_SA'
  | 'CANCLWORK_RECOMMENDED'
  | 'REQ_AKTIVASI'
  | 'HD_IN_PROGRESS'
  | 'PS_COMPLETED'
  | 'REVOKED';

export interface DispatchTicketRecord {
  id: string;
  ticket_no: string;
  sc_normalized: string;
  wo_number?: string | null;
  service_area: string;
  ticket_type: 'ASSIGNMENT' | 'AKTIVASI' | 'KENDALA';
  workflow_stage: WorkflowStage;
  tim_id?: string | null;
  tim_nama?: string | null;
  mitra?: string | null;
  teknisi_1_id?: string | null;
  teknisi_1_nama?: string | null;
  teknisi_2_id?: string | null;
  teknisi_2_nama?: string | null;
  assigned_by?: string | null;
  assigned_at?: string | null;
  submitted_by?: string | null;
  submitted_by_name?: string | null;
  submitted_at?: string | null;
  kendala_kategori?: string | null;
  kendala_sub?: string | null;
  kendala_keterangan?: string | null;
  kendala_catatan?: string | null;
  jt_type?: 'PT2' | 'PT3' | 'PT4' | null;
  sa_reviewed_by?: string | null;
  sa_reviewed_by_name?: string | null;
  sa_reviewed_at?: string | null;
  sa_review_note?: string | null;
  oc3_tif_reviewed_by?: string | null;
  oc3_tif_reviewed_by_name?: string | null;
  oc3_tif_reviewed_role?: string | null;
  oc3_tif_reviewed_at?: string | null;
  oc3_tif_note?: string | null;
  tsel_reviewed_by?: string | null;
  tsel_reviewed_by_name?: string | null;
  tsel_reviewed_at?: string | null;
  tsel_decision?: string | null;
  tsel_note?: string | null;
  picked_by_hd?: string | null;
  picked_by_hd_name?: string | null;
  picked_at?: string | null;
  ps_completed_at?: string | null;
  ps_source?: 'MANUAL_HD' | 'BIMA' | 'KPRO' | 'XPRO' | null;
  ps_notified_at?: string | null;
  telegram_group_id?: string | null;
  telegram_chat_id?: string | null;
  telegram_message_id?: number | null;
  valins_final_status?: ValinsFinalStatus | null;
  valins_final_requested_at?: string | null;
  valins_final_requested_by?: string | null;
  valins_final_ocr_id?: string | null;
  valins_final_ocr_status?: string | null;
  valins_final_ocr_raw?: string | null;
  valins_final_verified_at?: string | null;
  valins_final_bypassed_by?: string | null;
  valins_final_bypassed_by_name?: string | null;
  valins_final_bypass_note?: string | null;
  valins_final_manual_id?: string | null;
  revision_requested_fields?: string[] | null;
  revision_note?: string | null;
  revision_requested_at?: string | null;
  revoked_at?: string | null;
  revoked_by?: string | null;
  revoked_by_name?: string | null;
  revoke_reason?: string | null;
  unread_for_roles?: string[];
  last_activity_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface ActivationSubmissionRecord {
  id: string;
  ticket_id: string;
  sc_normalized: string;
  id_valins: string;
  jenis_order?: string | null;
  wonum?: string | null;
  odp_real: string;
  port_odp: string;
  sisa_port_idle: number;
  bc_dc: string;
  sn_ont_lama?: string | null;
  sn_ont_baru: string;
  stb_id?: string | null;
  ip_cam?: string | null;
  wifi_ext?: string | null;
  dc?: string | null;
  soc?: string | null;
  precon?: string | null;
  sclam?: string | null;
  breket?: string | null;
  otp?: string | null;
  prekso?: string | null;
  t7?: string | null;
  ass_tiang?: string | null;
  nomor_smooa: string[];
  mitra?: string | null;
  nama_tim?: string | null;
  nama_teknisi_1?: string | null;
  nama_teknisi_2?: string | null;
  odp_lat?: number | null;
  odp_lng?: number | null;
  cust_lat?: number | null;
  cust_lng?: number | null;
  distance_meters?: number | null;
  alamat?: string | null;
  created_by?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface OnlineUser {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  service_area: string | null;
  online_at: string;
}

export interface Workorder {
  wo_number: string;
  sc_normalized: string;
  description?: string | null;
  wo_status?: string | null;
}

export interface OrderRecord {
  sc_normalized: string;
  sc?: string | null;
  order_id?: string | null;
  secondary_ref?: string | null;
  service_no?: string | null;
  customer_name?: string | null;
  contact_number?: string | null;
  address?: string | null;
  latitude_ins?: number | null;
  longitude_ins?: number | null;
  updated_by_name?: string | null;
  updated_by_role?: string | null;
  workzone?: string | null;
  sto?: string | null;
  service_area?: string | null;
  sa?: string | null;
  org_3?: string | null;
  product_name?: string | null;
  package_name?: string | null;
  order_category?: string | null;
  crm_order_type?: string | null;
  crm_order_type_manual?: string | null;
  effective_crm_type?: string | null;
  odp_system?: string | null;
  odp_manual?: string | null;
  odp_display?: string | null;
  raw_status?: string | null;
  status_mapped?: string | null;
  status_kpro?: string | null;
  status_xpro?: string | null;
  xpro_kelompok_status?: string | null;
  status_manual?: string | null;
  date_created?: string | null;
  booking_date?: string | null;
  booking_date_xpro?: string | null;
  effective_booking_date?: string | null;
  status_date?: string | null;
  status_date_kpro?: string | null;
  last_updated_xpro?: string | null;
  ps_date?: string | null;
  ps_date_kpro?: string | null;
  ps_date_xpro?: string | null;
  ps_date_manual?: string | null;
  fallout_date_kpro?: string | null;
  updated_at?: string | null;
  sla_elapsed_hours?: number | string | null;
  durasi_tti?: number | string | null;
  kpi_durasi?: number | string | null;
  tim_id?: string | null;
  tim_nama?: string | null;
  tim_display?: string | null;
  teknisi_id?: string | null;
  teknisi_nama?: string | null;
  kendala_kategori?: string | null;
  kendala_sub?: string | null;
  keterangan_manual?: string | null;
  detail_kendala_manual?: string | null;
  kpro_error_code?: string | null;
  kpro_suberror_code?: string | null;
  xpro_suberror?: string | null;
  catatan_teknisi?: string | null;
  engineer_memo_short?: string | null;
  engineer_memo_full?: string | null;
  kpro_engineer_memo?: string | null;
  xpro_memo?: string | null;
  xpro_comment?: string | null;
  workorders: Workorder[];
}

export interface TechnicianRecord {
  id: string;
  nik?: string | null;
  nama: string;
  service_area?: string | null;
  is_active: boolean;
}

export interface TeamRecord {
  id: string;
  nama_tim: string;
  homebase_sa: string;
  sto?: string | null;
  mitra?: string | null;
  is_active: boolean;
}

export interface TeamMemberRecord {
  id?: string;
  tim_id: string;
  teknisi_id: string;
  peran: 'LEADER' | 'ANGGOTA' | string;
}

export interface RosterRecord {
  id?: string;
  tanggal: string;
  teknisi_id: string;
  tim_id: string | null;
  status_hadir: RosterStatus;
  catatan: string | null;
}

export interface RosterAssignmentHistoryInput {
  tanggal: string;
  teknisi_id: string;
  home_team_id: string | null;
  old_team_id: string | null;
  new_team_id: string | null;
  changed_by: string | null;
}

export interface OrderTimHistoryRecord {
  tanggal: string;
  sc_normalized: string;
  tim_id: string | null;
  tim_nama: string | null;
  teknisi_id: string | null;
  teknisi_nama: string | null;
  status_snapshot: string;
  kendala_sub: string | null;
  keterangan: string | null;
  updated_at?: string;
  unassign?: boolean;
}

export interface SyncMetadataRecord {
  source: string;
  last_data_date: string | null;
  row_count?: number | null;
}

export interface KpiFfgRow {
  order_id: string;
  org_1?: string | null;
  org_2?: string | null;
  org_3?: string | null;
  org_4?: string | null;
  sto?: string | null;
  transaksi?: string | null;
  tgl_reg?: string | null;
  tgl_pi?: string | null;
  tgl_manja_awal?: string | null;
  tgl_pc?: string | null;
  tgl_ps?: string | null;
  no_inet?: string | null;
  kpi_durasi?: number | null;
  kpi_start_tti?: string | null;
  kpi_start_tti_reff?: string | null;
  periode_tti?: string | null;
  last_update?: string | null;
  f_tti?: string | null;
}

export interface KpiFfgncRow {
  trouble_no: string;
  order_id?: string | null;
  org_1?: string | null;
  org_2?: string | null;
  org_3?: string | null;
  org_4?: string | null;
  sto?: string | null;
  umur_psb_ggn?: number | null;
  trouble_opentime?: string | null;
  first_cust_assign?: string | null;
  last_cust_assign?: string | null;
  first_cust_assign_ref?: string | null;
  first_cust_assign_wib?: string | null;
  date_close?: string | null;
  ttr_open_tclose?: number | null;
  ttr_first_assign_freeze?: number | null;
  trouble_headline?: string | null;
  jenis_ggn_baru?: string | null;
  desc_solution?: string | null;
  actual_solution_code?: string | null;
  actual_solution?: string | null;
  is_gamas?: number | null;
  flag_exclude?: number | null;
  ket_exclude?: string | null;
  flag_exclude_all?: number | null;
  f_ttr?: string | null;
  periode_ttr?: string | null;
  periode_tti?: string | null;
  trouble_no_gamas?: string | null;
  incident_domain?: string | null;
  alpro_info?: string | null;
  odc?: string | null;
  channel?: string | null;
  last_assign_by?: string | null;
  tgl_pc?: string | null;
  subsegmentasi_id?: string | null;
  last_update?: string | null;
  ba_rekon_periode?: string | null;
  ba_rekon_approved_date?: string | null;
}

export interface DashboardBundle {
  user: UserProfile;
  orders: OrderRecord[];
  teknisi: TechnicianRecord[];
  teams: TeamRecord[];
  teamMembers: TeamMemberRecord[];
  todayRoster: RosterRecord[];
  rosterHistory: RosterRecord[];
  timHistory: OrderTimHistoryRecord[];
}

export interface TicketEvidenceRecord {
  id: string;
  ticket_id: string;
  sc_normalized: string;
  evidence_key: string;
  evidence_label: string;
  media_type: 'image' | 'video';
  drive_file_id?: string | null;
  drive_url?: string | null;
  preview_url?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  uploaded_by?: string | null;
  created_at?: string | null;
}

export interface TicketLogRecord {
  id: string;
  ticket_id: string;
  sc_normalized: string;
  action_type: string;
  from_stage?: string | null;
  to_stage?: string | null;
  actor_user_id?: string | null;
  actor_name: string;
  actor_role: string;
  source_channel: 'WEB' | 'TELEGRAM' | 'SYSTEM';
  message?: string | null;
  metadata?: Record<string, unknown>;
  telegram_chat_id?: string | null;
  telegram_message_id?: number | null;
  telegram_reply_to_id?: number | null;
  created_at: string;
}
