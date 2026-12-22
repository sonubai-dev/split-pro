import { ColorGradeType, HookAnimationType, VisualEffectType } from './types';
import { applyEasing } from './videoEngine';

/**
 * Deterministic PRNG seeded by integer so procedural FX particles render
 * identically during live Canvas scrubbing and WebCodecs MP4 export.
 */
function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Draws a Rendy-style 2.5D Parallax simulated camera move using dual-plane depth separation:
 * base background moves slower while a softly feathered perimeter/foreground band shifts faster,
 * producing authentic spatial depth without requiring a generative AI model.
 */
export function drawParallaxLayer(
  ctx: CanvasRenderingContext2D,
  source: ImageBitmap | HTMLCanvasElement,
  width: number,
  height: number,
  direction: 'left' | 'right',
  progress: number,
  fitMode: 'cover' | 'contain',
  easing: 'linear' | 'ease-in-out',
  opacity = 1
): void {
  if (!source || !source.width || !source.height) return;
  const eased = applyEasing(progress, easing);
  const dirSign = direction === 'left' ? -1 : 1;
  const baseScale =
    fitMode === 'cover'
      ? Math.max(width / source.width, height / source.height)
      : Math.min((width * 0.94) / source.width, (height * 0.94) / source.height);

  // Layer 1 (Background plane): deeper zoom + gentle horizontal drift
  const bgScale = baseScale * (1.1 + eased * 0.04);
  const bgW = source.width * bgScale;
  const bgH = source.height * bgScale;
  const bgShiftX = dirSign * (eased - 0.5) * width * 0.045;
  const bgX = (width - bgW) / 2 + bgShiftX;
  const bgY = (height - bgH) / 2;

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.drawImage(source, bgX, bgY, bgW, bgH);

  // Layer 2 (Foreground edge parallax band): counter-scaled crisp foreground pass
  // masked smoothly to top/bottom & leading edge to simulate multi-plane camera parallax
  if (fitMode === 'cover') {
    const fgScale = baseScale * (1.16 + eased * 0.06);
    const fgW = source.width * fgScale;
    const fgH = source.height * fgScale;
    const fgShiftX = dirSign * (eased - 0.5) * width * 0.11;
    const fgX = (width - fgW) / 2 + fgShiftX;
    const fgY = (height - fgH) / 2;

    ctx.save();
    ctx.beginPath();
    // Vignette/edge ring mask so center subject remains sharp and distortion-free
    ctx.rect(0, 0, width, height);
    ctx.ellipse(width / 2, height / 2, width * 0.36, height * 0.38, 0, 0, Math.PI * 2, true);
    ctx.clip('evenodd');
    ctx.globalAlpha = opacity * 0.36;
    ctx.drawImage(source, fgX, fgY, fgW, fgH);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Applies deterministic editorial atmosphere grading over the rendered frame.
 */
export function applyColorGradePass(
  ctx: CanvasRenderingContext2D,
  grade: ColorGradeType | undefined,
  width: number,
  height: number
): void {
  if (!grade || grade === 'none') return;

  ctx.save();
  switch (grade) {
    case 'twilight': {
      // Deep architectural blue dusk wash + subtle warm interior amber center lift
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = 'rgba(130, 165, 228, 0.32)';
      ctx.fillRect(0, 0, width, height);

      ctx.globalCompositeOperation = 'screen';
      const warmGlow = ctx.createRadialGradient(
        width * 0.5,
        height * 0.58,
        width * 0.06,
        width * 0.5,
        height * 0.58,
        width * 0.55
      );
      warmGlow.addColorStop(0, 'rgba(255, 180, 95, 0.22)');
      warmGlow.addColorStop(1, 'rgba(30, 58, 138, 0.0)');
      ctx.fillStyle = warmGlow;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    case 'golden_hour': {
      ctx.globalCompositeOperation = 'soft-light';
      const sunset = ctx.createLinearGradient(0, 0, width, height);
      sunset.addColorStop(0, 'rgba(251, 146, 60, 0.32)');
      sunset.addColorStop(0.55, 'rgba(253, 224, 71, 0.14)');
      sunset.addColorStop(1, 'rgba(120, 53, 15, 0.22)');
      ctx.fillStyle = sunset;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    case 'crisp_luxury': {
      // Subtle editorial vignette + crisp cool-neutral highlight balance
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = 'rgba(226, 232, 240, 0.10)';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'multiply';
      const vig = ctx.createRadialGradient(
        width / 2,
        height / 2,
        Math.min(width, height) * 0.35,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.78
      );
      vig.addColorStop(0, 'rgba(255, 255, 255, 1)');
      vig.addColorStop(1, 'rgba(205, 213, 225, 1)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);
      break;
    }
    case 'noir_cinema': {
      ctx.globalCompositeOperation = 'saturation';
      ctx.fillStyle = 'hsl(0, 0%, 15%)';
      ctx.fillRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'overlay';
      ctx.fillStyle = 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(0, 0, width, height);
      break;
    }
  }
  ctx.restore();
}

/**
 * Renders procedural animated visual overlays (water shimmer, fire embers, sunbeam sweep, film grain)
 * directly in Canvas2D without any external video assets or AI models.
 */
export function drawProceduralVisualEffect(
  ctx: CanvasRenderingContext2D,
  effect: VisualEffectType | undefined,
  timeSec: number,
  width: number,
  height: number
): void {
  if (!effect || effect === 'none') return;

  ctx.save();

  if (effect === 'water_shimmer') {
    // Animated caustic water reflection bands across lower water/pool plane
    ctx.globalCompositeOperation = 'screen';
    const startY = height * 0.56;
    const bandCount = 16;
    for (let i = 0; i < bandCount; i++) {
      const norm = i / bandCount;
      const y = startY + norm * (height * 0.42);
      const wavePhase = timeSec * 2.6 + i * 0.85;
      const waveOffset = Math.sin(wavePhase) * (width * 0.06);
      const bandWidth = width * (0.38 + pseudoRandom(i + 1) * 0.35);
      const x = ((pseudoRandom(i * 7) * width + waveOffset + timeSec * 18) % (width + bandWidth)) - bandWidth * 0.5;
      const alpha = (0.08 + 0.08 * Math.sin(timeSec * 3.1 + i)) * (0.4 + norm * 0.6);

      const grad = ctx.createLinearGradient(x, y, x + bandWidth, y);
      grad.addColorStop(0, 'rgba(186, 230, 253, 0)');
      grad.addColorStop(0.5, `rgba(224, 242, 254, ${Math.max(0.02, alpha).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(186, 230, 253, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(x + bandWidth / 2, y, bandWidth / 2, Math.max(2, height * 0.0055), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (effect === 'fire_embers') {
    // Warm fireplace flicker wash + rising incandescent embers
    ctx.globalCompositeOperation = 'screen';
    const flicker = 0.16 + 0.05 * Math.sin(timeSec * 11.3) + 0.03 * Math.cos(timeSec * 17.1);
    const hearthGlow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.82,
      width * 0.05,
      width * 0.5,
      height * 0.82,
      width * 0.6
    );
    hearthGlow.addColorStop(0, `rgba(251, 146, 60, ${flicker.toFixed(3)})`);
    hearthGlow.addColorStop(0.6, `rgba(234, 88, 12, ${(flicker * 0.45).toFixed(3)})`);
    hearthGlow.addColorStop(1, 'rgba(234, 88, 12, 0)');
    ctx.fillStyle = hearthGlow;
    ctx.fillRect(0, 0, width, height);

    const emberCount = 28;
    for (let i = 0; i < emberCount; i++) {
      const speed = 0.16 + pseudoRandom(i + 11) * 0.22;
      const life = (timeSec * speed + pseudoRandom(i + 37)) % 1;
      const sway = Math.sin(timeSec * 3.5 + i * 2.1) * width * 0.03;
      const ex = width * (0.12 + pseudoRandom(i + 53) * 0.76) + sway;
      const ey = height * (0.94 - life * 0.58);
      const radius = Math.max(1.5, width * (0.002 + pseudoRandom(i + 71) * 0.0035));
      const emberAlpha = Math.sin(life * Math.PI) * 0.85;

      ctx.fillStyle = `rgba(253, 186, 116, ${emberAlpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ex, ey, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (effect === 'sunbeam_sweep') {
    // Diagonal warm architectural window light beam sweeping slowly
    ctx.globalCompositeOperation = 'screen';
    const sweep = ((timeSec * 0.12) % 1.4) - 0.2;
    const beamX = width * sweep;
    const grad = ctx.createLinearGradient(beamX - width * 0.2, 0, beamX + width * 0.35, height);
    grad.addColorStop(0, 'rgba(255, 247, 224, 0)');
    grad.addColorStop(0.45, 'rgba(254, 240, 199, 0.18)');
    grad.addColorStop(0.55, 'rgba(255, 251, 235, 0.24)');
    grad.addColorStop(1, 'rgba(255, 247, 224, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (effect === 'film_grain') {
    // Subtle deterministic cinema grain speckles + vignette
    const grainFrame = Math.floor(timeSec * 24);
    const specks = 90;
    for (let i = 0; i < specks; i++) {
      const gx = pseudoRandom(grainFrame * 97 + i * 3) * width;
      const gy = pseudoRandom(grainFrame * 53 + i * 7) * height;
      const bright = pseudoRandom(grainFrame + i) > 0.5;
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(gx, gy, 2, 2);
    }
  }

  ctx.restore();
}

/**
 * Draws a kinetic "Viral Text Hook" overlay on the opening frames of a Reel.
 */
export function drawViralHookOverlay(
  ctx: CanvasRenderingContext2D,
  text: string,
  animation: HookAnimationType,
  timeInReelSec: number,
  width: number,
  height: number,
  position: 'top' | 'center' = 'top'
): void {
  const cleanText = text.trim();
  if (!cleanText || timeInReelSec > 3.6) return;

  ctx.save();

  // Entrance (0..0.45s) and smooth exit (3.1..3.6s)
  const enterProgress = Math.min(1, timeInReelSec / 0.42);
  const exitAlpha = timeInReelSec > 3.1 ? Math.max(0, 1 - (timeInReelSec - 3.1) / 0.5) : 1;

  let scale = 1;
  let offsetY = 0;
  if (animation === 'pop') {
    const t = applyEasing(enterProgress, 'ease-in-out');
    scale = 0.72 + t * 0.28 + (enterProgress < 1 ? Math.sin(enterProgress * Math.PI) * 0.08 : 0);
  } else if (animation === 'slide_up') {
    const t = applyEasing(enterProgress, 'ease-in-out');
    offsetY = (1 - t) * (height * 0.06);
  }

  ctx.globalAlpha = Math.min(1, enterProgress * 1.35) * exitAlpha;

  const fontSize = Math.max(18, Math.round(width * 0.044));
  ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Word-wrap up to 2 lines cleanly
  const words = cleanText.split(/\s+/);
  const maxLineW = width * 0.78;
  const lines: string[] = [];
  let currentLine = '';
  for (const word of words) {
    const test = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(test).width > maxLineW && currentLine) {
      lines.push(currentLine);
      currentLine = word;
    } else {
      currentLine = test;
    }
  }
  if (currentLine) lines.push(currentLine);

  const lineHeight = fontSize * 1.28;
  const padX = fontSize * 0.9;
  const padY = fontSize * 0.55;
  const longestLine = Math.max(...lines.map((l) => ctx.measureText(l).width));
  const boxW = Math.min(width * 0.88, longestLine + padX * 2);
  const boxH = lines.length * lineHeight + padY * 2;
  const centerY = (position === 'center' ? height * 0.5 : height * 0.18) + offsetY;

  ctx.translate(width / 2, centerY);
  ctx.scale(scale, scale);

  if (animation === 'glass_pill') {
    ctx.fillStyle = 'rgba(10, 12, 18, 0.74)';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = Math.max(1.5, width * 0.0025);
  } else {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.08)';
    ctx.lineWidth = 1;
  }

  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;

  ctx.beginPath();
  ctx.roundRect(-boxW / 2, -boxH / 2, boxW, boxH, Math.min(boxH / 2, fontSize * 0.65));
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.stroke();

  ctx.fillStyle = animation === 'glass_pill' ? '#FFFFFF' : '#09090B';
  lines.forEach((line, idx) => {
    const y = -((lines.length - 1) * lineHeight) / 2 + idx * lineHeight;
    ctx.fillText(line, 0, y);
  });

  ctx.restore();
}
