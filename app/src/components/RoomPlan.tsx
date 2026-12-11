import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';

import type { Severity } from '@/domain/types';
import { useTheme } from '@/theme/ThemeProvider';
import { font, radius } from '@/theme/tokens';

import { Icon } from './Icon';

const VB_W = 360;
const VB_H = 240;
const ROOM = { x: 24, y: 22, w: 312, h: 192 };
const COLS = 6;
const ROWS = 5;
const SEATS = COLS * ROWS;

export interface RoomPlanProps {
  people?: number;
  window?: boolean;
  door?: boolean;
  fanDuty?: number;
  /** Zemin tonu: hava kalitesinin durumu */
  air?: Severity;
  /** Her yeni ölçümde değişir; ESP32 düğümünde kısa bir nabız oynatır */
  pulseKey?: number;
  cameraOnline?: boolean;
  sensorOnline?: boolean;
  /** Kişi sayısı bilinmiyorsa nedeni (ör. "Kamera görüntüsü yok"); koltuklar soluk çizilir, sınıf boş gibi görünmez */
  peopleNote?: string;
}

/**
 * Sınıfın üstten görünüşlü canlı krokisi: oturan kişiler, pencere ve kapı durumu,
 * fanın dönüş hızı ve sensör düğümü. Panelin ana öğesidir.
 */
export function RoomPlan({ people, window: windowOpen, door, fanDuty = 0, air, pulseKey, cameraOnline, sensorOnline, peopleNote }: RoomPlanProps) {
  const c = useTheme();
  const [w, setW] = useState(0);
  const scale = w / VB_W;
  const spin = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(1)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);

  // Fan hızı görev oranıyla orantılı döner.
  useEffect(() => {
    if (reduceMotion || fanDuty <= 0) {
      spin.stopAnimation();
      return;
    }
    const duration = 2600 - (fanDuty / 100) * 2200;
    spin.setValue(0);
    const loop = Animated.loop(Animated.timing(spin, { toValue: 1, duration, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [fanDuty, reduceMotion, spin]);

  useEffect(() => {
    if (pulseKey === undefined || reduceMotion) return;
    pulse.setValue(0);
    Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [pulseKey, reduceMotion, pulse]);

  const ink = c.chalk;
  const unknown = people === undefined && !!peopleNote;
  const seated = Math.min(people ?? 0, SEATS);
  const overflow = Math.max(0, (people ?? 0) - SEATS);
  const floor = air ? c.statusSoft[air] : 'transparent';
  const openColor = c.accent;

  const seats = [];
  const x0 = 78;
  const y0 = 82;
  const dx = 41;
  const dy = 27;
  for (let r = 0; r < ROWS; r++) {
    for (let col = 0; col < COLS; col++) {
      const i = r * COLS + col;
      // Sıralar çift kişilik: her iki koltuk arasında biraz daha boşluk
      const x = x0 + col * dx + Math.floor(col / 2) * 6;
      const y = y0 + r * dy;
      const filled = i < seated;
      seats.push(
        <G key={i}>
          {col % 2 === 0 ? <Line x1={x - 9} x2={x + dx + 9} y1={y - 10} y2={y - 10} stroke={ink} strokeOpacity={0.45} strokeWidth={2} strokeLinecap="round" /> : null}
          <Circle
            cx={x}
            cy={y}
            r={6.5}
            fill={filled ? ink : 'none'}
            stroke={ink}
            strokeOpacity={unknown ? 0.15 : filled ? 1 : 0.35}
            strokeDasharray={unknown ? '2 2' : undefined}
            strokeWidth={1.2}
          />
        </G>,
      );
    }
  }

  const wallW = 2.5;
  const win1 = { y1: 66, y2: 110 };
  const win2 = { y1: 136, y2: 180 };
  const doorX = { x1: 266, x2: 306 };
  const vent = { y1: 62, y2: 104 };
  const esp = { x: 336, y: 168 };

  const windowShape = (y1: number, y2: number) =>
    windowOpen ? (
      <G key={y1}>
        <Line x1={ROOM.x} x2={ROOM.x - 22} y1={y1} y2={y1 + 18} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
        <Line x1={ROOM.x} x2={ROOM.x - 22} y1={y2} y2={y2 - 18} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
      </G>
    ) : (
      <G key={y1}>
        <Line x1={ROOM.x - 3} x2={ROOM.x - 3} y1={y1} y2={y2} stroke={ink} strokeWidth={1.2} />
        <Line x1={ROOM.x + 3} x2={ROOM.x + 3} y1={y1} y2={y2} stroke={ink} strokeWidth={1.2} />
      </G>
    );

  return (
    <View
      style={[styles.frame, { backgroundColor: c.surface, borderColor: c.line }]}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      accessible
      accessibilityLabel={`Sınıf krokisi. ${people !== undefined ? `${people} kişi` : `Kişi sayısı bilinmiyor${peopleNote ? ` (${peopleNote})` : ''}`}, pencere ${windowOpen ? 'açık' : 'kapalı'}, kapı ${door ? 'açık' : 'kapalı'}, fan yüzde ${Math.round(fanDuty)}.`}
    >
      {w > 0 ? (
        <Svg width={w} height={(w * VB_H) / VB_W} viewBox={`0 0 ${VB_W} ${VB_H}`}>
          <Rect x={ROOM.x} y={ROOM.y} width={ROOM.w} height={ROOM.h} fill={floor} />
          {/* Duvarlar: pencere, kapı ve menfez boşluklarıyla */}
          <Path
            d={[
              `M${ROOM.x},${ROOM.y}H${ROOM.x + ROOM.w}`,
              `M${ROOM.x + ROOM.w},${ROOM.y}V${vent.y1}M${ROOM.x + ROOM.w},${vent.y2}V${ROOM.y + ROOM.h}`,
              `M${ROOM.x},${ROOM.y + ROOM.h}H${doorX.x1}M${doorX.x2},${ROOM.y + ROOM.h}H${ROOM.x + ROOM.w}`,
              `M${ROOM.x},${ROOM.y}V${win1.y1}M${ROOM.x},${win1.y2}V${win2.y1}M${ROOM.x},${win2.y2}V${ROOM.y + ROOM.h}`,
            ].join('')}
            stroke={ink}
            strokeWidth={wallW}
            strokeLinecap="square"
            fill="none"
          />
          {/* Tahta ve öğretmen masası */}
          <Line x1={120} x2={240} y1={ROOM.y + 5} y2={ROOM.y + 5} stroke={ink} strokeWidth={5} strokeLinecap="round" />
          <SvgText x={180} y={ROOM.y + 22} fontSize={9} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
            Tahta
          </SvgText>
          <Rect x={156} y={ROOM.y + 30} width={48} height={12} rx={2} fill="none" stroke={ink} strokeOpacity={0.5} strokeWidth={1.2} />
          {seats}
          {windowShape(win1.y1, win1.y2)}
          {windowShape(win2.y1, win2.y2)}
          {/* Kapı */}
          {door ? (
            <G>
              <Line x1={doorX.x2} y1={ROOM.y + ROOM.h} x2={doorX.x2 - 28} y2={ROOM.y + ROOM.h + 22} stroke={openColor} strokeWidth={2.5} strokeLinecap="round" />
              <Path
                d={`M${doorX.x1},${ROOM.y + ROOM.h} A40,40 0 0,0 ${doorX.x2 - 28},${ROOM.y + ROOM.h + 22}`}
                stroke={openColor}
                strokeOpacity={0.5}
                strokeDasharray="3 3"
                fill="none"
              />
            </G>
          ) : (
            <Line x1={doorX.x1} x2={doorX.x2} y1={ROOM.y + ROOM.h} y2={ROOM.y + ROOM.h} stroke={ink} strokeWidth={1.2} />
          )}
          <SvgText x={(doorX.x1 + doorX.x2) / 2} y={ROOM.y + ROOM.h - 8} fontSize={9} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
            Kapı
          </SvgText>
          {/* Kamera görüş alanı */}
          <Path
            d={`M${ROOM.x + ROOM.w - 10},${ROOM.y + 10} L${ROOM.x + 150},${ROOM.y + ROOM.h - 6} M${ROOM.x + ROOM.w - 10},${ROOM.y + 10} L${ROOM.x + ROOM.w - 20},${ROOM.y + ROOM.h - 6}`}
            stroke={cameraOnline ? c.accent : c.textFaint}
            strokeOpacity={0.35}
            strokeDasharray="2 5"
          />
          {/* ESP32 sensör düğümü */}
          <Rect x={esp.x - 14} y={esp.y - 9} width={28} height={18} rx={3} fill={c.raised} stroke={sensorOnline ? c.status.good : c.textFaint} strokeWidth={1.5} />
          <SvgText x={esp.x} y={esp.y + 3.5} fontSize={8} fill={c.text} textAnchor="middle" fontFamily={font.semibold}>
            ESP32
          </SvgText>
          {unknown ? (
            <G>
              <Rect x={108} y={120} width={188} height={34} rx={6} fill={c.raised} stroke={c.line} strokeWidth={1} />
              <SvgText x={202} y={134} fontSize={11} fill={c.text} textAnchor="middle" fontFamily={font.semibold}>
                Kişi sayısı bilinmiyor
              </SvgText>
              <SvgText x={202} y={147} fontSize={9} fill={c.textDim} textAnchor="middle" fontFamily={font.medium}>
                {peopleNote}
              </SvgText>
            </G>
          ) : null}
          {overflow > 0 ? (
            <SvgText x={ROOM.x + 10} y={ROOM.y + ROOM.h - 8} fontSize={11} fill={c.status.serious} fontFamily={font.semibold}>
              {`+${overflow} ayakta`}
            </SvgText>
          ) : null}
        </Svg>
      ) : null}

      {w > 0 ? (
        <>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.overlay,
              {
                left: (ROOM.x + ROOM.w) * scale - 14,
                top: ((vent.y1 + vent.y2) / 2) * scale - 14,
                transform: [{ rotate: spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }) }],
              },
            ]}
          >
            <Icon name="fan" size={28} color={fanDuty > 0 ? c.accent : c.textFaint} />
          </Animated.View>
          <View pointerEvents="none" style={[styles.overlay, { left: (ROOM.x + ROOM.w - 10) * scale - 11, top: (ROOM.y + 4) * scale - 13 }]}>
            <Icon name="cctv" size={22} color={cameraOnline ? c.text : c.textFaint} />
          </View>
          <Animated.View
            pointerEvents="none"
            style={[
              styles.ring,
              {
                borderColor: c.status.good,
                left: esp.x * scale - 22,
                top: esp.y * scale - 22,
                opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 0] }),
                transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1.5] }) }],
              },
            ]}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden', paddingVertical: 6 },
  overlay: { position: 'absolute', marginTop: 6 },
  ring: { position: 'absolute', width: 44, height: 44, borderRadius: 22, borderWidth: 2, marginTop: 6 },
});
