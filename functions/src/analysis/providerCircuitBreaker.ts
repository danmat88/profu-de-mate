const DEFAULT_FAILURE_THRESHOLD = 4;
const DEFAULT_COOLDOWN_MS = 60_000;

export class ProviderCircuitBreaker {
  private consecutiveFailures = 0;
  private openedAt: number | null = null;
  private probeInFlight = false;
  private probeStartedAt: number | null = null;

  constructor(
    private readonly failureThreshold = DEFAULT_FAILURE_THRESHOLD,
    private readonly cooldownMs = DEFAULT_COOLDOWN_MS,
  ) {}

  canRequest(now = Date.now()): boolean {
    if (this.openedAt === null) {
      if (this.probeInFlight) {
        if (this.probeStartedAt !== null && now - this.probeStartedAt < this.cooldownMs) {
          return false;
        }
        this.probeInFlight = false;
        this.probeStartedAt = null;
      }
      return true;
    }
    if (now - this.openedAt < this.cooldownMs) return false;

    // Permit a single half-open probe after the cooldown so concurrent callers
    // cannot stampede an unhealthy upstream provider.
    this.consecutiveFailures = this.failureThreshold - 1;
    this.openedAt = null;
    this.probeInFlight = true;
    this.probeStartedAt = now;
    return true;
  }

  recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.openedAt = null;
    this.probeInFlight = false;
    this.probeStartedAt = null;
  }

  recordFailure(now = Date.now()): void {
    this.probeInFlight = false;
    this.probeStartedAt = null;
    this.consecutiveFailures += 1;
    if (this.consecutiveFailures >= this.failureThreshold) this.openedAt = now;
  }

  releaseProbe(): void {
    this.probeInFlight = false;
    this.probeStartedAt = null;
  }
}
