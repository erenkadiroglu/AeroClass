import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** Uygulama ön plandaysa `true`. Arka plana geçince canlı görüntü gibi bağlantıları kapatmak için. */
export function useAppActive(): boolean {
  const [state, setState] = useState(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setState);
    return () => sub.remove();
  }, []);
  return state !== 'background';
}
