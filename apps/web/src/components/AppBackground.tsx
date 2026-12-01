'use client';
import { useEffect } from 'react';

const BACKGROUND_IMAGE = '/auth-background.svg';

export default function AppBackground() {
  useEffect(() => {
    const root = document.documentElement;
    const image = new window.Image();
    const onLoad = () => {
      root.style.setProperty('--app-background-image', `url("${BACKGROUND_IMAGE}")`);
      root.dataset.backgroundImage = 'loaded';
    };
    const onError = () => {
      root.style.removeProperty('--app-background-image');
      delete root.dataset.backgroundImage;
      console.error(`Failed to load ${BACKGROUND_IMAGE}; using solid background colors.`);
    };

    image.addEventListener('load', onLoad);
    image.addEventListener('error', onError);
    image.src = BACKGROUND_IMAGE;

    return () => {
      image.removeEventListener('load', onLoad);
      image.removeEventListener('error', onError);
    };
  }, []);

  return null;
}
