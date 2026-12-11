import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Path, Rect, Text as SvgText } from 'react-native-svg';
import { hostOf } from '@/domain/camera';
import type { NodeSummary } from '@/domain/nodes';
import { useNodes } from '@/hooks/useNodes';
import { useNow } from '@/hooks/useNow';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius } from '@/theme/tokens';
import { ago, num } from '@/utils/format';

const VB_W = 340;
const VB_H = 336;

type Pt = [number, number];

/**
 * Yerleşim: solda üç ESP32 düğümü (Sol, Orta, Sağ) ortak bir hatla broker'a bağlanır; sağda kamera →
 * kişi sayımı zinciri; altta broker ve uygulama.
 */
const COL_L = { x: 8, w: 150 };
const COL_R = { x: 182, w: 150 };
const ROW_H = 46;
const ROWS = [8, 62, 116];
const BUS_X = 170;
const BROKER = { x: 86, y: 200, w: 168, h: ROW_H };
const APP = { x: 86, y: 282, w: 168, h: ROW_H };
const CAMERA = { x: COL_R.x, y: ROWS[0]!, w: COL_R.w, h: ROW_H };
const VISION = { x: COL_R.x, y: ROWS[2]!, w: COL_R.w, h: ROW_H };

const nodeChain = (rowY: number): Pt[] => [
  [COL_L.x + COL_L.w, rowY + ROW_H / 2],
  [BUS_X, rowY + ROW_H / 2],
  [BUS_X, BROKER.y],
  [160, BROKER.y + BROKER.h],
  [160, APP.y],
];

const CHAINS: Record<'occupancy' | 'command', Pt[]> = {
  occupancy: [
    [257, CAMERA.y + CAMERA.h],
    [257, VISION.y],
    [244, VISION.y + VISION.h],
    [220, BROKER.y],
    [160, BROKER.y + BROKER.h],
    [160, APP.y],
  ],
  // Uygulamadan görüntü işleme servisine giden komut (sayımı duraklat/sürdür)
  command: [
    [200, APP.y],
    [200, BROKER.y + BROKER.h],
    [246, BROKER.y],
    [300, VISION.y + VISION.h],
  ],
};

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
  const sensorNodes = useNodes();
  const connection = useLive((s) => s.connection);
  const occupancy = useLive((s) => s.occupancy);
  const source = useSettings((s) => s.source);
  const url = useSettings((s) => s.mqtt.url);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
  }, []);

  const scale = w / VB_W;
  // Yalnız eski tek düğümlü (v1) cihaz varsa ortadaki satıra yerleşir.
  const rows = sensorNodes.length === 1 ? [ROWS[1]!] : ROWS;
  const placed = sensorNodes.slice(0, 3).map((n, i) => ({ n, y: rows[i]! }));
  const onlineCount = sensorNodes.filter((n) => n.state === 'online').length;
  const visOn = !!nodes.vision?.online;
  // Kamera durumu servisten gelir; eski servis sürümleri bu alanı göndermez (o zaman nötr gösterilir).
  const cam = visOn ? nodes.vision?.camera : undefined;
  const camOn = cam === undefined ? undefined : cam === 'ok';
  const brokerOn = connection === 'online';

  const box = (
    key: string,
    r: { x: number; y: number; w: number; h: number },
    title: string,
    sub: string,
    online: boolean | undefined,
  ) => {
    const stroke = online === undefined ? c.line : online ? c.status.good : c.status.critical;
    return (
      <G key={key}>
        <Rect x={r.x} y={r.y} width={r.w} height={r.h} rx={8} fill={c.raised} stroke={stroke} strokeWidth={online === undefined ? 1 : 1.5} />
        {online !== undefined ? <Circle cx={r.x + 14} cy={r.y + 16} r={3.5} fill={stroke} /> : null}
        <SvgText x={r.x + (online !== undefined ? 24 : 12)} y={r.y + 20} fontSize={12} fill={c.text} fontFamily={font.semibold}>
          {title}
        </SvgText>
        <SvgText x={r.x + 12} y={r.y + 36} fontSize={9.5} fill={c.textDim} fontFamily={font.regular}>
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
  const nodeSub = (n: NodeSummary) => {
    if (n.state === 'waiting') return 'Bekleniyor';
    if (n.state === 'offline') return `Bağlantı yok${n.receivedAt ? ` · ${ago(n.receivedAt, now)}` : ''}`;
    const rssi = n.telemetry?.rssi;
    return `${ago(n.receivedAt, now)}${rssi !== undefined ? ` · ${num(rssi)} dBm` : ''}`;
  };
  const busTop = placed.length ? placed[0]!.y + ROW_H / 2 : BROKER.y;

  return (
    <View
      style={[styles.frame, { backgroundColor: c.surface, borderColor: c.line }]}
      onLayout={(e) => setW(e.nativeEvent.layout.width - 16)}
      accessible
      accessibilityLabel={`Veri akışı. ${sensorNodes.length} sensör düğümünden ${onlineCount} tanesi çevrimiçi${
        sensorNodes.length ? ` (${sensorNodes.map((n) => `${n.label} ${n.state === 'online' ? 'açık' : n.state === 'offline' ? 'kopuk' : 'bekleniyor'}`).join(', ')})` : ''
      }, görüntü işleme ${visOn ? 'çevrimiçi' : 'çevrimdışı'}${camOn === false ? ', kamera görüntüsü yok' : ''}, broker ${brokerOn ? 'bağlı' : 'bağlı değil'}.`}
    >
      {w > 0 ? (
        <View style={{ width: w, height: (w * VB_H) / VB_W }}>
          <Svg width={w} height={(w * VB_H) / VB_W} viewBox={`0 0 ${VB_W} ${VB_H}`}>
            {placed.map(({ y }) => edge(nodeChain(y).slice(0, 2)))}
            {edge([
              [BUS_X, busTop],
              [BUS_X, BROKER.y],
            ])}
            {edge(nodeChain(0).slice(3, 5))}
            {edge(CHAINS.occupancy.slice(0, 2))}
            {edge(CHAINS.occupancy.slice(2, 4))}
            {edge(CHAINS.command.slice(0, 2), true, c.accent)}
            {edge(CHAINS.command.slice(2, 4), true, c.accent)}
            {placed.map(({ n, y }) =>
              box(n.id, { x: COL_L.x, y, w: COL_L.w, h: ROW_H }, n.def ? `ESP32 · ${n.label}` : n.label, nodeSub(n), n.state === 'waiting' ? undefined : n.state === 'online'),
            )}
            {box(
              'camera',
              CAMERA,
              'Tapo C200 kamera',
              cam === 'no_signal' ? 'Görüntü gelmiyor' : cam === 'connecting' ? 'Bağlanılıyor…' : 'RTSP, yerel ağ',
              camOn,
            )}
            {box(
              'vision',
              VISION,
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
            {box('broker', BROKER, 'MQTT broker', source === 'simulation' ? 'Simülasyon (telefon içi)' : hostOf(url), brokerOn)}
            {box('app', APP, 'AeroClass uygulaması', `${num(tele.count + occ.count + stats.status.count)} mesaj alındı, ${num(cmd.count)} komut`, undefined)}
          </Svg>
          {placed.map(({ n, y }) => (
            <Packet key={n.id} chain={nodeChain(y)} trigger={n.receivedAt ?? 0} color={c.chalk} scale={scale} reduce={reduce} />
          ))}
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
