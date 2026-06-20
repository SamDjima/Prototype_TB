// =============================================================================
// Migration — exécute db/schema.sql sur la base configurée (PGDATABASE).
// Usage : npm run migrate
// La base doit déjà exister (voir npm run db:create).
// =============================================================================
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { pool } from './db.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const schemaPath = join(__dirname, '..', 'db', 'schema.sql');

async function migrate(): Promise<void> {
  try {
    const sql = await readFile(schemaPath, 'utf8');
    await pool.query(sql);
    console.log('[migrate] Schéma appliqué avec succès (9 tables, types, index, vues).');
  } catch (err) {
    console.error('[migrate] Échec de la migration :', err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

migrate();
