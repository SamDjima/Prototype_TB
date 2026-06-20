import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { pool } from './db.js';
import { authRouter } from './routes/auth.js';
import { projetsRouter } from './routes/projets.js';
import { referenceRouter } from './routes/reference.js';
import { suiviRouter } from './routes/suivi.js';

const app = express();

app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(express.json());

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

// Gestion d'erreurs centralisée
app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[api] Erreur non gérée :', err);
  res.status(500).json({ error: 'Erreur interne du serveur.' });
});

app.listen(config.port, () => {
  console.log(`[api] AGADEV API démarrée sur http://localhost:${config.port} (${config.env})`);
});
