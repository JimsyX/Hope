import { TaskQueue, type ModuleDefinition, type TaskInfo } from '@eco/core';
import { hasTag } from '../blueprint.ts';
import { MANIFESTS } from '../manifests.ts';
import type { Blueprint } from '../types.ts';

export interface RenderProfile {
  id: string;
  name: string;
  kind: 'audio' | 'vidéo' | 'image' | '3d' | 'temps réel';
  settings: Record<string, string | number>;
  formats: string[];
}

export interface ForgeRenderAPI {
  /** Profils de rendu/export adaptés au projet. */
  profiles(bp: Blueprint): RenderProfile[];
  /** File de rendu partagée : priorités, progression, annulation. */
  queue: TaskQueue;
  tasks(): TaskInfo[];
}

export function profiles(bp: Blueprint): RenderProfile[] {
  const t = (tag: string) => hasTag(bp, tag);
  const out: RenderProfile[] = [];
  if (t('type:music') || t('type:podcast') || t('audio-loop')) {
    out.push({ id: 'audio-master', name: 'Master haute qualité', kind: 'audio', settings: { 'fréquence (Hz)': 48000, 'profondeur (bits)': 24, 'volume cible (LUFS)': t('type:podcast') ? -16 : -14 }, formats: ['WAV', 'FLAC'] });
    out.push({ id: 'audio-web', name: 'Diffusion', kind: 'audio', settings: { 'débit (kb/s)': t('type:podcast') ? 128 : 256 }, formats: ['MP3', 'OGG', 'AAC'] });
  }
  if (t('type:video') || t('type:animation')) {
    out.push({ id: 'video-hd', name: 'Full HD', kind: 'vidéo', settings: { résolution: '1920×1080', 'images/s': 30, 'débit (Mb/s)': 12 }, formats: ['MP4 (H.264)', 'WebM (VP9)'] });
    out.push({ id: 'video-4k', name: '4K', kind: 'vidéo', settings: { résolution: '3840×2160', 'images/s': 30, 'débit (Mb/s)': 45 }, formats: ['MP4 (H.265)', 'WebM (AV1)'] });
    out.push({ id: 'video-social', name: 'Format vertical', kind: 'vidéo', settings: { résolution: '1080×1920', 'images/s': 30 }, formats: ['MP4 (H.264)'] });
  }
  if (t('type:model3d') || t('3d')) {
    out.push({ id: '3d-realtime', name: 'Modèle temps réel', kind: '3d', settings: { 'polygones max': t('vr') ? 50000 : 100000, 'textures (px)': 2048 }, formats: ['glTF / GLB'] });
    if (t('print')) out.push({ id: '3d-print', name: 'Impression 3D', kind: '3d', settings: { unité: 'mm', 'épaisseur min. (mm)': 1.2 }, formats: ['STL'] });
    out.push({ id: '3d-still', name: 'Image de présentation', kind: 'image', settings: { résolution: '2560×1440', échantillons: 256 }, formats: ['PNG', 'WebP'] });
  }
  if (t('type:game') || t('type:engine')) {
    out.push({ id: 'rt-quality', name: 'Temps réel — qualité', kind: 'temps réel', settings: { 'images/s cible': t('vr') ? 90 : 60, 'échelle de rendu': 1, ombres: 'hautes' }, formats: [] });
    out.push({ id: 'rt-low', name: 'Temps réel — appareils modestes', kind: 'temps réel', settings: { 'images/s cible': 30, 'échelle de rendu': 0.75, ombres: 'désactivées' }, formats: [] });
  }
  if (t('app') || t('type:website')) {
    out.push({ id: 'web-assets', name: 'Images optimisées', kind: 'image', settings: { 'largeurs (px)': '480, 960, 1920', qualité: 80 }, formats: ['AVIF', 'WebP', 'JPEG'] });
  }
  return out;
}

const definition: ModuleDefinition<ForgeRenderAPI> = {
  manifest: MANIFESTS.render,
  setup(ctx) {
    const queue = new TaskQueue(2);
    ctx.onDispose(queue.subscribe((task) => ctx.bus.emit('forge:render:task', task)));
    return { profiles, queue, tasks: () => queue.list() };
  },
  teardown(api) {
    for (const t of api.queue.list()) api.queue.cancel(t.id);
  },
};

export default definition;
