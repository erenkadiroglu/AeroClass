import { StyleSheet, View } from 'react-native';

import type { ScoreHero as Hero } from '@/domain/insights';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useScoreHero } from '@/hooks/useScoreHero';
import { useLive } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { dark, radius, space } from '@/theme/tokens';

import { Icon } from './Icon';
import { Eyebrow, Stat } from './kit';
import { Txt } from './Txt';

const fmt = (v: number, d = 0) => v.toLocaleString('tr-TR', { maximumFractionDigits: d, minimumFractionDigits: d });

const TREND: Record<NonNullable<Hero['trend']>, { label: string; icon: string }> = {
  rising: { label: 'Yükseliyor', icon: 'trending-up' },
  falling: { label: 'Düşüyor', icon: 'trending-down' },
  steady: { label: 'Sabit', icon: 'trending-neutral' },
};

/**
 * Analiz ekranının koyu üst bandı: ortam skoru ve son 10 dakikadaki gidişatı, skoru neyin düşürdüğü (yığılmış
 * çubuk), anlık ölçümler ve yapılacak tek şey (en önemli öneri). Koyu zeminde koyu temanın durum renkleri kullanılır.
 */
export function ScoreHero() {
  const c = useTheme();
  const hero = useScoreHero();
  const t = useLive((s) => s.telemetry);
  const { people } = useOccupancy();
  const status = dark.status;
  const temp = t?.roomTemp ?? t?.temp;

  if (!hero) {
    return (
      <View style={[styles.panel, { backgroundColor: c.night }]}>
        <Eyebrow color={c.nightDim}>Ortam skoru</Eyebrow>
        <Txt variant="heading" color={c.nightText}>
          Ölçüm bekleniyor
        </Txt>
        <Txt variant="small" color={c.nightDim}>
          Sensörlerden veri gelince skor, gidişatı ve yapılması gereken burada görünür.
        </Txt>
      </View>
    );
  }

  const trend = hero.trend ? TREND[hero.trend] : undefined;
  return (
    <View style={[styles.panel, { backgroundColor: c.night }]} accessible accessibilityLabel={`Ortam skoru ${hero.score}, ${hero.label}. ${hero.headline}`}>
      <View style={styles.row}>
        <Eyebrow color={c.nightDim}>Ortam skoru</Eyebrow>
        {trend ? (
          <View style={[styles.pill, { backgroundColor: c.nightRaised }]}>
            <Icon name={trend.icon} size={14} color={hero.trend === 'falling' ? status.serious : hero.trend === 'rising' ? status.good : c.nightDim} />
            <Txt variant="micro" color={c.nightText} style={{ fontSize: 12 }} tabular>
              {trend.label}
              {hero.delta ? ` · ${hero.delta > 0 ? '+' : '−'}${Math.abs(hero.delta)}` : ''}
            </Txt>
          </View>
        ) : null}
      </View>

      <View style={styles.scoreRow}>
        <View style={styles.scoreNum}>
          <Txt variant="display" color={c.nightText} tabular style={{ fontSize: 76, lineHeight: 74 }}>
            {hero.score}
          </Txt>
          <Txt variant="bodyStrong" color={c.nightDim} style={{ marginBottom: 10 }}>
            /100
          </Txt>
        </View>
        <View style={{ flex: 1, paddingBottom: 6 }}>
          <Txt variant="heading" color={c.nightText}>
            {hero.label}
          </Txt>
          {hero.advice?.title !== hero.headline ? (
            <Txt variant="small" color={c.nightDim} numberOfLines={3}>
              {hero.headline}
            </Txt>
          ) : null}
        </View>
      </View>

      <View style={{ gap: space.sm }}>
        <View style={styles.stack}>
          <View style={{ flex: hero.score, backgroundColor: '#DCE6E0', borderRadius: radius.pill }} />
          {hero.losses.map((l) => (
            <View key={l.label} style={{ flex: l.loss, backgroundColor: status[l.severity], borderRadius: radius.pill }} />
          ))}
        </View>
        {hero.losses.length ? (
          <View style={styles.legend}>
            {hero.losses.map((l) => (
              <View key={l.label} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: status[l.severity] }]} />
                <Txt variant="small" color={c.nightDim} tabular>
                  {l.label} <Txt variant="smallStrong" color={c.nightText}>−{l.loss}</Txt>
                </Txt>
              </View>
            ))}
          </View>
        ) : (
          <Txt variant="small" color={c.nightDim}>
            Tüm ölçümler tam puan alıyor.
          </Txt>
        )}
      </View>

      <View style={[styles.stats, { borderTopColor: 'rgba(255,255,255,0.09)' }]}>
        <Stat value={t && !t.warmup ? fmt(t.co2) : '—'} unit="ppm" label="CO₂" color={c.nightText} labelColor={c.nightDim} />
        <Stat value={people !== undefined ? fmt(people) : '—'} label="Kişi" color={c.nightText} labelColor={c.nightDim} />
        <Stat value={temp !== undefined ? fmt(temp, 1) : '—'} unit="°C" label="Sıcaklık" color={c.nightText} labelColor={c.nightDim} />
      </View>

      {hero.advice ? (
        <View style={[styles.advice, { backgroundColor: c.nightRaised }]}>
          <View style={[styles.adviceIcon, { backgroundColor: status[hero.advice.severity] }]}>
            <Icon name={hero.advice.icon} size={18} color={c.night} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong" color={c.nightText}>
              {hero.advice.title}
            </Txt>
            <Txt variant="small" color={c.nightDim} numberOfLines={2}>
              {hero.advice.detail}
            </Txt>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderRadius: radius.xl + 4, padding: space.lg + 4, gap: space.lg, marginTop: space.lg },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  scoreRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.lg, marginTop: -space.xs },
  scoreNum: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  stack: { flexDirection: 'row', height: 10, gap: 3 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  stats: { flexDirection: 'row', gap: space.md, paddingTop: space.lg, borderTopWidth: StyleSheet.hairlineWidth },
  advice: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.lg },
  adviceIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
