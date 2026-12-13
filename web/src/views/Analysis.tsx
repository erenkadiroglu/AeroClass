import { useState } from 'react';

import { INSIGHT_GROUPS, type InsightGroup } from '@/domain/insights';
import { useInsights } from '@/hooks/useInsights';

import { InsightCard } from '~/components/InsightCard';
import { SectionLabel } from '~/components/kit';
import { ReportsView } from '~/components/ReportsView';
import { ScoreHero } from '~/components/ScoreHero';
import { ConnectionBadge, Segmented } from '~/components/ui';

type Tab = 'live' | 'reports';

function LiveInsights() {
  // Skor kırılımı üstteki koyu bantta gösterilir
  const cards = useInsights().filter((c) => c.id !== 'score-parts');
  const [group, setGroup] = useState<InsightGroup | 'all'>('all');
  const groups = INSIGHT_GROUPS.map((g) => ({ ...g, items: cards.filter((c) => c.group === g.key) })).filter((g) => g.items.length);
  const shown = group === 'all' ? groups : groups.filter((g) => g.key === group);
  return (
    <>
      <ScoreHero />
      <div className="filter-chips" role="group" aria-label="Bölüm">
        <button type="button" className="filter-chip" aria-pressed={group === 'all'} onClick={() => setGroup('all')}>
          Tümü
        </button>
        {groups.map((g) => (
          <button key={g.key} type="button" className="filter-chip" aria-pressed={group === g.key} onClick={() => setGroup(g.key)}>
            {g.label}
            <span className="count">{g.items.length}</span>
          </button>
        ))}
      </div>
      {shown.map((g) => {
        const ready = g.items.filter((c) => !c.pending).length;
        return (
          <section key={g.key}>
            <SectionLabel title={g.label} right={ready < g.items.length ? `${ready}/${g.items.length} hazır` : undefined} />
            <div className="ins-grid">
              {g.items.map((it) => (
                <InsightCard key={it.id} item={it} />
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}

/**
 * Veri işleme sonuçları. "Anlık": skor bandı ve tahmin, havalandırma, doluluk, enerji, veri kalitesi, önerilerin
 * sonucu. "Raporlar": sınıf bilgisayarındaki kayıt servisinin günlük karne, ders ve haftalık raporları.
 */
export function Analysis({ initial = 'live' }: { initial?: Tab }) {
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1 className="t-title">Analiz</h1>
          <div className="dim">{tab === 'live' ? "Ölçümlerden hesaplanan tahmin ve çıkarımlar · 5 sn'de bir yenilenir" : 'Kaydedilen verilerden günlük karne ve ders raporları'}</div>
        </div>
        <Segmented<Tab>
          label="Analiz türü"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'live', label: 'Anlık' },
            { value: 'reports', label: 'Raporlar' },
          ]}
        />
        <ConnectionBadge />
      </header>
      {tab === 'live' ? <LiveInsights /> : <ReportsView />}
    </div>
  );
}
