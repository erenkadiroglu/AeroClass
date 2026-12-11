import { useEffect, useState } from 'react';

/** "3 sn önce" gibi göreli zamanları tazelemek için belirli aralıkla yeniden çizer. */
export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}
