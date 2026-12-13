import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ConnectionBadge } from '@/components/ConnectionBadge';
import { InsightCard } from '@/components/InsightCard';
import { Chip, SectionLabel } from '@/components/kit';
import { ReportsView } from '@/components/ReportsView';
import { ScoreHero } from '@/components/ScoreHero';
import { Screen } from '@/components/Screen';
import { Segmented } from '@/components/Segmented';
import { INSIGHT_GROUPS, type InsightGroup } from '@/domain/insights';
import { useInsights } from '@/hooks/useInsights';
import { space } from '@/theme/tokens';

type Tab = 'live' | 'reports';

function LiveInsights() {
  // Skor kırılımı üstteki koyu panelde gösterilir
  const cards = useInsights().filter((c) => c.id !== 'score-parts');
  const [group, setGroup] = useState<InsightGroup | 'all'>('all');
  const groups = INSIGHT_GROUPS.map((g) => ({ ...g, items: cards.filter((c) => c.group === g.key) })).filter((g) => g.items.length);
  const shown = group === 'all' ? groups : groups.filter((g) => g.key === group);
  return (
    <>
      <ScoreHero />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.chips} contentContainerStyle={styles.chipRow}>
        <Chip label="Tümü" active={group === 'all'} onPress={() => setGroup('all')} />
        {groups.map((g) => (
          <Chip key={g.key} label={g.label} active={group === g.key} onPress={() => setGroup(g.key)} />
        ))}
      </ScrollView>
      {shown.map((g, i) => {
        const ready = g.items.filter((c) => !c.pending).length;
        return (
          <View key={g.key}>
            <SectionLabel title={g.label} right={ready < g.items.length ? `${ready}/${g.items.length} hazır` : undefined} first={i === 0} />
            <View style={{ gap: space.md }}>
              {g.items.map((it) => (
                <InsightCard key={it.id} item={it} />
              ))}
            </View>
          </View>
        );
      })}
    </>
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
      subtitle={tab === 'live' ? "Ölçümlerden hesaplanan tahmin ve çıkarımlar · 5 sn'de bir" : 'Kaydedilen verilerden karne ve ders raporları'}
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
});
