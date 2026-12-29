import { ROOM_STATE_STALE_MS, type RoomState } from '@/domain/roomState';
import { useLive, type LiveState } from '@/store/live';
import { useSettings } from '@/store/settings';

import { scenarioPicked, takeBreak, useModel } from './apply';
import { connectControls } from './controls';
import { cameraResult, connectCamera } from './eren';
import { hvacDecision, runClassState, withClassState, type ClassState } from './huseyin';
import { runModel, withModel } from './model';

const FAULT: Record<string, string> = { jump: 'ani sıçrama', stuck: '1 saattir aynı değer', mismatch: 'diğer sensörlerle uyumsuz' };

/** Canlıda Hüseyin'in modelleri bilgisayardaki programda çalışır, sonucu MQTT ile gelir. Sunum senaryosu ölçüm sayılmaz. */
function fromService(r: RoomState | undefined): ClassState | undefined {
  if (!r?.ready || !r.sensor || r.scenario || Date.now() - r.receivedAt > ROOM_STATE_STALE_MS) return undefined;
  const faulty = !r.sensor.ok;
  return { faulty, sensor: faulty ? `ARIZA: ${FAULT[r.sensor.fault ?? ''] ?? 'olağan dışı ölçüm'}` : 'normal', hvac: faulty ? undefined : r.ac?.p, node: 'Sol' };
}

/** Simülasyonda Hüseyin'in modelleri uygulamada çalışır; sonuç, Eren'in "Sınıf durumu" kartının beklediği biçime çevrilir. */
function toRoomState(c: ClassState, s: LiveState): RoomState {
  const now = Date.now();
  const d = c.hvac === undefined ? undefined : hvacDecision(c);
  return {
    ts: now,
    receivedAt: now,
    ready: !!c.sensor,
    scenario: { name: 'AeroClass simülasyonu', time: new Date(now).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' }) },
    sensor: c.sensor ? { ok: !c.faulty, fault: c.faulty ? (Object.keys(FAULT).find((k) => c.sensor!.includes(FAULT[k]!)) ?? 'mismatch') : undefined } : undefined,
    ac: c.hvac === undefined ? undefined : { state: d === undefined ? 'uncertain' : d ? 'on' : 'off', p: c.hvac },
    extra: c.room ? [['genel durum', c.room]] : undefined,
    people: s.history.people.at(-1)?.v,
    temp: s.telemetry?.temp,
    hum: s.telemetry?.hum,
  };
}

let connected = false;

/**
 * Üç bölümü tek öneride birleştirir: AeroClass her değerlendirme yazdığında Emine'nin modeli, Eren'in odak ölçümlerini ve
 * Hüseyin'in sensör ve klima sonuçlarını da okuyarak çalışır; hava, pencere ve ara kurallarının yerine tek öneri koyar.
 */
export function connectModel() {
  if (connected) return;
  connected = true;
  connectCamera();
  connectControls(scenarioPicked, takeBreak);
  const { setEvaluation: base, setAnalysis } = useLive.getState();
  useLive.setState({
    setAnalysis: (a) => {
      setAnalysis(a);
      cameraResult(a);
    },
    setEvaluation: (ev) => {
      const { thresholds, source } = useSettings.getState();
      const live = useLive.getState();
      const simulated = source === 'simulation';
      let out = ev;
      try {
        const { breakUntil, focus, camera, acted } = useModel.getState();
        const classState = simulated ? runClassState(live, true) : fromService(live.roomState);
        // Model Orta düğümün sıcaklığını kullanır; canlıda denetlenen sensör Sol düğümdedir.
        // Kamera kopunca eski odak "şimdi" diye kullanılmaz; bağlanınca dersin ölçümleri kaldığı yerden sürer.
        const result = runModel(live, thresholds, simulated, breakUntil, simulated && classState?.faulty, camera ? focus : [], hvacDecision(classState));
        out = withClassState(withModel(ev, result, thresholds, acted), classState);
        useModel.setState({ result, classState });
        if (simulated) useLive.setState({ roomState: classState && toRoomState(classState, live) });
      } catch (e) {
        // Model hata verse de uygulama AeroClass kurallarıyla çalışmaya devam eder.
        console.error('Model çalışmadı, kurallar kullanılıyor', e);
        useModel.setState({ result: undefined, classState: undefined });
      }
      base(out);
    },
  });
}
