import { NextRequest } from 'next/server';



/** Trusted origins for CORS — only these or matching patterns are reflected back. */
const ALLOWED_ORIGINS = new Set([
  'https://chuti.bnfcorporate.com',
  'https://qc-manager-app.vercel.app',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
  'http://localhost:3000',
  'http://localhost:3001',
]);

const DEFAULT_ALLOWED_ORIGIN = 'https://chuti.bnfcorporate.com';

function isOriginAllowed(origin: string): boolean {
  if (!origin) return false;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    const url = new URL(origin);
    const host = url.hostname.toLowerCase();
    if (host.endsWith('.bnfcorporate.com') || host === 'bnfcorporate.com') return true;
    if (host === 'qc-manager-app.vercel.app' || (host.startsWith('qc-manager-app-') && host.endsWith('.vercel.app'))) {
      return true;
    }
    if (url.protocol === 'tauri:' || url.protocol === 'capacitor:' || host === 'tauri.localhost') {
      return true;
    }
    if (process.env.NODE_ENV !== 'production' && (host === 'localhost' || host === '127.0.0.1')) {
      return true;
    }
  } catch {
    if (origin.startsWith('tauri://') || origin.startsWith('capacitor://')) {
      return true;
    }
  }
  return false;
}

export function getCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get('origin') || '';
  const allowedOrigin = isOriginAllowed(origin) ? origin : DEFAULT_ALLOWED_ORIGIN;

  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}

/**
 * Extracts a client IP address preferring trusted reverse-proxy headers
 * (Vercel / Nginx) over spoofable multi-hop forwarded headers.
 */
export function getClientIp(request: NextRequest): string {
  const vercelForwarded = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim();
  if (vercelForwarded) return vercelForwarded;

  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  if (forwarded) return forwarded;

  return '127.0.0.1';
}

/**
 * Bounded in-memory rate limiter.
 * Automatically prunes stale entries and evicts oldest keys to prevent unbounded growth.
 */
export class RateLimiter {
  private map = new Map<string, number[]>();
  private readonly windowMs: number;
  private readonly maxRequests: number;
  private readonly maxEntries: number;

  constructor(windowMs: number, maxRequests: number, maxEntries = 10000) {
    this.windowMs = windowMs;
    this.maxRequests = maxRequests;
    this.maxEntries = maxEntries;
  }

  /**
   * Returns true if the key has exceeded the rate limit.
   * Automatically prunes expired timestamps and evicts stale/oldest entries.
   */
  isLimited(key: string): boolean {
    const now = Date.now();

    // Periodic cleanup: evict stale entries when map reaches capacity
    if (this.map.size >= this.maxEntries) {
      for (const [k, timestamps] of this.map) {
        const active = timestamps.filter(t => now - t < this.windowMs);
        if (active.length === 0) {
          this.map.delete(k);
        } else {
          this.map.set(k, active);
        }
      }
      // If still at capacity under a distinct-IP flood, evict oldest entries (FIFO)
      while (this.map.size >= this.maxEntries) {
        const oldestKey = this.map.keys().next().value;
        if (oldestKey === undefined) break;
        this.map.delete(oldestKey);
      }
    }

    const existing = this.map.get(key);
    if (!existing) {
      this.map.set(key, [now]);
      return false;
    }

    const timestamps = existing.filter(t => now - t < this.windowMs);
    if (timestamps.length >= this.maxRequests) {
      this.map.set(key, timestamps);
      return true;
    }

    timestamps.push(now);
    this.map.set(key, timestamps);
    return false;
  }
}

/**
 * Simple cooldown-based rate limiter (one request per cooldown period).
 * Used for per-user throttling (e.g., push notification spam prevention).
 */
export class CooldownLimiter {
  private map = new Map<string, number>();
  private readonly cooldownMs: number;
  private readonly maxEntries: number;

  constructor(cooldownMs: number, maxEntries = 10000) {
    this.cooldownMs = cooldownMs;
    this.maxEntries = maxEntries;
  }

  /**
   * Returns true if the key is still within the cooldown period.
   */
  isLimited(key: string): boolean {
    const now = Date.now();

    // Periodic cleanup
    if (this.map.size > this.maxEntries) {
      for (const [k, timestamp] of this.map) {
        if (now - timestamp >= this.cooldownMs) {
          this.map.delete(k);
        }
      }
    }

    const lastRequest = this.map.get(key);
    if (lastRequest && now - lastRequest < this.cooldownMs) {
      return true;
    }

    this.map.set(key, now);
    return false;
  }
}
