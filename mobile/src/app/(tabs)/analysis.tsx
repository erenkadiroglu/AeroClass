import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ConnectionBadge } from '@/components/ConnectionBadge';
import { Icon } from '@/components/Icon';
import { InsightCard } from '@/components/InsightCard';
import { Card, Chip, SectionLabel } from '@/components/kit';
import { ReportsView } from '@/components/ReportsView';
import { RoomStateCard } from '@/components/RoomStateCard';
import { ScoreHero } from '@/components/ScoreHero';
import { Screen } from '@/components/Screen';
import { Segmented } from '@/components/Segmented';
import { Txt } from '@/components/Txt';
import { INSIGHT_GROUPS, type Insight, type InsightGroup } from '@/domain/insights';
import { useModel } from '@/focusflow/apply';
import { modelCards } from '@/focusflow/model';
import { useSettings } from '@/store/settings';
import { useInsights } from '@/hooks/useInsights';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

type Tab = 'live' | 'reports';

function LiveInsights() {
  // Skor kırılımı üstteki koyu panelde gösterilir
  const result = useModel((s) => s.result);
  const thresholds = useSettings((s) => s.thresholds);
  const cards = modelCards(useInsights(), result, thresholds).filter((c) => c.id !== 'score-parts');
  const [group, setGroup] = useState<InsightGroup | 'all'>('all');
  const inGroup = group === 'all' ? cards : cards.filter((c) => c.group === group);
  // Bir şey söyleyen kartlar bölüm bölüm; veri bekleyenler en altta tek satırda toplanır
  const groups = INSIGHT_GROUPS.map((g) => ({ ...g, items: inGroup.filter((c) => c.group === g.key && !c.pending) })).filter((g) => g.items.length);
  const pending = inGroup.filter((c) => c.pending);
  const chips = INSIGHT_GROUPS.map((g) => ({ ...g, ready: cards.filter((c) => c.group === g.key && !c.pending).length, total: cards.filter((c) => c.group === g.key).length })).filter((g) => g.total);
  return (
    <>
      <ScoreHero />
      <RoomStateCard />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipRow}>
        <Chip label="Tümü" active={group === 'all'} onPress={() => setGroup('all')} />
        {chips.map((g) => (
          <Chip key={g.key} label={g.label} count={g.ready} active={group === g.key} onPress={() => setGroup(g.key)} />
        ))}
      </ScrollView>
      {groups.map((g, i) => (
        <View key={g.key}>
          <SectionLabel title={g.label} first={i === 0} />
          <View style={{ gap: space.md }}>
            {g.items.map((it) => (
              <InsightCard key={it.id} item={it} />
            ))}
          </View>
        </View>
      ))}
      {!groups.length && !pending.length ? (
        <Txt variant="small" tone="dim" style={{ marginTop: space.lg }}>
          Bu bölümde gösterilecek sonuç yok.
        </Txt>
      ) : null}
      <PendingInsights items={pending} />
    </>
  );
}

/** Henüz hesaplanamayan analizler: kapalı tek satır, dokununca her birinin neyi beklediği */
function PendingInsights({ items }: { items: Insight[] }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <Card style={{ marginTop: space.xl, padding: 0 }} gap={0}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((v) => !v)} style={styles.pendingHead}>
        <Icon name="timer-sand" size={20} color={c.textFaint} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{items.length} analiz için veri bekleniyor</Txt>
          <Txt variant="small" tone="dim" numberOfLines={open ? undefined : 1}>
            {items.map((i) => i.title).join(' · ')}
          </Txt>
        </View>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={20} color={c.accent} />
      </Pressable>
      {open
        ? items.map((it) => (
            <View key={it.id} style={[styles.pendingRow, { borderTopColor: c.line }]}>
              <Icon name={it.icon} size={16} color={c.textFaint} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="smallStrong">{it.title}</Txt>
                <Txt variant="small" tone="dim">
                  {it.detail}
                </Txt>
              </View>
            </View>
          ))
        : null}
    </Card>
  );
}

/**
 * Veri işleme sonuçları. "Anlık": skor paneli ve tahmin, havalandırma, doluluk, enerji, veri kalitesi, önerilerin
 * sonucu (uygulamada hesaplanır). "Raporlar": sınıf bilgisayarındaki kayıt servisinin günlük/ders/haftalık raporları.
 */
export default function Analysis() {
  const [tab, setTab] = useState<Tab>('live');
  return (
    <Screen
      title="Analiz"
      subtitle={tab === 'live' ? 'Ham ölçümlerden hesaplanan tahminler ve değerlendirmeler' : 'Kaydedilen verilerden karne ve ders raporları'}
      right={<ConnectionBadge />}
    >
      <View style={{ marginTop: space.sm }}>
        <Segmented<Tab>
          accessibilityLabel="Analiz türü"
          options={[
            { value: 'live', label: 'Anlık' },
            { value: 'reports', label: 'Raporlar' },
          ]}
          value={tab}
          onChange={setTab}
        />
      </View>
      {tab === 'live' ? <LiveInsights /> : <ReportsView />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { marginTop: space.lg, marginHorizontal: -space.lg },
  chipRow: { gap: space.sm, paddingHorizontal: space.lg },
  pendingHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  pendingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, borderTopWidth: StyleSheet.hairlineWidth },
});
