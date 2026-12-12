import { StyleSheet, View } from 'react-native';

import { faultsText, nodeFaults } from '@/domain/firmware';
import type { NodeSummary } from '@/domain/nodes';
import { NODE_STATE_TEXT } from '@/domain/roomplan';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { ago, duration, num } from '@/utils/format';

import { toneColor } from './RoomPlan';
import { Txt } from './Txt';

/** Sensör düğümleri (Sol, Orta, Sağ): durum, sensörler, son veri, Wi-Fi sinyali ve çalışma süresi. */
export function NodeList({ nodes, now }: { nodes: NodeSummary[]; now: number }) {
  const c = useTheme();
  return (
    <View style={[styles.box, { borderColor: c.line, backgroundColor: c.surface }]} accessibilityRole="list">
      {nodes.map((n, i) => {
        const st = NODE_STATE_TEXT[n.state];
        const color = toneColor(c, st.tone);
        const t = n.telemetry;
        const meta = [
          n.receivedAt ? `son veri ${ago(n.receivedAt, now)}` : undefined,
          t?.rssi !== undefined ? `${num(t.rssi)} dBm` : undefined,
          t?.uptime !== undefined ? `açık ${duration(t.uptime)}` : undefined,
          n.status?.fw ? `FW ${n.status.fw}` : undefined,
          n.status?.link === 'local' ? 'yerel broker' : undefined,
        ].filter(Boolean);
        const faults = n.state === 'online' ? nodeFaults(n) : [];
        return (
          <View
            key={n.id}
            style={[styles.row, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.line }]}
            accessible
            accessibilityLabel={`${n.label} düğüm: ${st.value}. ${faults.length ? `Arıza: ${faultsText(faults)}. ` : ''}${meta.join(', ')}`}
          >
            <View style={[styles.dot, { backgroundColor: color }]} />
            <View style={{ flex: 1, gap: 2 }}>
              <View style={styles.head}>
                <Txt variant="bodyStrong">{n.label}</Txt>
                <Txt variant="micro" color={n.state === 'waiting' ? c.textDim : color}>
                  {st.value}
                </Txt>
              </View>
              <Txt variant="micro" tone="faint" numberOfLines={2}>
                {n.def ? n.def.sensors.join(' · ') : 'Tanımsız düğüm'}
              </Txt>
              {faults.length ? (
                <Txt variant="micro" color={c.status.warning}>
                  Arıza: {faultsText(faults)}
                </Txt>
              ) : null}
              {meta.length ? (
                <Txt variant="micro" tone="dim" tabular>
                  {meta.join(' · ')}
                </Txt>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  row: { flexDirection: 'row', gap: space.md, paddingVertical: space.md, paddingHorizontal: space.lg },
  dot: { width: 10, height: 10, borderRadius: 5, marginTop: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
});
