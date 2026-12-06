/**
 * Extracts a best-effort client IP from reverse proxy headers.
 * Note: Ensure your reverse proxy overwrites/sanitizes x-forwarded-for or x-real-ip.
 */
export function getClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }

  return "unknown";
}

/**
 * Produces a canonical email address to prevent +tag subaddressing and Gmail dot-trick duplicates.
 */
export function canonicalizeEmail(email: string): string {
  const normalized = email.toLowerCase().trim();
  const atIndex = normalized.lastIndexOf("@");
  if (atIndex === -1) return normalized;

  let local = normalized.slice(0, atIndex);
  let domain = normalized.slice(atIndex + 1);

  // Strip +subaddress tag
  const plusIndex = local.indexOf("+");
  if (plusIndex !== -1) {
    local = local.slice(0, plusIndex);
  }

  // Normalize Gmail / Googlemail domains and ignore dots in local part
  if (domain === "googlemail.com" || domain === "gmail.com") {
    domain = "gmail.com";
    local = local.replace(/\./g, "");
  }

  return `${local}@${domain}`;
}

/**
 * Escapes special regex characters before passing user input to MongoDB $regex.
 */
export function escapeRegex(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Ensures a redirect path is a safe relative path (prevents open redirects like //evil.com).
 */
export function sanitizeRedirectPath(path: string | null | undefined, fallback: string): string {
  if (!path || typeof path !== "string") return fallback;
  const trimmed = path.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return fallback;
  }
  return trimmed;
}

function isPrivateOrReservedIp(ip: string): boolean {
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  const cleanHost = ip.replace(/^\[|\]$/g, "").toLowerCase();
  if (cleanHost.includes(":")) {
    if (cleanHost === "::1" || cleanHost === "::") return true;
    if (cleanHost.startsWith("fc") || cleanHost.startsWith("fd")) return true; // ULA
    if (cleanHost.startsWith("fe80")) return true; // link-local
    if (cleanHost.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(cleanHost.slice(7));
    }
  }
  return false;
}

/**
 * Validates that an external URL is HTTPS and does not target localhost or private/metadata networks.
 */
export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:") return false;

    const hostname = parsed.hostname.toLowerCase();
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname.endsWith(".local") ||
      hostname.endsWith(".internal")
    ) {
      return false;
    }

    if (isPrivateOrReservedIp(hostname)) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}
