import { createVaultApp } from "../../src/serverVault.js";

const vaultApp = createVaultApp();

function extractVaultSubpath(req: any, parsedUrl: URL): string | null {
  const qp = parsedUrl.searchParams.get("__vault_path");
  if (qp && qp.trim()) {
    return qp.trim().replace(/^\/+/, "");
  }

  const reqQueryPath = req.query?.__vault_path;
  if (typeof reqQueryPath === "string" && reqQueryPath.trim()) {
    return reqQueryPath.trim().replace(/^\/+/, "");
  }
  if (Array.isArray(reqQueryPath) && reqQueryPath.length > 0) {
    return reqQueryPath
      .map((seg) => String(seg || "").trim())
      .filter(Boolean)
      .join("/")
      .replace(/^\/+/, "");
  }

  // Fallback: inspect proxy original-URL headers when rewritten without query param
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
      if (candidatePath.startsWith("/api/vault/") && candidatePath !== "/api/vault/index") {
        return candidatePath.slice("/api/vault/".length).replace(/^\/+/, "");
      }
    } catch {
      // ignore malformed header
    }
  }

  return null;
}

export default function handler(req: any, res: any) {
  try {
    const rawUrl = typeof req.url === "string" && req.url.length > 0 ? req.url : "/api/vault/auth-status";
    const parsedUrl = new URL(rawUrl, "http://localhost");
    const subpath = extractVaultSubpath(req, parsedUrl);

    parsedUrl.searchParams.delete("__vault_path");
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

    return vaultApp(req, res);
  } catch (err) {
    console.error("[Vault Serverless Handler] Unexpected routing error:", err);
    return res.status(500).json({
      success: false,
      error: "Internal Vault routing error. Please try again."
    });
  }
}
