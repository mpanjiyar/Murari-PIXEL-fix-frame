import { createVaultApp } from "../../src/serverVault";

const vaultApp = createVaultApp();

export default function handler(req: any, res: any) {
  // Normalize rewritten URL paths so Express always matches /api/vault/...
  if (typeof req.url === "string") {
    const [rawPath, query = ""] = req.url.split("?");
    const qs = query ? `?${query}` : "";
    if (!rawPath.startsWith("/api/vault")) {
      req.url = `/api/vault${rawPath.startsWith("/") ? rawPath : `/${rawPath}`}${qs}`;
    } else if (rawPath === "/api/vault/index" && req.headers?.["x-matched-path"]) {
      const matched = String(req.headers["x-matched-path"]);
      if (matched.startsWith("/api/vault/") && matched !== "/api/vault/index") {
        req.url = `${matched}${qs}`;
      }
    }
  }
  return vaultApp(req, res);
}
