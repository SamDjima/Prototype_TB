// Vérifie le dictionnaire anglais (lot D) : chaque texte littéral passé à t('…') dans
// src/ doit avoir une traduction dans src/i18n/en.ts. Les messages du serveur et les codes
// affichés via t(valeur) (statuts, catégories) y sont ajoutés à la main.
// Usage : npm run i18n:verifier   (code de sortie 1 s'il manque des traductions)
import ts from 'typescript';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const racine = fileURLToPath(new URL('../src/', import.meta.url));
const fichiers = [];
(function parcourir(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) parcourir(p);
    else if (/\.tsx?$/.test(f)) fichiers.push(p);
  }
})(racine);

const lire = (p) => ts.createSourceFile(p, readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, p.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const litteral = (n) => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n));

// Clés du dictionnaire
const traductions = new Set();
lire(join(racine, 'i18n', 'en.ts')).forEachChild(function v(n) {
  if (ts.isPropertyAssignment(n) && litteral(n.name)) traductions.add(n.name.text);
  ts.forEachChild(n, v);
});

// Textes de l'interface
const utilises = new Map();
for (const f of fichiers) {
  lire(f).forEachChild(function v(n) {
    if (ts.isCallExpression(n) && n.expression.getText() === 't' && litteral(n.arguments[0])) {
      const k = n.arguments[0].text;
      if (!utilises.has(k)) utilises.set(k, f.slice(racine.length));
    }
    ts.forEachChild(n, v);
  });
}

const manquants = [...utilises].filter(([k]) => !traductions.has(k));
console.log(`${utilises.size} textes d'interface, ${traductions.size} traductions.`);
if (manquants.length) {
  console.log(`\n${manquants.length} texte(s) sans traduction anglaise :`);
  for (const [k, f] of manquants) console.log(`  ${f} : ${JSON.stringify(k)}`);
  process.exit(1);
}
console.log('Toutes les chaînes de l’interface sont traduites.');
