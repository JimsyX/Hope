import { useState } from 'react';
import { Markdown } from '../components/Markdown.tsx';
import { Card, Empty } from '../components/ui.tsx';
import { forge, useForgeTick } from '../forge.ts';
import { href } from '../router.ts';

const SECTIONS = ['Concepts', 'Modules', 'Forge AI'] as const;

export default function Docs({ page }: { page?: string }) {
  useForgeTick();
  const docs = forge.documentation();
  const [query, setQuery] = useState('');
  const pages = query.trim() ? docs.search(query) : docs.all();
  const current = page ? docs.get(page) : docs.all()[0];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Documentation</h1>
          <p className="lead">Générée à partir des modules installés : elle suit leurs mises à jour.</p>
        </div>
      </header>
      <div className="docs">
        <aside>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Rechercher…" aria-label="Rechercher dans la documentation" />
          {SECTIONS.map((s) => {
            const items = pages.filter((p) => p.section === s);
            if (!items.length) return null;
            return (
              <nav key={s} aria-label={s}>
                <h4>{s}</h4>
                {items.map((p) => <a key={p.id} href={href({ name: 'documentation', page: p.id })} className={p.id === current?.id ? 'active' : undefined}>{p.name}</a>)}
              </nav>
            );
          })}
          {!pages.length && <Empty>Aucun résultat.</Empty>}
        </aside>
        {current ? <Card title={current.name}><Markdown source={current.body} /></Card> : <Empty>Page introuvable.</Empty>}
      </div>
    </div>
  );
}
