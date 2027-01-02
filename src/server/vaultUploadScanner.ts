import path from "path";

export interface UploadScanResult {
  safe: boolean;
  reason?: string;
  code?: "FILE_TYPE_BLOCKED" | "DOUBLE_EXTENSION_BLOCKED" | "EXECUTABLE_SIGNATURE_DETECTED" | "MALWARE_SIGNATURE_DETECTED" | "UNSAFE_ACTIVE_CONTENT";
}

export const BLOCKED_UPLOAD_EXTENSIONS = new Set([
  "exe", "dll", "bat", "cmd", "com", "scr", "msi", "msp", "ps1", "psm1",
  "vbs", "vbe", "js", "jse", "wsf", "wsh", "hta", "jar", "cpl", "pif",
  "reg", "sh", "bash", "zsh", "elf", "dmg", "pkg", "app", "apk", "deb", "rpm"
]);

// Standard harmless AV test signature (EICAR) so security checks can be tested safely
const EICAR_SIGNATURE = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*";

function hasExecutableMagicBytes(buf: Buffer): boolean {
  if (buf.length < 4) return false;
  // Windows PE / DOS MZ header
  if (buf[0] === 0x4d && buf[1] === 0x5a) return true;
  // Linux ELF binary header
  if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true;
  // Mach-O 32/64/universal binary headers
  const magicBE = buf.readUInt32BE(0);
  if (
    magicBE === 0xfeedface ||
    magicBE === 0xfeedfacf ||
    magicBE === 0xcefaedfe ||
    magicBE === 0xcffaedfe ||
    magicBE === 0xcafebabe
  ) {
    // Disambiguate Java class files / Mach-O fat binaries (keep .pdf/.zip/.png unaffected)
    return true;
  }
  return false;
}

function hasUnsafeActiveMarkup(buf: Buffer, ext: string): boolean {
  if (ext !== "svg" && ext !== "html" && ext !== "htm" && ext !== "xhtml") return false;
  const sample = buf.subarray(0, Math.min(buf.length, 256 * 1024)).toString("utf-8").toLowerCase();
  if (/<script[\s>]/i.test(sample)) return true;
  if (/javascript\s*:/i.test(sample)) return true;
  if (/\bon(?:load|error|click|mouseover|focus|animationstart)\s*=/i.test(sample)) return true;
  if (/<foreignobject[\s>]/i.test(sample) && ext === "svg") return true;
  return false;
}

/**
 * Performs fast in-process safety scanning on uploaded Vault files before encryption & storage.
 * Note: for enterprise binary malware scanning at scale, pair with an external daemon (e.g. ClamAV).
 */
export function scanUploadBuffer(fileName: string, buf: Buffer): UploadScanResult {
  const baseName = path.basename(fileName.trim()).replace(/[\x00-\x1f]/g, "");
  const parts = baseName.toLowerCase().split(".").filter(Boolean);
  const ext = parts.length > 1 ? parts[parts.length - 1] : "";

  if (ext && BLOCKED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      safe: false,
      code: "FILE_TYPE_BLOCKED",
      reason: `Files with .${ext} extension are blocked for security. Compress inside a .zip archive if needed.`
    };
  }

  // Catch disguised double extensions like "invoice.pdf.exe" or "photo.jpg.ps1"
  if (parts.length >= 3) {
    const penultimate = parts[parts.length - 2];
    if (BLOCKED_UPLOAD_EXTENSIONS.has(penultimate)) {
      return {
        safe: false,
        code: "DOUBLE_EXTENSION_BLOCKED",
        reason: `Suspicious double file extension (.${penultimate}.${ext}) detected and blocked.`
      };
    }
  }

  // Scan buffer for standard EICAR antivirus test pattern
  if (buf.length >= EICAR_SIGNATURE.length && buf.subarray(0, Math.min(buf.length, 1024 * 1024)).includes(EICAR_SIGNATURE)) {
    return {
      safe: false,
      code: "MALWARE_SIGNATURE_DETECTED",
      reason: "Upload rejected: file matched a known antivirus test signature."
    };
  }

  // Block executable binaries disguised as documents or images
  if (hasExecutableMagicBytes(buf)) {
    return {
      safe: false,
      code: "EXECUTABLE_SIGNATURE_DETECTED",
      reason: "Upload rejected: executable binary signature detected inside the file."
    };
  }

  // Block active scripting inside uploaded SVG/HTML assets
  if (hasUnsafeActiveMarkup(buf, ext)) {
    return {
      safe: false,
      code: "UNSAFE_ACTIVE_CONTENT",
      reason: `Upload rejected: active script content detected inside .${ext} file.`
    };
  }

  return { safe: true };
}
