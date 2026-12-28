import { StyleSheet, View } from 'react-native';

import { roomRows, roomStateView, scenarioLine } from '@/domain/roomState';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { num } from '@/utils/format';

import { Icon } from './Icon';
import { Badge, Card, SectionLabel } from './kit';
import { Txt } from './Txt';

const BADGE = { collecting: 'Veri bekleniyor', waiting: 'Bekleniyor', offline: 'Kapalı', stale: 'Güncel değil' } as const;

/**
 * Sınıf durumu modellerinin sonucu (Makine Öğrenmesi projesi, Hüseyin'in bölümü): klima, sıcaklık sensörü ve genel
 * durum. Servis bu broker'a hiç bağlanmadıysa gösterilmez.
 */
export function RoomStateCard() {
  const c = useTheme();
  const now = useNow(5000);
  const source = useSettings((s) => s.source);
  const connection = useLive((s) => s.connection);
  const status = useLive((s) => s.roomStateStatus);
  const room = useLive((s) => s.roomState);
  const view = roomStateView({ source, connection, status, room, now });
  if (view.state === 'hidden') return null;

  return (
    <View>
      <SectionLabel title="Makine öğrenmesi: sınıf durumu" first />
      <Card gap={0} style={{ paddingVertical: space.sm }}>
        {view.state === 'live' ? (
          <>
            {view.room.scenario ? (
              <View style={[styles.scenario, { borderBottomColor: c.line }]}>
                <Badge label={`Senaryo · ${view.room.scenario.time}`} />
                <Txt variant="bodyStrong">{view.room.scenario.name}</Txt>
                <Txt variant="small" tone="dim">
                  Ortam ölçülmedi, hazırlanmış senaryodan geliyor.{view.room.scenario.live ? ' Kişi sayısı canlı kameradan.' : ''}
                </Txt>
              </View>
            ) : null}
            {roomRows(view.room).map((r, i) => (
              <View
                key={r.key}
                accessible
                accessibilityLabel={`${r.label}: ${r.value}${r.detail ? `, ${r.detail}` : ''}`}
                style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
              >
                <Icon name={r.icon} size={20} color={c.textFaint} />
                <View style={{ flex: 1 }}>
                  <Txt variant="small" tone="dim">
                    {r.label}
                  </Txt>
                  <Txt variant="bodyStrong">{r.value}</Txt>
                </View>
                {r.severity && r.detail ? (
                  <Badge label={r.detail} severity={r.severity} />
                ) : r.detail ? (
                  <Txt variant="small" tone="dim" tabular>
                    {r.detail}
                  </Txt>
                ) : null}
              </View>
            ))}
            <Txt variant="small" tone="faint" style={styles.note}>
              {[
                view.room.temp !== undefined ? `Sınıf ${num(view.room.temp, 1)} °C` : undefined,
                view.room.outTemp !== undefined ? `dışarısı ${num(view.room.outTemp, 1)} °C` : undefined,
                view.room.hum !== undefined && view.room.scenario ? `nem %${num(view.room.hum)}` : undefined,
                view.room.co2 !== undefined ? `CO₂ ${num(view.room.co2)} ppm` : undefined,
                view.room.people !== undefined ? `${view.room.scenario?.live ? 'kamerada ' : ''}${num(view.room.people)} kişi` : undefined,
              ]
                .filter(Boolean)
                .join(' · ')}
              {view.room.inHours === false ? '. Modeller hafta içi 08.00–18.00 için eğitildi; bu saatte sonuç güvenilir değildir.' : ''}
            </Txt>
          </>
        ) : (
          <View style={styles.wait}>
            <Badge label={BADGE[view.state]} />
            <Txt variant="small" tone="dim">
              {view.reason}
            </Txt>
          </View>
        )}
      </Card>
    </View>
  );
}

/** Kamera analizi ekranında görüntünün hemen altında: ortam senaryosunun o anki yorumu, canlı görüntüyle aynı anda. */
export function ScenarioStrip() {
  const c = useTheme();
  const now = useNow(5000);
  const source = useSettings((s) => s.source);
  const connection = useLive((s) => s.connection);
  const status = useLive((s) => s.roomStateStatus);
  const room = useLive((s) => s.roomState);
  const view = roomStateView({ source, connection, status, room, now });
  if (view.state !== 'live' || !view.room.scenario) return null;
  const { name, time } = view.room.scenario;
  return (
    <View style={[styles.strip, { backgroundColor: c.surface, borderColor: c.line }]} accessible accessibilityLabel={`Ortam senaryosu ${name}, saat ${time}. ${scenarioLine(view.room)}`}>
      <Txt variant="micro" tone="dim" numberOfLines={1}>
        Ortam senaryosu · {time} · {name}
      </Txt>
      <Txt variant="smallStrong" numberOfLines={2}>
        {scenarioLine(view.room)}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  scenario: { gap: space.xs, alignItems: 'flex-start', paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth },
  strip: { marginTop: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2 },
  note: { marginTop: space.xs, paddingBottom: space.xs },
  wait: { gap: space.sm, alignItems: 'flex-start', paddingVertical: space.xs },
});
