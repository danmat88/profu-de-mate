import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

export type LocalDayClock = {
  todayKey: string;
  hour: number;
  isEvening: boolean;
};

function readLocalDayClock(now = new Date()): LocalDayClock {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hour = now.getHours();
  return {
    todayKey: `${year}-${month}-${day}`,
    hour,
    isEvening: hour >= 18,
  };
}

function msUntilNextBoundary(now = new Date()): number {
  const next = new Date(now.getTime());
  if (now.getHours() < 18) {
    // Refresh once at 18:00 local time so evening streak nudges appear live.
    next.setHours(18, 0, 1, 0);
  } else {
    // Refresh right after local midnight so streaks and daily XP roll over live.
    next.setHours(24, 0, 1, 0);
  }
  return Math.max(1_000, Math.min(24 * 60 * 60 * 1_000, next.getTime() - now.getTime()));
}

/**
 * Live local calendar date (`YYYY-MM-DD`) and evening indicator (`hour >= 18`)
 * that automatically refreshes on local midnight rollover, 18:00 boundary, and
 * every foreground resume via `AppState`.
 */
export function useTodayDateKey(): LocalDayClock {
  const [clock, setClock] = useState<LocalDayClock>(() => readLocalDayClock());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;

    const syncNow = () => {
      const next = readLocalDayClock();
      setClock((prev) => (
        prev.todayKey === next.todayKey && prev.isEvening === next.isEvening
          ? prev
          : next
      ));
      if (timer) clearTimeout(timer);
      timer = setTimeout(syncNow, msUntilNextBoundary());
    };

    timer = setTimeout(syncNow, msUntilNextBoundary());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncNow();
    });

    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  return clock;
}
