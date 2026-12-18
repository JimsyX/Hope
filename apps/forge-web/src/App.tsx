import { lazy, Suspense, useEffect, useState } from 'react';
import { ApprovalDialog } from './components/ApprovalDialog.tsx';
import { useControl } from './control.ts';
import { forge, startForge } from './forge.ts';
import { isDesktop, loadDesktop } from './platform.ts';
import { href, useRoute, type Route } from './router.ts';
import Atelier from './views/Atelier.tsx';

// Les vues secondaires sont chargées à la demande.
const NewProject = lazy(() => import('./views/NewProject.tsx'));
const Projects = lazy(() => import('./views/Projects.tsx'));
const ProjectView = lazy(() => import('./views/ProjectView.tsx'));
const Updates = lazy(() => import('./views/Updates.tsx'));
const Docs = lazy(() => import('./views/Docs.tsx'));
const Assistant = lazy(() => import('./views/Assistant.tsx'));
const ControlView = lazy(() => import('./views/Control.tsx'));
const SyncView = lazy(() => import('./views/Sync.tsx'));
const SelfForge = lazy(() => import('./views/SelfForge.tsx'));

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: { name: 'atelier' }, label: 'Atelier', icon: '🔥' },
  { route: { name: 'nouveau' }, label: 'Nouveau projet', icon: '✨' },
  { route: { name: 'projets' }, label: 'Projets', icon: '🗂️' },
  { route: { name: 'assistant' }, label: 'Forge AI', icon: '🧠' },
  { route: { name: 'mises-a-jour' }, label: 'Mises à jour', icon: '🔄' },
  { route: { name: 'synchronisation' }, label: 'Synchronisation', icon: '📲' },
  { route: { name: 'forge' }, label: 'Améliorer Forge', icon: '🛠️' },
  { route: { name: 'controle' }, label: 'Contrôle', icon: '🛡️' },
  { route: { name: 'documentation' }, label: 'Documentation', icon: '📖' },
];

export default function App() {
  const route = useRoute();
  const { pending } = useControl();
  const [status, setStatus] = useState<'loading' | 'ready' | string>('loading');

  useEffect(() => {
    startForge().then(
      () => {
        setStatus('ready');
        if (isDesktop) {
          const modules = forge.kernel.registry.list((m) => m.apps?.includes('forge') ?? false);
          void loadDesktop().then((d) => d.reportReady({ modules: { active: modules.filter((m) => m.status === 'active').length, total: modules.length } }));
        }
      },
      (e: unknown) => setStatus(e instanceof Error ? e.message : String(e)),
    );
  }, []);

  const active = (r: Route) => r.name === route.name || (r.name === 'projets' && route.name === 'projet');

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/">
          <img src="/favicon.svg" alt="" width={32} height={32} />
          <span>
            <strong>Forge</strong>
            <small>Créer sans coder</small>
          </span>
        </a>
        <nav aria-label="Navigation principale">
          {NAV.map((n) => (
            <a key={n.label} href={href(n.route)} className={active(n.route) ? 'active' : undefined} aria-current={active(n.route) ? 'page' : undefined}>
              <span aria-hidden>{n.icon}</span>
              {n.label}
              {n.route.name === 'controle' && pending.length > 0 && (
                <span className="nav-count" aria-label={`${pending.length} demande(s) en attente`}>{pending.length}</span>
              )}
            </a>
          ))}
        </nav>
        <footer className="eco">
          <span className="eco-item eco-on">Forge</span>
          <span className="eco-item" title="Bien-être — application existante, branchement au cerveau à venir">Hope</span>
          <span className="eco-item" title="Divertissement et jeux — à venir">Boreal</span>
        </footer>
      </aside>

      <main className="content">
        {status === 'loading' && <p className="empty">Démarrage du cerveau…</p>}
        {status !== 'loading' && status !== 'ready' && <p className="error">Forge n’a pas pu démarrer : {status}</p>}
        {status === 'ready' && (
          <Suspense fallback={<p className="empty">Chargement…</p>}>
            {route.name === 'atelier' && <Atelier />}
            {route.name === 'nouveau' && <NewProject />}
            {route.name === 'projets' && <Projects />}
            {route.name === 'projet' && <ProjectView id={route.id} tab={route.tab} />}
            {route.name === 'mises-a-jour' && <Updates />}
            {route.name === 'documentation' && <Docs page={route.page} />}
            {route.name === 'assistant' && <Assistant />}
            {route.name === 'controle' && <ControlView />}
            {route.name === 'synchronisation' && <SyncView />}
            {route.name === 'forge' && <SelfForge />}
          </Suspense>
        )}
      </main>
      <ApprovalDialog />
    </div>
  );
}
