import { useEffect, useState } from 'react';
import WelcomeHeroCard from 'src/components/shared/WelcomeHeroCard';
import { Tabs, TabsContent, TabsList, TabsTrigger } from 'src/components/ui/tabs';
import { Badge } from 'src/components/ui/badge';
import { useKawalData } from 'src/context/KawalDataContext';
import { getTodayYMD } from 'src/lib/kawal-logic';
import { loadSessionFilter, saveSessionFilter } from 'src/lib/filter-session';
import RosterHarianTab, { type RosterSummaryCounts } from './RosterHarianTab';
import MappingTimTab from './MappingTimTab';

const TimRosterPage = () => {
  const { ensureRosterHistoryLoaded } = useKawalData();
  useEffect(() => {
    void ensureRosterHistoryLoaded();
  }, [ensureRosterHistoryLoaded]);
  const [savedRosterPage] = useState(() =>
    loadSessionFilter<{ activeTab: 'roster' | 'mapping'; selectedDate: string }>('tim_roster'),
  );
  const [activeTab, setActiveTab] = useState<'roster' | 'mapping'>(
    () => savedRosterPage?.activeTab ?? 'roster',
  );
  const [selectedDate, setSelectedDate] = useState<string>(
    () => savedRosterPage?.selectedDate || getTodayYMD(),
  );

  useEffect(() => {
    saveSessionFilter('tim_roster', { activeTab, selectedDate });
  }, [activeTab, selectedDate]);
  const [summary, setSummary] = useState<RosterSummaryCounts>({
    hadir: 0,
    backup: 0,
    off: 0,
    full: 0,
    solo: 0,
    absen: 0,
    totalActiveTech: 0,
  });

  const presentTotal = summary.hadir + summary.backup;
  const attendancePct =
    summary.totalActiveTech > 0
      ? `${Math.round((presentTotal / summary.totalActiveTech) * 100)}%`
      : '0%';

  return (
    <div className="space-y-6">
      <WelcomeHeroCard
        phrases={[
          'Tim & Roster Harian KAWAL',
          'Kelola Kehadiran & Komposisi Tim Lapangan',
        ]}
        subtitle={`Tanggal roster aktif: ${selectedDate} • Pemetaan tim terintegrasi real-time`}
        metrics={[
          {
            value: `${presentTotal}/${summary.totalActiveTech}`,
            label: `Teknisi Hadir (${attendancePct})`,
            accent: 'success',
          },
          {
            value: summary.full + summary.solo,
            label: `Tim Siap Operasi (FULL ${summary.full} • SINGLE ${summary.solo})`,
            accent: 'primary',
          },
        ]}
      />

      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v === 'mapping' ? 'mapping' : 'roster')}
        className="space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="bg-card border border-border p-1 rounded-xl">
            <TabsTrigger value="roster" className="rounded-lg px-4 py-1.5 text-xs font-semibold">
              Roster Harian
            </TabsTrigger>
            <TabsTrigger value="mapping" className="rounded-lg px-4 py-1.5 text-xs font-semibold">
              Mapping Tim
            </TabsTrigger>
          </TabsList>

          {activeTab === 'roster' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="lightSuccess" className="font-semibold tabular-nums">
                Hadir: {summary.hadir}
              </Badge>
              <Badge variant="lightPrimary" className="font-semibold tabular-nums">
                Backup: {summary.backup}
              </Badge>
              <Badge variant="lightError" className="font-semibold tabular-nums">
                Absen/Off: {summary.off}
              </Badge>
              <Badge variant="gray" className="font-semibold tabular-nums">
                FULL {summary.full} • SINGLE {summary.solo} • ABSEN {summary.absen}
              </Badge>
            </div>
          )}
        </div>

        <TabsContent value="roster" className="mt-0">
          <RosterHarianTab
            selectedDate={selectedDate}
            onChangeDate={setSelectedDate}
            onSummaryChange={setSummary}
          />
        </TabsContent>

        <TabsContent value="mapping" className="mt-0">
          <MappingTimTab />
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default TimRosterPage;
