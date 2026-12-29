import sim from './sim-temp-model.json';
import real from './temp-model.json';

/**
 * Sıcaklık tahmini (Random Forest). Canlı modda 14 gerçek derslikle (`focusflow/kod/38_sicaklik_cok_derslik.py`),
 * simülasyonda bu simülasyonun verisiyle (`focusflow/kod/41_panel_sicaklik.py`) eğitilen model kullanılır.
 * Düğüm: [öznitelik, eşik, sol, sağ]; yaprak: [20 dakikadaki değişim, °C].
 */
function tree(nodes: number[][], x: number[]): number {
  let k = 0;
  while (nodes[k]!.length === 4) k = x[nodes[k]![0]!]! <= nodes[k]![1]! ? nodes[k]![2]! : nodes[k]![3]!;
  return nodes[k]![0]!;
}

/** `rows`: 5 dakika arayla 6 satır (CO₂, sıcaklık, nem, saatin sin ve cos değeri; simülasyonda ayrıca pencere ve kişi). Dönen: 20 dakika sonraki sıcaklık. */
export function predictTemp(rows: number[][], simulated: boolean): number {
  const [co2, t, hum] = rows[5]! as [number, number, number];
  const x = [...[4, 3, 2, 1, 0].map((i) => t - rows[i]![1]!), co2 - rows[3]![0]!, t, hum, ...rows[5]!.slice(simulated ? 5 : 3, simulated ? 7 : 5)];
  const trees = (simulated ? sim : real) as number[][][];
  return t + trees.reduce((a, n) => a + tree(n, x), 0) / trees.length;
}
