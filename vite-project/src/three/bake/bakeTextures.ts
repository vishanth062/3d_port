import type * as THREE from 'three';
import { createEarthMaps } from '@/three/utils/createEarthTexture';
import { createGalaxyTexture } from '@/three/utils/createGalaxyTexture';
import { createNebulaSprite } from '@/three/utils/createNebulaSprite';
import {
  createArmillaryRingTexture,
  createArmillarySphereTexture,
  createProjectPlanetMaps,
  createSaturnRingTexture,
  createSaturnTexture,
  type ProjectPlanetStyle,
} from '@/three/utils/createPlanetTexture';

/**
 * Renders every procedural texture and posts it to scripts/bake-textures.mjs, which
 * writes it to src/assets/textures. Generating them takes many seconds of main-thread
 * time, so this never runs on the site itself.
 */
const QUALITY = 0.86;

/** ImageBitmap textures ignore flipY, so the files are stored the way WebGL reads them. */
function flipVertically(source: HTMLCanvasElement) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(1, -1);
  ctx.drawImage(source, 0, -source.height);
  return canvas;
}

async function save(name: string, texture: THREE.CanvasTexture, quality = QUALITY) {
  const canvas = flipVertically(texture.image as HTMLCanvasElement);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', quality),
  );
  if (blob?.type !== 'image/webp') throw new Error(`Could not encode ${name} as WebP`);
  const response = await fetch(`/__bake/${name}.webp`, { method: 'POST', body: blob });
  if (!response.ok) throw new Error(`Could not save ${name}`);
}

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

/**
 * For additively blended textures only: folds alpha into the colour, in linear space as
 * the GPU would. The result on screen is the same, and the file is many times smaller
 * because WebP stores a noisy alpha channel losslessly.
 */
function flattenForAdditive(texture: THREE.CanvasTexture) {
  const canvas = texture.image as HTMLCanvasElement;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = image;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3]! / 255;
    for (let c = i; c < i + 3; c += 1) {
      data[c] = Math.round(toSrgb(toLinear(data[c]! / 255) * alpha) * 255);
    }
    data[i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return texture;
}

async function savePair(
  name: string,
  maps: { color: THREE.CanvasTexture; emissive: THREE.CanvasTexture },
) {
  await save(`${name}-color`, maps.color);
  await save(`${name}-emissive`, maps.emissive);
}

export async function bakeTextures() {
  await savePair('earth-ocean', createEarthMaps(768, 'ocean'));
  await savePair('earth-volcanic', createEarthMaps(768, 'volcanic'));
  await savePair('earth-ice', createEarthMaps(768, 'ice'));
  // Mostly soft gas and seen from afar: a lower quality is not noticeable here.
  await save('galaxy', flattenForAdditive(createGalaxyTexture(2048, 1024)), 0.55);
  await save('nebula-violet', flattenForAdditive(createNebulaSprite('violet', 512)));
  await save('nebula-magenta', flattenForAdditive(createNebulaSprite('magenta', 512)));

  // Seeds follow the order in which ProjectPlanet cycles through the styles.
  const styles: ProjectPlanetStyle[] = ['volcanic', 'gasband', 'cratered', 'storm'];
  for (const [index, style] of styles.entries()) {
    await savePair(`planet-${style}`, createProjectPlanetMaps(style, index + 1, 512));
  }

  await save('saturn', createSaturnTexture(1024));
  await save('saturn-ring', createSaturnRingTexture(768));
  await save('armillary-sphere', createArmillarySphereTexture(1024));
  await save('armillary-gold', createArmillaryRingTexture('gold'));
  await save('armillary-blue', createArmillaryRingTexture('blue'));
}
