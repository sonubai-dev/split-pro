import { GenerationJob, GenerationParams, JobStatus } from '../types/generative';
import { evaluatePromptSafety } from '../server/promptSafetyGuard';
import { getUserCredits, syncCreditsToFirestore } from '../lib/firebase';

type JobSubscriber = (jobs: GenerationJob[]) => void;
type CreditSubscriber = (credits: number) => void;

class GenerativeQueueEngine {
  private jobs: GenerationJob[] = [];
  private jobSubscribers: Set<JobSubscriber> = new Set();
  private creditSubscribers: Set<CreditSubscriber> = new Set();
  private userCredits: number = 250;
  private activeWorkers: number = 0;
  private readonly maxConcurrency: number = 2;

  // API adapter fields
  private apiBaseUrl: string = '';
  private onlineMode: boolean = false;
  private userId: string | null = null;
  public sseReconnectAttempts: Map<string, number> = new Map();
  private activeSseSources: Map<string, EventSource> = new Map();
  private serverJobIds: Map<string, string> = new Map();
  private modeSubscribers: Set<(isSimulation: boolean) => void> = new Set();

  constructor() {
    // Load persisted state if available in browser
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      try {
        const savedCredits = window.localStorage.getItem('vistaro_user_credits');
        if (savedCredits) {
          const parsed = parseInt(savedCredits, 10);
          if (!isNaN(parsed)) this.userCredits = parsed;
        }
      } catch {
        // localStorage not available — use default
      }
    }

    // Check for VITE_API_BASE_URL at construction (browser only)
    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) {
      this.apiBaseUrl = String((import.meta as any).env.VITE_API_BASE_URL).replace(/\/+$/, '');
      this.onlineMode = true;
    }
  }

  // ── API adapter methods ──────────────────────────────────────

  public setApiBaseUrl(url: string): void {
    this.apiBaseUrl = url.replace(/\/+$/, '');
    if (this.apiBaseUrl) {
      this.onlineMode = true;
      this.notifyMode();
    }
  }

  public getApiBaseUrl(): string {
    return this.apiBaseUrl;
  }

  public setOnlineMode(online: boolean): void {
    this.onlineMode = online;
    this.notifyMode();
  }

  public isSimulationMode(): boolean {
    return !this.onlineMode;
  }

  public subscribeMode(fn: (isSimulation: boolean) => void): () => void {
    this.modeSubscribers.add(fn);
    fn(this.isSimulationMode());
    return () => this.modeSubscribers.delete(fn);
  }

  private notifyMode() {
    const sim = this.isSimulationMode();
    this.modeSubscribers.forEach((fn) => fn(sim));
  }

  public async checkApiHealth(): Promise<boolean> {
    if (typeof fetch === 'undefined') return false;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 1500) : null;
    try {
      const res = await fetch(`${this.apiBaseUrl}/api/health`, {
        method: 'GET',
        signal: controller?.signal,
      });
      const healthy = res.ok;
      this.setOnlineMode(healthy);
      return healthy;
    } catch {
      this.setOnlineMode(false);
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  public setUserId(uid: string | null): void {
    this.userId = uid;
    if (uid) {
      this.loadCreditsFromFirestore(uid);
    }
  }

  public getUserId(): string | null {
    return this.userId;
  }

  private async loadCreditsFromFirestore(uid: string): Promise<void> {
    try {
      const remoteCredits = await getUserCredits(uid);
      if (this.userId === uid) {
        this.userCredits = remoteCredits;
        this.notifyCredits(false);
      }
    } catch {
      // Non-blocking fallback to existing local balance
    }
  }

  // ── Existing public interface (unchanged) ────────────────────

  public getCredits(): number {
    return this.userCredits;
  }

  public getJobs(): GenerationJob[] {
    return [...this.jobs];
  }

  public subscribeJobs(fn: JobSubscriber): () => void {
    this.jobSubscribers.add(fn);
    fn(this.getJobs());
    return () => this.jobSubscribers.delete(fn);
  }

  public subscribeCredits(fn: CreditSubscriber): () => void {
    this.creditSubscribers.add(fn);
    fn(this.userCredits);
    return () => this.creditSubscribers.delete(fn);
  }

  private notifyJobs() {
    const list = this.getJobs();
    this.jobSubscribers.forEach((fn) => fn(list));
  }

  private notifyCredits(syncRemote = true) {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      try {
        window.localStorage.setItem('vistaro_user_credits', this.userCredits.toString());
      } catch {
        // skip
      }
    }
    this.creditSubscribers.forEach((fn) => fn(this.userCredits));
    if (syncRemote && this.userId) {
      syncCreditsToFirestore(this.userId, this.userCredits).catch(() => {});
    }
  }

  /**
   * Credit Top-Up (simulates Stripe/Polar webhook credit grant)
   */
  public topUpCredits(amount: number): number {
    if (amount > 0) {
      this.userCredits += amount;
      this.notifyCredits();
    }
    return this.userCredits;
  }

  /**
   * Pre-Flight Safety Check + Atomic Credit Debit & Job Submission
   */
  public submitJob(params: GenerationParams): { success: boolean; jobId?: string; error?: string } {
    // 0. Phase 3 Pre-Flight Prompt Safety & Injection Guard
    const safety = evaluatePromptSafety(params.prompt, params.negativePrompt);
    if (!safety.allowed) {
      return {
        success: false,
        error: safety.reason || 'Prompt rejected by safety guard.',
      };
    }

    const creditCost = params.durationSec === 10 ? 30 : 15;

    // 1. ACID Credit verification check
    if (this.userCredits < creditCost) {
      return {
        success: false,
        error: `Insufficient balance. This ${params.durationSec}s ${params.model} generation requires ${creditCost} credits (current balance: ${this.userCredits}).`,
      };
    }

    // 2. Atomic Credit Debit
    this.userCredits -= creditCost;
    this.notifyCredits();

    // 3. Enqueue Job
    const jobId = `job_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newJob: GenerationJob = {
      id: jobId,
      status: 'queued',
      progress: 0,
      stepDescription: 'Queued in distributed GPU pipeline...',
      currentStep: 0,
      totalSteps: 4,
      createdAt: Date.now(),
      params,
      creditCost,
      queuePosition: this.jobs.filter((j) => j.status === 'queued').length + 1,
    };

    this.jobs.unshift(newJob);
    this.notifyJobs();

    // Trigger queue consumer (API or simulation)
    this.processNextInQueue();

    return { success: true, jobId };
  }

  /**
   * Cancel Job & Automatic Credit Refund
   */
  public cancelJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return false;
    }

    job.status = 'cancelled';
    job.stepDescription = 'Cancelled by user. Credits refunded.';
    job.completedAt = Date.now();

    // Automatic Refund on cancel before final render
    this.userCredits += job.creditCost;
    this.notifyCredits();
    this.notifyJobs();

    // If online, also notify the API
    if (!this.isSimulationMode()) {
      const targetJobId = this.serverJobIds.get(jobId) || jobId;
      fetch(`${this.apiBaseUrl}/api/jobs/${encodeURIComponent(targetJobId)}/cancel`, {
        method: 'POST',
      }).catch(() => {});
    }
    this.serverJobIds.delete(jobId);

    // Close any SSE source for this job
    const sse = this.activeSseSources.get(jobId);
    if (sse) {
      sse.close();
      this.activeSseSources.delete(jobId);
      this.sseReconnectAttempts.delete(jobId);
    }

    return true;
  }

  // ── Queue Dispatcher ────────────────────────────────────────

  private async processNextInQueue() {
    if (this.isSimulationMode()) {
      return this.processNextInQueueSimulation();
    }
    return this.processNextInQueueApi();
  }

  // ── API-connected path ──────────────────────────────────────

  private async processNextInQueueApi() {
    if (this.activeWorkers >= this.maxConcurrency) return;

    const nextJob = this.jobs.slice().reverse().find((j) => j.status === 'queued');
    if (!nextJob) return;

    this.activeWorkers++;
    nextJob.status = 'initializing';
    nextJob.startedAt = Date.now();
    nextJob.stepDescription = 'Connecting to GPU cluster...';
    this.notifyJobs();

    try {
      const res = await fetch(`${this.apiBaseUrl}/api/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: this.userId || 'user_default',
          prompt: nextJob.params.prompt,
          negativePrompt: nextJob.params.negativePrompt,
          model: nextJob.params.model,
          durationSeconds: nextJob.params.durationSec,
          fps: nextJob.params.fps,
          seed: nextJob.params.seed,
          cameraMotion: nextJob.params.cameraMotion,
          resolution: {
            width: nextJob.params.resolution === '4k' ? 3840 : nextJob.params.resolution === '1080p' ? 1920 : 1280,
            height: nextJob.params.resolution === '4k' ? 2160 : nextJob.params.resolution === '1080p' ? 1080 : 720,
          },
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `API error ${res.status}`);
      }

      const data = await res.json();
      const serverJobId = data.jobId || nextJob.id;
      this.serverJobIds.set(nextJob.id, serverJobId);
      nextJob.stepDescription = `Job ${serverJobId} accepted — connecting to progress stream...`;
      this.notifyJobs();

      // Open SSE stream for progress updates
      this.connectSseStream(nextJob, serverJobId);
    } catch (err: any) {
      // Network error — fall back to simulation for this job
      console.warn('[VistaroAI Queue] API unreachable, falling back to simulation:', err.message);
      this.setOnlineMode(false);
      this.activeWorkers--;
      nextJob.status = 'queued';
      nextJob.stepDescription = 'Queued in distributed GPU pipeline...';
      this.notifyJobs();
      this.processNextInQueueSimulation();
    }
  }

  private connectSseStream(job: GenerationJob, serverJobId: string) {
    if (typeof EventSource === 'undefined') {
      // No SSE support — fall back
      this.activeWorkers--;
      return;
    }

    const url = `${this.apiBaseUrl}/api/generations/stream`;
    const source = new EventSource(url);
    this.activeSseSources.set(job.id, source);
    this.sseReconnectAttempts.set(job.id, 0);

    source.addEventListener('job_progress', (event: MessageEvent) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.jobId !== serverJobId) return;

        job.progress = payload.progressPercent ?? job.progress;
        job.stepDescription = payload.stepMessage ?? job.stepDescription;
        if (payload.status) job.status = payload.status as JobStatus;
        if (payload.outputMediaUrl) job.outputVideoUrl = payload.outputMediaUrl;
        if (payload.error) job.error = payload.error;
        this.notifyJobs();

        if (payload.status === 'completed' || payload.status === 'failed') {
          source.close();
          this.activeSseSources.delete(job.id);
          this.sseReconnectAttempts.delete(job.id);
          this.activeWorkers--;

          if (payload.status === 'failed') {
            this.userCredits += job.creditCost;
            this.notifyCredits();
          }

          this.processNextInQueue();
        }
      } catch {
        // malformed SSE data — ignore
      }
    });

    source.onerror = () => {
      const attempts = (this.sseReconnectAttempts.get(job.id) || 0) + 1;
      this.sseReconnectAttempts.set(job.id, attempts);

      if (attempts >= 2) {
        source.close();
        this.activeSseSources.delete(job.id);
        this.sseReconnectAttempts.delete(job.id);
        job.status = 'failed';
        job.error = 'Lost connection to GPU progress stream.';
        job.stepDescription = 'Connection lost. Credits refunded.';
        this.userCredits += job.creditCost;
        this.notifyCredits();
        this.notifyJobs();
        this.activeWorkers--;
        this.processNextInQueue();
      }
      // First failure — EventSource auto-reconnects
    };
  }

  // ── Simulation path (original logic) ────────────────────────

  private isCancelled(job: GenerationJob): boolean {
    return job.status === 'cancelled';
  }

  private async processNextInQueueSimulation() {
    if (this.activeWorkers >= this.maxConcurrency) return;

    const nextJob = this.jobs.slice().reverse().find((j) => j.status === 'queued');
    if (!nextJob) return;

    this.activeWorkers++;
    nextJob.status = 'initializing';
    nextJob.startedAt = Date.now();
    nextJob.stepDescription = `Stage 1/4: Initializing ${nextJob.params.model} latents & camera vectors...`;
    nextJob.currentStep = 1;
    nextJob.progress = 10;
    this.notifyJobs();

    try {
      // Stage 1: Latent setup (1.2s)
      await new Promise((r) => setTimeout(r, 1200));
      if (this.isCancelled(nextJob)) return;

      // Stage 2: Temporal Diffusion Sampling (steps 20% to 75%)
      nextJob.status = 'sampling';
      nextJob.currentStep = 2;
      for (let p = 20; p <= 75; p += 10) {
        if (this.isCancelled(nextJob)) return;
        nextJob.progress = p;
        nextJob.stepDescription = `Stage 2/4: DiT Diffusion Sampling [${Math.round((p - 20) / 0.55)}%] (Camera: ${nextJob.params.cameraMotion.type.replace('_', ' ').toUpperCase()})...`;
        this.notifyJobs();
        await new Promise((r) => setTimeout(r, 450));
      }

      // Stage 3: Super-Resolution Upscaling (steps 75% to 90%)
      if (this.isCancelled(nextJob)) return;
      nextJob.status = 'upscaling';
      nextJob.currentStep = 3;
      nextJob.progress = 85;
      nextJob.stepDescription = `Stage 3/4: Real-ESRGAN Spatial Upscaling to ${nextJob.params.resolution}...`;
      this.notifyJobs();
      await new Promise((r) => setTimeout(r, 1000));

      // Stage 4: MP4 Rendering & CDN Delivery
      if (this.isCancelled(nextJob)) return;
      nextJob.status = 'encoding';
      nextJob.currentStep = 4;
      nextJob.progress = 95;
      nextJob.stepDescription = `Stage 4/4: FFmpeg H.264 muxing & Cloudflare CDN distribution...`;
      this.notifyJobs();

      // Generate actual cinematic synthetic video canvas artifact
      const outputVideoUrl = await this.generateProceduralVideoResult(nextJob.params);

      nextJob.status = 'completed';
      nextJob.progress = 100;
      nextJob.stepDescription = `Completed in ${((Date.now() - (nextJob.startedAt || Date.now())) / 1000).toFixed(1)}s`;
      nextJob.completedAt = Date.now();
      nextJob.outputVideoUrl = outputVideoUrl;
      this.notifyJobs();
    } catch (err: any) {
      if (!this.isCancelled(nextJob)) {
        nextJob.status = 'failed';
        nextJob.error = err.message || 'GPU out of memory or inference worker timeout.';
        nextJob.stepDescription = 'Inference failed. Credits refunded automatically.';
        // Auto-refund on worker error
        this.userCredits += nextJob.creditCost;
        this.notifyCredits();
        this.notifyJobs();
      }
    } finally {
      this.activeWorkers--;
      this.processNextInQueue();
    }
  }

  /**
   * Generates a high-quality playable video blob / canvas stream for preview
   */
  private async generateProceduralVideoResult(params: GenerationParams): Promise<string> {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = params.aspectRatio === '9:16' ? 576 : params.aspectRatio === '1:1' ? 720 : 1280;
      canvas.height = params.aspectRatio === '9:16' ? 1024 : params.aspectRatio === '1:1' ? 720 : 720;
      const ctx = canvas.getContext('2d');

      if (!ctx || typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
        return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
      }

      const stream = canvas.captureStream(30);
      const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
      const chunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };

      const renderPromise = new Promise<string>((resolve) => {
        recorder.onstop = () => {
          const blob = new Blob(chunks, { type: 'video/webm' });
          resolve(URL.createObjectURL(blob));
        };
      });

      recorder.start();

      const totalFrames = 45;
      for (let f = 0; f < totalFrames; f++) {
        const t = f / totalFrames;
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, '#0F172A');
        grad.addColorStop(0.5, '#1E1B4B');
        grad.addColorStop(1, '#020617');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const cx = canvas.width / 2 + Math.sin(t * Math.PI * 2) * (canvas.width * 0.2);
        const cy = canvas.height / 2 + Math.cos(t * Math.PI * 2) * (canvas.height * 0.15);
        const orbGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 240);
        orbGrad.addColorStop(0, '#FF4B26');
        orbGrad.addColorStop(0.4, '#8B5CF6');
        orbGrad.addColorStop(1, 'transparent');
        ctx.fillStyle = orbGrad;
        ctx.beginPath();
        ctx.arc(cx, cy, 240, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 24px monospace';
        ctx.fillText(`VISTARO GENERATIVE ENGINE [${params.model.toUpperCase()}]`, 32, 60);
        ctx.font = '16px monospace';
        ctx.fillStyle = '#94A3B8';
        ctx.fillText(`PROMPT: "${params.prompt.substring(0, 48)}..."`, 32, 95);
        ctx.fillText(`MOTION: ${params.cameraMotion.type.toUpperCase()} | CURVE: ${params.cameraMotion.curve}`, 32, 125);
        ctx.fillText(`RESOLUTION: ${params.resolution} | FPS: ${params.fps} | SEED: ${params.seed}`, 32, 155);

        await new Promise((r) => setTimeout(r, 20));
      }

      recorder.stop();
      return await renderPromise;
    } catch {
      return 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
    }
  }
}

export const generativeQueue = new GenerativeQueueEngine();
