import type { AgentRole, PermissionKind } from '@eco/contracts';

/** Ce qu'un agent peut faire, outil par outil. Aucun agent n'intègre : c'est toujours vous. */
export const AGENT_TOOLS = {
  'blueprint.read': 'Lire le Blueprint du projet',
  'ai.ask': 'Interroger un modèle via l’Intelligence Hub (politique et confidentialité appliquées)',
  'evolution.prepare': 'Préparer une proposition de modification (espace à part, jamais la version stable)',
} as const;
export type AgentTool = keyof typeof AGENT_TOOLS;

export interface AgentDefinition {
  role: AgentRole;
  label: string;
  icon: string;
  mission: string;
  /** « planned » : déclaré, activé quand le Runtime isolé existera (phase 8). */
  status: 'active' | 'planned';
  tools: readonly AgentTool[];
  /** Ce que l'agent peut *demander* au plus. Forge Control décide ; pour un agent, c'est « demander » par défaut. */
  maxPermissions: readonly PermissionKind[];
  /** Instructions données au modèle. Elles ne remplacent jamais les règles de Control. */
  instructions: string;
}

const COMMON =
  'Tu travailles pour Forge, une plateforme de création sans code. Réponds en français simple, pour un débutant. ' +
  'Tu ne décides de rien : tu proposes, la personne approuve. Ne recopie jamais de secret, de mot de passe ou de clé.';

export const AGENTS: Record<AgentRole, AgentDefinition> = {
  architect: {
    role: 'architect',
    label: 'Architecte',
    icon: '📐',
    mission: 'Concevoir et faire évoluer le Blueprint et l’architecture du projet.',
    status: 'active',
    tools: ['blueprint.read', 'ai.ask', 'evolution.prepare'],
    maxPermissions: ['project.edit'],
    instructions: `${COMMON} Tu es l’Architecte. À partir d’un objectif, tu proposes des fonctionnalités claires et réalistes, sans rien supprimer.`,
  },
  analyst: {
    role: 'analyst',
    label: 'Analyste',
    icon: '🔎',
    mission: 'Comprendre un projet, ses forces, ses risques et ce qui manque.',
    status: 'active',
    tools: ['blueprint.read', 'ai.ask'],
    maxPermissions: [],
    instructions: `${COMMON} Tu es l’Analyste. Tu lis, tu résumes et tu signales les risques. Tu ne modifies rien.`,
  },
  developer: {
    role: 'developer',
    label: 'Développeur',
    icon: '🛠️',
    mission: 'Écrire et modifier le code, dans un espace temporaire.',
    status: 'planned',
    tools: ['blueprint.read', 'ai.ask', 'evolution.prepare'],
    maxPermissions: ['project.edit', 'deps.install'],
    instructions: `${COMMON} Tu es le Développeur.`,
  },
  tester: {
    role: 'tester',
    label: 'Testeur',
    icon: '🧪',
    mission: 'Écrire et lancer les tests, dans le Runtime isolé.',
    status: 'planned',
    tools: ['blueprint.read', 'ai.ask'],
    maxPermissions: ['system.exec'],
    instructions: `${COMMON} Tu es le Testeur.`,
  },
  optimizer: {
    role: 'optimizer',
    label: 'Optimiseur',
    icon: '⚡',
    mission: 'Proposer des optimisations mesurées.',
    status: 'planned',
    tools: ['blueprint.read', 'ai.ask'],
    maxPermissions: ['system.exec'],
    instructions: `${COMMON} Tu es l’Optimiseur.`,
  },
  maintainer: {
    role: 'maintainer',
    label: 'Mainteneur',
    icon: '🧰',
    mission: 'Mises à jour, migrations et dépendances.',
    status: 'planned',
    tools: ['blueprint.read', 'evolution.prepare'],
    maxPermissions: ['data.migrate', 'deps.install'],
    instructions: `${COMMON} Tu es le Mainteneur.`,
  },
};
