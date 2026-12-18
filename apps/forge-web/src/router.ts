import { useSyncExternalStore } from 'react';

/** Routeur minimal par ancre (#/…) : liens partageables, aucune dépendance. */
export type Route =
  | { name: 'atelier' }
  | { name: 'nouveau' }
  | { name: 'projets' }
  | { name: 'projet'; id: string; tab?: string }
  | { name: 'mises-a-jour' }
  | { name: 'documentation'; page?: string }
  | { name: 'assistant' }
  | { name: 'controle' }
  | { name: 'synchronisation' }
  | { name: 'forge' };

export function parse(hash: string): Route {
  const [, a, b, c] = hash.replace(/^#/, '').split('/');
  switch (a) {
    case 'nouveau':
      return { name: 'nouveau' };
    case 'projets':
      return { name: 'projets' };
    case 'projet':
      return b ? { name: 'projet', id: decodeURIComponent(b), tab: c } : { name: 'projets' };
    case 'mises-a-jour':
      return { name: 'mises-a-jour' };
    case 'documentation':
      return { name: 'documentation', page: b ? decodeURIComponent(b) : undefined };
    case 'assistant':
      return { name: 'assistant' };
    case 'controle':
      return { name: 'controle' };
    case 'synchronisation':
      return { name: 'synchronisation' };
    case 'forge':
      return { name: 'forge' };
    default:
      return { name: 'atelier' };
  }
}

export function href(r: Route): string {
  switch (r.name) {
    case 'atelier':
      return '#/';
    case 'projet':
      return `#/projet/${encodeURIComponent(r.id)}${r.tab ? `/${r.tab}` : ''}`;
    case 'documentation':
      return `#/documentation${r.page ? `/${encodeURIComponent(r.page)}` : ''}`;
    default:
      return `#/${r.name}`;
  }
}

export const navigate = (r: Route) => {
  window.location.hash = href(r);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(
    (cb) => {
      window.addEventListener('hashchange', cb);
      return () => window.removeEventListener('hashchange', cb);
    },
    () => window.location.hash,
  );
  return parse(hash);
}
