import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

const base = new URL('../../', import.meta.url);
const seeds = await Promise.all(['official', 'local'].map(path =>
  readFile(new URL(`.unwrap-private/${path}/seed.json`, base), 'utf8').then(JSON.parse)));
const normalized = seeds.flat().flatMap(({ id, normalizedAnswer, cropKeys, originalKey }) =>
  [id, normalizedAnswer, originalKey, ...cropKeys]);
const rawManifests = await Promise.all(['official-input.json', 'demo-input.json'].map(path =>
  readFile(new URL(`.unwrap-private/${path}`, base), 'utf8').then(JSON.parse)));
const boardConfig = await readFile(new URL('.unwrap-private/official/full-board.env', base), 'utf8');
const privilegedEmail = /^UNWRAP_FULL_BOARD_EMAIL=(\S+)$/m.exec(boardConfig)?.[1];
assert.ok(privilegedEmail, 'Missing private full-board configuration');
const blocked = [
  ...normalized, privilegedEmail,
  ...rawManifests.flat().map(({ answer }) => answer),
  '/api/unwrap-demo', 'unwrap-demo-student', 'Nov 30 local demo', 'Sam (full board)',
  'normalizedAnswer', 'UNWRAP_FULL_BOARD_EMAIL', 'p_solve_order', 'unwrap_private.',
].map(x => x.toLowerCase());
let count = 0;
let scripts = 0;
let maps = 0;
for (const entry of await readdir(new URL('build/', base), { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const path = join(entry.parentPath, entry.name);
  const contents = (await readFile(path)).toString('latin1').toLowerCase();
  assert.ok(blocked.every(value => !contents.includes(value)), `Unexpected game fixture or server code in ${entry.name}`);
  if (entry.name.endsWith('.js')) scripts += 1;
  if (entry.name.endsWith('.js.map')) maps += 1;
  count += 1;
}
assert.ok(scripts > 0 && maps > 0, 'Build output is missing JavaScript or source maps');
console.log(`Checked ${count} production files, including source maps. No clue keys, answers, or demo code.`);
