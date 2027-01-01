import { useCallback, useEffect, useMemo, useState } from "react";

export interface DailyReadingLog {
  date: string; // YYYY-MM-DD local
  minutes: number;
  pages: number;
}

export interface ReadingStatsState {
  dailyGoalMinutes: number;
  logs: Record<string, DailyReadingLog>;
  totalPagesEver: number;
  totalMinutesEver: number;
}

const STORAGE_KEY = "tomo.reading.stats.v1";

function toLocalDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function loadStats(): ReadingStatsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        dailyGoalMinutes: 15,
        logs: {},
        totalPagesEver: 0,
        totalMinutesEver: 0,
      };
    }
    const parsed = JSON.parse(raw) as Partial<ReadingStatsState>;
    return {
      dailyGoalMinutes: parsed.dailyGoalMinutes ?? 15,
      logs: parsed.logs ?? {},
      totalPagesEver: parsed.totalPagesEver ?? 0,
      totalMinutesEver: parsed.totalMinutesEver ?? 0,
    };
  } catch {
    return {
      dailyGoalMinutes: 15,
      logs: {},
      totalPagesEver: 0,
      totalMinutesEver: 0,
    };
  }
}

export function useReadingStats() {
  const [stats, setStats] = useState<ReadingStatsState>(loadStats);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stats));
    } catch {
      // Ignore quota errors
    }
  }, [stats]);

  const recordReadingActivity = useCallback((deltaMinutes: number, deltaPages: number) => {
    if (deltaMinutes <= 0 && deltaPages <= 0) return;
    const today = toLocalDateKey();
    setStats((prev) => {
      const existing = prev.logs[today] ?? { date: today, minutes: 0, pages: 0 };
      const updatedLog: DailyReadingLog = {
        date: today,
        minutes: +(existing.minutes + deltaMinutes).toFixed(2),
        pages: existing.pages + deltaPages,
      };
      return {
        ...prev,
        logs: { ...prev.logs, [today]: updatedLog },
        totalMinutesEver: +(prev.totalMinutesEver + deltaMinutes).toFixed(2),
        totalPagesEver: prev.totalPagesEver + deltaPages,
      };
    });
  }, []);

  const setDailyGoalMinutes = useCallback((minutes: number) => {
    setStats((prev) => ({
      ...prev,
      dailyGoalMinutes: Math.max(5, Math.min(180, minutes)),
    }));
  }, []);

  const summary = useMemo(() => {
    const today = new Date();
    const todayKey = toLocalDateKey(today);
    const todayLog = stats.logs[todayKey] ?? { date: todayKey, minutes: 0, pages: 0 };
    const goalProgress = Math.min(1, todayLog.minutes / Math.max(1, stats.dailyGoalMinutes));
    const goalCompleted = todayLog.minutes >= stats.dailyGoalMinutes;

    // Compute consecutive reading streak (days with >= 1 min or >= 1 page)
    let streak = 0;
    const cursor = new Date(today);
    const hasActivity = (key: string) => {
      const l = stats.logs[key];
      return Boolean(l && (l.minutes >= 0.5 || l.pages >= 1));
    };
    if (!hasActivity(todayKey)) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (streak < 3650) {
      const k = toLocalDateKey(cursor);
      if (hasActivity(k)) {
        streak += 1;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }

    // Current week Mon..Sun activity array
    const dayOfWeek = (today.getDay() + 6) % 7; // 0=Mon..6=Sun
    const monday = new Date(today);
    monday.setDate(today.getDate() - dayOfWeek);
    const dayLabels = ["L", "M", "X", "J", "V", "S", "D"];
    const weekDays = dayLabels.map((label, idx) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + idx);
      const key = toLocalDateKey(d);
      const log = stats.logs[key];
      const mins = log?.minutes ?? 0;
      const pages = log?.pages ?? 0;
      return {
        label,
        key,
        isToday: key === todayKey,
        minutes: mins,
        pages,
        metGoal: mins >= stats.dailyGoalMinutes,
        active: mins >= 0.5 || pages >= 1,
      };
    });

    return {
      todayMinutes: Math.floor(todayLog.minutes),
      todayPages: todayLog.pages,
      dailyGoalMinutes: stats.dailyGoalMinutes,
      goalProgress,
      goalCompleted,
      streak,
      weekDays,
      totalMinutesEver: Math.floor(stats.totalMinutesEver),
      totalPagesEver: stats.totalPagesEver,
    };
  }, [stats]);

  return {
    summary,
    recordReadingActivity,
    setDailyGoalMinutes,
  };
}
