import { useState } from 'react';
import { View } from 'react-native';

import { ConnectionBadge } from '@/components/ConnectionBadge';
import { InsightCard } from '@/components/InsightCard';
import { ReportsView } from '@/components/ReportsView';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { Segmented } from '@/components/Segmented';
import { INSIGHT_GROUPS } from '@/domain/insights';
import { useInsights } from '@/hooks/useInsights';
import { space } from '@/theme/tokens';

type Tab = 'live' | 'reports';

function LiveInsights() {
  const cards = useInsights();
  return (
    <>
      {INSIGHT_GROUPS.map((g) => {
        const items = cards.filter((c) => c.group === g.key);
        if (!items.length) return null;
        return (
          <Section key={g.key} title={g.label}>
            <View style={{ gap: space.md }}>
              {items.map((it) => (
                <InsightCard key={it.id} item={it} />
              ))}
            </View>
          </Section>
        );
      })}
    </>
  );
}

/**
 * Veri işleme sonuçları. "Anlık": tahmin, havalandırma, doluluk, enerji, veri kalitesi ve önerilerin sonucu
 * (uygulamada hesaplanır). "Raporlar": sınıf bilgisayarındaki kayıt servisinin günlük/ders/haftalık raporları.
 */
export default function Analysis() {
  const [tab, setTab] = useState<Tab>('live');
  return (
    <Screen
      title="Analiz"
      subtitle={tab === 'live' ? "Ölçümlerden hesaplanan tahminler ve çıkarımlar; 5 sn'de bir yenilenir" : 'Kaydedilen verilerden günlük karne ve ders raporları'}
      right={<ConnectionBadge />}
    >
      <Segmented<Tab>
        accessibilityLabel="Analiz türü"
        options={[
          { value: 'live', label: 'Anlık analiz' },
          { value: 'reports', label: 'Raporlar' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {tab === 'live' ? <LiveInsights /> : <ReportsView />}
    </Screen>
  );
}
