import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createGameHandler } from '../../supabase/functions/unwrap/handler.mjs';
import { createDatabase, executeGame, seedPuzzle, setScheduleTime } from './local-db.mjs';

const dir = new URL('../../.unwrap-private/local/', import.meta.url);
const students = {
  'demo-a': { id: 'b5123f71-42be-4357-86b8-9ebd5835a101', firstName: 'Avery', fullBoard: false },
  'demo-b': { id: 'b5123f71-42be-4357-86b8-9ebd5835a102', firstName: 'Sam', fullBoard: true },
};

export async function createDemoHandler(root) {
  if (process.env.NODE_ENV !== 'development' || process.env.REACT_APP_PREVIEW_DEMO !== 'true') {
    throw new Error('The demo requires localhost development.');
  }
  const seed = JSON.parse(await readFile(new URL('seed.json', dir), 'utf8'));
  const db = await createDatabase(fileURLToPath(new URL('db', dir)));
  try {
    await setScheduleTime(db, `${seed.schoolDate}T13:00:00Z`);
    await seedPuzzle(db, seed);
    for (const { id } of Object.values(students)) {
      await db.query('insert into auth.users values ($1) on conflict do nothing', [id]);
    }
  } catch (error) {
    await db.close();
    throw error;
  }
  return (request) => {
    return createGameHandler({
      root, origins: [new URL(request.url).origin],
      authenticate: (token) => Object.hasOwn(students, token) ? students[token] : null,
      rpc: (args) => executeGame(db, args),
      image: (key) => readFile(new URL(`clues/${key}`, dir)),
    })(request);
  };
}
