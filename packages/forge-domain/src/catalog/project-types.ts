import type { ProjectType } from '../types.ts';

export const PROJECT_TYPES: ProjectType[] = [
  { id: 'music', name: 'Musique', icon: '🎵', tags: ['audio'], description: 'Composer, enregistrer, mixer et masteriser un morceau ou un album.' },
  { id: 'video', name: 'Vidéo', icon: '🎬', tags: ['video'], description: 'Monter un film, un clip, un tutoriel ou une vidéo courte.' },
  { id: 'model3d', name: 'Conception 3D', icon: '🧊', tags: ['3d'], description: 'Modéliser des objets, personnages ou décors en 3D.' },
  { id: 'game', name: 'Jeu vidéo', icon: '🎮', tags: ['interactive', 'realtime'], description: 'Créer un jeu 2D ou 3D, solo ou multijoueur.' },
  { id: 'engine', name: 'Moteur graphique', icon: '⚙️', tags: ['realtime', 'render'], description: 'Concevoir son propre moteur de rendu ou de jeu.' },
  { id: 'app-web', name: 'Application web', icon: '🌐', tags: ['app', 'web'], description: 'Une application utilisable dans le navigateur.' },
  { id: 'app-mobile', name: 'Application mobile', icon: '📱', tags: ['app', 'mobile'], description: 'Une application pour Android et iOS.' },
  { id: 'app-desktop', name: 'Application de bureau', icon: '🖥️', tags: ['app', 'desktop'], description: 'Un logiciel pour Windows, macOS ou Linux.' },
  { id: 'website', name: 'Site web', icon: '🧭', tags: ['web'], description: 'Site vitrine, portfolio, blog ou boutique.' },
  { id: 'animation', name: 'Animation 2D', icon: '✏️', tags: ['2d'], description: 'Animer des personnages, des logos ou des sprites.' },
  { id: 'podcast', name: 'Podcast / audio', icon: '🎙️', tags: ['audio'], description: 'Enregistrer, monter et diffuser un podcast.' },
];
