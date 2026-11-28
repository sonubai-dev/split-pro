/**
 * Phase 3: Production Observability, Structured Logging & Telemetry Collector
 */

export interface SystemMetricsSnapshot {
  uptimeSeconds: number;
  totalJobsSubmitted: number;
  totalJobsCompleted: number;
  totalJobsFailed: number;
  totalJobsBlockedBySafety: number;
  totalCreditsDebited: number;
  totalCreditsRefunded: number;
  activeSseClients: number;
  avgInferenceLatencyMs: number;
  timestamp: string;
}

class ObservabilityTelemetry {
  private readonly startTime = Date.now();
  private totalJobsSubmitted = 0;
  private totalJobsCompleted = 0;
  private totalJobsFailed = 0;
  private totalJobsBlockedBySafety = 0;
  private totalCreditsDebited = 0;
  private totalCreditsRefunded = 0;
  private activeSseClients = 0;
  private latencySamplesMs: number[] = [];

  public log(
    level: 'info' | 'warn' | 'error',
    component: string,
    message: string,
    meta?: Record<string, unknown>
  ) {
    const entry = {
      ts: new Date().toISOString(),
      level,
      component,
      message,
      ...(meta ? { meta } : {}),
    };
    if (level === 'error') {
      console.error(JSON.stringify(entry));
    } else if (level === 'warn') {
      console.warn(JSON.stringify(entry));
    } else {
      console.log(JSON.stringify(entry));
    }
  }

  public recordJobSubmitted(creditCost: number) {
    this.totalJobsSubmitted++;
    this.totalCreditsDebited += creditCost;
  }

  public recordJobCompleted(latencyMs: number) {
    this.totalJobsCompleted++;
    this.latencySamplesMs.push(latencyMs);
    if (this.latencySamplesMs.length > 200) {
      this.latencySamplesMs.shift();
    }
  }

  public recordJobFailed(refundedCredits: number) {
    this.totalJobsFailed++;
    this.totalCreditsRefunded += refundedCredits;
  }

  public recordSafetyBlock() {
    this.totalJobsBlockedBySafety++;
  }

  public setActiveSseClients(count: number) {
    this.activeSseClients = count;
  }

  public getSnapshot(): SystemMetricsSnapshot {
    const avgLatency =
      this.latencySamplesMs.length > 0
        ? Math.round(
            this.latencySamplesMs.reduce((a, b) => a + b, 0) / this.latencySamplesMs.length
          )
        : 0;

    return {
      uptimeSeconds: Math.floor((Date.now() - this.startTime) / 1000),
      totalJobsSubmitted: this.totalJobsSubmitted,
      totalJobsCompleted: this.totalJobsCompleted,
      totalJobsFailed: this.totalJobsFailed,
      totalJobsBlockedBySafety: this.totalJobsBlockedBySafety,
      totalCreditsDebited: this.totalCreditsDebited,
      totalCreditsRefunded: this.totalCreditsRefunded,
      activeSseClients: this.activeSseClients,
      avgInferenceLatencyMs: avgLatency,
      timestamp: new Date().toISOString(),
    };
  }
}

export const telemetry = new ObservabilityTelemetry();
