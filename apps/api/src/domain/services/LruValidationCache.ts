/**
 * In-process LRU cache for validated tokens (CD1.1).
 *
 * - Keyed by SHA-256 of the presented token.
 * - TTL: 5 minutes — the bounded staleness window for role changes.
 * - Eviction: least-recently-used, max 1,000 entries.
 * - Per-replica, rebuildable from the database (RL3.3): losing it degrades
 *   latency only, never correctness.
 *
 * Implemented over a `Map` (insertion-ordered): a hit re-inserts the key to
 * mark it most-recently-used; an overflow evicts the oldest entry.
 */
export class LruValidationCache {
  private readonly entries = new Map<string, { value: CachedValidation; expiresAtMs: number }>();

  constructor(params: { maxEntries: number; ttlSeconds: number; now?: () => number }) {
    this.maxEntries = params.maxEntries;
    this.ttlMs = params.ttlSeconds * 1000;
    this.now = params.now ?? (() => Date.now());
  }

  private readonly maxEntries: number;
  private readonly ttlMs: number;
  private readonly now: () => number;

  /** Returns the cached validation for `key`, or null when absent or expired. */
  get(key: string): CachedValidation | null {
    const entry = this.entries.get(key);
    if (!entry) {
      return null;
    }
    if (entry.expiresAtMs <= this.now()) {
      this.entries.delete(key);
      return null;
    }
    // Mark as most-recently-used.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.value;
  }

  /** Stores a validation result, evicting the least-recently-used entry when full. */
  set(key: string, value: CachedValidation): void {
    if (this.entries.size >= this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (!oldest.done) {
        this.entries.delete(oldest.value);
      }
    }
    this.entries.set(key, { value, expiresAtMs: this.now() + this.ttlMs });
  }
}

/** Cached validation outcome: identity plus the token's own expiry (epoch seconds). */
export interface CachedValidation {
  readonly userId: string;
  readonly role: 'employee' | 'admin';
  readonly tokenExp: number;
}
