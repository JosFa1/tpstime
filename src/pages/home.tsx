import React, { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import Clock from "../components/clock";
import ClockDescription from "../components/clockDescription";
import Weekdays from "../components/weekdays";
import Schedule from "../components/schedule";
import { WeeklySchedule } from "../types/weekTypes";
import { ClassPeriod } from "../types/classPeriod";
import { ScheduleBlock, schoolToday, useSchedule } from "../hooks/useSchedule";
import { useGlobalClock } from "../hooks/useGlobalClock";
import HamburgerMenu from "../components/HamburgerMenu";
import FooterNote from "../components/FooterNote";
import LightningWidget from "../components/LightningWidget";
import WhatsNew from "../components/WhatsNew";
import ChristmasSnow from "../components/ChristmasSnow";
import { usePreferences } from "../preferences";
import { useTheme } from "../contexts/ThemeContext";
import "./home.css";
import { Clock3, CalendarDays, Zap, Gift } from "lucide-react";
import { RequestError, Skeleton } from '../components/Loading';

const MiniTimer = lazy(() => import("../components/MiniTimer").then(module => ({ default: module.MiniTimer })));
const Unwrap = lazy(() => import("./unwrap"));

const tabs = [["timer", Clock3, "Timer"], ["schedule", CalendarDays, "Schedule"],
  ["lightning", Zap, "Lightning Alert"], ["unwrap", Gift, "Unwrap"]] as const;
type Tab = typeof tabs[number][0];

export function ProgressBar({ schedule }: { schedule: ClassPeriod[] }) {
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    const tick = () => {
      const now = Math.floor(Date.now() / 1000);
      const period = schedule.find(item => now >= item.getStartUnix() && now < item.getEndUnix());
      setProgress(period ? Math.max(0, Math.min(100, ((now - period.getStartUnix()) / (period.getEndUnix() - period.getStartUnix())) * 100)) : 0);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [schedule]);
  return <div className="home-progress" aria-hidden="true"><div style={{ width: `${progress}%` }} /></div>;
}

function Home() {
  const [prefs, setPrefs] = usePreferences();
  const { mode, selectedCustomThemeId } = useTheme();
  const today = schoolToday();
  const isWeekend = [0, 6].includes(new Date(`${today}T12:00:00Z`).getUTCDay());
  const location = useLocation();
  const navigate = useNavigate();
  const [normalTab, setNormalTab] = useState<Exclude<Tab, 'unwrap'>>(prefs.defaultTab);
  const unwrapSelected = new URLSearchParams(location.search).get('tab') === 'unwrap';
  const tab = unwrapSelected ? 'unwrap' : normalTab;
  const [focusedTab, setFocusedTab] = useState<Tab>(tab);
  useEffect(() => setFocusedTab(tab), [tab]);
  const setTab = (next: Tab) => {
    if (next !== 'unwrap') setNormalTab(next);
    if ((next === 'unwrap') === unwrapSelected) return;
    const search = new URLSearchParams(location.search);
    if (next === 'unwrap') search.set('tab', 'unwrap'); else search.delete('tab');
    navigate({ pathname: '/', search: search.toString() });
  };
  const tabButtons = useRef<Array<HTMLButtonElement | null>>([]);
  const [selectedDate, setSelectedDate] = useState(isWeekend ? "" : today);
  const [scheduleType, setScheduleType] = useState<"US" | "MS">(() =>
    localStorage.getItem("scheduleType") === "MS" ? "MS" : "US"
  );
  const { week, error, loading, refreshing, reload } = useSchedule();

  useEffect(() => {
    const handler = (event: Event) => setScheduleType((event as CustomEvent).detail);
    window.addEventListener("scheduleTypeChanged", handler);
    return () => window.removeEventListener("scheduleTypeChanged", handler);
  }, []);

  const weekDays: WeeklySchedule = useMemo(() => (week?.days ?? []).map((day) => ({
    title: day.marker.code,
    date: day.date,
    isSchoolDay: day.marker.isSchoolDay,
    schedule: [...(scheduleType === "MS" && day.msBlocks ? day.msBlocks : day.blocks)]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((block: ScheduleBlock) => new ClassPeriod(block.name, block.startTime, block.endTime, Number(block.period) || undefined)),
  })), [week, scheduleType]);

  const todayIndex = weekDays.findIndex((day) => day.date === today);
  const selectedDay = weekDays.find((day) => day.date === selectedDate);
  const todaysSchedule = useMemo(() => !isWeekend && todayIndex >= 0 && weekDays[todayIndex].isSchoolDay ? weekDays[todayIndex].schedule : [], [weekDays, todayIndex, isWeekend]);
  const namedSchedule = useCallback((schedule: ClassPeriod[]) => schedule.map((period) => {
    const personalName = period.period ? prefs.personalNames[String(period.period)]?.trim() : "";
    return personalName ? new ClassPeriod(personalName, period.start, period.end, period.period) : period;
  }), [prefs.personalNames]);
  const displayTodaySchedule = useMemo(() => namedSchedule(todaysSchedule), [namedSchedule, todaysSchedule]);
  const displaySelectedSchedule = useMemo(() => namedSchedule(selectedDay?.schedule ?? []), [namedSchedule, selectedDay]);

  useGlobalClock(displayTodaySchedule);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "showProgressBar") setShowProgressBar(event.newValue === "true");
    };
    const onCustom = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      setShowProgressBar(typeof detail === "boolean" ? detail : localStorage.getItem("showProgressBar") === "true");
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("showProgressBarChanged", onCustom);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("showProgressBarChanged", onCustom);
    };
  }, []);

  const [showProgressBar, setShowProgressBar] = useState(() => localStorage.getItem("showProgressBar") !== "false");

  return (
    <main className={`home-shell${mode === 'christmas' ? ' home-shell--christmas' : mode === 'custom' && selectedCustomThemeId === 'hay' ? ' home-shell--hay' : ''}`}>
      <WhatsNew />
      {mode === 'christmas' && !prefs.reduceMotion && <>
        {prefs.holidayAnimation !== false && <ChristmasSnow />}
        <button type="button" role="switch" aria-checked={prefs.holidayAnimation !== false} className="christmas-snow-toggle"
          onClick={() => setPrefs(p => ({ ...p, holidayAnimation: p.holidayAnimation === false }))}>
          <span className="christmas-snow-toggle__track" aria-hidden="true" />Snowflakes
        </button>
      </>}
      <header className="home-header">
        <div className="home-days">
          {loading ? <Skeleton shape="weekdays" label="" /> : <Weekdays weeklySchedule={weekDays} todayDate={isWeekend ? "" : today} selectedDate={tab === 'schedule' ? selectedDate : undefined} onSelect={(date) => { setSelectedDate(date); setTab("schedule"); setFocusedTab('schedule'); }} />}
        </div>
        <nav className="home-tabs" aria-label="Main navigation">
          <div className="home-tablist" role="tablist" aria-label="Views" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setFocusedTab(tab); }}>
          {tabs.map(([id, Icon, label], index) => (
            <button key={id} ref={element => { tabButtons.current[index] = element; }} type="button" role="tab" id={`${id}-tab`} aria-controls={`${id}-panel`} aria-selected={tab === id} tabIndex={focusedTab === id ? 0 : -1} className={`home-tab ${tab === id ? "active" : ""}`} onFocus={() => setFocusedTab(id)} onClick={() => setTab(id)} onKeyDown={event => {
              const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
              if (next !== null) { event.preventDefault(); tabButtons.current[next]?.focus(); }
            }}>
              <Icon aria-hidden="true" size={20} strokeWidth={1.8} />{label}
            </button>
          ))}
          </div>
          <HamburgerMenu />
        </nav>
      </header>
      {prefs.showMiniTimer && tab !== "timer" && displayTodaySchedule.length > 0 && <div className="home-mini-timer"><Suspense fallback={null}><MiniTimer schedule={displayTodaySchedule} showSeconds={prefs.showSeconds} /></Suspense></div>}
      {showProgressBar && tab === "timer" && <ProgressBar schedule={todaysSchedule} />}
      {error && <RequestError message={error} pending={refreshing} retry={reload} retained={Boolean(week)} />}

        <section className="timer-view" role="tabpanel" id="timer-panel" aria-labelledby="timer-tab" tabIndex={0} hidden={tab !== 'timer'} aria-busy={loading}>
          {tab === 'timer' && <>
          {isWeekend && <p className="no-school">No school this weekend</p>}
          {!isWeekend && loading ? <Skeleton shape="timer" label="Loading today’s schedule…" /> : todaysSchedule.length > 0 ? <>
            <ClockDescription schedule={displayTodaySchedule} />
            <div className="timer-content">
              <Clock schedule={displayTodaySchedule} showSeconds={prefs.showSeconds} />
              <Schedule schedule={displayTodaySchedule} timeFormat={prefs.timeFormat} compact />
            </div>
          </> : !isWeekend && !error && (todayIndex >= 0 && !weekDays[todayIndex].isSchoolDay ? <p className="no-school">No school today</p> : <p className="home-message">No schedule has been published for today.</p>)}
          </>}
        </section>

      <section className="schedule-view" role="tabpanel" id="schedule-panel" aria-labelledby="schedule-tab" tabIndex={0} hidden={tab !== 'schedule'} aria-busy={loading}>
        {tab === 'schedule' && <>
        <div className="schedule-heading"><h1>{selectedDay?.date ? new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(`${selectedDay.date}T12:00:00Z`)) : "Schedule"}</h1></div>
        {loading ? <Skeleton shape="schedule" label="Loading schedule…" /> : selectedDay?.isSchoolDay ? displaySelectedSchedule.length ? <Schedule schedule={displaySelectedSchedule} timeFormat={prefs.timeFormat} highlightActive={selectedDay.date === today} /> : <p className="no-school">No classes have been published for this day.</p> : !error && <p className="no-school">{selectedDay ? "No school" : !weekDays.length ? "No schedule has been published for this week." : selectedDate ? "No schedule has been published for this date. Select another weekday." : "Select a weekday above to view its schedule."}</p>}
        </>}
      </section>

      <section className="lightning-view" role="tabpanel" id="lightning-panel" aria-labelledby="lightning-tab" tabIndex={0} hidden={tab !== 'lightning'}>{tab === 'lightning' && <LightningWidget />}</section>
      <section role="tabpanel" id="unwrap-panel" aria-labelledby="unwrap-tab" tabIndex={0} hidden={tab !== 'unwrap'}>
        {tab === 'unwrap' && <Suspense fallback={<p className="home-message" role="status">Loading Unwrap…</p>}><Unwrap /></Suspense>}
      </section>
      <FooterNote />
    </main>
  );
}

export default Home;
