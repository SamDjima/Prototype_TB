// Barre de pagination compacte (« 1–12 sur 30 » + boutons précédent / pages / suivant).
// Masquée lorsque la liste tient sur une seule page.
import { Icone } from './Icones';
import type { usePagination } from '../lib/pagination';
import { t } from '../i18n';

type Etat = Pick<ReturnType<typeof usePagination>, 'page' | 'nbPages' | 'total' | 'debut' | 'parPage' | 'allerA'>;

export function Pagination({ etat, libelle = 'élément(s)' }: { etat: Etat; libelle?: string }) {
  const { page, nbPages, total, debut, parPage, allerA } = etat;
  if (nbPages <= 1) return null;
  const fin = Math.min(debut + parPage, total);
  return (
    <nav className="pagination" aria-label={t('Pagination')}>
      <span className="pagination-info">{debut + 1}–{fin} sur {total} {libelle}</span>
      <div className="pagination-boutons">
        <button type="button" onClick={() => allerA(page - 1)} disabled={page === 1} aria-label={t('Page précédente')}>
          <Icone nom="chevronG" taille={14} />
        </button>
        {pagesAffichees(page, nbPages).map((p, i) => p === null
          ? <span key={`e${i}`} className="pagination-ellipse">…</span>
          : (
            <button type="button" key={p} onClick={() => allerA(p)} aria-current={p === page ? 'page' : undefined}
              className={p === page ? 'pagination-active' : undefined}>{p}</button>
          ))}
        <button type="button" onClick={() => allerA(page + 1)} disabled={page === nbPages} aria-label={t('Page suivante')}>
          <Icone nom="chevronD" taille={14} />
        </button>
      </div>
    </nav>
  );
}

// 1 … 4 5 6 … 12 : première, dernière et voisines de la page courante.
function pagesAffichees(page: number, nb: number): (number | null)[] {
  const res: (number | null)[] = [];
  for (let p = 1; p <= nb; p++) {
    if (p === 1 || p === nb || Math.abs(p - page) <= 1) res.push(p);
    else if (res[res.length - 1] !== null) res.push(null);
  }
  return res;
}
