import React, { useEffect, useState } from 'react';
import type { AvatarConfig } from '../types';

interface Props {
  /** Avatar de l'utilisateur ; sans lui, c'est l'avatar de Hope. */
  avatar?: AvatarConfig;
  className?: string;
  alt?: string;
}

/** Avatar dessiné sur l'appareil ; le dessinateur (≈ 70 Ko compressés) n’est chargé qu’au premier affichage. */
const AvatarImage: React.FC<Props> = ({ avatar, className, alt = 'Avatar' }) => {
  const [src, setSrc] = useState<string>();
  const key = avatar ? `${avatar.base}|${avatar.clothing}|${avatar.top}|${avatar.accessories}` : 'hope';
  useEffect(() => {
    let cancelled = false;
    void import('../services/avatar').then((m) => {
      if (!cancelled) setSrc(avatar ? m.avatarUri(avatar) : m.hopeBotUri());
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return src ? <img src={src} className={className} alt={alt} /> : <span className={className} aria-hidden="true" />;
};

export default AvatarImage;
