import crypto from "crypto";
import zlib from "zlib";
import type { Express, NextFunction, Request, Response } from "express";

const LATENCY_WINDOW_SIZE = 500;
const SLO_TARGET_PERCENT = 99.5;
const ERROR_BUDGET_FRACTION = (100 - SLO_TARGET_PERCENT) / 100; // 0.005

const startedAtMs = Date.now();
let totalApiRequests = 0;
let totalApiServerErrors = 0;
const latencySamplesMs: number[] = [];

function recordLatencySample(elapsedMs: number, statusCode: number): void {
  totalApiRequests += 1;
  if (statusCode >= 500) totalApiServerErrors += 1;
  latencySamplesMs.push(elapsedMs);
  if (latencySamplesMs.length > LATENCY_WINDOW_SIZE) {
    latencySamplesMs.shift();
  }
}

function computePercentile(samples: number[], percentile: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((percentile / 100) * sorted.length) - 1));
  return Math.round(sorted[idx] * 100) / 100;
}

export function getHealthSnapshot() {
  const errorRate = totalApiRequests > 0 ? totalApiServerErrors / totalApiRequests : 0;
  const budgetConsumedRatio = ERROR_BUDGET_FRACTION > 0 ? errorRate / ERROR_BUDGET_FRACTION : 0;
  const errorBudgetRemainingPercent = Math.max(
    0,
    Math.min(100, Math.round((1 - budgetConsumedRatio) * 10000) / 100)
  );
  const p50Ms = computePercentile(latencySamplesMs, 50);
  const p95Ms = computePercentile(latencySamplesMs, 95);
  const p99Ms = computePercentile(latencySamplesMs, 99);

  return {
    status: errorRate > ERROR_BUDGET_FRACTION * 2 ? "degraded" : "ok",
    uptimeSeconds: Math.floor((Date.now() - startedAtMs) / 1000),
    sloTargetPercent: SLO_TARGET_PERCENT,
    errorRatePercent: Math.round(errorRate * 10000) / 100,
    errorBudgetRemainingPercent,
    p50Ms,
    p95Ms,
    p99Ms,
    totalRequests: totalApiRequests,
    sampleWindowSize: latencySamplesMs.length,
    timestamp: new Date().toISOString()
  };
}

/**
 * Computes a deterministic weak ETag for cache-safe public JSON payloads.
 * Do NOT apply to authenticated Vault routes (those stay strictly no-store).
 */
export function sendJsonWithETag(req: Request, res: Response, payload: unknown, maxAgeSec = 60): Response {
  const json = JSON.stringify(payload);
  const etag = `W/"${crypto.createHash("sha1").update(json).digest("hex").slice(0, 20)}"`;
  res.setHeader("ETag", etag);
  res.setHeader("Cache-Control", `public, max-age=${maxAgeSec}, stale-while-revalidate=${maxAgeSec * 2}`);
  if (req.headers["if-none-match"] === etag) {
    return res.status(304).end();
  }
  return res.type("application/json").send(json);
}

/**
 * Assigns a request correlation ID, applies safe baseline security headers,
 * records rolling p50/p95/p99 latency + SLO metrics, and emits structured JSON logs for /api/*.
 */
export function requestObservabilityAndHeaders(req: Request, res: Response, next: NextFunction): void {
  const incomingId = typeof req.headers["x-request-id"] === "string" ? req.headers["x-request-id"].trim() : "";
  const requestId = /^[a-zA-Z0-9_-]{6,64}$/.test(incomingId)
    ? incomingId
    : `req_${crypto.randomBytes(6).toString("hex")}`;

  res.setHeader("X-Request-Id", requestId);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "geolocation=(), microphone=(), camera=()");
  if (req.secure || req.headers["x-forwarded-proto"] === "https") {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }

  if (req.path.startsWith("/api")) {
    const startNs = process.hrtime.bigint();
    const safePath = (req.originalUrl || req.url || req.path).split("?")[0];
    res.on("finish", () => {
      const elapsedMs = Number(process.hrtime.bigint() - startNs) / 1e6;
      recordLatencySample(elapsedMs, res.statusCode);
      const entry = {
        level: res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info",
        ts: new Date().toISOString(),
        requestId,
        method: req.method,
        path: safePath,
        status: res.statusCode,
        latencyMs: Math.round(elapsedMs * 100) / 100
      };
      console.log(JSON.stringify(entry));
    });
  }

  next();
}

interface RateBucket {
  count: number;
  resetAt: number;
}

const rateBuckets = new Map<string, RateBucket>();

// Periodically prune expired rate-limit buckets so memory stays bounded
const pruneTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (now >= bucket.resetAt) rateBuckets.delete(key);
  }
}, 5 * 60 * 1000);
if (typeof pruneTimer.unref === "function") pruneTimer.unref();

export function createSlidingWindowLimiter(opts: {
  name: string;
  windowMs: number;
  maxRequests: number;
  skip?: (req: Request) => boolean;
}) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.method === "OPTIONS" || (opts.skip && opts.skip(req))) {
      return next();
    }
    const rawIp =
      (typeof req.headers["x-forwarded-for"] === "string" ? req.headers["x-forwarded-for"].split(",")[0] : "") ||
      req.socket.remoteAddress ||
      "unknown";
    const clientIp = rawIp.trim();
    const key = `${opts.name}:${clientIp}`;
    const now = Date.now();

    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 1, resetAt: now + opts.windowMs };
      rateBuckets.set(key, bucket);
    } else {
      bucket.count += 1;
    }

    const remaining = Math.max(0, opts.maxRequests - bucket.count);
    res.setHeader("X-RateLimit-Limit", String(opts.maxRequests));
    res.setHeader("X-RateLimit-Remaining", String(remaining));

    if (bucket.count > opts.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
        retryAfterSec
      });
      return;
    }

    next();
  };
}

/**
 * Lightweight Brotli compression middleware using Node's native zlib.
 * Skips SSE streams, images, already-encoded responses, and tiny payloads (< 1 KB).
 */
export function brotliCompressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  const acceptEncoding = String(req.headers["accept-encoding"] || "");
  if (!/\bbr\b/i.test(acceptEncoding)) {
    return next();
  }
  if (
    req.method === "HEAD" ||
    req.path === "/api/image-proxy" ||
    req.path === "/api/vault/events" ||
    req.path === "/api/vault/private-folder/events" ||
    req.path.endsWith("/stream") ||
    String(req.headers.accept || "").includes("text/event-stream")
  ) {
    return next();
  }

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks: Buffer[] = [];
  let bypassed = false;

  const shouldBypass = () => {
    if (res.headersSent) return true;
    if (res.getHeader("Content-Encoding")) return true;
    const ct = String(res.getHeader("Content-Type") || "");
    if (!ct) return false;
    return !/^(text\/|application\/(?:json|javascript|xml|svg\+xml)|image\/svg\+xml)/i.test(ct);
  };

  (res as Response).write = ((chunk: any, encoding?: any, cb?: any): boolean => {
    if (bypassed || shouldBypass()) {
      bypassed = true;
      return origWrite(chunk, encoding, cb);
    }
    if (chunk !== undefined && chunk !== null) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : "utf-8"));
    }
    if (typeof encoding === "function") encoding();
    else if (typeof cb === "function") cb();
    return true;
  }) as Response["write"];

  (res as Response).end = ((chunk?: any, encoding?: any, cb?: any): Response => {
    if (bypassed || shouldBypass()) {
      return origEnd(chunk, encoding, cb);
    }
    if (chunk !== undefined && chunk !== null && typeof chunk !== "function") {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === "string" ? (encoding as BufferEncoding) : "utf-8"));
    }
    const body = Buffer.concat(chunks);
    const doneCb = typeof chunk === "function" ? chunk : typeof encoding === "function" ? encoding : cb;
    if (body.length < 1024) {
      return origEnd(body, doneCb);
    }

    zlib.brotliCompress(
      body,
      { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
      (err, compressed) => {
        if (err || !compressed || compressed.length >= body.length) {
          return origEnd(body, doneCb);
        }
        res.setHeader("Content-Encoding", "br");
        res.setHeader("Vary", "Accept-Encoding");
        res.removeHeader("Content-Length");
        return origEnd(compressed, doneCb);
      }
    );
    return res;
  }) as Response["end"];

  next();
}

export function registerHealthRoute(app: Express): void {
  app.get("/api/health", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const snap = getHealthSnapshot();
    const statusCode = snap.status === "ok" ? 200 : 503;
    return res.status(statusCode).json(snap);
  });
}
