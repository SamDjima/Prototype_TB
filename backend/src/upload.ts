// =============================================================================
// Upload de fichiers (stockage disque local via multer).
// - Logos d'entités : PNG/JPG ≤ 2 Mo, servis en statique (/uploads/logos).
// - Lettres NNO : PDF, NON servies en statique (route protégée nno:manage).
// =============================================================================
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';

const RACINE = path.resolve(process.cwd(), 'uploads');
export const DOSSIER_LOGOS = path.join(RACINE, 'logos');
export const DOSSIER_NNO = path.join(RACINE, 'nno');
for (const d of [DOSSIER_LOGOS, DOSSIER_NNO]) fs.mkdirSync(d, { recursive: true });

function nomFichier(originalname: string): string {
  const ext = path.extname(originalname).toLowerCase();
  const base = path
    .basename(originalname, ext)
    .replace(/[^a-z0-9_-]/gi, '_')
    .slice(0, 40);
  return `${base}-${Date.now()}${ext}`;
}

function stockageDisque(dossier: string) {
  return multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, dossier),
    filename: (_req, file, cb) => cb(null, nomFichier(file.originalname)),
  });
}

// Logos : PNG/JPG, 2 Mo max.
export const uploadLogo = multer({
  storage: stockageDisque(DOSSIER_LOGOS),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/png', 'image/jpeg'].includes(file.mimetype)) cb(null, true);
    else cb(new Error('Format de logo invalide : PNG ou JPG uniquement.'));
  },
});

// Lettres NNO : PDF, 10 Mo max.
export const uploadNno = multer({
  storage: stockageDisque(DOSSIER_NNO),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (file.mimetype === 'application/pdf') cb(null, true);
    else cb(new Error('Format de lettre NNO invalide : PDF uniquement.'));
  },
});

// Contrôle du type RÉEL d'un fichier téléversé (signature %PDF-), pas seulement l'extension.
export async function estPdf(chemin: string): Promise<boolean> {
  const entete = Buffer.alloc(5);
  const fd = await fs.promises.open(chemin, 'r');
  try {
    await fd.read(entete, 0, 5, 0);
  } finally {
    await fd.close();
  }
  return entete.toString('latin1') === '%PDF-';
}

// Supprime un PDF NNO (nom seul, jamais de chemin fourni par le client).
export function supprimerPdfNno(nom: unknown): void {
  if (typeof nom !== 'string' || !nom) return;
  fs.promises.unlink(path.join(DOSSIER_NNO, path.basename(nom))).catch(() => {});
}

// URL publique d'un logo (servie en statique par /uploads/logos).
export const urlLogo = (filename: string): string => `/uploads/logos/${filename}`;
