import { createAvatar } from '@dicebear/core';
import * as avataaars from '@dicebear/avataaars';
import * as bottts from '@dicebear/bottts';
import type { AvatarConfig } from '../types';

/**
 * Avatars dessinés sur l'appareil (DiceBear embarqué) : aucune requête vers un site externe,
 * fonctionne hors ligne. Les anciennes valeurs enregistrées restent valables : elles sont
 * traduites vers les noms actuels du style « avataaars ».
 */
const LEGACY_TOPS: Record<string, string> = {
  shortHairShortFlat: 'shortFlat',
  longHairMiaWallace: 'miaWallace',
  longHairBigHair: 'bigHair',
  hatCowboy: 'hat',
};

type AvataaarsOptions = Parameters<typeof createAvatar<typeof avataaars>>[1];
const cache = new Map<string, string>();

function memo(key: string, make: () => string): string {
  let uri = cache.get(key);
  if (!uri) {
    uri = make();
    cache.set(key, uri);
  }
  return uri;
}

export function avatarUri(avatar: AvatarConfig): string {
  const top = LEGACY_TOPS[avatar.top] ?? avatar.top;
  const hasAccessory = !!avatar.accessories && avatar.accessories !== 'none';
  return memo(`a:${avatar.base}:${avatar.clothing}:${top}:${avatar.accessories}`, () =>
    createAvatar(avataaars, {
      seed: avatar.base,
      clothing: [avatar.clothing],
      top: [top],
      topProbability: 100,
      accessories: hasAccessory ? [avatar.accessories] : undefined,
      accessoriesProbability: hasAccessory ? 100 : 0,
    } as AvataaarsOptions).toDataUri(),
  );
}

export function hopeBotUri(): string {
  return memo('hope-bot', () => createAvatar(bottts, { seed: 'Hope', backgroundColor: ['ffdfbf'] }).toDataUri());
}
