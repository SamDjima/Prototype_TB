import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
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
import { nnoRouter } from './routes/nno.js';
import { reddRouter } from './routes/redd.js';
import { exportsRouter } from './routes/exports.js';
import { bilanRouter } from './routes/bilan.js';
import { importRouter } from './routes/import.js';
import { verificationRouter } from './routes/verification.js';
import { executerMoteurNotifications } from './notifications.js';
import { smtpConfigure, traiterBoiteEnvoi } from './courriel.js';
import { rattraperArretes } from './semestre.js';
import { DOSSIER_LOGOS } from './upload.js';

const app = express();
// Adresse réelle du client derrière le proxy (Nginx sur l'hôte, réseau Docker privé) :
// utilisée par le plafond de requêtes de la vérification publique des NNO. Seuls les
// proxys locaux ou privés sont crus (le port de l'API n'est exposé que sur 127.0.0.1).
app.set('trust proxy', 'loopback, uniquelocal');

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
app.use('/api/nno', nnoRouter);
app.use('/api/redd', reddRouter);
app.use('/api/exports', exportsRouter);
app.use('/api/bilan', bilanRouter);
app.use('/api/import', importRouter);
app.use('/api/verification', verificationRouter);   // public : QR code des lettres de NNO

// Service du frontend SPA compilé en production (si STATIC_DIR est présent).
const staticDir = process.env.STATIC_DIR
  ? path.resolve(process.env.STATIC_DIR)
  : path.resolve(process.cwd(), '../frontend/dist');

if (fs.existsSync(path.join(staticDir, 'index.html'))) {
  app.use(express.static(staticDir));
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
      return next();
    }
    res.sendFile(path.join(staticDir, 'index.html'));
  });
}

// Gestion d'erreurs centralisée
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] Erreur non gérée :', err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

// Planificateur : arrêté semestriel (avec rattrapage) puis moteur de notifications.
// L'arrêté passe en premier : les alertes « dormant » s'appuient sur ses instantanés.
function planifierNotifications(): void {
  let enCours = false;
  const tick = async (): Promise<void> => {
    if (enCours) return; // évite tout chevauchement de scans
    enCours = true;
    try {
      for (const r of await rattraperArretes()) {
        console.log(`[arrete] ${r.semestre} : ${r.crees} instantané(s) figé(s).`);
      }
    } catch (err) {
      console.error('[arrete] Échec de l’arrêté semestriel :', err);
    }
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

  // Boîte d'envoi des e-mails (lot F) : traitée à intervalle court.
  const envoi = async (): Promise<void> => {
    try {
      const n = await traiterBoiteEnvoi();
      if (n > 0) console.log(`[email] ${n} e-mail(s) traité(s)${smtpConfigure() ? '' : ' (SMTP non configuré : conservés)'}.`);
    } catch (err) {
      console.error('[email] Échec du traitement de la boîte d’envoi :', err instanceof Error ? err.message : err);
    }
  };
  setTimeout(envoi, 8_000);
  setInterval(envoi, config.email.intervalMs);
  console.log(`[email] Boîte d'envoi active (SMTP ${smtpConfigure() ? 'configuré' : 'non configuré : aucun envoi réel'}).`);
}

app.listen(config.port, () => {
  console.log(`[api] AND API démarrée sur http://localhost:${config.port} (${config.env})`);
  planifierNotifications();
});
