import { useState } from 'react';

import { INSIGHT_GROUPS } from '@/domain/insights';
import { useInsights } from '@/hooks/useInsights';

import { InsightCard } from '~/components/InsightCard';
import { ReportsView } from '~/components/ReportsView';
import { Section, Segmented } from '~/components/ui';

type Tab = 'live' | 'reports';

function LiveInsights() {
  const cards = useInsights();
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      {INSIGHT_GROUPS.map((g) => {
        const items = cards.filter((c) => c.group === g.key);
        if (!items.length) return null;
        return (
          <Section key={g.key} title={g.label}>
            <div className="insight-grid">
              {items.map((it) => (
                <InsightCard key={it.id} item={it} />
              ))}
            </div>
          </Section>
        );
      })}
    </div>
  );
}

/**
 * Veri işleme sonuçları. "Anlık analiz": tahmin, havalandırma, doluluk, enerji, veri kalitesi ve önerilerin
 * sonucu. "Raporlar": sınıf bilgisayarındaki kayıt servisinin günlük karne, ders ve haftalık raporları.
 */
export function Analysis({ initial = 'live' }: { initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Analiz</h1>
          <div className="dim">
            {tab === 'live' ? "Ölçümlerden hesaplanan tahminler ve çıkarımlar; 5 sn'de bir yenilenir" : 'Kaydedilen verilerden günlük karne ve ders raporları'}
          </div>
        </div>
        <Segmented<Tab>
          label="Analiz türü"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'live', label: 'Anlık analiz' },
            { value: 'reports', label: 'Raporlar' },
          ]}
        />
      </header>
      {tab === 'live' ? <LiveInsights /> : <ReportsView />}
    </div>
  );
}
