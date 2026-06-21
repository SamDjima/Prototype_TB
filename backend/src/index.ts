import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { pool } from './db.js';
import { authRouter } from './routes/auth.js';
import { projetsRouter } from './routes/projets.js';
import { referenceRouter } from './routes/reference.js';
import { suiviRouter } from './routes/suivi.js';
import { notificationsRouter } from './routes/notifications.js';
import { entitesRouter } from './routes/entites.js';
import { adminRouter } from './routes/admin.js';
import { usersRouter } from './routes/users.js';
import { referentielsRouter } from './routes/referentiels.js';
import { executerMoteurNotifications } from './notifications.js';
import { DOSSIER_LOGOS } from './upload.js';

const app = express();

app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json());

// Service statique des logos d'entités (les PDF NNO restent privés, hors statique).
app.use('/uploads/logos', express.static(DOSSIER_LOGOS));

// Santé / vérification connexion DB
app.get('/api/health', async (_req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok', db: 'up', env: config.env });
  } catch {
    res.status(503).json({ status: 'degraded', db: 'down' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/reference', referenceRouter);
app.use('/api/projets', projetsRouter);
app.use('/api/suivi', suiviRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/entites', entitesRouter);
app.use('/api/admin', adminRouter);
app.use('/api/users', usersRouter);
app.use('/api/referentiels', referentielsRouter);

// Gestion d'erreurs centralisée
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] Erreur non gérée :', err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

// Planificateur du moteur de notifications (rappels d'échéance de suivi).
function planifierNotifications(): void {
  let enCours = false;
  const tick = async (): Promise<void> => {
    if (enCours) return; // évite tout chevauchement de scans
    enCours = true;
    try {
      const creees = await executerMoteurNotifications();
      if (creees > 0) console.log(`[notif] ${creees} notification(s) créée(s).`);
    } catch (err) {
      console.error('[notif] Échec du scan d’échéances :', err);
    } finally {
      enCours = false;
    }
  };

  if (config.notif.runAuDemarrage) setTimeout(tick, 5_000);
  setInterval(tick, config.notif.intervalMs);
  console.log(`[notif] Planificateur actif (intervalle : ${config.notif.intervalMs} ms).`);
}

app.listen(config.port, () => {
  console.log(`[api] AGADEV API démarrée sur http://localhost:${config.port} (${config.env})`);
  planifierNotifications();
});
