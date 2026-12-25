import { useCallback, useEffect, useMemo, useState } from 'react';
import { Icon } from '@iconify/react';
import { HardDrive, Link2, Loader2, Pencil, Plus, RefreshCw, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import BreadcrumbComp from 'src/layouts/full/shared/breadcrumb/BreadcrumbComp';
import CardBox from 'src/components/shared/CardBox';
import { Button } from 'src/components/ui/button';
import { Input } from 'src/components/ui/input';
import { Label } from 'src/components/ui/label';
import { Badge } from 'src/components/ui/badge';
import { Switch } from 'src/components/ui/switch';
import { Skeleton } from 'src/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from 'src/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'src/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from 'src/components/ui/alert-dialog';
import { useAuth } from 'src/context/AuthContext';
import { fmtShortDate, SA_ANALYTICS_ORDER } from 'src/lib/kawal-logic';
import {
  createTelegramGroup,
  deleteTelegramGroup,
  fetchTelegramGroups,
  testSendTelegramGroupMessage,
  updateTelegramGroup,
} from 'src/services/supabase/telegram-groups.service';
import {
  getBotBridgeStatus,
  setupTelegramWebhook,
  testGoogleDriveBridge,
  type BotBridgeStatus,
} from 'src/services/supabase/dispatch-bridge.service';
import type { TelegramGroupRecord, TelegramGroupType } from 'src/types/kawal';

const TelegramGroupsPage = () => {
  const { session, isAdmin } = useAuth();
  const [groups, setGroups] = useState<TelegramGroupRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [filterSa, setFilterSa] = useState<string>('ALL');
  const [filterType, setFilterType] = useState<'ALL' | TelegramGroupType>('ALL');

  // Add/Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<TelegramGroupRecord | null>(null);
  const [serviceArea, setServiceArea] = useState<string>('SA TEGAL');
  const [groupType, setGroupType] = useState<TelegramGroupType>('AKTIVASI');
  const [groupName, setGroupName] = useState('');
  const [chatId, setChatId] = useState('');
  const [threadId, setThreadId] = useState('');
  const [notes, setNotes] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // Bot, Webhook & Google Drive Bridge Diagnostics
  const [bridgeStatus, setBridgeStatus] = useState<BotBridgeStatus | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [settingWebhook, setSettingWebhook] = useState(false);
  const [testingDrive, setTestingDrive] = useState(false);
  const [driveStatusLabel, setDriveStatusLabel] = useState<string | null>(null);

  // Testing & Deleting
  const [testingId, setTestingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TelegramGroupRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const handleCheckBridge = async () => {
    setCheckingBridge(true);
    try {
      const info = await getBotBridgeStatus();
      setBridgeStatus(info);
      toast.success(`Bot @${info.bot.username} terhubung.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengecek status Bot.');
    } finally {
      setCheckingBridge(false);
    }
  };

  const handleSetupWebhook = async () => {
    setSettingWebhook(true);
    try {
      await setupTelegramWebhook();
      const info = await getBotBridgeStatus();
      setBridgeStatus(info);
      toast.success('Webhook 2 arah Telegram berhasil diaktifkan.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengaktifkan Webhook.');
    } finally {
      setSettingWebhook(false);
    }
  };

  const handleTestDrive = async () => {
    setTestingDrive(true);
    try {
      const res = await testGoogleDriveBridge();
      setDriveStatusLabel(res.folder_name);
      toast.success(`Google Drive terhubung ke folder "${res.folder_name}".`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menguji koneksi Google Drive.');
    } finally {
      setTestingDrive(false);
    }
  };

  const loadGroups = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await fetchTelegramGroups();
      setGroups(rows);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal memuat daftar group Telegram. Pastikan SQL migrasi Fase 1 sudah dijalankan.',
      );
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  const kpi = useMemo(() => {
    const total = groups.length;
    const aktivasi = groups.filter((g) => g.group_type === 'AKTIVASI' && g.is_active).length;
    const kendala = groups.filter((g) => g.group_type === 'KENDALA' && g.is_active).length;
    const active = groups.filter((g) => g.is_active).length;
    return { total, aktivasi, kendala, active };
  }, [groups]);

  const filtered = useMemo(
    () =>
      groups.filter((g) => {
        if (filterSa !== 'ALL' && g.service_area !== filterSa) return false;
        if (filterType !== 'ALL' && g.group_type !== filterType) return false;
        return true;
      }),
    [groups, filterSa, filterType],
  );

  const openModal = (target: TelegramGroupRecord | null) => {
    setEditTarget(target);
    setServiceArea(target?.service_area || 'SA TEGAL');
    setGroupType(target?.group_type || 'AKTIVASI');
    setGroupName(target?.group_name || '');
    setChatId(target?.chat_id || '');
    setThreadId(target?.message_thread_id ? String(target.message_thread_id) : '');
    setNotes(target?.notes || '');
    setIsActive(target ? target.is_active : true);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanName = groupName.trim();
    const cleanChatId = chatId.trim();
    const cleanThread = threadId.trim();

    if (!cleanName || !cleanChatId) {
      toast.warning('Nama Group dan Chat ID Telegram wajib diisi.');
      return;
    }
    if (!/^-?\d+$/.test(cleanChatId)) {
      toast.warning('Chat ID harus berupa angka (contoh: -1001234567890).');
      return;
    }
    if (cleanThread && !/^\d+$/.test(cleanThread)) {
      toast.warning('Topic / Thread ID harus berupa angka positif.');
      return;
    }

    const payload = {
      service_area: serviceArea,
      group_type: groupType,
      group_name: cleanName,
      chat_id: cleanChatId,
      message_thread_id: cleanThread ? Number(cleanThread) : null,
      is_active: isActive,
      notes: notes.trim() || null,
    };

    setSaving(true);
    try {
      if (editTarget) {
        await updateTelegramGroup(editTarget.id, payload);
        toast.success(`Group ${cleanName} diperbarui.`);
      } else {
        await createTelegramGroup(payload, session?.user?.id);
        toast.success(`Group ${cleanName} berhasil ditambahkan.`);
      }
      setModalOpen(false);
      await loadGroups();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menyimpan group Telegram.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (g: TelegramGroupRecord, nextVal: boolean) => {
    try {
      await updateTelegramGroup(g.id, { is_active: nextVal });
      setGroups((prev) =>
        prev.map((item) => (item.id === g.id ? { ...item, is_active: nextVal } : item)),
      );
      toast.success(`${g.group_name} ${nextVal ? 'diaktifkan' : 'dinonaktifkan'}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengubah status group.');
    }
  };

  const handleTestSend = async (g: TelegramGroupRecord) => {
    setTestingId(g.id);
    try {
      await testSendTelegramGroupMessage(g);
      toast.success(`Pesan tes berhasil dikirim ke ${g.group_name}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal mengirim pesan tes.');
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteTelegramGroup(deleteTarget.id);
      toast.success(`Group ${deleteTarget.group_name} dihapus.`);
      setDeleteTarget(null);
      await loadGroups();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Gagal menghapus group.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <BreadcrumbComp
        title="Bot & Group Telegram"
        subtitle="Atur tujuan Group Aktivasi dan Group Kendala per Service Area untuk pengiriman otomatis Bot KAWAL."
        items={[{ title: 'Home', to: '/' }, { title: 'Bot & Group Telegram' }]}
      />

      {/* Integration Status Bar: Bot Telegram, Webhook 2 Arah & Google Drive Bridge */}
      <CardBox className="px-5 py-4 flex flex-row flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mr-1">
            Integrasi
          </span>
          <Badge variant={bridgeStatus ? 'lightSuccess' : 'gray'} className="font-mono text-[11px]">
            Bot: {bridgeStatus ? `@${bridgeStatus.bot.username}` : 'Belum dicek'}
          </Badge>
          <Badge
            variant={
              bridgeStatus?.webhook.is_connected
                ? 'lightSuccess'
                : bridgeStatus
                  ? 'lightWarning'
                  : 'gray'
            }
            className="text-[11px]"
          >
            Webhook:{' '}
            {bridgeStatus
              ? bridgeStatus.webhook.is_connected
                ? 'Aktif (2 Arah)'
                : 'Belum Aktif'
              : '—'}
          </Badge>
          <Badge
            variant={driveStatusLabel || bridgeStatus?.drive_configured ? 'lightPrimary' : 'gray'}
            className="text-[11px]"
          >
            Drive: {driveStatusLabel || (bridgeStatus?.drive_configured ? 'Terkonfigurasi' : '—')}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={checkingBridge}
            onClick={() => void handleCheckBridge()}
            className="h-8 text-xs gap-1.5 border-input"
          >
            {checkingBridge ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>Cek Bot</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={settingWebhook}
            onClick={() => void handleSetupWebhook()}
            className="h-8 text-xs gap-1.5 border-input hover:bg-lightprimary hover:text-primary"
          >
            {settingWebhook ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Link2 className="h-3.5 w-3.5" />
            )}
            <span>Aktifkan Webhook</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={testingDrive}
            onClick={() => void handleTestDrive()}
            className="h-8 text-xs gap-1.5 border-input hover:bg-lightsuccess hover:text-successemphasis"
          >
            {testingDrive ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <HardDrive className="h-3.5 w-3.5" />
            )}
            <span>Tes Drive</span>
          </Button>
        </div>
      </CardBox>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5">
        <div className="ta-top-card bg-lightprimary p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-primary">
              Total Group
            </div>
            <div className="text-[28px] font-extrabold text-primary tabular-nums mt-1">
              {kpi.total}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
            <Icon icon="line-md:telegram" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightsuccess p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-successemphasis dark:text-success">
              Group Aktivasi Aktif
            </div>
            <div className="text-[28px] font-extrabold text-successemphasis dark:text-success tabular-nums mt-1">
              {kpi.aktivasi}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-success/20 text-successemphasis dark:text-success flex items-center justify-center shrink-0">
            <Icon icon="line-md:confirm-circle" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightwarning p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-warningemphasis dark:text-warning">
              Group Kendala Aktif
            </div>
            <div className="text-[28px] font-extrabold text-warningemphasis dark:text-warning tabular-nums mt-1">
              {kpi.kendala}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-warning/20 text-warningemphasis dark:text-warning flex items-center justify-center shrink-0">
            <Icon icon="line-md:alert" width={22} height={22} />
          </div>
        </div>

        <div className="ta-top-card bg-lightinfo p-5 flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-bold uppercase tracking-wider text-info">
              Routing Aktif
            </div>
            <div className="text-[28px] font-extrabold text-info tabular-nums mt-1">
              {kpi.active} / {kpi.total}
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-info/15 text-info flex items-center justify-center shrink-0">
            <Icon icon="line-md:bell-loop" width={22} height={22} />
          </div>
        </div>
      </div>

      {/* Main Table Card */}
      <CardBox className="p-0 overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Select value={filterSa} onValueChange={setFilterSa}>
              <SelectTrigger className="w-44 h-[38px] text-xs">
                <SelectValue placeholder="Semua SA" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Service Area</SelectItem>
                {SA_ANALYTICS_ORDER.map((sa) => (
                  <SelectItem key={sa} value={sa}>
                    {sa}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={filterType}
              onValueChange={(v) => setFilterType(v as 'ALL' | TelegramGroupType)}
            >
              <SelectTrigger className="w-40 h-[38px] text-xs">
                <SelectValue placeholder="Semua Jenis" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">Semua Jenis</SelectItem>
                <SelectItem value="AKTIVASI">Group Aktivasi</SelectItem>
                <SelectItem value="KENDALA">Group Kendala</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button
            type="button"
            size="sm"
            onClick={() => openModal(null)}
            className="h-[38px] px-4 text-xs gap-1.5 shadow-sm"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Group</span>
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-muted/70 border-b border-border text-muted-foreground font-bold uppercase text-[11px] tracking-wider">
              <tr>
                <th className="py-3.5 px-4 min-w-[140px]">Service Area</th>
                <th className="py-3.5 px-4 min-w-[130px]">Jenis Group</th>
                <th className="py-3.5 px-4 min-w-[210px]">Nama Group</th>
                <th className="py-3.5 px-4 min-w-[175px]">Chat ID / Topic</th>
                <th className="py-3.5 px-4 min-w-[90px]">Aktif</th>
                <th className="py-3.5 px-4 min-w-[120px]">Diperbarui</th>
                <th className="py-3.5 px-4 text-right min-w-[195px]">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    {Array.from({ length: 7 }).map((__, c) => (
                      <td key={c} className="py-3.5 px-4">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : errorMsg ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-error">
                    <div className="font-semibold mb-2">{errorMsg}</div>
                    <Button type="button" variant="outline" size="sm" onClick={() => void loadGroups()}>
                      Coba Lagi
                    </Button>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-muted-foreground">
                    Belum ada Group Telegram terdaftar. Klik <strong>Tambah Group</strong> untuk
                    mendaftarkan Group Aktivasi atau Group Kendala per Service Area.
                  </td>
                </tr>
              ) : (
                filtered.map((g) => (
                  <tr key={g.id} className="hover:bg-lightprimary/35 transition-colors">
                    <td className="py-3 px-4 font-semibold text-foreground">{g.service_area}</td>
                    <td className="py-3 px-4">
                      <Badge
                        variant={g.group_type === 'AKTIVASI' ? 'lightSuccess' : 'lightWarning'}
                        className="text-[10px] font-bold uppercase"
                      >
                        {g.group_type === 'AKTIVASI' ? 'Group Aktivasi' : 'Group Kendala'}
                      </Badge>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-foreground">{g.group_name}</div>
                      {g.notes && (
                        <div className="text-[11px] text-muted-foreground truncate max-w-[240px]">
                          {g.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11.5px] tabular-nums">
                      <div className="font-semibold text-foreground">{g.chat_id}</div>
                      {g.message_thread_id && (
                        <div className="text-[10px] text-muted-foreground">
                          Topic #{g.message_thread_id}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <Switch
                        checked={g.is_active}
                        onCheckedChange={(v) => void handleToggleActive(g, v)}
                      />
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {g.updated_at ? fmtShortDate(g.updated_at) : '-'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={testingId === g.id}
                          onClick={() => void handleTestSend(g)}
                          className="h-7 px-2 text-[11px] gap-1 border-input text-foreground hover:bg-lightprimary hover:text-primary"
                        >
                          {testingId === g.id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Send className="h-3 w-3" />
                          )}
                          <span>Tes Bot</span>
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openModal(g)}
                          className="h-7 px-2 text-[11px] gap-1 border-input text-foreground hover:bg-lightprimary hover:text-primary"
                        >
                          <Pencil className="h-3 w-3" />
                          <span>Edit</span>
                        </Button>
                        <button
                          type="button"
                          aria-label={`Hapus ${g.group_name}`}
                          onClick={() => setDeleteTarget(g)}
                          className="w-7 h-7 rounded-lg border border-border bg-muted text-error hover:bg-error hover:border-error hover:text-white inline-flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </CardBox>

      {/* Add / Edit Group Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Group Telegram' : 'Tambah Group Telegram'}</DialogTitle>
            <DialogDescription className="text-xs">
              Pastikan Bot KAWAL sudah dimasukkan ke dalam group Telegram tujuan sebagai member/admin.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4 mt-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Service Area</Label>
                <Select value={serviceArea} onValueChange={setServiceArea}>
                  <SelectTrigger className="w-full h-10 text-xs">
                    <SelectValue placeholder="Pilih SA" />
                  </SelectTrigger>
                  <SelectContent>
                    {SA_ANALYTICS_ORDER.map((sa) => (
                      <SelectItem key={sa} value={sa}>
                        {sa}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Jenis Group</Label>
                <Select
                  value={groupType}
                  onValueChange={(v) => setGroupType(v as TelegramGroupType)}
                >
                  <SelectTrigger className="w-full h-10 text-xs">
                    <SelectValue placeholder="Pilih Jenis" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="AKTIVASI">Group Aktivasi</SelectItem>
                    <SelectItem value="KENDALA">Group Kendala</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tgName" className="text-xs font-semibold">
                Nama Group
              </Label>
              <Input
                id="tgName"
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="Contoh: Aktivasi SA Tegal"
                className="h-10 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="tgChatId" className="text-xs font-semibold">
                  Chat ID Telegram
                </Label>
                <Input
                  id="tgChatId"
                  required
                  value={chatId}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="-1001234567890"
                  className="h-10 text-xs font-mono"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="tgThreadId" className="text-xs font-semibold">
                  Topic ID (Opsional)
                </Label>
                <Input
                  id="tgThreadId"
                  value={threadId}
                  onChange={(e) => setThreadId(e.target.value)}
                  placeholder="Kosongkan jika bukan Forum"
                  className="h-10 text-xs font-mono"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="tgNotes" className="text-xs font-semibold">
                Catatan (Opsional)
              </Label>
              <Input
                id="tgNotes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Keterangan tambahan"
                className="h-10 text-xs"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <Label htmlFor="tgActive" className="text-xs font-semibold cursor-pointer">
                Aktifkan Pengiriman Bot ke Group Ini
              </Label>
              <Switch id="tgActive" checked={isActive} onCheckedChange={setIsActive} />
            </div>

            <DialogFooter className="pt-3 border-t border-border">
              <Button
                type="button"
                variant="outline"
                onClick={() => setModalOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                <span>Simpan</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Hapus Group {deleteTarget?.group_name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Bot tidak akan lagi mengirim notifikasi ke Chat ID {deleteTarget?.chat_id}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleting}
              className="bg-error text-white hover:bg-erroremphasis"
              onClick={(e) => {
                e.preventDefault();
                void handleConfirmDelete();
              }}
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>Hapus</span>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TelegramGroupsPage;
