import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AdviceList } from '@/components/AdviceList';
import { AnalysisCard } from '@/components/AnalysisCard';
import { ConnectionBadge } from '@/components/ConnectionBadge';
import { HomeCamera } from '@/components/HomeCamera';
import { Icon } from '@/components/Icon';
import { MetricRow } from '@/components/MetricRow';
import { NodeList } from '@/components/NodeList';
import { Pager } from '@/components/Pager';
import { RoomPlan } from '@/components/RoomPlan';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { Txt } from '@/components/Txt';
import { scoreSeverity } from '@/domain/evaluate';
import { metricNote, pollutionText, VENTILATION_SHORT } from '@/domain/firmware';
import { METRIC_ORDER, metricTarget, metricValues } from '@/domain/metrics';
import { HVAC_TEXT, hvacMode, roomReference, windowsText } from '@/domain/nodes';
import { OCCUPANCY_STATE_TEXT, occupancyFreshness } from '@/domain/occupancy';
import { cameraPlanState } from '@/domain/roomplan';
import { useLessonLine } from '@/focusflow/useLessonLine';
import { useMissingReason } from '@/hooks/useMissing';
import { useNodes } from '@/hooks/useNodes';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, num } from '@/utils/format';

function StateChip({
  icon,
  label,
  value,
  note,
  active,
  onPress,
}: {
  icon: string;
  label: string;
  value: string;
  /** Değerin altında küçük bilgi, örn. son güncelleme ("şimdi", "4 sn önce") */
  note?: string;
  active?: boolean;
  onPress?: () => void;
}) {
  const c = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${label}: ${value}${note ? `, ${note}` : ''}`}
      accessibilityHint={onPress ? 'Kişi sayımı ayrıntılarını açar' : undefined}
      style={({ pressed }) => [styles.chip, { borderColor: active ? c.accent : c.line, backgroundColor: c.surface, opacity: pressed ? 0.75 : 1 }]}
    >
      <Icon name={icon} size={20} color={active ? c.accent : c.textDim} />
      <Txt variant="micro" tone="dim">
        {label}
      </Txt>
      <Txt variant="smallStrong" tabular>
        {value}
      </Txt>
      {note ? (
        <Txt variant="micro" tone="faint" tabular numberOfLines={1}>
          {note}
        </Txt>
      ) : null}
    </Pressable>
  );
}

const signed = (v: number) => `${v > 0 ? '+' : ''}${num(v, 1)}`;

function Fact({ label, value }: { label: string; value: string }) {
  const c = useTheme();
  return (
    <View style={[styles.fact, { borderColor: c.line }]}>
      <Txt variant="micro" tone="dim">
        {label}
      </Txt>
      <Txt variant="bodyStrong" tabular>
        {value}
      </Txt>
    </View>
  );
}

export default function Dashboard() {
  const c = useTheme();
  const router = useRouter();
  const now = useNow(1000);
  const roomName = useSettings((s) => s.roomName);
  const thresholds = useSettings((s) => s.thresholds);
  const missingReason = useMissingReason();
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const ev = useLive((s) => s.evaluation);
  const history = useLive((s) => s.history);
  const nodes = useNodes();
  const connection = useLive((s) => s.connection);
  // Üstteki alan: 0 = sınıf krokisi, 1 = canlı kamera (yana kaydırarak ya da sekmeyle)
  const [page, setPage] = useState(0);

  const values = metricValues(t, occ.people);
  const hvac = hvacMode(t?.ductTemp, roomReference(t));
  // Kişi sayısı bilinmiyorsa nedeni krokide yazılır (boş sınıf gibi görünmesin).
  const peopleNote = occ.state === 'live' || occ.state === 'waiting' ? undefined : OCCUPANCY_STATE_TEXT[occ.state];
  const advice = ev?.advice ?? [];
  const lesson = useLessonLine();

  return (
    <Screen title={roomName} subtitle={t ? `Son ölçüm ${ago(t.ts, now)}` : 'Ölçüm bekleniyor'} right={<ConnectionBadge />}>
      <Pager
        page={page}
        onPageChange={setPage}
        pages={[
          {
            key: 'room',
            label: 'Sınıf',
            icon: 'floor-plan',
            render: () => (
              <RoomPlan
                people={occ.people}
                peopleNote={peopleNote}
                windows={t?.windows}
                air={ev?.metric.co2}
                nodes={nodes}
                camera={cameraPlanState(occ.state)}
                hvac={hvac}
                ductTemp={t?.ductTemp}
              />
            ),
          },
          { key: 'camera', label: 'Kamera', icon: 'cctv', render: (active) => <HomeCamera visible={active} /> },
        ]}
      />

      <View style={styles.chips}>
        <StateChip
          icon={occ.state === 'no-camera' ? 'cctv-off' : occ.state === 'paused' ? 'pause-circle-outline' : 'account-group'}
          label="Kişi"
          value={
            occ.people !== undefined ? `${occ.people}` : occ.state === 'no-camera' ? 'Kamera yok' : occ.state === 'paused' ? 'Durdu' : '—'
          }
          note={occ.state === 'live' && occ.occupancy ? occupancyFreshness(occ.occupancy, now, ago) : undefined}
          active={(occ.people ?? 0) > 0}
          onPress={() => router.push('/camera')}
        />
        <StateChip
          icon={t?.window ? 'window-open-variant' : 'window-closed-variant'}
          label={(t?.windows?.length ?? 2) > 1 ? 'Pencereler' : 'Pencere'}
          value={windowsText(t?.windows)}
          note={t?.ventilation ? VENTILATION_SHORT[t.ventilation] : undefined}
          active={t?.window}
        />
        <StateChip
          icon="air-conditioner"
          label="Klima"
          value={hvac ? HVAC_TEXT[hvac] : '—'}
          note={t?.ductTemp !== undefined ? `menfez ${num(t.ductTemp, 1)} °C` : undefined}
          active={hvac === 'heating' || hvac === 'cooling'}
        />
      </View>
      <AnalysisCard />

      <View style={[styles.score, { borderColor: c.line }]}>
        <View accessible accessibilityLabel={`Ortam skoru ${ev?.score ?? 'yok'}, ${ev?.scoreLabel ?? ''}`}>
          <Txt variant="micro" tone="dim">
            Ortam skoru
          </Txt>
          <View style={styles.scoreNum}>
            <Txt variant="display" tabular color={ev?.score != null ? c.status[scoreSeverity(ev.score)] : c.textFaint}>
              {ev?.score ?? '—'}
            </Txt>
            <Txt variant="small" tone="faint">
              /100
            </Txt>
          </View>
          <Txt variant="smallStrong" tone="dim">
            {ev?.scoreLabel ?? 'Veri yok'}
          </Txt>
        </View>
        <View style={styles.headline}>
          <Txt variant="heading">{ev?.headline ?? (connection === 'connecting' ? 'Bağlanılıyor…' : 'Veri bekleniyor')}</Txt>
        </View>
      </View>

      <Section
        title="Öneriler"
        hint={lesson ?? 'Ölçümlere göre şu an yapılması gerekenler'}
        right={
          advice.length > 3 ? (
            <Pressable onPress={() => router.navigate('/alerts')} hitSlop={8} accessibilityRole="link">
              <Txt variant="smallStrong" tone="accent">
                Tümü ({advice.length})
              </Txt>
            </Pressable>
          ) : undefined
        }
      >
        {advice.length ? <AdviceList items={advice.slice(0, 3)} /> : null}
      </Section>

      <Section title="Ölçümler" hint="Ayrıntı ve geçmiş için bir ölçüme dokunun">
        <View style={[styles.list, { borderColor: c.line, backgroundColor: c.surface }]}>
          {METRIC_ORDER.map((k, i) => (
            <MetricRow
              key={k}
              metric={k}
              first={i === 0}
              value={values[k]}
              severity={ev?.metric[k]}
              history={history[k]}
              note={metricNote(k, t)}
              target={metricTarget(k, thresholds)}
              missing={values[k] === undefined ? missingReason(k) : undefined}
              onPress={() => router.push({ pathname: '/metric/[key]', params: { key: k } })}
            />
          ))}
        </View>
      </Section>

      <Section title="Sensör düğümleri" hint="Sınıftaki üç ESP32 ve bağlantı durumları">
        <NodeList nodes={nodes} now={now} />
      </Section>

      <Section title="Diğer ölçümler">
        <View style={styles.facts}>
          <Fact label="Hava kirliliği (temiz havaya göre)" value={pollutionText(t?.pollution)} />
          <Fact
            label="Kamera tespit güveni"
            value={occ.state === 'live' && occ.occupancy?.confidence !== undefined ? `%${num(occ.occupancy.confidence * 100)}` : '—'}
          />
          <Fact
            label="Menfez − sınıf farkı"
            value={t?.ductTemp !== undefined && roomReference(t) !== undefined ? `${signed(t.ductTemp - roomReference(t)!)} °C` : '—'}
          />
          <Fact
            label="Termometre − DHT11 farkı"
            value={t?.roomTemp !== undefined && Number.isFinite(t.temp) ? `${signed(t.roomTemp - t.temp)} °C` : '—'}
          />
        </View>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  chip: {
    flex: 1,
    alignItems: 'center',
    gap: 2,
    paddingVertical: space.sm + 2,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  score: {
    flexDirection: 'row',
    gap: space.lg,
    alignItems: 'center',
    marginTop: space.xl,
    paddingBottom: space.lg,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  scoreNum: { flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  headline: { flex: 1, gap: space.sm },
  list: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: space.md },
  fact: { width: '50%', paddingRight: space.md, gap: 2, borderLeftWidth: 2, paddingLeft: space.md },
});
