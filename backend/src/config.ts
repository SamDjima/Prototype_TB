import 'dotenv/config';

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) {
    throw new Error(`Variable d'environnement manquante : ${name}`);
  }
  return v;
}

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  db: {
    host: required('PGHOST', 'localhost'),
    port: Number(process.env.PGPORT ?? 5432),
    user: required('PGUSER', 'postgres'),
    password: required('PGPASSWORD'),
    database: required('PGDATABASE', 'and_registre'),
  },
  jwt: {
    secret: required('JWT_SECRET', 'dev-secret-a-remplacer'),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '8h',
  },
  notif: {
    // Périodicité du scan d'échéances (défaut : 24 h).
    intervalMs: Number(process.env.NOTIF_INTERVAL_MS ?? 24 * 60 * 60 * 1000),
    // Exécuter un scan peu après le démarrage de l'API.
    runAuDemarrage: (process.env.NOTIF_RUN_ON_BOOT ?? 'true') !== 'false',
  },
};
