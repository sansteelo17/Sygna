import { InputError } from "./analytics.js";

interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();
const MAX_BUCKETS = 5000;

function pruneBuckets(now: number): void {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }

  if (buckets.size <= MAX_BUCKETS) {
    return;
  }

  for (const key of buckets.keys()) {
    buckets.delete(key);
    if (buckets.size <= MAX_BUCKETS) {
      break;
    }
  }
}

export function enforceRateLimit(key: string, maxRequests: number, windowMs: number): void {
  if (!key || maxRequests <= 0 || windowMs <= 0) {
    return;
  }

  const now = Date.now();
  const existing = buckets.get(key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(key, {
      count: 1,
      resetAt: now + windowMs
    });
    pruneBuckets(now);
    return;
  }

  existing.count += 1;
  if (existing.count > maxRequests) {
    const retryAfterSeconds = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
    throw new InputError(`Rate limit exceeded. Retry in about ${retryAfterSeconds}s.`, 429);
  }

  pruneBuckets(now);
}
