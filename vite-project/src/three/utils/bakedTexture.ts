import * as THREE from 'three';

const urls = import.meta.glob<string>('../../assets/textures/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
});

const cache = new Map<string, THREE.Texture>();

/** Decodes off the main thread; an <img> would be decoded again during GPU upload. */
async function loadBitmap(url: string, priority: boolean) {
  const response = await fetch(url, { priority: priority ? 'high' : 'low' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return createImageBitmap(await response.blob(), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
}

interface BakedTextureOptions {
  /** Load ahead of the rest: set for what the opening view shows. */
  priority?: boolean;
  anisotropy?: number;
}

/**
 * Returns a texture pre-rendered by `npm run bake:textures`. It is usable at once and
 * fills in when the image arrives, so a slow download never holds up the scene. Textures
 * are shared between callers: set anything beyond the options before first render, and do not dispose of them.
 */
export function bakedTexture(
  name: string,
  { priority = false, anisotropy = 8 }: BakedTextureOptions = {},
): THREE.Texture {
  const cached = cache.get(name);
  if (cached) return cached;

  const url = urls[`../../assets/textures/${name}.webp`];
  if (!url) throw new Error(`Unknown baked texture "${name}"`);

  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = anisotropy;
  cache.set(name, texture);

  // The files are baked upside down, because flipY has no effect on an ImageBitmap.
  texture.flipY = false;

  loadBitmap(url, priority).then(
    (bitmap) => {
      texture.image = bitmap;
      texture.needsUpdate = true;
    },
    () => {
      cache.delete(name);
      console.warn(`Texture "${name}" failed to load`);
    },
  );
  return texture;
}

export function bakedMaps(name: string, options?: BakedTextureOptions) {
  return {
    color: bakedTexture(`${name}-color`, options),
    emissive: bakedTexture(`${name}-emissive`, options),
  };
}
