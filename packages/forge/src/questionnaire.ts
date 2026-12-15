import type { Condition, QuestionnaireDefinition } from '@eco/core';
import { PROJECT_TYPES } from './catalog/index.ts';

const isType = (...types: string[]): Condition => ({ q: 'type', in: types });
const APPS = ['app-web', 'app-mobile', 'app-desktop'];
/** Complexité de départ de chaque type de projet. */
const BASE_COMPLEXITY: Partial<Record<string, number>> = { engine: 5, game: 3, 'app-mobile': 2, 'app-desktop': 2, 'app-web': 2, model3d: 2, animation: 2 };

/**
 * Questionnaire de démarrage de Forge.
 * Les réponses produisent des étiquettes (« audio », « network »…) et des scores
 * (« complexity »), que les règles transforment en outils et technologies.
 * Ce sont des données : on peut ajouter des questions sans toucher au code.
 */
export const FORGE_QUESTIONNAIRE: QuestionnaireDefinition = {
  id: 'forge.start',
  version: '1.0.0',
  title: 'Nouveau projet',
  description: 'Quelques questions pour que Forge choisisse les bons outils à votre place.',
  questions: [
    {
      id: 'type',
      section: 'Projet',
      text: 'Que voulez-vous créer ?',
      kind: 'single',
      options: PROJECT_TYPES.map((t) => ({
        value: t.id,
        label: t.name,
        icon: t.icon,
        description: t.description,
        tags: [`type:${t.id}`, ...t.tags],
        scores: { complexity: BASE_COMPLEXITY[t.id] ?? 1 },
      })),
    },
    {
      id: 'pitch',
      section: 'Projet',
      text: 'Décrivez votre idée en une phrase',
      help: 'Facultatif. Forge s’en sert pour rédiger la vision et la documentation.',
      kind: 'text',
      required: false,
    },
    {
      id: 'goal',
      section: 'Projet',
      text: 'Quel est l’objectif principal ?',
      kind: 'single',
      options: [
        { value: 'personal', label: 'Pour le plaisir', icon: '🌱', tags: ['goal:personal'] },
        { value: 'learning', label: 'Pour apprendre', icon: '📚', tags: ['goal:learning'] },
        { value: 'portfolio', label: 'Pour mon portfolio', icon: '🗂️', tags: ['goal:portfolio'] },
        { value: 'commercial', label: 'Pour le vendre / en vivre', icon: '💼', tags: ['goal:commercial'], scores: { complexity: 1 } },
        { value: 'community', label: 'Pour une communauté (libre)', icon: '🤝', tags: ['goal:community'] },
      ],
    },
    {
      id: 'experience',
      section: 'Projet',
      text: 'Quelle est votre expérience dans ce domaine ?',
      kind: 'single',
      options: [
        { value: 'beginner', label: 'Débutant', icon: '🐣', tags: ['level:beginner'] },
        { value: 'intermediate', label: 'Intermédiaire', icon: '🧗', tags: ['level:intermediate'] },
        { value: 'advanced', label: 'Avancé', icon: '🦅', tags: ['level:advanced'] },
      ],
    },

    // — Musique —
    {
      id: 'music_inputs',
      section: 'Musique',
      text: 'Comment allez-vous produire le son ?',
      kind: 'multi',
      when: isType('music'),
      options: [
        { value: 'synths', label: 'Instruments virtuels', icon: '🎛️', tags: ['synth'] },
        { value: 'samples', label: 'Échantillons / boucles', icon: '🔁', tags: ['samples'] },
        { value: 'voice', label: 'Enregistrer ma voix', icon: '🎤', tags: ['recording'] },
        { value: 'instruments', label: 'Enregistrer des instruments', icon: '🎸', tags: ['recording'] },
        { value: 'midi', label: 'Clavier MIDI', icon: '🎹', tags: ['midi'] },
      ],
    },
    {
      id: 'music_output',
      section: 'Musique',
      text: 'Que voulez-vous obtenir à la fin ?',
      kind: 'multi',
      when: isType('music'),
      options: [
        { value: 'master', label: 'Morceau final (master)', tags: ['audio-master'] },
        { value: 'stems', label: 'Pistes séparées (stems)', tags: ['audio-stems'] },
        { value: 'game-loop', label: 'Musique de jeu en boucle', tags: ['audio-loop'] },
      ],
    },

    // — Vidéo —
    {
      id: 'video_needs',
      section: 'Vidéo',
      text: 'De quoi aurez-vous besoin ?',
      kind: 'multi',
      when: isType('video'),
      options: [
        { value: 'edit', label: 'Montage', icon: '✂️', tags: ['video-edit'] },
        { value: 'effects', label: 'Effets et transitions', icon: '✨', tags: ['video-fx'], scores: { complexity: 1 } },
        { value: 'subtitles', label: 'Sous-titres', icon: '💬', tags: ['subtitles'] },
        { value: 'color', label: 'Étalonnage', icon: '🎨', tags: ['color-grading'] },
        { value: 'screen', label: 'Capture d’écran', icon: '🖥️', tags: ['recording'] },
        { value: 'motion', label: 'Animations / titres animés', icon: '🔤', tags: ['2d', 'animation'] },
      ],
    },

    // — 3D —
    {
      id: 'model_usage',
      section: '3D',
      text: 'À quoi serviront vos modèles 3D ?',
      kind: 'multi',
      when: isType('model3d'),
      options: [
        { value: 'game', label: 'Dans un jeu', icon: '🎮', tags: ['game-asset'] },
        { value: 'animation', label: 'Pour de l’animation', icon: '🎞️', tags: ['animation'] },
        { value: 'print', label: 'Impression 3D', icon: '🖨️', tags: ['print'] },
        { value: 'viz', label: 'Visualisation (produit, architecture)', icon: '🏠', tags: ['viz'] },
        { value: 'xr', label: 'Réalité virtuelle / augmentée', icon: '🥽', tags: ['vr'], scores: { complexity: 1 } },
      ],
    },

    // — Jeu —
    {
      id: 'game_dimension',
      section: 'Jeu',
      text: 'Votre jeu sera en…',
      kind: 'single',
      when: isType('game'),
      options: [
        { value: '2d', label: '2D', icon: '🟦', tags: ['2d'] },
        { value: '3d', label: '3D', icon: '🧊', tags: ['3d'], scores: { complexity: 2 } },
      ],
    },
    {
      id: 'game_genre',
      section: 'Jeu',
      text: 'Quel genre ?',
      kind: 'single',
      when: isType('game'),
      options: [
        { value: 'platformer', label: 'Plateforme', tags: ['physics'] },
        { value: 'adventure', label: 'Aventure / RPG', tags: ['narrative', 'data'], scores: { complexity: 1 } },
        { value: 'puzzle', label: 'Réflexion / puzzle' },
        { value: 'racing', label: 'Course', tags: ['physics'] },
        { value: 'shooter', label: 'Action / tir', tags: ['physics'] },
        { value: 'simulation', label: 'Simulation / gestion', tags: ['data'], scores: { complexity: 1 } },
        { value: 'narrative', label: 'Narratif / visual novel', tags: ['narrative'] },
      ],
    },
    {
      id: 'multiplayer',
      section: 'Jeu',
      text: 'Le jeu est-il multijoueur en ligne ?',
      kind: 'boolean',
      when: isType('game'),
      tagsIfTrue: ['network', 'realtime-net'],
    },

    // — Moteur graphique —
    {
      id: 'engine_target',
      section: 'Moteur',
      text: 'Quel type de rendu visez-vous ?',
      kind: 'single',
      when: isType('engine'),
      options: [
        { value: '2d', label: '2D rapide', tags: ['2d'] },
        { value: 'realtime-3d', label: '3D temps réel', tags: ['3d'] },
        { value: 'pathtracing', label: 'Rendu photoréaliste (lancer de rayons)', tags: ['3d', 'pathtracing'], scores: { complexity: 2 } },
      ],
    },
    {
      id: 'engine_features',
      section: 'Moteur',
      text: 'Quelles fonctions le moteur doit-il offrir ?',
      kind: 'multi',
      when: isType('engine'),
      options: [
        { value: 'lighting', label: 'Éclairage dynamique et ombres', tags: ['lighting'] },
        { value: 'postfx', label: 'Post-traitement (flou, bloom…)', tags: ['postfx'] },
        { value: 'particles', label: 'Particules', tags: ['particles'] },
        { value: 'physics', label: 'Physique', tags: ['physics'] },
        { value: 'editor', label: 'Éditeur intégré', tags: ['editor'], scores: { complexity: 2 } },
        { value: 'shaders', label: 'Effets personnalisés', tags: ['shaders'] },
      ],
    },

    // — Applications et sites —
    {
      id: 'site_kind',
      section: 'Site',
      text: 'Quel genre de site ?',
      kind: 'single',
      when: isType('website'),
      options: [
        { value: 'showcase', label: 'Vitrine' },
        { value: 'portfolio', label: 'Portfolio' },
        { value: 'blog', label: 'Blog', tags: ['data'] },
        { value: 'shop', label: 'Boutique', tags: ['payments', 'data'], scores: { complexity: 2 } },
        { value: 'docs', label: 'Documentation' },
      ],
    },
    {
      id: 'app_features',
      section: 'Fonctions',
      text: 'De quelles fonctions avez-vous besoin ?',
      kind: 'multi',
      required: false,
      when: isType(...APPS, 'website'),
      options: [
        { value: 'accounts', label: 'Comptes utilisateurs', icon: '👤', tags: ['auth', 'personal-data'], scores: { complexity: 1 } },
        { value: 'payments', label: 'Paiements', icon: '💳', tags: ['payments'], scores: { complexity: 1 } },
        { value: 'offline', label: 'Fonctionne hors ligne', icon: '📴', tags: ['offline'] },
        { value: 'notifications', label: 'Notifications', icon: '🔔', tags: ['notifications'] },
        { value: 'realtime', label: 'Temps réel (chat, collaboration)', icon: '⚡', tags: ['network', 'realtime-net'], scores: { complexity: 2 } },
        { value: 'data', label: 'Listes, fiches, tableaux', icon: '🗃️', tags: ['data'] },
        { value: 'media', label: 'Envoi de photos / vidéos', icon: '🖼️', tags: ['media-upload', 'personal-data'] },
        { value: 'map', label: 'Carte / géolocalisation', icon: '🗺️', tags: ['map', 'personal-data'] },
      ],
    },

    // — Animation —
    {
      id: 'anim_output',
      section: 'Animation',
      text: 'Où sera utilisée l’animation ?',
      kind: 'single',
      when: isType('animation'),
      options: [
        { value: 'video', label: 'Dans une vidéo', tags: ['video'] },
        { value: 'web', label: 'Sur un site ou une app', tags: ['web'] },
        { value: 'game', label: 'Sprites pour un jeu', tags: ['game-asset'] },
      ],
    },

    // — Podcast —
    {
      id: 'podcast_format',
      section: 'Podcast',
      text: 'Quel format d’émission ?',
      kind: 'single',
      when: isType('podcast'),
      options: [
        { value: 'solo', label: 'Seul au micro', tags: ['recording'] },
        { value: 'studio', label: 'Plusieurs personnes, même pièce', tags: ['recording'] },
        { value: 'remote', label: 'Invités à distance', tags: ['recording', 'network', 'remote-call'] },
      ],
    },

    // — Plateformes —
    {
      id: 'platforms',
      section: 'Diffusion',
      text: 'Sur quels appareils doit-il fonctionner ?',
      kind: 'multi',
      when: isType('game', 'engine', ...APPS),
      options: [
        { value: 'web', label: 'Navigateur', icon: '🌐', tags: ['platform:web'] },
        { value: 'android', label: 'Android', icon: '🤖', tags: ['platform:android', 'mobile'] },
        { value: 'ios', label: 'iPhone / iPad', icon: '🍎', tags: ['platform:ios', 'mobile'] },
        { value: 'windows', label: 'Windows', icon: '🪟', tags: ['platform:windows', 'desktop'] },
        { value: 'macos', label: 'macOS', icon: '💻', tags: ['platform:macos', 'desktop'] },
        { value: 'linux', label: 'Linux', icon: '🐧', tags: ['platform:linux', 'desktop'] },
        { value: 'vr', label: 'Casque VR', icon: '🥽', tags: ['vr'], scores: { complexity: 1 } },
      ],
    },
    {
      id: 'data_storage',
      section: 'Diffusion',
      text: 'Où seront gardées les données des utilisateurs ?',
      help: 'Fiches, préférences, sauvegardes de partie…',
      kind: 'single',
      when: { any: [isType(...APPS, 'game'), { tag: 'data' }, { tag: 'auth' }] },
      options: [
        { value: 'none', label: 'Aucune donnée à garder' },
        { value: 'device', label: 'Sur l’appareil', tags: ['storage-local'] },
        { value: 'cloud', label: 'En ligne, synchronisées', tags: ['storage-cloud', 'network', 'personal-data'], scores: { complexity: 1 } },
      ],
    },
    {
      id: 'audience',
      section: 'Diffusion',
      text: 'Pour combien de personnes ?',
      kind: 'single',
      options: [
        { value: 'me', label: 'Moi seulement', scores: { reach: 0 } },
        { value: 'friends', label: 'Mes proches (< 100)', scores: { reach: 1 } },
        { value: 'community', label: 'Une communauté (< 10 000)', scores: { reach: 2 } },
        { value: 'public', label: 'Le grand public', tags: ['scale'], scores: { reach: 3, complexity: 1 } },
      ],
    },
    {
      id: 'publish',
      section: 'Diffusion',
      text: 'Voulez-vous publier le projet ?',
      kind: 'boolean',
      when: { not: { q: 'audience', eq: 'me' } },
      tagsIfTrue: ['publish'],
    },

    // — Organisation —
    {
      id: 'team',
      section: 'Organisation',
      text: 'Travaillez-vous seul ou en équipe ?',
      kind: 'single',
      options: [
        { value: 'solo', label: 'Seul', icon: '🧑' },
        { value: 'small', label: 'Petite équipe (2–5)', icon: '👥', tags: ['team'] },
        { value: 'large', label: 'Équipe (6 et plus)', icon: '🏢', tags: ['team', 'team-large'], scores: { complexity: 1 } },
      ],
    },
    {
      id: 'budget',
      section: 'Organisation',
      text: 'Quel budget pour des services externes ?',
      kind: 'single',
      options: [
        { value: 'free', label: 'Gratuit uniquement', tags: ['budget:free'] },
        { value: 'small', label: 'Petit budget', tags: ['budget:small'] },
        { value: 'open', label: 'Pas de contrainte', tags: ['budget:open'] },
      ],
    },
    {
      id: 'timeline',
      section: 'Organisation',
      text: 'En combien de temps aimeriez-vous un premier résultat ?',
      kind: 'single',
      options: [
        { value: 'weekend', label: 'Un week-end', scores: { time: 1 } },
        { value: 'month', label: 'Un mois', scores: { time: 4 } },
        { value: 'quarter', label: 'Trois mois', scores: { time: 12 } },
        { value: 'long', label: 'Plus longtemps', scores: { time: 26 } },
      ],
    },
  ],
};
