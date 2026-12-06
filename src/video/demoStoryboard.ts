import {
  getCoffeeBrandStoryboardSample,
  getCyberpunkStoryboardSample,
  getBrandProductStoryboardSample,
} from '../lib/sampleArtGenerator';
import { SlideMotion, VisualEffectType } from './types';

export interface DemoSlideSpec {
  id: string;
  name: string;
  srcUrl: string;
  width: number;
  height: number;
  motion: SlideMotion;
  visualEffect: VisualEffectType;
  captionText: string;
}

/**
 * Decodes an inline `data:image/svg+xml` Data URL into a Blob synchronously
 * without network requests.
 */
export function svgDataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',');
  const header = commaIdx >= 0 ? dataUrl.slice(0, commaIdx) : '';
  const payload = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;

  let svgText = payload;
  if (header.includes(';base64')) {
    if (typeof atob === 'function') {
      svgText = atob(payload);
    } else {
      svgText = Buffer.from(payload, 'base64').toString('utf8');
    }
  } else {
    try {
      svgText = decodeURIComponent(payload);
    } catch {
      svgText = payload;
    }
  }

  return new Blob([svgText], { type: 'image/svg+xml' });
}

/**
 * Returns 3 offline high-resolution SVG storyboard slides so first-time
 * Motion Video Studio users can test Rendy FX and 6-Reel generation in 1 click.
 */
export function getDemoMotionStoryboardSpecs(): DemoSlideSpec[] {
  const coffee = getCoffeeBrandStoryboardSample();
  const brand = getBrandProductStoryboardSample();
  const cyber = getCyberpunkStoryboardSample();

  return [
    {
      id: 'demo-coffee-roast',
      name: coffee.name || 'Coffee Storyboard',
      srcUrl: coffee.url,
      width: 3240,
      height: 1350,
      motion: 'push_in',
      visualEffect: 'sunbeam_sweep',
      captionText: 'Single-Origin Roast · Craft Extraction',
    },
    {
      id: 'demo-brand-editorial',
      name: brand.name || 'Editorial Lookbook',
      srcUrl: brand.url,
      width: 3240,
      height: 1350,
      motion: 'parallax_left',
      visualEffect: 'water_shimmer',
      captionText: 'Designed to Move · Studio Polish',
    },
    {
      id: 'demo-cyber-horizon',
      name: cyber.name || 'Neon Nightscape',
      srcUrl: cyber.url,
      width: 3840,
      height: 2160,
      motion: 'slide_right',
      visualEffect: 'fire_embers',
      captionText: 'Zero Cloud Uploads · 100% Browser Render',
    },
  ];
}
