import { analysisView, type AnalysisView } from '@/domain/classAnalysis';
import { useLive } from '@/store/live';
import { useSettings } from '@/store/settings';

/** Kamera analizinin ekrandaki durumu: özet taze değilse ya da program kapalıysa `analysis` tanımsızdır. */
export function useClassAnalysis(now: number): AnalysisView {
  const source = useSettings((s) => s.source);
  const connection = useLive((s) => s.connection);
  const status = useLive((s) => s.analysisStatus);
  const analysis = useLive((s) => s.analysis);
  return analysisView({ source, connection, status, analysis, now });
}
