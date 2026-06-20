// =============================================================================
// Création de la base — connexion à la base « postgres » puis CREATE DATABASE.
// Usage : npm run db:create   (à lancer une seule fois)
// =============================================================================
import { Client } from 'pg';
import { config } from './config.js';

async function createDatabase(): Promise<void> {
  // On se connecte à la base d'administration « postgres ».
  const client = new Client({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: 'postgres',
  });
  try {
    await client.connect();
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      config.db.database,
    ]);
    if (rowCount) {
      console.log(`[db:create] La base « ${config.db.database} » existe déjà — rien à faire.`);
    } else {
      // CREATE DATABASE n'accepte pas de paramètre lié ; le nom vient de l'env (de confiance).
      await client.query(`CREATE DATABASE "${config.db.database}" ENCODING 'UTF8'`);
      console.log(`[db:create] Base « ${config.db.database} » créée.`);
    }
  } catch (err) {
    console.error('[db:create] Échec :', err);
    process.exitCode = 1;
  } finally {
    await client.end();
  }
}

createDatabase();
