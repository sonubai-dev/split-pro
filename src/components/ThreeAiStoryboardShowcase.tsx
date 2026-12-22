import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import { Sparkles, Play, Pause, RotateCw, Smartphone, Layers, ArrowRight, Check } from 'lucide-react';
import { getBrandProductStoryboardSample } from '../lib/sampleArtGenerator';

interface ThreeAiStoryboardShowcaseProps {
  onOpenSlicerWithSample?: (url: string, name: string) => void;
  onOpenVideoStudio?: () => void;
}

// Helper to generate high-resolution, pixel-perfect 4:5 panel textures on an HTML5 canvas
function createPanelCanvas(index: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 540;
  canvas.height = 675; // 4:5 aspect ratio
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  // Background Gradient (Deep Obsidian)
  const bgGrad = ctx.createLinearGradient(0, 0, 540, 675);
  bgGrad.addColorStop(0, '#0B0E14');
  bgGrad.addColorStop(0.5, '#141A24');
  bgGrad.addColorStop(1, '#0B0E14');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, 540, 675);

  // Subtle Tech Grid
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 30; x < 540; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 675);
    ctx.stroke();
  }
  for (let y = 30; y < 675; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(540, y);
    ctx.stroke();
  }

  // Continuous Seamless Wave connecting panels 0, 1, 2
  ctx.save();
  ctx.shadowColor = '#10B981';
  ctx.shadowBlur = 18;
  ctx.strokeStyle = '#10B981';
  ctx.lineWidth = 6;
  ctx.beginPath();
  if (index === 0) {
    ctx.moveTo(0, 480);
    ctx.bezierCurveTo(180, 480, 360, 420, 540, 420);
  } else if (index === 1) {
    ctx.moveTo(0, 420);
    ctx.bezierCurveTo(180, 420, 360, 460, 540, 460);
  } else {
    ctx.moveTo(0, 460);
    ctx.bezierCurveTo(180, 460, 360, 400, 540, 400);
  }
  ctx.stroke();
  ctx.restore();

  // Glassmorphic Card Container Inside
  ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
  ctx.strokeStyle = index === 1 ? 'rgba(224, 93, 38, 0.6)' : 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = index === 1 ? 2.5 : 1.5;
  ctx.beginPath();
  ctx.roundRect(24, 24, 492, 627, 20);
  ctx.fill();
  ctx.stroke();

  // Panel Header
  ctx.font = 'bold 16px monospace';
  ctx.fillStyle = '#10B981';
  ctx.fillText(`AI STORYBOARD // 0${index + 1}`, 45, 65);

  const titles = ['THE VISION', 'THE CRAFT', 'THE LAUNCH'];
  const subtitles = [
    'Disruptive visual storytelling engineered for conversion.',
    'Continuous edge alignment with sub-pixel zero gaps.',
    'Turn single storyboard prompts into instant viral reels.',
  ];

  ctx.font = '900 36px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillText(titles[index], 45, 115);

  ctx.font = '500 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#94A3B8';
  ctx.fillText(subtitles[index], 45, 145);

  // Center Feature Graphic
  const cx = 270;
  const cy = 310;
  if (index === 0) {
    ctx.beginPath();
    ctx.arc(cx, cy, 80, 0, Math.PI * 2);
    ctx.fillStyle = '#111622';
    ctx.fill();
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.font = '900 48px sans-serif';
    ctx.fillStyle = '#FFFFFF';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('01', cx, cy);
  } else if (index === 1) {
    ctx.beginPath();
    ctx.roundRect(cx - 75, cy - 75, 150, 150, 24);
    ctx.fillStyle = '#111622';
    ctx.fill();
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cx - 30, cy);
    ctx.lineTo(cx - 5, cy + 25);
    ctx.lineTo(cx + 35, cy - 25);
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, 80, 0, Math.PI * 2);
    ctx.fillStyle = '#111622';
    ctx.fill();
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.font = '900 38px sans-serif';
    ctx.fillStyle = '#10B981';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('100%', cx, cy - 10);
    ctx.font = 'bold 13px monospace';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText('PRIVATE', cx, cy + 24);
  }

  // Footer Indicators
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = 'bold 14px monospace';
  ctx.fillStyle = '#10B981';
  const bottomLabels = ['SWIPE NEXT â†’', 'â† CONTINUOUS FLOW â†’', 'â† READY FOR REELS'];
  ctx.fillText(bottomLabels[index], 45, 615);

  ctx.textAlign = 'right';
  ctx.font = '13px monospace';
  ctx.fillStyle = '#64748B';
  ctx.fillText('1080Ã—1350 â€¢ 4:5', 495, 615);

  return canvas;
}

export const ThreeAiStoryboardShowcase: React.FC<ThreeAiStoryboardShowcaseProps> = ({
  onOpenSlicerWithSample,
  onOpenVideoStudio,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [viewMode, setViewMode] = useState<'carousel' | 'reel'>('carousel');
  const [hasWebGl, setHasWebGl] = useState(true);
  const [activeStep, setActiveStep] = useState<'prompt' | 'storyboard' | 'sliced'>('sliced');

  // Animation and scene references
  const isPlayingRef = useRef(true);
  isPlayingRef.current = isPlaying;
  const viewModeRef = useRef<'carousel' | 'reel'>('carousel');
  viewModeRef.current = viewMode;

  const sampleData = useRef(getBrandProductStoryboardSample());

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Check WebGL availability
    try {
      const testCanvas = document.createElement('canvas');
      const gl = testCanvas.getContext('webgl') || testCanvas.getContext('experimental-webgl');
      if (!gl) {
        setHasWebGl(false);
        return;
      }
    } catch {
      setHasWebGl(false);
      return;
    }

    const width = container.clientWidth || 800;
    const height = 460;

    // 1. Scene, Camera, Renderer
    const scene = new THREE.Scene();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 1000);
    camera.position.set(0, 0, 14);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(renderer.domElement);

    // 2. Lighting
    const ambientLight = new THREE.AmbientLight(0xffffff, 1.4);
    scene.add(ambientLight);

    const dirLight1 = new THREE.DirectionalLight(0xfff5eb, 2.0);
    dirLight1.position.set(5, 8, 10);
    scene.add(dirLight1);

    // Warm Cadmium Amber Accent Rim Light
    const amberRimLight = new THREE.PointLight(0xe05d26, 3.5, 30);
    amberRimLight.position.set(-8, -4, 6);
    scene.add(amberRimLight);

    const cyanFillLight = new THREE.PointLight(0x38bdf8, 1.5, 30);
    cyanFillLight.position.set(8, -4, 6);
    scene.add(cyanFillLight);

    // 3. Crisp In-Memory Canvas Textures
    const panelTextures = [0, 1, 2].map((idx) => {
      const canvas = createPanelCanvas(idx);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      return tex;
    });

    // 4. Panel Meshes Construction
    const cardWidth = 3.2;
    const cardHeight = 4.0;
    const cardDepth = 0.08;
    const cardGeometry = new THREE.BoxGeometry(cardWidth, cardHeight, cardDepth);

    // Materials: Front has image texture, sides/back have sleek obsidian ceramic finish
    const obsidianMaterial = new THREE.MeshStandardMaterial({
      color: 0x141923,
      roughness: 0.35,
      metalness: 0.2,
    });

    const panelMeshes: THREE.Mesh[] = [];
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    panelTextures.forEach((tex, i) => {
      const frontMaterial = new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.2,
        metalness: 0.05,
      });

      // Box materials: right, left, top, bottom, front, back
      const materials = [
        obsidianMaterial,
        obsidianMaterial,
        obsidianMaterial,
        obsidianMaterial,
        frontMaterial,
        obsidianMaterial,
      ];

      const mesh = new THREE.Mesh(cardGeometry, materials);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      panelMeshes.push(mesh);
      rootGroup.add(mesh);
    });

    // 5. Laser Slicing Seam Indicators (Amber Neon Lines)
    const seamGeometry = new THREE.CylinderGeometry(0.015, 0.015, cardHeight + 0.4, 8);
    const seamMaterial = new THREE.MeshBasicMaterial({
      color: 0xe05d26,
      transparent: true,
      opacity: 0.75,
    });

    const seam1 = new THREE.Mesh(seamGeometry, seamMaterial);
    const seam2 = new THREE.Mesh(seamGeometry, seamMaterial);
    rootGroup.add(seam1);
    rootGroup.add(seam2);

    // 6. Interactive Mouse Parallax
    let targetRotationX = 0;
    let targetRotationY = 0;

    const handlePointerMove = (e: MouseEvent) => {
      const rect = container.getBoundingClientRect();
      const normX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const normY = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      targetRotationY = normX * 0.25;
      targetRotationX = -normY * 0.15;
    };

    container.addEventListener('mousemove', handlePointerMove);

    // 7. Animation Loop with Multi-Phase Transition
    let animationFrameId: number;
    let clock = new THREE.Clock();

    const animate = () => {
      animationFrameId = requestAnimationFrame(animate);

      const delta = clock.getDelta();
      const time = clock.getElapsedTime();

      // Smooth pointer parallax damping
      rootGroup.rotation.y += (targetRotationY - rootGroup.rotation.y) * 0.06;
      rootGroup.rotation.x += (targetRotationX - rootGroup.rotation.x) * 0.06;

      if (!isPlayingRef.current) {
        renderer.render(scene, camera);
        return;
      }

      // 12-second cyclic animation timeline
      // Phase 1 (0-3s): Unified AI Storyboard from ChatGPT
      // Phase 2 (3-5s): Cutting seams pulse & slice
      // Phase 3 (5-9s): 3D Carousel Perspective Fan-out (or Reel Stack)
      // Phase 4 (9-12s): Seamless swipe interaction / Reel camera pan
      const cycleTime = time % 12;

      let splitFactor = 0; // 0 = touching (single image), 1 = fully fanned out in 3D
      let currentStepName: 'prompt' | 'storyboard' | 'sliced' = 'storyboard';

      if (cycleTime < 2.5) {
        // Phase 1: Touching (Unified AI Storyboard)
        splitFactor = 0;
        currentStepName = 'storyboard';
      } else if (cycleTime < 4.0) {
        // Phase 2: Splitting animation
        const t = (cycleTime - 2.5) / 1.5;
        // EaseInOutCubic
        splitFactor = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        currentStepName = 'sliced';
      } else if (cycleTime < 10.5) {
        // Phase 3: Fully split in 3D space
        splitFactor = 1;
        currentStepName = 'sliced';
      } else {
        // Phase 4: Smooth return to unified storyboard
        const t = (cycleTime - 10.5) / 1.5;
        splitFactor = 1 - (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
        currentStepName = 'storyboard';
      }

      setActiveStep(currentStepName);

      const isReel = viewModeRef.current === 'reel';

      if (!isReel) {
        // â”€â”€â”€ CAROUSEL MODE: Fan-out into 3D Perspective Cards â”€â”€â”€
        const gap = splitFactor * 0.75; // separation distance
        const tiltAngle = splitFactor * 0.22; // subtle angled perspective
        const floatY = Math.sin(time * 1.5) * 0.12;

        // Card 0 (Left)
        panelMeshes[0].position.set(-cardWidth - gap, floatY + Math.sin(time * 1.5) * 0.05, splitFactor * -0.6);
        panelMeshes[0].rotation.set(0, tiltAngle, 0);

        // Card 1 (Center)
        panelMeshes[1].position.set(0, floatY + Math.sin(time * 1.5 + 1) * 0.05, splitFactor * 0.35);
        panelMeshes[1].rotation.set(0, 0, 0);

        // Card 2 (Right)
        panelMeshes[2].position.set(cardWidth + gap, floatY + Math.sin(time * 1.5 + 2) * 0.05, splitFactor * -0.6);
        panelMeshes[2].rotation.set(0, -tiltAngle, 0);

        // Seams position & visibility
        seam1.position.set(-cardWidth / 2 - gap * 0.5, floatY, 0.06);
        seam2.position.set(cardWidth / 2 + gap * 0.5, floatY, 0.06);
        seamMaterial.opacity = (1 - splitFactor) * 0.85 + Math.sin(time * 8) * 0.15;
      } else {
        // â”€â”€â”€ REEL MODE: Vertical Phone Stacking with Ken Burns Pan â”€â”€â”€
        const reelPan = Math.sin(time * 1.2) * 0.8;
        panelMeshes[0].position.set(0, 1.8 + reelPan, -0.4);
        panelMeshes[0].rotation.set(0.08, 0, 0);

        panelMeshes[1].position.set(0, reelPan, 0.2);
        panelMeshes[1].rotation.set(0, 0, 0);

        panelMeshes[2].position.set(0, -1.8 + reelPan, -0.4);
        panelMeshes[2].rotation.set(-0.08, 0, 0);

        seamMaterial.opacity = 0;
      }

      renderer.render(scene, camera);
    };

    animate();

    // 8. Responsive ResizeObserver
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const newW = entry.contentRect.width;
        if (newW > 0) {
          camera.aspect = newW / height;
          camera.updateProjectionMatrix();
          renderer.setSize(newW, height);
        }
      }
    });
    resizeObserver.observe(container);

    // Cleanup
    return () => {
      cancelAnimationFrame(animationFrameId);
      resizeObserver.disconnect();
      container.removeEventListener('mousemove', handlePointerMove);
      if (renderer.domElement && container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
      cardGeometry.dispose();
      seamGeometry.dispose();
      obsidianMaterial.dispose();
      seamMaterial.dispose();
      panelTextures.forEach((t) => t.dispose());
      renderer.dispose();
    };
  }, []);

  const handleTrySampleInStudio = useCallback(() => {
    if (onOpenSlicerWithSample) {
      onOpenSlicerWithSample(sampleData.current.url, sampleData.current.name);
    }
  }, [onOpenSlicerWithSample]);

  return (
    <div className="w-full rounded-3xl border border-slate-200/90 dark:border-slate-800/90 bg-gradient-to-b from-white to-[#F7F6F2] dark:from-[#0E131E] dark:to-[#080B10] p-4 sm:p-7 shadow-xl overflow-hidden relative transition-colors">
      {/* â”€â”€â”€ Top Header Bar: ChatGPT Prompt Simulation Pill â”€â”€â”€ */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 mb-2 border-b border-slate-200/80 dark:border-slate-800/80 text-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-[11px] shrink-0 shadow-2xs">
            AI
          </div>
          <div className="text-left">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] text-[#10B981] uppercase font-bold tracking-wider">
                INPUT PROMPT â€¢ CHATGPT / DALL-E / MIDJOURNEY
              </span>
              <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-semibold flex items-center gap-1">
                <Check className="w-2.5 h-2.5" />
                <span>Single Storyboard Output</span>
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 font-medium text-xs truncate max-w-lg">
              &quot;Generate a 3-panel luxury product launch storyboard for Instagram carousel &amp; 60 FPS motion reel...&quot;
            </p>
          </div>
        </div>

        {/* â”€â”€â”€ View Mode Switcher (Carousel vs. Reel) â”€â”€â”€ */}
        <div className="flex items-center gap-1 self-start md:self-auto p-0.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setViewMode('carousel')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'carousel'
                ? 'bg-[#10B981] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>3D Carousel Cards</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('reel')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              viewMode === 'reel'
                ? 'bg-[#10B981] text-white shadow-2xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-950 dark:hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>3D Smartphone Reel</span>
          </button>
        </div>
      </div>

      {/* â”€â”€â”€ WebGL 3D Canvas Container â”€â”€â”€ */}
      <div className="relative w-full h-[460px] flex items-center justify-center overflow-hidden rounded-2xl bg-slate-950/5 dark:bg-black/30">
        {hasWebGl ? (
          <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />
        ) : (
          /* Graceful CSS3D Fallback if WebGL is disabled */
          <div className="flex flex-col items-center justify-center p-8 text-center space-y-4">
            <img
              src={sampleData.current.url}
              alt="AI Storyboard"
              className="max-h-[300px] rounded-xl shadow-lg border border-slate-800"
            />
            <p className="text-xs text-slate-500">
              Interactive 3D WebGL paused (standard graphic mode active)
            </p>
          </div>
        )}

        {/* Floating 3D State Pill Overlay */}
        <div className="absolute bottom-4 left-4 flex items-center gap-2 pointer-events-none">
          <div className="px-3 py-1.5 rounded-xl bg-[#0B0E14]/85 backdrop-blur-md border border-white/10 text-white text-[11px] font-mono flex items-center gap-2 shadow-lg">
            <span className="w-2 h-2 rounded-full bg-[#10B981] animate-pulse" />
            <span>
              {activeStep === 'storyboard'
                ? 'Step 1: Single AI Storyboard Ingested'
                : viewMode === 'carousel'
                  ? 'Step 2: Sliced into 3 Seamless 4:5 Swipe Panels'
                  : 'Step 2: Rendered into 60 FPS 4K Motion Reel'}
            </span>
          </div>
        </div>

        {/* Animation Play/Pause & Reset Controls */}
        <div className="absolute bottom-4 right-4 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setIsPlaying((prev) => !prev)}
            title={isPlaying ? 'Pause 3D Loop' : 'Play 3D Loop'}
            className="w-8 h-8 rounded-lg bg-[#0B0E14]/80 hover:bg-[#0B0E14] text-white border border-white/10 backdrop-blur-sm flex items-center justify-center cursor-pointer transition-colors shadow-xs"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* â”€â”€â”€ Bottom Action Strip: Direct Studio Launch â”€â”€â”€ */}
      <div className="mt-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
          <Sparkles className="w-4 h-4 text-[#10B981]" />
          <span>
            Generate a wide storyboard in ChatGPT or Midjourney, then paste or drop it directly into Vistaro.
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTrySampleInStudio}
            className="px-4 py-2 rounded-xl bg-[#10B981] hover:bg-[#059669] text-white font-semibold flex items-center gap-2 cursor-pointer shadow-md transition-all"
          >
            <span>Slice This AI Storyboard in Studio</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
