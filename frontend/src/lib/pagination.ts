// Pagination côté client d'une liste déjà chargée.
// La page courante est bornée au nombre de pages : un filtre qui réduit la liste
// ne laisse jamais l'utilisateur sur une page vide.
import { useState } from 'react';

export function usePagination<T>(elements: T[], parPage: number) {
  const [page, setPage] = useState(1);
  const nbPages = Math.max(1, Math.ceil(elements.length / parPage));
  const courante = Math.min(page, nbPages);
  const debut = (courante - 1) * parPage;
  return {
    visibles: elements.slice(debut, debut + parPage),
    page: courante,
    nbPages,
    total: elements.length,
    debut,
    parPage,
    allerA: (p: number) => setPage(Math.min(Math.max(1, p), nbPages)),
  };
}
