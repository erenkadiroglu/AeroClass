import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { hostOf } from '@/domain/camera';

import { useNow } from '@/hooks/useNow';
import { useLive, type ChannelStats } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius } from '@/theme/tokens';
import { ago, num } from '@/utils/format';

const VB_W = 340;
const VB_H = 326;

type Pt = [number, number];

const NODE = {
  sensors: { x: 8, y: 8, w: 154, h: 50 },
  camera: { x: 178, y: 8, w: 154, h: 50 },
  esp32: { x: 8, y: 96, w: 154, h: 50 },
  vision: { x: 178, y: 96, w: 154, h: 50 },
  broker: { x: 86, y: 184, w: 168, h: 50 },
  app: { x: 86, y: 270, w: 168, h: 50 },
};

const CHAINS: Record<'telemetry' | 'occupancy' | 'command', Pt[]> = {
  telemetry: [
    [85, 58],
    [85, 96],
    [85, 146],
    [140, 184],
    [160, 234],
    [160, 270],
  ],
  occupancy: [
    [255, 58],
    [255, 96],
    [255, 146],
    [200, 184],
    [160, 234],
    [160, 270],
  ],
  // Uygulamadan görüntü işleme servisine giden komut (sayımı duraklat/sürdür)
  command: [
    [190, 270],
    [190, 234],
    [230, 184],
    [285, 146],
  ],
};

const rate = (s: ChannelStats, now: number) => s.recent.filter((t) => now - t < 10_000).length / 10;

/** Bir mesajın zincir boyunca ilerleyişini gösteren nokta. */
function Packet({ chain, trigger, color, scale, reduce }: { chain: Pt[]; trigger: number; color: string; scale: number; reduce: boolean }) {
  const p = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!trigger || reduce) return;
    p.setValue(0);
    opacity.setValue(1);
    Animated.sequence([
      Animated.timing(p, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 150, useNativeDriver: true }),
    ]).start();
  }, [trigger, reduce, p, opacity]);

  const input = chain.map((_, i) => i / (chain.length - 1));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.packet,
        {
          backgroundColor: color,
          opacity,
          transform: [
            { translateX: p.interpolate({ inputRange: input, outputRange: chain.map(([x]) => x * scale - 5) }) },
            { translateY: p.interpolate({ inputRange: input, outputRange: chain.map(([, y]) => y * scale - 5) }) },
          ],
        },
      ]}
    />
  );
}

export function FlowDiagram() {
  const c = useTheme();
  const now = useNow(1000);
  const [w, setW] = useState(0);
  const [reduce, setReduce] = useState(false);
  const stats = useLive((s) => s.stats);
  const nodes = useLive((s) => s.nodes);
  const connection = useLive((s) => s.connection);
  const occupancy = useLive((s) => s.occupancy);
  const source = useSettings((s) => s.source);
  const url = useSettings((s) => s.mqtt.url);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);

  const scale = w / VB_W;
  const espOn = !!nodes.esp32?.online;
  const visOn = !!nodes.vision?.online;
  // Kamera durumu servisten gelir; eski servis sürümleri bu alanı göndermez (o zaman nötr gösterilir).
  const cam = visOn ? nodes.vision?.camera : undefined;
  const camOn = cam === undefined ? undefined : cam === 'ok';
  const brokerOn = connection === 'online';

  const box = (
    key: keyof typeof NODE,
    title: string,
    sub: string,
    online: boolean | undefined,
  ) => {
    const n = NODE[key];
    const stroke = online === undefined ? c.line : online ? c.status.good : c.status.critical;
    return (
      <G key={key}>
        <Rect x={n.x} y={n.y} width={n.w} height={n.h} rx={8} fill={c.raised} stroke={stroke} strokeWidth={online === undefined ? 1 : 1.5} />
        {online !== undefined ? <Circle cx={n.x + 14} cy={n.y + 17} r={3.5} fill={stroke} /> : null}
        <SvgText x={n.x + (online !== undefined ? 24 : 12)} y={n.y + 21} fontSize={12} fill={c.text} fontFamily={font.semibold}>
          {title}
        </SvgText>
        <SvgText x={n.x + 12} y={n.y + 38} fontSize={9.5} fill={c.textDim} fontFamily={font.regular}>
          {sub}
        </SvgText>
      </G>
    );
  };

  const edge = (pts: Pt[], dashed = false, color = c.textFaint) => (
    <Path
      key={pts.map((p) => p.join(',')).join(' ')}
      d={pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x},${y}`).join('')}
      stroke={color}
      strokeWidth={1.4}
      strokeDasharray={dashed ? '4 4' : undefined}
      fill="none"
    />
  );

  const tele = stats.telemetry;
  const occ = stats.occupancy;
  const cmd = stats.command;

  return (
    <View
      style={[styles.frame, { backgroundColor: c.surface, borderColor: c.line }]}
      onLayout={(e) => setW(e.nativeEvent.layout.width - 16)}
      accessible
      accessibilityLabel={`Veri akışı. ESP32 ${espOn ? 'çevrimiçi' : 'çevrimdışı'}, görüntü işleme ${visOn ? 'çevrimiçi' : 'çevrimdışı'}${camOn === false ? ', kamera görüntüsü yok' : ''}, broker ${brokerOn ? 'bağlı' : 'bağlı değil'}.`}
    >
      {w > 0 ? (
        <View style={{ width: w, height: (w * VB_H) / VB_W }}>
          <Svg width={w} height={(w * VB_H) / VB_W} viewBox={`0 0 ${VB_W} ${VB_H}`}>
            {edge(CHAINS.telemetry.slice(0, 2))}
            {edge(CHAINS.telemetry.slice(2, 4))}
            {edge(CHAINS.telemetry.slice(4, 6))}
            {edge(CHAINS.occupancy.slice(0, 2))}
            {edge(CHAINS.occupancy.slice(2, 4))}
            {edge(CHAINS.command.slice(0, 2), true, c.accent)}
            {edge(CHAINS.command.slice(2, 4), true, c.accent)}
            {box('sensors', 'Sensörler', '6 ölçüm: hava, ses, ışık, pencere', undefined)}
            {box(
              'camera',
              'Tapo C200 kamera',
              cam === 'no_signal' ? 'Görüntü gelmiyor' : cam === 'connecting' ? 'Bağlanılıyor…' : 'RTSP görüntü akışı',
              camOn,
            )}
            {box('esp32', 'ESP32', espOn ? `${num(rate(tele, now), 1)} mesaj/sn, ${ago(tele.lastTs, now)}` : 'Veri yok', espOn)}
            {box(
              'vision',
              'Kişi sayımı (YOLO)',
              !visOn
                ? 'Veri yok'
                : nodes.vision?.paused
                  ? 'Duraklatıldı (uygulamadan)'
                  : camOn === false
                  ? 'Çalışıyor, kamera bekleniyor'
                  : `${occupancy?.fps ? `${num(occupancy.fps, 1)} kare/sn, ` : ''}${ago(occ.lastTs, now)}`,
              visOn,
            )}
            {box('broker', 'MQTT broker', source === 'simulation' ? 'Simülasyon (telefon içi)' : hostOf(url), brokerOn)}
            {box('app', 'AeroClass uygulaması', `${num(tele.count + occ.count + stats.status.count)} mesaj alındı, ${num(cmd.count)} komut`, undefined)}
          </Svg>
          <Packet chain={CHAINS.telemetry} trigger={tele.count} color={c.chalk} scale={scale} reduce={reduce} />
          <Packet chain={CHAINS.occupancy} trigger={occ.count} color={c.chalk} scale={scale} reduce={reduce} />
          <Packet chain={CHAINS.command} trigger={cmd.count} color={c.accent} scale={scale} reduce={reduce} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, padding: 8 },
  packet: { position: 'absolute', left: 0, top: 0, width: 10, height: 10, borderRadius: 5 },
});
