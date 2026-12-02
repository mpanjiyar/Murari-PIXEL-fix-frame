import { createVaultApp } from "../../src/serverVault.js";

const vaultApp = createVaultApp();

function normalizeSubpathSegments(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) {
    return value.trim().replace(/^\/+/, "");
  }
  if (Array.isArray(value) && value.length > 0) {
    const joined = value
      .map((seg) => String(seg || "").trim())
      .filter(Boolean)
      .join("/")
      .replace(/^\/+/, "");
    return joined || null;
  }
  return null;
}

function extractVaultSubpath(req: any, parsedUrl: URL): string | null {
  // 1. Explicit rewrite query param (__vault_path)
  const qp = parsedUrl.searchParams.get("__vault_path");
  if (qp && qp.trim()) {
    return qp.trim().replace(/^\/+/, "");
  }

  const reqQueryVaultPath = normalizeSubpathSegments(req.query?.__vault_path);
  if (reqQueryVaultPath) return reqQueryVaultPath;

  // 2. Native Vercel catch-all route param ([...path].ts -> req.query.path)
  const reqQueryPath = normalizeSubpathSegments(req.query?.path);
  if (reqQueryPath) return reqQueryPath;

  const urlPathParams = parsedUrl.searchParams.getAll("path");
  if (urlPathParams.length > 0) {
    const joined = normalizeSubpathSegments(urlPathParams);
    if (joined) return joined;
  }

  // 3. Direct pathname (e.g., /api/vault/auth or /api/vault/private-folder/auth)
  if (
    parsedUrl.pathname.startsWith("/api/vault/") &&
    parsedUrl.pathname !== "/api/vault/index" &&
    parsedUrl.pathname !== "/api/vault/[...path]"
  ) {
    return parsedUrl.pathname.slice("/api/vault/".length).replace(/^\/+/, "");
  }

  // 4. Fallback: inspect proxy original-URL headers when rewritten without query param
  const headerCandidates = [
    req.headers?.["x-vercel-original-url"],
    req.headers?.["x-forwarded-uri"],
    req.headers?.["x-invoke-path"],
    req.headers?.["x-matched-path"]
  ];
  for (const rawHeader of headerCandidates) {
    if (typeof rawHeader !== "string" || !rawHeader.trim()) continue;
    try {
      const candidatePath = new URL(rawHeader, "http://localhost").pathname;
      if (
        candidatePath.startsWith("/api/vault/") &&
        candidatePath !== "/api/vault/index" &&
        candidatePath !== "/api/vault/[...path]"
      ) {
        return candidatePath.slice("/api/vault/".length).replace(/^\/+/, "");
      }
    } catch {
      // ignore malformed header
    }
  }

  return null;
}

export default function handler(req: any, res: any): Promise<void> {
  return new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    if (typeof res?.once === "function") {
      res.once("finish", done);
      res.once("close", done);
      res.once("error", done);
    }

    try {
      const rawUrl = typeof req.url === "string" && req.url.length > 0 ? req.url : "/api/vault/auth-status";
      const parsedUrl = new URL(rawUrl, "http://localhost");
      const subpath = extractVaultSubpath(req, parsedUrl);

      parsedUrl.searchParams.delete("__vault_path");
      if (req.query?.path !== undefined) {
        parsedUrl.searchParams.delete("path");
      }
      const cleanQuery = parsedUrl.searchParams.toString();
      const qs = cleanQuery ? `?${cleanQuery}` : "";

      if (subpath) {
        req.url = `/api/vault/${subpath}${qs}`;
      } else if (!parsedUrl.pathname.startsWith("/api/vault")) {
        const normalizedPath = parsedUrl.pathname.startsWith("/") ? parsedUrl.pathname : `/${parsedUrl.pathname}`;
        req.url = `/api/vault${normalizedPath}${qs}`;
      } else {
        req.url = `${parsedUrl.pathname}${qs}`;
      }
      req.originalUrl = req.url;

      // Prevent Express body-parser from trying to re-read an already-consumed Vercel request stream
      if (req.body !== undefined && req.body !== null) {
        req._body = true;
      }

      vaultApp(req, res, (err: any) => {
        if (err && !res.headersSent) {
          console.error("[Vault Serverless Handler] Express error:", err);
          res.status(500).json({
            success: false,
            error: "Internal Vault routing error. Please try again."
          });
        }
        done();
      });
    } catch (err) {
      console.error("[Vault Serverless Handler] Unexpected routing error:", err);
      if (!res.headersSent) {
        res.status(500).json({
          success: false,
          error: "Internal Vault routing error. Please try again."
        });
      }
      done();
    }
  });
}
