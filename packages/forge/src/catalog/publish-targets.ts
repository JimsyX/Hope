import type { PublishTarget } from '../types.ts';

export const PUBLISH_TARGETS: PublishTarget[] = [
  { id: 'web-link', name: 'Lien web', icon: '🔗', tags: ['web'], external: false, requirements: ['Hébergement statique', 'Nom de domaine (optionnel)'], description: 'Accessible par un simple lien.' },
  { id: 'pwa', name: 'Application installable (PWA)', icon: '📲', tags: ['web', 'mobile'], external: false, requirements: ['Icônes de l’application', 'Fonctionnement hors ligne', 'HTTPS'], description: 'S’installe depuis le navigateur, sans store.' },
  { id: 'play-store', name: 'Google Play', icon: '🤖', tags: ['android'], external: true, requirements: ['Compte développeur Google Play (frais d’inscription)', 'Politique de confidentialité', 'Captures d’écran', 'Classification du contenu'], description: 'Store Android.' },
  { id: 'app-store', name: 'App Store', icon: '🍎', tags: ['ios'], external: true, requirements: ['Compte Apple Developer (abonnement annuel)', 'Politique de confidentialité', 'Captures d’écran', 'Revue Apple'], description: 'Store iOS / iPadOS.' },
  { id: 'pc-stores', name: 'Stores PC (itch.io, Steam…)', icon: '🕹️', tags: ['desktop', 'game'], external: true, requirements: ['Compte sur la plateforme', 'Page du jeu (visuels, description)', 'Frais selon la plateforme'], description: 'Distribution de jeux et logiciels PC.' },
  { id: 'download', name: 'Fichier téléchargeable', icon: '💾', tags: ['desktop', 'file'], external: false, requirements: ['Installateur signé (recommandé)'], description: 'Installateur ou archive à partager.' },
  { id: 'video-platforms', name: 'Plateformes vidéo', icon: '📺', tags: ['video'], external: true, requirements: ['Compte sur la plateforme', 'Miniature', 'Droits sur la musique et les images'], description: 'YouTube, Vimeo, réseaux sociaux…' },
  { id: 'audio-platforms', name: 'Plateformes audio', icon: '🎧', tags: ['audio'], external: true, requirements: ['Distributeur ou compte artiste', 'Pochette', 'Métadonnées (titre, artiste, ISRC)'], description: 'Services de streaming musical.' },
  { id: 'podcast-feed', name: 'Flux podcast', icon: '📡', tags: ['podcast'], external: false, requirements: ['Flux RSS', 'Pochette carrée', 'Hébergement des épisodes'], description: 'Diffusion sur les applications de podcast.' },
  { id: 'model-file', name: 'Fichiers 3D', icon: '🧊', tags: ['3d'], external: false, requirements: ['Export glTF ou STL', 'Licence d’utilisation'], description: 'Partage ou vente de modèles 3D.' },
];
