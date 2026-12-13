import { memo, useState } from 'react';
import { Platform, Pressable, StyleSheet, View } from 'react-native';

import type { Channel, FlowMessage } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';
import { clock } from '@/utils/format';

import { Icon } from './Icon';
import { Txt } from './Txt';

export const CHANNEL_LABEL: Record<Channel, string> = {
  telemetry: 'Ölçümler',
  occupancy: 'Kişi sayımı',
  status: 'Cihaz durumu',
  event: 'Olay / özet',
  command: 'Komut',
};

const CHANNEL_ICON: Record<Channel, string> = {
  telemetry: 'chip',
  occupancy: 'cctv',
  status: 'lan-connect',
  event: 'bell-outline',
  command: 'console-line',
};

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

function pretty(payload: string) {
  try {
    return JSON.stringify(JSON.parse(payload), null, 2);
  } catch {
    return payload;
  }
}

/** Akış ekranındaki tek bir MQTT mesajı. Dokununca ham içerik açılır. */
export const MessageRow = memo(function MessageRow({ m }: { m: FlowMessage }) {
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const out = m.direction === 'out';
  return (
    <Pressable
      onPress={() => setOpen((o) => !o)}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={`${m.title ?? CHANNEL_LABEL[m.channel]} mesajı, ${clock(m.ts)}${m.valid ? '' : ', geçersiz'}`}
      style={[styles.row, { borderTopColor: c.line }]}
    >
      <View style={styles.head}>
        <Icon name={out ? 'arrow-up-thin' : 'arrow-down-thin'} size={18} color={out ? c.accent : c.textDim} />
        <Txt variant="micro" tone="dim" tabular style={{ width: 58 }}>
          {clock(m.ts)}
        </Txt>
        <Icon name={CHANNEL_ICON[m.channel]} size={14} color={c.textDim} />
        <Txt variant="smallStrong" style={{ flex: 1 }} numberOfLines={1}>
          {m.title ?? CHANNEL_LABEL[m.channel]}
          {out ? ' (gönderildi)' : ''}
        </Txt>
        {!m.valid ? (
          <Txt variant="micro" color={c.status.critical}>
            Şemaya uymuyor
          </Txt>
        ) : (
          <Txt variant="micro" tone="faint" tabular>
            {m.bytes} B
          </Txt>
        )}
      </View>
      {m.detail ? (
        <Txt variant="small" tone="dim" numberOfLines={2} style={{ marginLeft: 26 }}>
          {m.detail}
        </Txt>
      ) : null}
      <Txt variant="micro" tone="faint" numberOfLines={1} style={{ marginLeft: 26 }}>
        {m.topic}
      </Txt>
      <Txt
        variant="micro"
        tone="dim"
        numberOfLines={open ? undefined : 1}
        style={{ marginLeft: 26, fontFamily: mono, fontSize: 11, lineHeight: 15 }}
      >
        {open ? pretty(m.payload) : m.payload}
      </Txt>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { paddingVertical: space.sm + 2, paddingHorizontal: space.lg, borderTopWidth: StyleSheet.hairlineWidth, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
});
