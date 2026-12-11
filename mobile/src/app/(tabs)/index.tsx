import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AdviceList } from '@/components/AdviceList';
import { ConnectionBadge } from '@/components/ConnectionBadge';
import { FanControl } from '@/components/FanControl';
import { HomeCamera } from '@/components/HomeCamera';
import { Icon } from '@/components/Icon';
import { MetricRow } from '@/components/MetricRow';
import { Pager } from '@/components/Pager';
import { RoomPlan } from '@/components/RoomPlan';
import { Screen } from '@/components/Screen';
import { Section } from '@/components/Section';
import { StatusTag } from '@/components/StatusTag';
import { Txt } from '@/components/Txt';
import { scoreSeverity } from '@/domain/evaluate';
import { METRIC_ORDER } from '@/domain/metrics';
import { OCCUPANCY_STATE_TEXT, occupancyFreshness } from '@/domain/occupancy';
import { useNow } from '@/hooks/useNow';
import { useOccupancy } from '@/hooks/useOccupancy';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, duration, num } from '@/utils/format';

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
  const capacity = useSettings((s) => s.thresholds.capacity);
  const t = useLive((s) => s.telemetry);
  const occ = useOccupancy();
  const ev = useLive((s) => s.evaluation);
  const history = useLive((s) => s.history);
  const nodes = useLive((s) => s.nodes);
  const connection = useLive((s) => s.connection);
  // Üstteki alan: 0 = sınıf krokisi, 1 = canlı kamera (yana kaydırarak ya da sekmeyle)
  const [page, setPage] = useState(0);

  const values: Record<string, number | undefined> = {
    co2: t?.co2,
    temp: t?.temp,
    hum: t?.hum,
    noise: t?.noise,
    lux: t?.lux,
    people: occ.people,
  };
  // Kişi sayısı bilinmiyorsa nedeni krokide yazılır (boş sınıf gibi görünmesin).
  const peopleNote = occ.state === 'live' || occ.state === 'waiting' ? undefined : OCCUPANCY_STATE_TEXT[occ.state];
  const advice = ev?.advice ?? [];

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
                window={t?.window}
                door={t?.door}
                fanDuty={t?.fan.duty}
                air={ev?.metric.co2}
                pulseKey={t?.ts}
                sensorOnline={!!nodes.esp32?.online}
                cameraOnline={occ.state === 'live'}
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
            occ.people !== undefined ? `${occ.people}/${capacity}` : occ.state === 'no-camera' ? 'Kamera yok' : occ.state === 'paused' ? 'Durdu' : '—'
          }
          note={occ.state === 'live' && occ.occupancy ? occupancyFreshness(occ.occupancy, now, ago) : undefined}
          active={(occ.people ?? 0) > 0}
          onPress={() => router.push('/camera')}
        />
        <StateChip icon={t?.window ? 'window-open-variant' : 'window-closed-variant'} label="Pencere" value={t ? (t.window ? 'Açık' : 'Kapalı') : '—'} active={t?.window} />
        <StateChip icon={t?.door ? 'door-open' : 'door-closed'} label="Kapı" value={t ? (t.door ? 'Açık' : 'Kapalı') : '—'} active={t?.door} />
        <StateChip icon="fan" label="Fan" value={t ? `%${num(t.fan.duty)}` : '—'} active={!!t && t.fan.duty > 0} />
      </View>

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
          {ev ? <StatusTag severity={ev.severity} /> : null}
        </View>
      </View>

      <Section
        title="Öneriler"
        hint="Ölçümlere göre şu an yapılması gerekenler"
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
              onPress={() => router.push({ pathname: '/metric/[key]', params: { key: k } })}
            />
          ))}
        </View>
      </Section>

      <Section title="Havalandırma">
        <FanControl fan={t?.fan} disabled={!t || connection !== 'online'} />
      </Section>

      <Section title="Diğer ölçümler">
        <View style={styles.facts}>
          <Fact label="Dış ortam sıcaklığı" value={t?.outTemp !== undefined ? `${num(t.outTemp, 1)} °C` : '—'} />
          <Fact label="Menfez sıcaklığı" value={t?.ductTemp !== undefined ? `${num(t.ductTemp, 1)} °C` : '—'} />
          <Fact label="Tepe ses seviyesi" value={t?.noisePeak !== undefined ? `${num(t.noisePeak)} dB` : '—'} />
          <Fact
            label="Kamera tespit güveni"
            value={occ.state === 'live' && occ.occupancy?.confidence !== undefined ? `%${num(occ.occupancy.confidence * 100)}` : '—'}
          />
          <Fact label="ESP32 Wi-Fi sinyali" value={t?.rssi !== undefined ? `${num(t.rssi)} dBm` : '—'} />
          <Fact label="ESP32 çalışma süresi" value={t?.uptime !== undefined ? duration(t.uptime) : '—'} />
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
