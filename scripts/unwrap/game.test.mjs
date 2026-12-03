import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { schoolIdentity } from '../../supabase/functions/unwrap/auth.mjs';
import { createGameHandler } from '../../supabase/functions/unwrap/handler.mjs';
import { createDatabase, executeGame, seedPuzzle, setScheduleTime } from './local-db.mjs';

test('authorization and names come from the verified Google identity, not supplied metadata', () => {
  const id = randomUUID();
  const email = 'student@trinityprep.org';
  const user = {
    id, email, email_confirmed_at: '2026-01-01',
    user_metadata: { given_name: 'Unverified', email_verified: true },
    identities: [{ provider: 'google', identity_data: { email, given_name: 'Ana María', name: 'Ana María Example' } }],
  };
  assert.deepEqual(schoolIdentity(user), { id, email, firstName: 'Ana María' });
  assert.equal(schoolIdentity({ ...user, email: email + '.example' }), null);
  assert.equal(schoolIdentity({ ...user, email_confirmed_at: null }), null);
  assert.equal(schoolIdentity({ ...user, identities: [{ provider: 'email', identity_data: { email } }] }), null);
  assert.equal(schoolIdentity({ ...user, identities: [{ provider: 'google', identity_data: { email, name: email } }] }).firstName, null);
});

test('the game protects release windows, progress, ranking, retries, and per-viewer privacy', async (t) => {
  const db = await createDatabase();
  t.after(() => db.close());
  const alice = { id: randomUUID(), firstName: 'Avery', fullBoard: false };
  const bob = { id: randomUUID(), firstName: 'Sam', fullBoard: true };
  const peer = { id: randomUUID(), firstName: 'Lee', fullBoard: false };
  const pupils = { alice, bob, peer, outsider: { denied: true } };
  for (const { id } of [alice, bob, peer]) await db.query('insert into auth.users values ($1)', [id]);
  for (const [user, email, fullName] of [
    [alice, 'fixture-a@trinityprep.org', 'Avery Example'],
    [bob, 'fixture-b@trinityprep.org', 'Sam Example'],
  ]) {
    await db.query('update auth.users set email = $2, email_confirmed_at = clock_timestamp() where id = $1', [user.id, email]);
    for (const [provider, claimedEmail, name] of [
      ['google', email, fullName],
      ['email', email, 'Wrong Provider'],
      ['google', 'other@trinityprep.org', 'Wrong Email'],
    ]) {
      await db.query('insert into auth.identities values ($1,$2,$3,$4,clock_timestamp())',
        [randomUUID(), user.id, provider, { email: claimedEmail, name }]);
    }
  }
  const round = randomUUID();
  const next = randomUUID();
  const later = randomUUID();
  const keys = Array.from({ length: 4 }, () => randomUUID() + '.png');
  const laterKeys = Array.from({ length: 4 }, () => randomUUID() + '.png');
  for (const [id, schoolDate, normalizedAnswer, cropKeys] of [
    [round, '2026-12-03', 'redribbon', keys],
    [next, '2026-12-04', 'anotheranswer', laterKeys],
    [later, '2026-12-07', 'amarbleshape', laterKeys],
  ]) await seedPuzzle(db, { id, schoolDate, normalizedAnswer, cropKeys });

  await db.exec('set role service_role');
  const seen = [];
  const handle = createGameHandler({
    root: '/unwrap', origins: ['https://www.tpstime.com'], authenticate: (token) => pupils[token],
    rpc: (args) => executeGame(db, args),
    image: (key) => { seen.push(key); return new Uint8Array([1, 2, 3]); },
  });
  const send = (who, action, data, origin = 'https://www.tpstime.com') => handle(new Request(
    `https://example.invalid/unwrap/${action}`, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${who}`, Origin: origin },
      body: data ? JSON.stringify(data) : undefined,
    },
  ));
  const state = async (who, action = 'current', data) => (await send(who, action, data)).json();
  const guess = (count, guess) => ({ round, count, guess, requestId: randomUUID() });
  const waitOutRate = async (user) => {
    await db.query("update unwrap_private.plays set last_guess_at = clock_timestamp() - interval '3 seconds' where user_id = $1", [user.id]);
  };

  await db.exec(`
    reset role;
    insert into storage.objects values ('unwrap-clues', 'private'), ('unwrap-originals', 'private'), ('other', 'public');
    grant usage on schema storage to authenticated;
    grant select on storage.objects to authenticated;
    create policy fixture_broad_read on storage.objects for select to authenticated using (true);
    set role authenticated;
  `);
  assert.deepEqual((await db.query('select name from storage.objects')).rows, [{ name: 'public' }]);
  await assert.rejects(db.query('select * from unwrap_private.puzzles'), /permission denied/);
  await assert.rejects(db.query('select unwrap_private.google_board_name($1)', [alice.id]), /permission denied/);
  await assert.rejects(db.query("select api.unwrap_game($1, null, false, 'current')", [alice.id]), /permission denied/);
  await db.exec('reset role');
  await setScheduleTime(db, '2026-12-03T12:59:59Z');
  await db.exec('set role service_role');
  const at = async (time) => {
    await db.exec('reset role'); await setScheduleTime(db, time); await db.exec('set role service_role');
  };
  assert.equal((await send('none', 'current')).status, 401);
  assert.equal((await send('outsider', 'clue')).status, 403);
  assert.equal((await send('alice', 'current', undefined, 'https://example.org')).status, 403);
  assert.equal((await send('alice', 'clue?step=2')).status, 404);
  assert.equal((await send('alice', 'clue/2026-12-04')).status, 404);
  assert.equal((await state('alice')).opensAt, '2026-12-03T13:00:00+00:00');
  assert.equal((await send('alice', 'clue')).status, 409);
  assert.deepEqual(seen, []);

  await at('2026-12-03T13:00:00Z');
  const start = { round };
  assert.equal((await state('alice')).round, round);
  assert.equal((await send('alice', 'start', { round: next })).status, 409);
  assert.equal((await send('alice', 'clue')).status, 409);
  assert.equal((await state('alice', 'privacy', { round, hidden: true })).hidden, true);
  await Promise.all([state('alice', 'start', start), state('alice', 'start', start), state('bob', 'start', start)]);
  const started = (await state('alice')).play;
  assert.deepEqual(started, { guesses: 0, solved: false, fullyRevealed: false,
    startedAt: started.startedAt, elapsedSeconds: null });
  assert.ok(Date.parse(started.startedAt) > 0);
  assert.equal((await state('alice', 'start', start)).play.startedAt, started.startedAt);

  const res = await send('alice', 'clue');
  assert.equal(res.headers.get('Content-Type'), 'image/png');
  assert.equal(res.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(res.headers.get('Content-Disposition'), null);
  assert.equal(seen.at(-1), keys[0]);
  const miss = guess(0, 'red ribon');
  const copies = await Promise.all([
    state('alice', 'guess', miss), state('alice', 'guess', miss), state('alice', 'guess', guess(0, 'unrelated')),
  ]);
  assert.deepEqual(copies.map(r => r.play?.guesses ?? r.error), [1, 1, 'stale']);
  assert.equal((await send('alice', 'guess', guess(1, 'second'))).status, 429);
  await send('alice', 'clue');
  assert.equal(seen.at(-1), keys[1]);
  assert.equal((await state('alice')).play.guesses, 1);
  assert.equal((await state('alice', 'start', start)).play.guesses, 1);

  await waitOutRate(alice);
  await state('bob', 'guess', guess(0, 'red ribon'));
  await waitOutRate(bob);
  // Set clearly different elapsed times while submitting the slower solve first.
  await db.query("update unwrap_private.plays set started_at = clock_timestamp() - interval '39 seconds' where user_id = $1", [alice.id]);
  await db.query("update unwrap_private.plays set started_at = clock_timestamp() - interval '18 seconds' where user_id = $1", [bob.id]);
  assert.equal((await state('alice', 'guess', guess(1, '  RED\u00a0 Ribbon '))).result, 'correct');
  assert.equal((await state('bob', 'guess', guess(1, 'RedRibbon'))).result, 'correct');
  const sorted = (await state('alice')).board;
  assert.deepEqual(sorted.map(({ name, guesses, rank, tied }) => [name, guesses, rank, tied]),
    [['Sam', 2, 1, false], ['Avery (Hidden)', 2, 2, false]]);
  assert.ok(sorted[0].elapsedSeconds < sorted[1].elapsedSeconds);
  assert.equal((await state('alice')).play.elapsedSeconds, sorted[1].elapsedSeconds);
  assert.deepEqual((await state('bob')).board.map(row => row.name), ['Sam Example', 'Avery Example (Hidden)']);
  assert.equal((await state('peer')).board[1].name, 'Anonymous');
  const spoofed = await state('peer', 'privacy', { round, hidden: false, fullBoard: true, p_full_board: true });
  assert.equal(spoofed.fullBoard, false);
  assert.equal(spoofed.board[1].name, 'Anonymous');
  assert.equal((await state('alice', 'start', start)).play.solved, true);
  assert.equal((await send('alice', 'guess', guess(2, 'RedRibbon'))).status, 409);
  assert.equal((await state('alice', 'privacy', { round, hidden: false })).board[1].name, 'Avery');

  await db.query("update unwrap_private.plays set elapsed_seconds = 20 where puzzle_id = $1", [round]);
  const tied = (await state('alice')).board;
  assert.deepEqual(tied.map(({ guesses, elapsedSeconds, rank, tied }) => [guesses, elapsedSeconds, rank, tied]),
    [[2, 20, 1, true], [2, 20, 1, true]]);

  await db.exec('reset role');
  for (let i = 1; i <= 10; i += 1) {
    const id = randomUUID();
    await db.query('insert into auth.users values ($1)', [id]);
    await db.query(`insert into unwrap_private.plays (puzzle_id, user_id, first_name, guesses, elapsed_seconds, solve_order)
      values ($1, $2, 'Fixture', $3, 1, nextval('unwrap_private.solve_order'))`, [round, id, i + 4]);
  }
  await db.exec('set role service_role');
  assert.equal((await state('alice')).board.length, 10);
  const full = await state('bob');
  assert.equal(full.board.length, 12);
  assert.equal(full.board[2].rank, 3);
  assert.ok(full.board.every(row => Object.keys(row).sort().join() === 'elapsedSeconds,guesses,name,rank,tied'));
  assert.doesNotMatch(JSON.stringify(full), /redribbon|anotheranswer|amarbleshape|\.png|user_id|solve_order/);

  // Replacing today's round clears its visible board but retains the old scores for rollback.
  const remake = randomUUID();
  await db.exec('reset role; begin');
  await db.query('update unwrap_private.puzzles set school_date = null where id = $1', [round]);
  await seedPuzzle(db, { id: remake, schoolDate: '2026-12-03', normalizedAnswer: 'newitem', cropKeys: keys });
  await db.exec('commit');
  assert.equal((await db.query('select count(*)::int as n from unwrap_private.plays where puzzle_id = $1', [round])).rows[0].n, 12);
  await db.exec('set role service_role');
  const reset = await state('alice');
  assert.equal(reset.round, remake);
  assert.equal(reset.play, null);
  assert.deepEqual(reset.board, []);
  assert.equal((await send('alice', 'guess', miss)).status, 409);
  const restarted = (await state('alice', 'start', { round: remake })).play;
  assert.equal(restarted.guesses, 0);
  assert.ok(Date.parse(restarted.startedAt) > 0);

  await at('2026-12-04T05:00:00Z');
  assert.equal((await state('alice')).opensAt, '2026-12-04T13:00:00+00:00');
  assert.equal((await send('alice', 'clue')).status, 409);
  await at('2026-12-04T13:00:00Z');
  assert.equal((await state('alice')).round, next);
  assert.deepEqual((await state('alice')).board, []);
  assert.equal((await send('alice', 'guess', miss)).status, 409);
  await state('alice', 'start', { round: next });
  for (let i = 0; i < 5; i += 1) {
    const result = await state('alice', 'guess', { ...guess(i, 'still wrong'), round: next });
    assert.equal(result.play.guesses, i + 1);
    await waitOutRate(alice);
    await send('alice', 'clue');
    assert.equal(seen.at(-1), laterKeys[Math.min(i + 1, laterKeys.length - 1)]);
  }
  assert.equal((await state('alice')).play.fullyRevealed, true);
  await at('2026-12-05T16:00:00Z');
  assert.equal((await state('alice')).opensAt, '2026-12-07T13:00:00+00:00');
  await at('2026-12-08T16:00:00Z');
  assert.equal((await state('alice')).opensAt, null);
});
