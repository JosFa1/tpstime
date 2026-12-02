import { FormEvent, ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { GameError, RequestGame } from './api';
import './unwrap.css';

type Play = { guesses: number; solved: boolean; fullyRevealed: boolean; startedAt?: string | null; elapsedSeconds?: number | null };
type BoardRow = { name: string; guesses: number; rank?: number; tied?: boolean; elapsedSeconds?: number | null };
type Active = {
  status: 'active'; round: string; closesAt: string; serverTime: string; timerTime?: string;
  hidden: boolean; canShowName: boolean; fullBoard: boolean;
  board: BoardRow[]; play: Play | null; result: 'correct' | 'wrong' | null;
};
type State = Active | { status: 'closed'; opensAt: string | null; serverTime: string };
type Guess = { round: string; count: number; requestId: string; guess: string };
const openingTime = new Intl.DateTimeFormat('en-US', {
  weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
  timeZone: 'America/New_York', timeZoneName: 'short',
});
const message: Record<string, string> = {
  session: 'Sign in with your Trinity Prep Google account to play.',
  school: 'A verified Trinity Prep Google account is required to play.',
  unavailable: 'Unwrap could not connect. Try again.',
  invalid: 'Enter a guess of 80 characters or fewer.',
  closed: 'This puzzle has closed.',
  stale: 'Your progress changed in another tab and has been restored.',
  start: 'Start today’s puzzle to see the clue.',
  rate: 'Please wait a moment before guessing again.',
};
const codeFor = (error: unknown) => error instanceof GameError ? error.code : 'unavailable';
const denied = (code: string | null) => code === 'session' || code === 'school';
const guessesLabel = (count: number) => `${count} ${count === 1 ? 'guess' : 'guesses'}`;
const timeLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
const isFlagged = ({ guesses, elapsedSeconds }: BoardRow) =>
  guesses === 1 && elapsedSeconds != null && elapsedSeconds <= 3;

function ElapsedTimer({ startedAt, timerTime }: { startedAt: string; timerTime: string }) {
  const serverElapsed = Math.max(0, Date.parse(timerTime) - Date.parse(startedAt));
  const [seconds, setSeconds] = useState(Math.floor(serverElapsed / 1000));
  useEffect(() => {
    const sampledAt = performance.now();
    let next: number;
    function tick() {
      const elapsed = serverElapsed + performance.now() - sampledAt;
      setSeconds(previous => Math.max(previous, Math.floor(elapsed / 1000)));
      next = window.setTimeout(tick, 1000 - (elapsed % 1000));
    }
    tick();
    return () => window.clearTimeout(next);
  }, [serverElapsed]);
  return <p className="unwrap-timer" role="timer" aria-live="off">Elapsed time <time dateTime={`PT${seconds}S`}>{timeLabel(seconds)}</time></p>;
}

function Clue({ request, version, onDenied }: { request: RequestGame; version: string; onDenied: (code: string) => void }) {
  const [src, setSrc] = useState<{ version: string; url: string }>();
  const [error, setError] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const stop = new AbortController();
    let url: string | undefined;
    setError(false);
    request('clue', stop.signal).then((response) => response.blob()).then((blob) => {
      if (stop.signal.aborted) return;
      url = URL.createObjectURL(blob);
      setSrc({ version, url });
    }).catch((error) => {
      if (stop.signal.aborted) return;
      const code = codeFor(error);
      if (denied(code)) onDenied(code); else setError(true);
    });
    return () => { stop.abort(); if (url) URL.revokeObjectURL(url); };
  }, [request, version, attempt, onDenied]);
  return <div className="unwrap-clue">
    {error ? <button type="button" onClick={() => retry(n => n + 1)}>Reload clue</button> :
      src?.version === version ? <img src={src.url} alt="Close-up clue for today’s mystery object" width="640" height="640" /> :
      <p role="status">Loading clue…</p>}
  </div>;
}

export function Game({ request, demoControls }: { request: RequestGame; demoControls?: ReactNode }) {
  const [state, setState] = useState<State>();
  const [issue, setIssue] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [guess, setGuess] = useState('');
  const [pending, setPending] = useState(false);
  const [hideFlagged, setHideFlagged] = useState(false);
  const read = useRef<AbortController | undefined>(undefined);
  const write = useRef<AbortController | undefined>(undefined);
  const lastGuess = useRef<Guess | undefined>(undefined);
  const input = useRef<HTMLInputElement>(null);
  const blocked = useRef(false);
  const onDenied = useCallback((code: string) => {
    blocked.current = true;
    read.current?.abort();
    write.current?.abort();
    setState(undefined);
    setPending(false);
    setIssue(code);
  }, []);

  const refresh = useCallback(async () => {
    if (read.current || write.current || blocked.current) return;
    const stop = new AbortController();
    read.current = stop;
    const timeout = window.setTimeout(() => stop.abort(), 12_000);
    try {
      const next: State = await (await request('current', stop.signal)).json();
      if (read.current !== stop || stop.signal.aborted) return;
      setState(next);
      setIssue(code => code === 'unavailable' ? null : code);
    } catch (error) {
      if (read.current !== stop) return;
      const code = stop.signal.aborted ? 'unavailable' : codeFor(error);
      if (denied(code)) onDenied(code); else setIssue(code);
    } finally {
      window.clearTimeout(timeout);
      if (read.current === stop) read.current = undefined;
    }
  }, [request, onDenied]);

  useEffect(() => {
    void refresh();
    const visible = () => { if (!document.hidden) void refresh(); };
    const timer = window.setInterval(visible, 5000);
    document.addEventListener('visibilitychange', visible);
    window.addEventListener('focus', visible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      window.removeEventListener('focus', visible);
      read.current?.abort(); read.current = undefined;
      write.current?.abort(); write.current = undefined;
    };
  }, [refresh]);

  const boundary = state?.status === 'active' ? state.closesAt : state?.opensAt;
  const serverTime = state?.serverTime;
  useEffect(() => {
    if (!boundary || !serverTime || demoControls) return;
    const delay = Math.max(0, Date.parse(boundary) - Date.parse(serverTime));
    if (delay > 2147483647) return;
    const closing = window.setTimeout(() => {
      read.current?.abort(); read.current = undefined;
      write.current?.abort(); write.current = undefined;
      setState(undefined); setPending(false); setFeedback(''); setGuess('');
      void refresh();
    }, delay + 50);
    return () => window.clearTimeout(closing);
  }, [boundary, serverTime, demoControls, refresh]);

  const active = state?.status === 'active' ? state : undefined;
  const board = active?.board ?? [];
  const visibleBoard = board.map((row, i) => ({ ...row, place: row.rank ?? i + 1, flagged: isFlagged(row) }))
    .filter(row => !hideFlagged || !row.flagged);
  const play = active?.play;
  const round = active?.round;
  useEffect(() => { setFeedback(''); setGuess(''); lastGuess.current = undefined; }, [round]);

  async function mutate(action: string, body: object) {
    if (!active || write.current || blocked.current) return;
    read.current?.abort(); read.current = undefined;
    const stop = new AbortController();
    write.current = stop;
    setPending(true);
    setIssue(null);
    setFeedback('');
    let reload = false;
    const timeout = window.setTimeout(() => stop.abort(), 12_000);
    try {
      const next: Active = await (await request(action, stop.signal, { ...body, round: active.round })).json();
      if (write.current !== stop || stop.signal.aborted) return;
      setState(next);
      if (action === 'guess') {
        setGuess('');
        lastGuess.current = undefined;
        setFeedback(next.result === 'correct' ? 'Correct!' : next.play?.fullyRevealed ?
          'Not quite. The full clue is visible, and you can keep guessing.' : 'Not quite. Here’s a wider view.');
      }
      if (!next.play?.solved && action === 'guess') window.requestAnimationFrame(() => input.current?.focus());
    } catch (error) {
      if (write.current !== stop) return;
      const code = stop.signal.aborted ? 'unavailable' : codeFor(error);
      if (denied(code)) onDenied(code);
      else {
        setIssue(code);
        if (code === 'closed') setState(undefined);
        reload = code === 'closed' || code === 'stale';
      }
    } finally {
      window.clearTimeout(timeout);
      if (write.current === stop) { write.current = undefined; setPending(false); }
      if (reload) void refresh();
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!round || !play || play.solved || !guess.trim() || write.current) return;
    const prior = lastGuess.current;
    const data = prior && prior.round === round && prior.count === play.guesses && prior.guess === guess ? prior :
      { round, count: play.guesses, requestId: crypto.randomUUID(), guess };
    lastGuess.current = data;
    void mutate('guess', data);
  }

  return <div className="unwrap">
    <header className="unwrap-header">
      <p>TPSTime holiday game</p>
      <h1>Unwrap</h1>
      <p>Guess the Christmas object. Each wrong guess reveals a little more.</p>
      {demoControls}
    </header>
    {issue && <div className="unwrap-card unwrap-status" role="alert">
      <p>{message[issue] ?? message.unavailable}</p>
      {denied(issue) && <Link className="unwrap-button" to="/login?return=unwrap">Sign in with Google</Link>}
      {!state && issue === 'unavailable' && <button className="unwrap-button" type="button" onClick={refresh}>Try again</button>}
    </div>}
    {!state && !issue && <p className="unwrap-status" role="status">Checking today’s puzzle…</p>}
    {state?.status === 'closed' && <div className="unwrap-card unwrap-status">
      <h2>{state.opensAt ? 'No puzzle open right now' : 'Unwrap has ended'}</h2>
      {state.opensAt && <p>Next puzzle: <time dateTime={state.opensAt}>{openingTime.format(new Date(state.opensAt))}</time></p>}
    </div>}
    {active && <div className="unwrap-grid">
      <section className="unwrap-card" aria-labelledby="unwrap-today">
        <h2 id="unwrap-today">Today’s puzzle</h2>
        {!play ? <>
          <p>One run per day. Your timer starts when you press Start and keeps running if you leave.</p>
          <p>Spelling counts. Capitalization and spaces don’t.</p>
          <button type="button" className="unwrap-button" disabled={pending} onClick={() => void mutate('start', {})}>Start today’s puzzle</button>
        </> : <>
          {!play.solved && play.startedAt && active.timerTime &&
            <ElapsedTimer key={active.round} startedAt={play.startedAt} timerTime={active.timerTime} />}
          <Clue request={request} version={`${active.round}:${play.guesses}`} onDenied={onDenied} />
          {play.solved ? <p className="unwrap-solved">Solved in {guessesLabel(play.guesses)}{play.elapsedSeconds != null && <> · {timeLabel(play.elapsedSeconds)}</>}!</p> : <>
            <form className="unwrap-form" onSubmit={submit}>
              <label htmlFor="unwrap-guess">Your guess</label>
              <div>
                <input id="unwrap-guess" ref={input} value={guess} maxLength={80} readOnly={pending}
                  onChange={event => setGuess(event.target.value)} autoComplete="off" spellCheck={false} />
                <button className="unwrap-button" type="submit" disabled={pending || !guess.trim()}>Guess</button>
              </div>
            </form>
            <p className="unwrap-muted">{guessesLabel(play.guesses)} so far · Spelling counts; spaces and case don’t.</p>
          </>}
          <p className="unwrap-feedback" role="status">{feedback}</p>
        </>}
      </section>
      <section className="unwrap-card" aria-labelledby="unwrap-leaders">
        <h2 id="unwrap-leaders">Today’s leaderboard</h2>
        <p className="unwrap-muted">{active.fullBoard ? 'Full board' : 'Top 10'} · Fewest guesses, then fastest time. Same score and time share a place.</p>
        {active.canShowName ? <label className="unwrap-privacy">
          <input type="checkbox" checked={active.hidden} disabled={pending} onChange={event => void mutate('privacy', { hidden: event.target.checked })} />
          <span>Hide my name on the student leaderboard</span>
        </label> : <p className="unwrap-muted">You’ll appear as Anonymous.</p>}
        <label className="unwrap-privacy">
          <input type="checkbox" checked={hideFlagged} onChange={event => setHideFlagged(event.target.checked)} />
          <span>Remove possible cheaters<small>Flags one-guess solves in 3 seconds or less. Applies only to your view.</small></span>
        </label>
        {visibleBoard.length ? <ol className="unwrap-board">
          {visibleBoard.map(({ name, guesses, place, tied, elapsedSeconds, flagged }, i) =>
            <li key={i} value={place}>
              <span>{name}</span><span aria-hidden="true">:</span><span>Within {guessesLabel(guesses)}</span>
              {elapsedSeconds != null && <time dateTime={`PT${elapsedSeconds}S`}> · {timeLabel(elapsedSeconds)}</time>}
              {tied && <span className="unwrap-tied">Tied</span>}
              {flagged && <span className="unwrap-flagged">Flagged</span>}
            </li>)}
        </ol> : <p>{board.length ? 'No scores to show with this filter.' : 'Be the first to solve it.'}</p>}
      </section>
    </div>}
  </div>;
}
