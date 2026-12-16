import type { ModuleDefinition } from '@eco/core';
import { hasTag } from '../../blueprint.ts';
import { answerLabel, answerLabels, humanList } from '../../labels.ts';
import { MANIFESTS } from '../../manifests.ts';
import { FORGE_MODULES, type Blueprint } from '../../types.ts';
import type { ForgeCoreAPI } from '../core.ts';

export interface Vision {
  title: string;
  pitch: string;
  audience: string;
  goals: string[];
  pillars: string[];
  platforms: string[];
  successCriteria: string[];
}

export interface VisionAPI {
  envision(name: string, bp: Blueprint): Vision;
}

const GOALS: Record<string, string[]> = {
  personal: ['Prendre plaisir à créer', 'Aller au bout d’une première version'],
  learning: ['Apprendre les bases du domaine', 'Comprendre chaque étape grâce aux explications de Forge'],
  portfolio: ['Montrer un savoir-faire', 'Obtenir un résultat soigné et présentable'],
  commercial: ['Atteindre un public payant', 'Construire une base fiable et maintenable'],
  community: ['Partager librement', 'Faciliter les contributions'],
};

const PILLARS: Partial<Record<Blueprint['projectType'], string[]>> = {
  music: ['Son', 'Émotion', 'Mixage clair'],
  podcast: ['Voix claire', 'Rythme', 'Régularité de diffusion'],
  video: ['Narration', 'Rythme du montage', 'Qualité d’image'],
  animation: ['Mouvement', 'Lisibilité', 'Style'],
  model3d: ['Formes', 'Matériaux', 'Optimisation'],
  game: ['Plaisir de jeu', 'Prise en main', 'Ambiance'],
  engine: ['Performance', 'Modularité', 'Outils pour créateurs'],
  'app-web': ['Simplicité', 'Rapidité', 'Accessibilité'],
  'app-mobile': ['Simplicité', 'Rapidité', 'Confort tactile'],
  'app-desktop': ['Efficacité', 'Stabilité', 'Raccourcis'],
  website: ['Message clair', 'Rapidité', 'Référencement'],
};

const AUDIENCE: Record<string, string> = {
  me: 'Usage personnel',
  friends: 'Cercle proche',
  community: 'Une communauté ciblée',
  public: 'Grand public',
};

const definition: ModuleDefinition<VisionAPI> = {
  manifest: MANIFESTS.vision,
  setup(ctx) {
    const core = ctx.use<ForgeCoreAPI>(FORGE_MODULES.core);
    return {
      envision(name, bp) {
        const type = core.catalogs.projectTypes.get(bp.projectType);
        const typeName = type?.name.toLowerCase() ?? 'projet';
        const pitch =
          (typeof bp.answers.pitch === 'string' && bp.answers.pitch.trim()) ||
          `${name} est un projet de ${typeName} ${hasTag(bp, 'publish') ? 'destiné à être publié' : 'créé'} avec Forge, sans écrire de code.`;
        const platforms = answerLabels(bp, 'platforms');
        const features = answerLabels(bp, 'app_features');
        const criteria = ['Une première version utilisable', 'Chaque étape documentée et versionnée'];
        if (hasTag(bp, 'publish')) criteria.push(`Publication sur ${humanList(bp.publishTargets.map((t) => t.item.name)) || 'la plateforme choisie'}`);
        if (features.length) criteria.push(`Fonctions clés opérationnelles : ${humanList(features)}`);
        if (hasTag(bp, 'level:beginner')) criteria.push('Comprendre comment le projet est construit');
        return {
          title: name,
          pitch,
          audience: AUDIENCE[String(bp.answers.audience)] ?? 'À préciser',
          goals: GOALS[String(bp.answers.goal)] ?? ['Réaliser le projet'],
          pillars: PILLARS[bp.projectType] ?? ['Qualité', 'Simplicité'],
          platforms: platforms.length ? platforms : [answerLabel(bp, 'type') ?? 'Forge'],
          successCriteria: criteria,
        };
      },
    };
  },
};

export default definition;
