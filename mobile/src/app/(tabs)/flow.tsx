import { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ConnectionBadge } from '@/components/ConnectionBadge';
import { FlowDiagram } from '@/components/FlowDiagram';
import { Icon } from '@/components/Icon';
import { CHANNEL_LABEL, MessageRow } from '@/components/MessageRow';
import { Txt } from '@/components/Txt';
import type { Channel } from '@/domain/types';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';
import { bytes, duration, num } from '@/utils/format';

type Filter = 'all' | Channel;
const FILTERS: Filter[] = ['all', 'telemetry', 'occupancy', 'status', 'event', 'command'];

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Txt variant="micro" tone="dim">
        {label}
      </Txt>
      <Txt variant="bodyStrong" tabular>
        {value}
      </Txt>
    </View>
  );
}

export default function Flow() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const now = useNow(1000);
  const [filter, setFilter] = useState<Filter>('all');
  const messages = useLive((s) => s.messages);
  const stats = useLive((s) => s.stats);
  const paused = useLive((s) => s.paused);
  const setPaused = useLive((s) => s.setPaused);
  const since = useLive((s) => s.connectedSince);

  const data = useMemo(() => (filter === 'all' ? messages : messages.filter((m) => m.channel === filter)), [messages, filter]);
  const all = Object.values(stats);
  const total = all.reduce((s, x) => s + x.count, 0);
  const totalBytes = all.reduce((s, x) => s + x.bytes, 0);
  const invalid = all.reduce((s, x) => s + x.invalid, 0);
  const perSec = all.reduce((s, x) => s + x.recent.filter((t) => now - t < 10_000).length, 0) / 10;

  const header = (
    <View style={{ paddingHorizontal: space.lg, paddingTop: insets.top + space.md }}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Txt variant="title">Veri akışı</Txt>
          <Txt variant="small" tone="dim">
            Cihazlardan gelen her mesaj gerçek zamanlı
          </Txt>
        </View>
        <ConnectionBadge />
      </View>

      <View style={{ marginTop: space.md }}>
        <FlowDiagram />
      </View>

      <View style={[styles.stats, { borderColor: c.line }]}>
        <Stat label="Mesaj/sn" value={num(perSec, 1)} />
        <Stat label="Toplam" value={num(total)} />
        <Stat label="Veri" value={bytes(totalBytes)} />
        <Stat label="Süre" value={since ? duration((now - since) / 1000) : '—'} />
      </View>
      {invalid > 0 ? (
        <Txt variant="small" color={c.status.serious} style={{ marginTop: space.sm }}>
          {invalid} mesaj veri sözleşmesine uymadığı için yok sayıldı. Ayrıntı için mesaja dokunun.
        </Txt>
      ) : null}

      <View style={styles.logHead}>
        <Txt variant="heading" style={{ flex: 1 }}>
          Mesaj günlüğü
        </Txt>
        <Pressable
          onPress={() => setPaused(!paused)}
          accessibilityRole="button"
          accessibilityLabel={paused ? 'Günlüğü sürdür' : 'Günlüğü duraklat'}
          hitSlop={8}
          style={[styles.pause, { borderColor: c.line }]}
        >
          <Icon name={paused ? 'play' : 'pause'} size={16} color={c.text} />
          <Txt variant="smallStrong">{paused ? 'Sürdür' : 'Duraklat'}</Txt>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((f) => {
          const active = f === filter;
          return (
            <Pressable
              key={f}
              onPress={() => setFilter(f)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[styles.filter, { borderColor: active ? c.accent : c.line, backgroundColor: active ? c.accent : 'transparent' }]}
            >
              <Txt variant="smallStrong" color={active ? c.onAccent : c.textDim}>
                {f === 'all' ? 'Tümü' : CHANNEL_LABEL[f]}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <FlatList
      style={{ backgroundColor: c.bg }}
      data={data}
      keyExtractor={(m) => String(m.id)}
      renderItem={({ item }) => <MessageRow m={item} />}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <Txt variant="small" tone="faint" style={{ padding: space.lg }}>
          Henüz mesaj yok. Bağlantı kurulduğunda mesajlar burada akacak.
        </Txt>
      }
      contentContainerStyle={{ paddingBottom: space.xxl }}
      initialNumToRender={20}
      maxToRenderPerBatch={20}
      windowSize={7}
    />
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  stats: { flexDirection: 'row', gap: space.md, marginTop: space.lg, paddingBottom: space.lg, borderBottomWidth: StyleSheet.hairlineWidth },
  logHead: { flexDirection: 'row', alignItems: 'center', marginTop: space.xl },
  pause: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: StyleSheet.hairlineWidth, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  filters: { gap: space.sm, paddingVertical: space.md },
  filter: { borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 7 },
});
