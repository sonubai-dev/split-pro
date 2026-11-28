import { GenerationJob, GenerationParams, JobStatus } from '../types/generative';
import { evaluatePromptSafety } from '../server/promptSafetyGuard';
import { getUserCredits, syncCreditsToFirestore } from '../lib/firebase';

type JobSubscriber = (jobs: GenerationJob[]) => void;
type CreditSubscriber = (credits: number) => void;

class ApiHttpError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'ApiHttpError';
  }
}

const DEFAULT_STARTER_CREDITS = 250;

class GenerativeQueueEngine {
  private jobs: GenerationJob[] = [];
  private jobSubscribers: Set<JobSubscriber> = new Set();
  private creditSubscribers: Set<CreditSubscriber> = new Set();
  private userCredits: number = DEFAULT_STARTER_CREDITS;
  private activeWorkers: number = 0;
  private readonly maxConcurrency: number = 2;

  // API adapter & auth sync state
  private apiBaseUrl: string = '';
  private onlineMode: boolean = false;
  private userId: string | null = null;
  private authGeneration: number = 0;
  private creditMutationVersion: number = 0;
  public sseReconnectAttempts: Map<string, number> = new Map();
  private activeSseSources: Map<string, EventSource> = new Map();
  private sseReconnectTimers: Map<string, ReturnType<typeof setTimeout>> = new Map();
  private inFlightControllers: Map<string, AbortController> = new Map();
  private activeApiJobs: Set<string> = new Set();
  private serverJobIds: Map<string, string> = new Map();
  private modeSubscribers: Set<(isSimulation: boolean) => void> = new Set();

  constructor() {
    this.userCredits = this.readLocalCredits(null);

    if (typeof import.meta !== 'undefined' && (import.meta as any).env?.VITE_API_BASE_URL) {
      this.apiBaseUrl = String((import.meta as any).env.VITE_API_BASE_URL).replace(/\/+$/, '');
      this.onlineMode = true;
    }
  }

  private getCreditStorageKey(uid: string | null): string {
    return uid ? `vistaro_user_credits_${uid}` : 'vistaro_user_credits_anon';
  }

  private readLocalCredits(uid: string | null): number {
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      try {
        const scoped = window.localStorage.getItem(this.getCreditStorageKey(uid));
        if (scoped !== null) {
          const parsed = parseInt(scoped, 10);
          if (!isNaN(parsed) && parsed >= 0) return parsed;
        }
        if (!uid) {
          const legacy = window.localStorage.getItem('vistaro_user_credits');
          if (legacy !== null) {
            const parsed = parseInt(legacy, 10);
            if (!isNaN(parsed) && parsed >= 0) return parsed;
          }
        }
      } catch {
        // localStorage unavailable — use default
      }
    }
    return DEFAULT_STARTER_CREDITS;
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
    if (uid === this.userId) return;
    this.userId = uid;
    this.authGeneration++;
    const gen = this.authGeneration;
    this.userCredits = this.readLocalCredits(uid);
    this.notifyCredits(false);
    if (uid) {
      this.loadCreditsFromFirestore(uid, gen);
    }
  }

  public getUserId(): string | null {
    return this.userId;
  }

  private async loadCreditsFromFirestore(uid: string, gen: number): Promise<void> {
    const startMutationVersion = this.creditMutationVersion;
    try {
      const remoteCredits = await getUserCredits(uid);
      if (
        this.authGeneration === gen &&
        this.userId === uid &&
        this.creditMutationVersion === startMutationVersion
      ) {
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
    if (syncRemote) {
      this.creditMutationVersion++;
    }
    if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
      try {
        window.localStorage.setItem(this.getCreditStorageKey(this.userId), this.userCredits.toString());
      } catch {
        // skip
      }
    }
    this.creditSubscribers.forEach((fn) => fn(this.userCredits));
    if (syncRemote && this.userId) {
      syncCreditsToFirestore(this.userId, this.userCredits).catch(() => {});
    }
  }

  public topUpCredits(amount: number): number {
    if (amount > 0) {
      this.userCredits += amount;
      this.notifyCredits();
    }
    return this.userCredits;
  }

  public submitJob(params: GenerationParams): { success: boolean; jobId?: string; error?: string } {
    const safety = evaluatePromptSafety(params.prompt, params.negativePrompt);
    if (!safety.allowed) {
      return {
        success: false,
        error: safety.reason || 'Prompt rejected by safety guard.',
      };
    }

    const creditCost = params.durationSec === 10 ? 30 : 15;

    if (this.userCredits < creditCost) {
      return {
        success: false,
        error: `Insufficient balance. This ${params.durationSec}s ${params.model} generation requires ${creditCost} credits (current balance: ${this.userCredits}).`,
      };
    }

    this.userCredits -= creditCost;
    this.notifyCredits();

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

    this.processNextInQueue();

    return { success: true, jobId };
  }

  private releaseApiWorker(jobId: string): boolean {
    if (this.activeApiJobs.delete(jobId)) {
      this.activeWorkers = Math.max(0, this.activeWorkers - 1);
      return true;
    }
    return false;
  }

  private cleanupJobResources(jobId: string) {
    const controller = this.inFlightControllers.get(jobId);
    if (controller) {
      controller.abort();
      this.inFlightControllers.delete(jobId);
    }

    const timer = this.sseReconnectTimers.get(jobId);
    if (timer) {
      clearTimeout(timer);
      this.sseReconnectTimers.delete(jobId);
    }

    const sse = this.activeSseSources.get(jobId);
    if (sse) {
      sse.close();
      this.activeSseSources.delete(jobId);
    }
    this.sseReconnectAttempts.delete(jobId);
  }

  public cancelJob(jobId: string): boolean {
    const job = this.jobs.find((j) => j.id === jobId);
    if (!job || job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled') {
      return false;
    }

    job.status = 'cancelled';
    job.stepDescription = 'Cancelled by user. Credits refunded.';
    job.completedAt = Date.now();

    this.userCredits += job.creditCost;
    this.notifyCredits();
    this.notifyJobs();

    const serverJobId = this.serverJobIds.get(jobId);
    this.serverJobIds.delete(jobId);
    if (!this.isSimulationMode() && serverJobId) {
      fetch(`${this.apiBaseUrl}/api/jobs/${encodeURIComponent(serverJobId)}/cancel`, {
        method: 'POST',
      }).catch(() => {});
    }

    this.cleanupJobResources(jobId);
    if (this.releaseApiWorker(jobId)) {
      this.processNextInQueue();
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
    this.activeApiJobs.add(nextJob.id);
    nextJob.status = 'initializing';
    nextJob.startedAt = Date.now();
    nextJob.stepDescription = 'Connecting to GPU cluster...';
    this.notifyJobs();

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (controller) {
      this.inFlightControllers.set(nextJob.id, controller);
    }

    try {
      const res = await fetch(`${this.apiBaseUrl}/api/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller?.signal,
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

      this.inFlightControllers.delete(nextJob.id);
      if (this.isCancelled(nextJob)) {
        this.releaseApiWorker(nextJob.id);
        this.processNextInQueue();
        return;
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const msg = data.error || `API error ${res.status}`;
        if (res.status >= 400 && res.status < 500) {
          throw new ApiHttpError(res.status, msg);
        }
        throw new Error(msg);
      }

      const data = await res.json();
      if (this.isCancelled(nextJob)) {
        if (data.jobId) {
          fetch(`${this.apiBaseUrl}/api/jobs/${encodeURIComponent(data.jobId)}/cancel`, {
            method: 'POST',
          }).catch(() => {});
        }
        this.releaseApiWorker(nextJob.id);
        this.processNextInQueue();
        return;
      }

      const serverJobId = data.jobId || nextJob.id;
      this.serverJobIds.set(nextJob.id, serverJobId);
      nextJob.stepDescription = `Job ${serverJobId} accepted — connecting to progress stream...`;
      this.notifyJobs();

      this.connectSseStream(nextJob, serverJobId);
    } catch (err: any) {
      this.inFlightControllers.delete(nextJob.id);
      if (this.isCancelled(nextJob) || err?.name === 'AbortError') {
        this.releaseApiWorker(nextJob.id);
        this.processNextInQueue();
        return;
      }

      if (err instanceof ApiHttpError) {
        nextJob.status = 'failed';
        nextJob.error = err.message;
        nextJob.stepDescription = `${err.message} Credits refunded.`;
        nextJob.completedAt = Date.now();
        this.userCredits += nextJob.creditCost;
        this.notifyCredits();
        this.notifyJobs();
        this.releaseApiWorker(nextJob.id);
        this.processNextInQueue();
        return;
      }

      console.warn('[VistaroAI Queue] API unreachable, falling back to simulation:', err?.message);
      this.setOnlineMode(false);
      this.releaseApiWorker(nextJob.id);
      nextJob.status = 'queued';
      nextJob.stepDescription = 'Queued in distributed GPU pipeline...';
      this.notifyJobs();
      this.processNextInQueueSimulation();
    }
  }

  private connectSseStream(job: GenerationJob, serverJobId: string) {
    if (this.isCancelled(job)) {
      this.releaseApiWorker(job.id);
      this.processNextInQueue();
      return;
    }

    if (typeof EventSource === 'undefined') {
      job.status = 'failed';
      job.error = 'Streaming progress is not supported in this environment.';
      job.stepDescription = 'Streaming unsupported. Credits refunded.';
      job.completedAt = Date.now();
      this.userCredits += job.creditCost;
      this.notifyCredits();
      this.notifyJobs();
      this.releaseApiWorker(job.id);
      this.processNextInQueue();
      return;
    }

    const params = new URLSearchParams({ jobId: serverJobId });
    if (this.userId) params.set('userId', this.userId);
    const url = `${this.apiBaseUrl}/api/generations/stream?${params.toString()}`;
    const source = new EventSource(url);
    this.activeSseSources.set(job.id, source);
    if (!this.sseReconnectAttempts.has(job.id)) {
      this.sseReconnectAttempts.set(job.id, 0);
    }

    source.addEventListener('job_progress', (event: MessageEvent) => {
      if (this.isCancelled(job)) return;
      try {
        const payload = JSON.parse(event.data);
        if (payload.jobId !== serverJobId) return;

        this.sseReconnectAttempts.set(job.id, 0);
        job.progress = payload.progressPercent ?? job.progress;
        job.stepDescription = payload.stepMessage ?? job.stepDescription;
        if (payload.status) job.status = payload.status as JobStatus;
        if (payload.outputMediaUrl) job.outputVideoUrl = payload.outputMediaUrl;
        if (payload.error) job.error = payload.error;
        this.notifyJobs();

        if (payload.status === 'completed' || payload.status === 'failed') {
          job.completedAt = Date.now();
          this.cleanupJobResources(job.id);
          this.releaseApiWorker(job.id);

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
      source.close();
      this.activeSseSources.delete(job.id);

      if (this.isCancelled(job) || job.status === 'completed' || job.status === 'failed') {
        return;
      }

      const attempts = (this.sseReconnectAttempts.get(job.id) || 0) + 1;
      this.sseReconnectAttempts.set(job.id, attempts);

      if (attempts <= 1) {
        job.stepDescription = 'Connection interrupted — reconnecting...';
        this.notifyJobs();
        const timer = setTimeout(() => {
          this.sseReconnectTimers.delete(job.id);
          if (!this.isCancelled(job) && job.status !== 'completed' && job.status !== 'failed') {
            this.connectSseStream(job, serverJobId);
          }
        }, 2000);
        this.sseReconnectTimers.set(job.id, timer);
        return;
      }

      this.cleanupJobResources(job.id);
      job.status = 'failed';
      job.error = 'Lost connection to GPU progress stream.';
      job.stepDescription = 'Connection lost. Credits refunded.';
      job.completedAt = Date.now();
      this.userCredits += job.creditCost;
      this.notifyCredits();
      this.notifyJobs();
      this.releaseApiWorker(job.id);
      this.processNextInQueue();
    };
  }

  // ── Simulation path ─────────────────────────────────────────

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
      await new Promise((r) => setTimeout(r, 1200));
      if (this.isCancelled(nextJob)) return;

      nextJob.status = 'sampling';
      nextJob.currentStep = 2;
      for (let p = 20; p <= 75; p += 10) {
        if (this.isCancelled(nextJob)) return;
        nextJob.progress = p;
        nextJob.stepDescription = `Stage 2/4: DiT Diffusion Sampling [${Math.round((p - 20) / 0.55)}%] (Camera: ${nextJob.params.cameraMotion.type.replace('_', ' ').toUpperCase()})...`;
        this.notifyJobs();
        await new Promise((r) => setTimeout(r, 450));
      }

      if (this.isCancelled(nextJob)) return;
      nextJob.status = 'upscaling';
      nextJob.currentStep = 3;
      nextJob.progress = 85;
      nextJob.stepDescription = `Stage 3/4: Real-ESRGAN Spatial Upscaling to ${nextJob.params.resolution}...`;
      this.notifyJobs();
      await new Promise((r) => setTimeout(r, 1000));

      if (this.isCancelled(nextJob)) return;
      nextJob.status = 'encoding';
      nextJob.currentStep = 4;
      nextJob.progress = 95;
      nextJob.stepDescription = `Stage 4/4: FFmpeg H.264 muxing & Cloudflare CDN distribution...`;
      this.notifyJobs();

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
        this.userCredits += nextJob.creditCost;
        this.notifyCredits();
        this.notifyJobs();
      }
    } finally {
      this.activeWorkers = Math.max(0, this.activeWorkers - 1);
      this.processNextInQueue();
    }
  }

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
