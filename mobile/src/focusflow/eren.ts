import { ANALYSIS_STALE_MS, type ClassAnalysis } from '@/domain/classAnalysis';

import { setFocus, useModel } from './apply';

/**
 * Eren Kadiroğlu'nun kamera modelleri ("İnsanlar nasıl?"). Programının özeti uygulamaya MQTT ile gelir (`setAnalysis`);
 * odak puanı bu özetten çıkar. Program bağlı değilse odak üretilmez: kamera ekranı boş kalır, ara zamanı ders süresinden
 * hesaplanır ve önerinin gerekçesinde "Odak ölçülmüyor" yazar.
 */
export interface CameraState {
  people: number;
}

/** Eren'in programı gibi 2 saniyede bir */
const EVERY = 2_000;
let last: ClassAnalysis | undefined;

/** Program bağlı mı? Özet bir süre gelmezse bağlı sayılmaz. */
function refresh() {
  const people = last && Date.now() - last.receivedAt <= ANALYSIS_STALE_MS ? last.people : undefined;
  if (useModel.getState().camera?.people !== people) useModel.setState({ camera: people === undefined ? undefined : { people } });
}

/** Eren'in programından yeni özet geldi. Yüzü ölçülen kimse yoksa odak eklenmez. */
export function cameraResult(a: ClassAnalysis) {
  last = a;
  refresh();
  if (a.measured > 0 && a.states) setFocus({ odaklanmis: a.states.focused, dikkatiDaginik: a.states.distracted, uykulu: a.states.sleepy });
}

export function connectCamera() {
  setInterval(refresh, EVERY);
}
