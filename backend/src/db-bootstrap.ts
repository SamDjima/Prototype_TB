// =============================================================================
// Bootstrap Docker — attend PostgreSQL et vérifie si le schéma est initialisé.
// Code de sortie :
//   0  -> base déjà initialisée (table public.utilisateurs présente)
//   10 -> base vide, migration + seed requis
//   1  -> échec de connexion après tentatives
// =============================================================================
import { pool } from './db.js';

const MAX_ESSAIS = 20;
const DELAI_MS = 2000;

async function attendreEtVerifier(): Promise<number> {
  for (let i = 1; i <= MAX_ESSAIS; i++) {
    try {
      const { rows } = await pool.query<{ tbl: string | null }>(
        "SELECT to_regclass('public.utilisateurs') AS tbl",
      );
      if (rows[0]?.tbl) {
        console.log('[bootstrap] Base de données déjà initialisée.');
        return 0;
      }
      console.log('[bootstrap] Base vide détectée — initialisation requise.');
      return 10;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`[bootstrap] Attente PostgreSQL (${i}/${MAX_ESSAIS}) : ${msg}`);
      await new Promise((r) => setTimeout(r, DELAI_MS));
    }
  }
  console.error('[bootstrap] Impossible de joindre PostgreSQL.');
  return 1;
}

attendreEtVerifier()
  .then(async (code) => {
    await pool.end();
    process.exit(code);
  })
  .catch(async (err) => {
    console.error('[bootstrap] Erreur :', err);
    await pool.end();
    process.exit(1);
  });
