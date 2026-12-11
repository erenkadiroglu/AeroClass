import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import { nodeBrief, type HvacMode, type NodeSummary } from '@/domain/nodes';
import { NODE_STATE_TEXT, planLegend, type CameraPlanState, type PlanTone } from '@/domain/roomplan';
import type { Severity } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius, space, type Palette } from '@/theme/tokens';
import { num } from '@/utils/format';

import { Icon } from './Icon';
import { Txt } from './Txt';

const VB_W = 360;
const VB_H = 244;
const ROOM = { x: 28, y: 18, w: 304, h: 206 };
const COLS = 6;
const ROWS = 5;
const SEATS = COLS * ROWS;
/** Pencereler sol duvarda (Sol düğümün MC-38 kontakları) */
const WINDOWS = [
  { y1: 60, y2: 106 },
  { y1: 138, y2: 184 },
];
/** Sensör düğümlerinin krokideki yeri: Sol pencerelerin arasında, Orta klimanın yanında, Sağ karşı duvarda */
const NODE_POS: Record<string, { x: number; y: number }> = {
  sol: { x: 52, y: 122 },
  orta: { x: 240, y: 60 },
  sag: { x: 308, y: 122 },
  esp32: { x: 308, y: 122 },
};
const AC = { x: 180, y: 60, w: 46, h: 18 };
const CAMERA = { x: ROOM.x + ROOM.w - 16, y: ROOM.y + 14 };

export interface RoomPlanProps {
  people?: number;
  /** Kişi sayısı bilinmiyorsa nedeni (ör. "Kamera görüntüsü yok"); koltuklar soluk çizilir, sınıf boş gibi görünmez */
  peopleNote?: string;
  /** Pencere 1, Pencere 2 (MC-38 ×2); bilinmiyorsa undefined */
  windows?: boolean[];
  /** Zemin tonu: hava kalitesinin durumu */
  air?: Severity;
  /** Sensör düğümleri (Sol, Orta, Sağ) */
  nodes: NodeSummary[];
  camera: CameraPlanState;
  hvac?: HvacMode;
  ductTemp?: number;
}

export function toneColor(c: Palette, tone: PlanTone): string {
  switch (tone) {
    case 'good':
      return c.status.good;
    case 'warn':
      return c.status.warning;
    case 'bad':
      return c.status.critical;
    case 'open':
    case 'cool':
      return c.accent;
    case 'heat':
      return c.status.serious;
    case 'idle':
      return c.textFaint;
  }
}

/** Yeni veri gelince düğümün çevresinde kısa bir nabız (hareket azaltma açıksa oynatılmaz). */
function Pulse({ k, x, y, color, reduceMotion }: { k?: number; x: number; y: number; color: string; reduceMotion: boolean }) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (k === undefined || reduceMotion) return;
    v.setValue(0);
    Animated.timing(v, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [k, reduceMotion, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          borderColor: color,
          left: x - 22,
          top: y - 22,
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.5] }) }],
        },
      ]}
    />
  );
}

/**
 * Sınıfın üstten görünüşlü canlı krokisi: oturan kişiler, Pencere 1–2, tavan kliması ve menfez, kamera ve üç
 * sensör düğümü. Her nesnenin durumu nokta rengi + metinle gösterilir; zemin rengi hava kalitesini anlatır.
 */
export function RoomPlan({ people, peopleNote, windows, air, nodes, camera, hvac, ductTemp }: RoomPlanProps) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const scale = w / VB_W;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  const ink = c.chalk;
  const unknown = people === undefined && !!peopleNote;
  const seated = Math.min(people ?? 0, SEATS);
  const overflow = Math.max(0, (people ?? 0) - SEATS);
  const floor = air ? c.statusSoft[air] : 'transparent';
  const legend = planLegend({ windows, hvac, camera });
  const camColor = toneColor(c, legend.find((i) => i.key === 'camera')!.tone);
  const acTone = hvac === 'heating' ? 'heat' : hvac === 'cooling' ? 'cool' : 'idle';
  const acColor = toneColor(c, acTone);

  const seats = [];
  const dx = 34;
  const dy = 25;
  const x0 = 89;
  const y0 = 102;
  for (let r = 0; r < ROWS; r++) {
    for (let col = 0; col < COLS; col++) {
      const i = r * COLS + col;
      // Sıralar çift kişilik: her iki koltuk arasında biraz daha boşluk
      const x = x0 + col * dx + Math.floor(col / 2) * 6;
      const y = y0 + r * dy;
      const filled = i < seated;
      seats.push(
        <G key={i}>
          {col % 2 === 0 ? <Line x1={x - 9} x2={x + dx + 9} y1={y - 10} y2={y - 10} stroke={ink} strokeOpacity={0.4} strokeWidth={2} strokeLinecap="round" /> : null}
          <Circle
            cx={x}
            cy={y}
            r={6}
            fill={filled ? ink : 'none'}
            stroke={ink}
            strokeOpacity={unknown ? 0.15 : filled ? 1 : 0.32}
            strokeDasharray={unknown ? '2 2' : undefined}
            strokeWidth={1.2}
          />
        </G>,
      );
    }
  }

  const windowShape = (i: number) => {
    const { y1, y2 } = WINDOWS[i]!;
    const open = windows?.[i];
    const mid = (y1 + y2) / 2;
    const color = open ? c.accent : ink;
    return (
      <G key={`w${i}`}>
        {open ? (
          <>
            <Line x1={ROOM.x} x2={ROOM.x - 20} y1={y1} y2={y1 + 16} stroke={c.accent} strokeWidth={2.5} strokeLinecap="round" />
            <Line x1={ROOM.x} x2={ROOM.x - 20} y1={y2} y2={y2 - 16} stroke={c.accent} strokeWidth={2.5} strokeLinecap="round" />
          </>
        ) : (
          <>
            <Line x1={ROOM.x - 3} x2={ROOM.x - 3} y1={y1} y2={y2} stroke={ink} strokeOpacity={open === undefined ? 0.3 : 1} strokeWidth={1.2} strokeDasharray={open === undefined ? '3 3' : undefined} />
            <Line x1={ROOM.x + 3} x2={ROOM.x + 3} y1={y1} y2={y2} stroke={ink} strokeOpacity={open === undefined ? 0.3 : 1} strokeWidth={1.2} strokeDasharray={open === undefined ? '3 3' : undefined} />
          </>
        )}
        <SvgText x={ROOM.x + 9} y={mid + 3} fontSize={8.5} fill={open ? c.accent : c.textDim} fontFamily={font.semibold}>
          {`P${i + 1}`}
        </SvgText>
        {open ? <Circle cx={ROOM.x + 26} cy={mid} r={2.5} fill={color} /> : null}
      </G>
    );
  };

  const nodeChip = (n: NodeSummary) => {
    const p = NODE_POS[n.id];
    if (!p) return null;
    const tone = NODE_STATE_TEXT[n.state].tone;
    const color = toneColor(c, tone);
    const brief = n.state === 'waiting' ? [] : nodeBrief(n.telemetry);
    return (
      <G key={n.id} opacity={n.state === 'waiting' ? 0.6 : 1}>
        <Rect x={p.x - 19} y={p.y - 9} width={38} height={18} rx={9} fill={c.surface} stroke={color} strokeWidth={1.4} />
        <Circle cx={p.x - 10} cy={p.y} r={3} fill={color} />
        <SvgText x={p.x + 4} y={p.y + 3.2} fontSize={8.5} fill={c.text} textAnchor="middle" fontFamily={font.semibold}>
          {n.label}
        </SvgText>
        {brief.map((b, i) => (
          <SvgText key={b} x={p.x} y={p.y + 19 + i * 9} fontSize={7.5} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
            {b}
          </SvgText>
        ))}
      </G>
    );
  };

  const accessibility = [
    people !== undefined ? `${people} kişi` : `Kişi sayısı bilinmiyor${peopleNote ? ` (${peopleNote})` : ''}`,
    ...legend.map((i) => `${i.label} ${i.value}`),
    ...nodes.map((n) => `${n.label} düğüm ${NODE_STATE_TEXT[n.state].value}`),
  ].join(', ');

  return (
    <View style={[styles.frame, { backgroundColor: c.surface, borderColor: c.line }]} accessible accessibilityLabel={`Sınıf krokisi. ${accessibility}.`}>
      <View onLayout={(e) => setW(e.nativeEvent.layout.width)}>
        {w > 0 ? (
          <Svg width={w} height={(w * VB_H) / VB_W} viewBox={`0 0 ${VB_W} ${VB_H}`}>
            <Rect x={ROOM.x} y={ROOM.y} width={ROOM.w} height={ROOM.h} fill={floor} />
            {/* Duvarlar: yalnızca pencere boşlukları (kapı sensörü yok) */}
            <Path
              d={[
                `M${ROOM.x},${ROOM.y}H${ROOM.x + ROOM.w}V${ROOM.y + ROOM.h}H${ROOM.x}`,
                `M${ROOM.x},${ROOM.y}V${WINDOWS[0]!.y1}M${ROOM.x},${WINDOWS[0]!.y2}V${WINDOWS[1]!.y1}M${ROOM.x},${WINDOWS[1]!.y2}V${ROOM.y + ROOM.h}`,
              ].join('')}
              stroke={ink}
              strokeWidth={2.5}
              strokeLinecap="square"
              fill="none"
            />
            {/* Tahta */}
            <Line x1={124} x2={236} y1={ROOM.y + 5} y2={ROOM.y + 5} stroke={ink} strokeWidth={5} strokeLinecap="round" />
            <SvgText x={180} y={ROOM.y + 20} fontSize={8.5} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
              Tahta
            </SvgText>
            {/* Tavan kliması ve menfez (Orta düğümün DS18B20'si kanalın içinde) */}
            <Line x1={AC.x + AC.w / 2} x2={NODE_POS.orta!.x - 19} y1={AC.y} y2={NODE_POS.orta!.y} stroke={c.textFaint} strokeDasharray="2 3" />
            <Rect
              x={AC.x - AC.w / 2}
              y={AC.y - AC.h / 2}
              width={AC.w}
              height={AC.h}
              rx={3}
              fill={hvac === 'heating' ? c.statusSoft.serious : hvac === 'cooling' ? c.raised : c.surface}
              stroke={acColor}
              strokeWidth={1.4}
            />
            {[-12, -4, 4, 12].map((d) => (
              <Line key={d} x1={AC.x + d} x2={AC.x + d} y1={AC.y - 5} y2={AC.y + 5} stroke={acColor} strokeOpacity={0.55} strokeWidth={1} />
            ))}
            {hvac === 'heating' || hvac === 'cooling'
              ? [-14, 0, 14].map((d) => (
                  <Path key={d} d={`M${AC.x + d - 4},${AC.y + 13}l4,4l4,-4`} stroke={acColor} strokeWidth={1.3} fill="none" strokeLinecap="round" />
                ))
              : null}
            <SvgText x={AC.x} y={AC.y + 27} fontSize={8} fill={hvac ? acColor : c.textDim} textAnchor="middle" fontFamily={font.semibold}>
              {`Klima${ductTemp !== undefined ? ` · menfez ${num(ductTemp, 1)} °C` : ''}`}
            </SvgText>
            {/* Kamera görüş alanı */}
            <Path
              d={`M${CAMERA.x},${CAMERA.y + 6} L${ROOM.x + 160},${ROOM.y + ROOM.h - 6} M${CAMERA.x},${CAMERA.y + 6} L${ROOM.x + ROOM.w - 24},${ROOM.y + ROOM.h - 6}`}
              stroke={camera === 'live' ? c.accent : c.textFaint}
              strokeOpacity={0.3}
              strokeDasharray="2 5"
            />
            {seats}
            {windowShape(0)}
            {windowShape(1)}
            {nodes.map(nodeChip)}
            {unknown ? (
              <G>
                <Rect x={98} y={132} width={176} height={34} rx={6} fill={c.raised} stroke={c.line} strokeWidth={1} />
                <SvgText x={186} y={146} fontSize={11} fill={c.text} textAnchor="middle" fontFamily={font.semibold}>
                  Kişi sayısı bilinmiyor
                </SvgText>
                <SvgText x={186} y={159} fontSize={9} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
                  {peopleNote}
                </SvgText>
              </G>
            ) : null}
            {overflow > 0 ? (
              <SvgText x={ROOM.x + 10} y={ROOM.y + ROOM.h - 8} fontSize={10} fill={c.status.serious} fontFamily={font.semibold}>
                {`+${overflow} ayakta`}
              </SvgText>
            ) : null}
          </Svg>
        ) : null}

        {w > 0 ? (
          <>
            {/* Kamera simgesi ve durum noktası (canlıysa yeşil) */}
            <View pointerEvents="none" style={[styles.camera, { left: CAMERA.x * scale - 12, top: CAMERA.y * scale - 12 }]}>
              <Icon name={camera === 'off' ? 'cctv-off' : 'cctv'} size={22} color={camera === 'live' ? c.text : c.textFaint} />
              <View style={[styles.camDot, { backgroundColor: camColor, borderColor: c.surface }]} />
            </View>
            {nodes.map((n) => {
              const p = NODE_POS[n.id];
              return p && n.state === 'online' ? (
                <Pulse key={n.id} k={n.receivedAt} x={p.x * scale} y={p.y * scale} color={c.status.good} reduceMotion={reduceMotion} />
              ) : null;
            })}
          </>
        ) : null}
      </View>

      {/* Durum şeridi: renk + metin */}
      <View style={[styles.legend, { borderTopColor: c.line }]}>
        {legend.map((i) => (
          <View key={i.key} style={styles.item}>
            <View style={[styles.dot, { backgroundColor: toneColor(c, i.tone) }]} />
            <Txt variant="micro" tone="dim">
              {i.label}
            </Txt>
            <Txt variant="micro" color={i.tone === 'idle' ? c.text : toneColor(c, i.tone)}>
              {i.value}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', paddingTop: 6 },
  camera: { position: 'absolute', width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  camDot: { position: 'absolute', right: -3, top: -2, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  ring: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 2 },
  legend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: space.md,
    rowGap: 4,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  item: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
