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
  // E-mails (lot F) : sans SMTP_HOST, aucun envoi réel ; les e-mails restent dans la boîte
  // d'envoi (Administration). Les identifiants SMTP ne vont JAMAIS dans le code : .env seulement.
  email: {
    smtpHost: process.env.SMTP_HOST?.trim() || null,
    smtpPort: Number(process.env.SMTP_PORT ?? 587),
    smtpSecure: (process.env.SMTP_SECURE ?? 'false') === 'true',   // true pour le port 465
    smtpUser: process.env.SMTP_USER?.trim() || null,
    smtpPass: process.env.SMTP_PASS ?? null,
    expediteur: process.env.SMTP_FROM?.trim() || 'AND — Registre climat <no-reply@localhost>',
    // Adresse publique de la plateforme, pour les liens des e-mails.
    appUrl: (process.env.APP_URL?.trim() || 'http://localhost:4000').replace(/\/+$/, ''),
    // Périodicité de traitement de la boîte d'envoi (défaut : 1 min).
    intervalMs: Number(process.env.EMAIL_INTERVAL_MS ?? 60 * 1000),
  },
};
