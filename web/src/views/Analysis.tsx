import { useState } from 'react';

import { INSIGHT_GROUPS, type Insight, type InsightGroup } from '@/domain/insights';
import { useInsights } from '@/hooks/useInsights';

import { Icon } from '~/components/Icon';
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
  const inGroup = group === 'all' ? cards : cards.filter((c) => c.group === group);
  // Bir şey söyleyen kartlar bölüm bölüm; veri bekleyenler en altta tek satırda toplanır
  const groups = INSIGHT_GROUPS.map((g) => ({ ...g, items: inGroup.filter((c) => c.group === g.key && !c.pending) })).filter((g) => g.items.length);
  const pending = inGroup.filter((c) => c.pending);
  const chips = INSIGHT_GROUPS.map((g) => ({ ...g, ready: cards.filter((c) => c.group === g.key && !c.pending).length, total: cards.filter((c) => c.group === g.key).length })).filter((g) => g.total);
  return (
    <>
      <ScoreHero />
      <div className="filter-chips" role="group" aria-label="Bölüm">
        <button type="button" className="filter-chip" aria-pressed={group === 'all'} onClick={() => setGroup('all')}>
          Tümü
        </button>
        {chips.map((g) => (
          <button key={g.key} type="button" className="filter-chip" aria-pressed={group === g.key} onClick={() => setGroup(g.key)}>
            {g.label}
            <span className="count">{g.ready}</span>
          </button>
        ))}
      </div>
      {/* Bölümler kart sayısı kadar sütun kaplar; tek kartlık bölümler yan yana dizilir, satırda boşluk kalmaz */}
      <div className="ins-sections">
        {groups.map((g) => (
          <section key={g.key} className={`span-${Math.min(3, g.items.length)}`}>
            <SectionLabel title={g.label} />
            <div className="ins-grid">
              {g.items.map((it) => (
                <InsightCard key={it.id} item={it} />
              ))}
            </div>
          </section>
        ))}
      </div>
      {!groups.length && !pending.length ? <p className="dim">Bu bölümde gösterilecek sonuç yok.</p> : null}
      <PendingInsights items={pending} />
    </>
  );
}

/** Henüz hesaplanamayan analizler: kapalı tek satır, açılınca her birinin neyi beklediği */
function PendingInsights({ items }: { items: Insight[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  return (
    <section className="card ins-pending" aria-label="Veri bekleyen analizler">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Icon name="timer-sand" size={18} color="var(--text-faint)" />
        <span style={{ flex: 1 }}>
          <span className="strong">{items.length} analiz için veri bekleniyor</span>
          <span className="t-small dim" style={{ display: 'block' }}>
            {items.map((i) => i.title).join(' · ')}
          </span>
        </span>
        <span className="t-small" style={{ color: 'var(--accent)', fontWeight: 600 }}>
          {open ? 'Gizle' : 'Neden?'}
        </span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} color="var(--accent)" />
      </button>
      {open ? (
        <ul>
          {items.map((it) => (
            <li key={it.id}>
              <Icon name={it.icon} size={16} color="var(--text-faint)" />
              <span className="t">{it.title}</span>
              <span className="d">{it.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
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
          <div className="dim">{tab === 'live' ? "Ham ölçümlerden hesaplanan tahminler ve değerlendirmeler · 5 sn'de bir yenilenir" : 'Kaydedilen verilerden günlük karne ve ders raporları'}</div>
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
