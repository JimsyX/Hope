import type { ModuleDefinition } from '@eco/core';
import { hasTag } from '../../blueprint.ts';
import { answerLabels } from '../../labels.ts';
import { MANIFESTS } from '../../manifests.ts';
import type { Blueprint } from '../../types.ts';

export interface TestCategory {
  name: string;
  checks: string[];
}

export interface TestsAPI {
  plan(bp: Blueprint): TestCategory[];
}

export function plan(bp: Blueprint): TestCategory[] {
  const t = (tag: string) => hasTag(bp, tag);
  const cats: TestCategory[] = [];
  const push = (name: string, checks: (string | false)[]) => {
    const c = checks.filter((x): x is string => !!x);
    if (c.length) cats.push({ name, checks: c });
  };

  push('Fonctionnel', [
    t('type:game') && 'Le jeu se termine sans blocage (début → fin)',
    t('type:game') && 'Sauvegarde et reprise de partie',
    t('app') && 'Chaque écran est accessible et revient en arrière correctement',
    t('data') && 'Créer, modifier, supprimer une fiche',
    t('auth') && 'Inscription, connexion, déconnexion, récupération de compte',
    t('payments') && 'Paiement réussi, refusé, remboursé (mode test)',
    t('offline') && 'Utilisation complète sans réseau, puis synchronisation',
    t('type:website') && 'Tous les liens fonctionnent',
    t('type:engine') && 'Scènes de démonstration rendues sans erreur',
    (t('type:music') || t('type:podcast')) && 'Écoute complète du master sans coupure',
    (t('type:video') || t('type:animation')) && 'Lecture complète de l’export final',
    'Le projet s’ouvre dans une version plus récente de Forge',
  ]);
  push('Audio', [
    (t('audio') || t('type:game')) && 'Aucune saturation (pics ≤ −1 dBTP)',
    t('type:podcast') && 'Volume homogène entre intervenants et épisodes',
    t('type:music') && 'Écoute sur casque, enceintes et téléphone',
  ]);
  push('Performance', [
    (t('realtime') || t('type:engine')) && 'Images par seconde stables sur l’appareil le moins puissant visé',
    t('vr') && '72 images par seconde minimum en VR',
    (t('app') || t('web')) && 'Premier affichage en moins de 2 secondes',
    t('type:model3d') && 'Nombre de polygones adapté à l’usage',
  ]);
  const platforms = answerLabels(bp, 'platforms');
  push('Compatibilité', [
    ...platforms.map((p) => `Test complet sur ${p}`),
    (t('web') || t('platform:web')) && 'Navigateurs : Chrome, Firefox, Safari',
    t('print') && 'Modèle étanche (manifold) avant impression',
  ]);
  push('Accessibilité', [
    (t('app') || t('web') || t('type:game')) && 'Contrastes suffisants et texte agrandissable',
    (t('app') || t('web')) && 'Navigation complète au clavier',
    (t('type:video') || t('subtitles')) && 'Sous-titres disponibles',
    t('type:game') && 'Commandes reconfigurables',
  ]);
  push('Sécurité', [
    t('auth') && 'Mots de passe jamais stockés en clair (ou passkeys)',
    t('personal-data') && 'Consentement recueilli et données exportables / supprimables',
    t('payments') && 'Aucune donnée de carte conservée par le projet',
    'Audit Forge Security sans alerte critique',
  ]);
  push('Réseau', [
    t('realtime-net') && 'Latence élevée simulée (200 ms) : expérience acceptable',
    t('realtime-net') && 'Déconnexion puis reconnexion sans perte',
    t('storage-cloud') && 'Conflits de synchronisation résolus',
  ]);
  push('Publication', bp.publishTargets.flatMap((p) => p.item.requirements.map((r) => `${p.item.name} : ${r}`)));
  return cats;
}

const definition: ModuleDefinition<TestsAPI> = {
  manifest: MANIFESTS.tests,
  setup: () => ({ plan }),
};

export default definition;
