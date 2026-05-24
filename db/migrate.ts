import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
loadEnv({ path: '.env' });
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const here = dirname(fileURLToPath(import.meta.url));

async function run() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set. Add it to cs2-backoffice-agent/.env.local.');
    process.exit(1);
  }

  const sqlFiles = readdirSync(here)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();

  if (sqlFiles.length === 0) {
    console.error('No migration files found in db/.');
    process.exit(1);
  }

  const client = new Client({ connectionString: url });
  await client.connect();

  for (const file of sqlFiles) {
    const sql = readFileSync(join(here, file), 'utf8');
    console.log(`applying ${file}`);
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`failed on ${file}:`, err);
      await client.end();
      process.exit(1);
    }
  }

  await client.end();
  console.log(`done. ${sqlFiles.length} migration(s) applied.`);
}

run();
