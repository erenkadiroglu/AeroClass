import { useEffect, useState } from 'react';

/** Sekme görünür mü? Canlı görüntü sekme arka plandayken kapatılır (bilgisayarın işlemcisi ve ağ için). */
export function usePageVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}
