import type { ScoreHero as Hero } from '@/domain/insights';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useScoreHero } from '@/hooks/useScoreHero';
import { useLive } from '@/store/live';

import { Icon } from './Icon';
import { Stat } from './kit';

const fmt = (v: number, d = 0) => v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });

const TREND: Record<NonNullable<Hero['trend']>, { label: string; icon: string; color: string }> = {
  rising: { label: 'Yükseliyor', icon: 'trending-up', color: 'var(--n-good)' },
  falling: { label: 'Düşüyor', icon: 'trending-down', color: 'var(--n-serious)' },
  steady: { label: 'Sabit', icon: 'trending-neutral', color: 'var(--night-dim)' },
};

/**
 * Analiz sayfasının koyu üst bandı (mobildeki `ScoreHero` ile aynı): skor ve gidişatı, skoru neyin düşürdüğü,
 * anlık ölçümler ve yapılacak tek şey.
 */
export function ScoreHero() {
  const hero = useScoreHero();
  const t = useLive((s) => s.telemetry);
  const { people } = useOccupancy();
  const temp = t?.roomTemp ?? t?.temp;

  if (!hero) {
    return (
      <section className="hero" style={{ display: 'block' }}>
        <div className="eyebrow">Ortam skoru</div>
        <div className="t-heading" style={{ marginTop: 8 }}>
          Ölçüm bekleniyor
        </div>
        <div className="t-small hero-dim">Sensörlerden veri gelince skor, gidişatı ve yapılması gereken burada görünür.</div>
      </section>
    );
  }
  const trend = hero.trend ? TREND[hero.trend] : undefined;
  return (
    <section className="hero" aria-label={`Ortam skoru ${hero.score}, ${hero.label}`}>
      <div>
        <div className="hero-top">
          <span className="eyebrow">Ortam skoru</span>
          {trend ? (
            <span className="hero-trend">
              <Icon name={trend.icon} size={15} color={trend.color} />
              {trend.label}
              {hero.delta ? ` · ${hero.delta > 0 ? '+' : '−'}${Math.abs(hero.delta)} (10 dk)` : ''}
            </span>
          ) : null}
        </div>
        <div className="hero-score">
          <span className="t-num">{hero.score}</span>
          <span className="of">/100</span>
          <div style={{ paddingBottom: 10, minWidth: 0 }}>
            <div className="label">{hero.label}</div>
            {hero.advice?.title !== hero.headline ? <div className="t-small hero-dim">{hero.headline}</div> : null}
          </div>
        </div>
        <div className="hero-stack" aria-hidden="true">
          <span style={{ flex: hero.score, background: '#dce6e0' }} />
          {hero.losses.map((l) => (
            <span key={l.label} style={{ flex: l.loss, background: `var(--n-${l.severity})` }} />
          ))}
        </div>
        <div className="hero-legend">
          {hero.losses.length ? (
            hero.losses.map((l) => (
              <span key={l.label}>
                <i style={{ background: `var(--n-${l.severity})` }} />
                {l.label} <b>−{l.loss}</b>
              </span>
            ))
          ) : (
            <span>Tüm ölçümler tam puan alıyor.</span>
          )}
        </div>
      </div>
      <div className="hero-side">
        <div className="hero-stats">
          <Stat value={t && !t.warmup ? fmt(t.co2) : '—'} unit="ppm" label="CO₂" />
          <Stat value={people !== undefined ? fmt(people) : '—'} label="Kişi" />
          <Stat value={temp !== undefined ? fmt(temp, 1) : '—'} unit="°C" label="Sıcaklık" />
        </div>
        {hero.advice ? (
          <div className="hero-advice">
            <span className="icon" style={{ background: `var(--n-${hero.advice.severity})` }}>
              <Icon name={hero.advice.icon} size={20} color="var(--night)" />
            </span>
            <div style={{ minWidth: 0 }}>
              <div className="semibold">{hero.advice.title}</div>
              <div className="t-small hero-dim">{hero.advice.detail}</div>
            </div>
          </div>
        ) : (
          <div className="hero-advice">
            <span className="icon" style={{ background: 'var(--n-good)' }}>
              <Icon name="check-circle" size={20} color="var(--night)" />
            </span>
            <div className="t-small hero-dim">Şu an yapılması gereken bir şey yok.</div>
          </div>
        )}
      </div>
    </section>
  );
}
