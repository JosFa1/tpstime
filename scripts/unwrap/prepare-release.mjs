import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { uuidPattern } from '../../supabase/functions/unwrap/handler.mjs';
import { createDatabase } from './local-db.mjs';

const base = new URL('../../.unwrap-private/', import.meta.url);
const official = JSON.parse(await readFile(new URL('official/seed.json', base), 'utf8'));
const demo = JSON.parse(await readFile(new URL('local/seed.json', base), 'utf8'));
const dates = [3, 4, 7, 8, 9, 10, 11, 14, 15, 16].map(day => `2026-12-${String(day).padStart(2, '0')}`);
assert.deepEqual(official.map(row => row.schoolDate), dates);
assert.equal(demo.schoolDate, '2026-11-30');

const keys = new Set();
for (const [folder, rows] of [['local', [demo]], ['official', official]]) {
  for (const row of rows) {
    assert.ok(uuidPattern.test(row.id));
    assert.match(row.normalizedAnswer, /^[a-z]+$/);
    assert.equal(row.cropKeys.length, 11);
    for (const [kind, names] of [['originals', [row.originalKey]], ['clues', row.cropKeys]]) {
      for (const name of names) {
        assert.ok(name.endsWith('.png') && uuidPattern.test(name.slice(0, -4)) && !keys.has(name));
        keys.add(name);
        const buf = await readFile(new URL(`${folder}/${kind}/${name}`, base));
        assert.equal(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
        const chunks = [];
        for (let at = 8; at < buf.length;) {
          chunks.push(buf.toString('ascii', at + 4, at + 8));
          at += 12 + buf.readUInt32BE(at);
          assert.ok(at <= buf.length);
        }
        assert.equal(chunks[0], 'IHDR');
        assert.equal(chunks.at(-1), 'IEND');
        assert.ok(chunks.slice(1, -1).every(type => type === 'IDAT') && chunks.length > 2);
        if (kind === 'clues') {
          assert.equal(buf.readUInt32BE(16), 640);
          assert.equal(buf.readUInt32BE(20), 640);
        }
      }
    }
  }
}

const values = official.map(({ id, schoolDate, normalizedAnswer, cropKeys }) =>
  `  ('${id}', '${schoolDate}', '${normalizedAnswer}', array[${cropKeys.map(key => `'${key}'`).join(',')}])`);
const sql = `begin;
insert into unwrap_private.puzzles (id, school_date, answer, crop_keys) values
${values.join(',\n')}
on conflict (id) do nothing;
commit;
`;

const db = await createDatabase();
try {
  await db.exec(sql);
  await db.exec(sql);
  const result = await db.query('select school_date::text as date from unwrap_private.puzzles order by school_date');
  assert.deepEqual(result.rows.map(row => row.date), dates);
} finally {
  await db.close();
}

await writeFile(new URL('official/preload.sql', base), sql);
console.log('Validated the ten official puzzles, 110 official crops, and 11 demo crops. Official preload is ready locally.');
