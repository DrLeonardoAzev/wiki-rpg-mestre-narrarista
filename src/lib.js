const enc = new TextEncoder();
const dec = new TextDecoder();

function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function b64urlEncode(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlDecode(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]+$/.test(str)) return null;
  const pad = str.length % 4 === 0 ? "" : "=".repeat(4 - (str.length % 4));
  const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function timingSafeEqualStr(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ba = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ba[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export async function hashPassword(password, saltHex) {
  if (typeof password !== "string" || password.length === 0) {
    throw new Error("Password required");
  }
  let saltBytes;
  if (saltHex) {
    saltBytes = fromHex(saltHex);
    if (!saltBytes || saltBytes.length < 8) throw new Error("Invalid salt");
  } else {
    saltBytes = new Uint8Array(16);
    crypto.getRandomValues(saltBytes);
    saltHex = toHex(saltBytes);
  }
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations: 100000, hash: "SHA-256" },
    key,
    256
  );
  return { saltHex, hashHex: toHex(new Uint8Array(bits)) };
}

export async function verifyPassword(password, saltHex, hashHex) {
  if (typeof password !== "string" || typeof saltHex !== "string" || typeof hashHex !== "string") {
    return false;
  }
  try {
    const derived = await hashPassword(password, saltHex);
    return timingSafeEqualStr(derived.hashHex, hashHex);
  } catch {
    return false;
  }
}

async function importHmacKey(secret, usage) {
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage]
  );
}

export async function signSession(payload, secret) {
  if (!secret) throw new Error("Session secret required");
  const body = b64urlEncode(enc.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret, "sign");
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(body));
  return `${body}.${b64urlEncode(new Uint8Array(sig))}`;
}

export async function verifySession(token, secret) {
  if (typeof token !== "string" || !secret) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sigStr] = parts;
  const sigBytes = b64urlDecode(sigStr);
  const bodyBytes = b64urlDecode(body);
  if (!sigBytes || !bodyBytes) return null;
  const key = await importHmacKey(secret, "verify");
  const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(body));
  if (!ok) return null;
  try {
    const data = JSON.parse(dec.decode(bodyBytes));
    if (typeof data.exp === "number" && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

export function parseCookie(header, name) {
  if (typeof header !== "string" || !name) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function makeSessionCookie(token, maxAgeSeconds = 60 * 60 * 24 * 7) {
  return `od2_session=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAgeSeconds}`;
}

export function clearSessionCookie() {
  return "od2_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";
}

export function normalizeVisibility(rule, fallbackMode = "all") {
  if (!rule || typeof rule !== "object") {
    return { mode: fallbackMode, allowUsers: [] };
  }
  const mode = ["gm", "all", "players", "inherit"].includes(rule.mode) ? rule.mode : fallbackMode;
  const allowUsers = Array.isArray(rule.allowUsers)
    ? rule.allowUsers.filter((id) => typeof id === "string" && id.length > 0)
    : [];
  return { mode, allowUsers };
}

export function canView(rule, user, parentAllowed = true) {
  if (!user) return false;
  if (user.role === "gm") return true;
  if (!parentAllowed) return false;
  const r = normalizeVisibility(rule, "all");
  if (r.mode === "inherit") return parentAllowed;
  if (r.mode === "gm") return false;
  if (r.mode === "all") return true;
  if (r.mode === "players") return r.allowUsers.includes(user.id);
  return false;
}

export function filterIndexForUser(pages, user) {
  if (!Array.isArray(pages)) return [];
  const visible = pages.filter((p) => canView(p.visibility, user, true));
  if (user?.role === "gm") return visible;
  const visibleIds = new Set(visible.map((p) => p.id));
  return visible.map((p) => {
    const { visibility, gmMeta, cityTiers, ...rest } = p;
    if (Array.isArray(rest.publicTiers)) {
      rest.publicTiers = rest.publicTiers.map((t) => ({
        ...t,
        linkedPageIds: Array.isArray(t?.linkedPageIds) ? t.linkedPageIds.filter((id) => visibleIds.has(id)) : [],
      }));
    }
    if (Array.isArray(rest.cityIds)) {
      rest.cityIds = rest.cityIds.filter((id) => visibleIds.has(id));
    }
    return rest;
  });
}

export function filterSchemaForUser(schema, user) {
  if (!schema || user?.role === "gm") return schema;
  if (!Array.isArray(schema.databases)) return schema;
  return {
    ...schema,
    databases: schema.databases.map((db) => ({
      ...db,
      fields: Array.isArray(db.fields) ? db.fields.filter((f) => !f?.gmOnly) : db.fields,
    })),
  };
}

export const PAGE_LAYOUT_IDS = [
  "default",
  "city-citadel",
  "location-district",
  "character-dossier",
  "lore-chronicle",
];

export function normalizeLayout(layout) {
  return PAGE_LAYOUT_IDS.includes(layout) ? layout : "default";
}

export function normalizeLayoutData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return {};
  return { ...data };
}

export function normalizeCoverFocus(focus) {
  const clamp = (val, fb) => {
    const n = Number(val);
    if (!Number.isFinite(n)) return fb;
    return Math.min(100, Math.max(0, Math.round(n)));
  };
  if (!focus || typeof focus !== "object" || Array.isArray(focus)) {
    return { x: 50, y: 20 };
  }
  return {
    x: clamp(focus.x, 50),
    y: clamp(focus.y, 20),
  };
}

function stripRestrictedMentions(str, visiblePageIdsSet) {
  if (typeof str !== "string" || !str) return str;
  if (!(visiblePageIdsSet instanceof Set)) return str;
  let out = str.replace(
    /<span\b[^>]*\bclass=["'][^"']*\brt-mention\b[^"']*["'][^>]*\bdata-mention-id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/span>/gi,
    (full, id, label) => (visiblePageIdsSet.has(id) ? full : label)
  );
  out = out.replace(
    /<span\b[^>]*\bdata-mention-id=["']([^"']+)["'][^>]*\bclass=["'][^"']*\brt-mention\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi,
    (full, id, label) => (visiblePageIdsSet.has(id) ? full : label)
  );
  out = out.replace(
    /@\[([^\]\n]+)\]\(([A-Za-z0-9_-]+)\)/g,
    (full, label, id) => (visiblePageIdsSet.has(id) ? full : label)
  );
  return out;
}

function sanitizeBlockMentions(blk, visiblePageIdsSet) {
  if (!blk || !(visiblePageIdsSet instanceof Set)) return blk;
  const next = { ...blk };
  if (typeof next.text === "string") next.text = stripRestrictedMentions(next.text, visiblePageIdsSet);
  if (Array.isArray(next.items)) next.items = next.items.map((it) => stripRestrictedMentions(it, visiblePageIdsSet));
  if (Array.isArray(next.rows)) {
    next.rows = next.rows.map((r) =>
      r && typeof r === "object"
        ? {
            ...r,
            item: stripRestrictedMentions(r.item, visiblePageIdsSet),
            price: stripRestrictedMentions(r.price, visiblePageIdsSet),
            note: stripRestrictedMentions(r.note, visiblePageIdsSet),
          }
        : r
    );
  }
  return next;
}

export function filterPageForUser(page, user, visiblePageIdsSet, relationKeys, gmOnlyKeys) {
  if (!page || !canView(page.visibility, user, true)) return null;
  const layout = normalizeLayout(page.layout);
  const rawLayoutData = normalizeLayoutData(page.layoutData);
  const coverFocus = normalizeCoverFocus(page.coverFocus);

  if (user?.role === "gm") {
    return {
      ...page,
      layout,
      layoutData: rawLayoutData,
      coverFocus,
    };
  }

  const hiddenProps = page.hiddenProperties && typeof page.hiddenProperties === "object"
    ? page.hiddenProperties
    : {};
  const relSet = relationKeys ? new Set(relationKeys) : null;
  const gmOnlySet = gmOnlyKeys ? new Set(gmOnlyKeys) : null;
  const filteredProps = {};
  if (page.properties && typeof page.properties === "object") {
    for (const [key, val] of Object.entries(page.properties)) {
      if (gmOnlySet?.has(key)) {
        continue;
      }
      if (hiddenProps[key] && !canView(hiddenProps[key], user, true)) {
        continue;
      }
      if (relSet?.has(key) && visiblePageIdsSet instanceof Set && Array.isArray(val)) {
        filteredProps[key] = val.filter((id) => visiblePageIdsSet.has(id));
      } else {
        filteredProps[key] = val;
      }
    }
  }

  const blocks = [];
  let sectionAllowed = canView(rawLayoutData.introVisibility, user, true);
  for (const b of Array.isArray(page.blocks) ? page.blocks : []) {
    if (b?.type === "heading" && (b.level || 1) === 1) {
      sectionAllowed = canView(b.visibility, user, true);
      if (!sectionAllowed) continue;
      const { visibility, ...rest } = b;
      blocks.push(sanitizeBlockMentions(rest, visiblePageIdsSet));
      continue;
    }
    if (!canView(b?.visibility, user, sectionAllowed)) continue;
    const { visibility, ...rest } = b;
    const normalized = rest.focus ? { ...rest, focus: normalizeCoverFocus(rest.focus) } : rest;
    blocks.push(sanitizeBlockMentions(normalized, visiblePageIdsSet));
  }

  const layoutData = { ...rawLayoutData };
  if (Array.isArray(rawLayoutData.tiers)) {
    layoutData.tiers = rawLayoutData.tiers
      .filter((t) => canView(t?.visibility, user, true))
      .map((t) => {
        const { visibility, ...restTier } = t || {};
        if (Array.isArray(restTier.linkedPageIds) && visiblePageIdsSet instanceof Set) {
          restTier.linkedPageIds = restTier.linkedPageIds.filter((id) => visiblePageIdsSet.has(id));
        }
        return restTier;
      });
  }
  if (Array.isArray(rawLayoutData.specs)) {
    layoutData.specs = rawLayoutData.specs
      .filter((s) => canView(s?.visibility, user, true))
      .map((s) => {
        const { visibility, ...restSpec } = s || {};
        return restSpec;
      });
  }
  const galleryAllowed = canView(rawLayoutData.galleryVisibility, user, true);
  if (!galleryAllowed) {
    layoutData.gallery = [];
    layoutData.galleryHidden = true;
  } else if (Array.isArray(rawLayoutData.gallery)) {
    layoutData.gallery = rawLayoutData.gallery
      .filter((g) => g && typeof g.url === "string" && g.url.trim() && canView(g.visibility, user, true))
      .map((g) => {
        const { visibility, ...restImg } = g;
        return restImg.focus ? { ...restImg, focus: normalizeCoverFocus(restImg.focus) } : restImg;
      });
  }
  if (Array.isArray(rawLayoutData.relationships)) {
    layoutData.relationships = rawLayoutData.relationships
      .filter((r) => {
        if (!r || !canView(r.visibility, user, true)) return false;
        if (r.targetId && visiblePageIdsSet instanceof Set && !visiblePageIdsSet.has(r.targetId)) return false;
        return Boolean(r.targetId || r.targetName);
      })
      .map((r) => {
        const { visibility, ...restRel } = r;
        return restRel;
      });
  }
  delete layoutData.galleryVisibility;
  delete layoutData.introVisibility;
  delete layoutData.statblock;

  const { visibility, hiddenProperties, ...restPage } = page;
  return {
    ...restPage,
    layout,
    layoutData,
    coverFocus,
    properties: filteredProps,
    blocks,
  };
}

/**
 * Extracts visible faction affiliations and reciprocal relationship toward sourcePageId
 * from a target page, strictly obeying visibility filtering for the requesting user.
 */
export function extractTargetRelMeta(targetPage, sourcePageId, user, visiblePageIdsSet, schema) {
  if (!targetPage || typeof targetPage !== "object") return null;
  const targetDb = (schema?.databases || []).find((d) => d.id === targetPage.dbId);
  const relationKeys = (targetDb?.fields || []).filter((f) => f.type === "relation").map((f) => f.key);
  const gmOnlyKeys = (targetDb?.fields || []).filter((f) => f.gmOnly).map((f) => f.key);
  const filtered = filterPageForUser(targetPage, user, visiblePageIdsSet, relationKeys, gmOnlyKeys);
  if (!filtered) return null;
  const rawFactions = filtered.properties?.["Facções"];
  const factions = Array.isArray(rawFactions)
    ? rawFactions.filter((id) => typeof id === "string" && id.trim())
    : [];
  const rels = Array.isArray(filtered.layoutData?.relationships) ? filtered.layoutData.relationships : [];
  const rev = sourcePageId ? rels.find((r) => r && r.targetId === sourcePageId) : null;
  return {
    factions,
    reverse: rev ? { level: rev.level || "neutro", note: rev.note || "" } : null,
  };
}

function isPropPublic(page, key) {
  const rule = page?.hiddenProperties?.[key];
  if (!rule) return true;
  return normalizeVisibility(rule, "all").mode === "all";
}

function isRulePublic(rule) {
  if (!rule) return true;
  const mode = normalizeVisibility(rule, "inherit").mode;
  return mode === "inherit" || mode === "all";
}

function isBlockPublic(blk) {
  return isRulePublic(blk?.visibility);
}

/**
 * Extracts public-safe card metadata (coverImage, coverFocus, summary, status) from a page,
 * strictly omitting any property or block restricted by visibility rules.
 */
export function extractPublicMeta(page) {
  if (!page || typeof page !== "object") {
    return { coverImage: "", coverFocus: normalizeCoverFocus(null), summary: "", status: "" };
  }
  const props = page.properties && typeof page.properties === "object" ? page.properties : {};
  const blocks = Array.isArray(page.blocks) ? page.blocks : [];

  let coverImage = "";
  const mediaProp = props["Arquivos e mídia"];
  if (typeof mediaProp === "string" && mediaProp.trim() && isPropPublic(page, "Arquivos e mídia")) {
    coverImage = mediaProp.trim();
  }
  if (!coverImage) {
    for (const [key, val] of Object.entries(props)) {
      if (typeof val === "string" && isPropPublic(page, key)) {
        const s = val.trim();
        if (s.startsWith("/api/media/") || s.startsWith("http://") || s.startsWith("https://")) {
          coverImage = s;
          break;
        }
      }
    }
  }

  let status = "";
  if (typeof props["Status"] === "string" && props["Status"].trim() && isPropPublic(page, "Status")) {
    status = props["Status"].trim();
  }

  const summaryParts = [];
  for (const key of ["Título", "Tipo", "Descrição"]) {
    const val = props[key];
    if (typeof val === "string" && val.trim() && isPropPublic(page, key)) {
      summaryParts.push(val.trim());
    }
  }
  let rawSummary = summaryParts.join(" · ");
  if (!rawSummary) {
    let sectionPub = isRulePublic(page?.layoutData?.introVisibility);
    for (const blk of blocks) {
      if (blk?.type === "heading" && (blk.level || 1) === 1) {
        sectionPub = isBlockPublic(blk);
        continue;
      }
      if (blk?.type === "paragraph" && typeof blk.text === "string" && blk.text.trim() && sectionPub && isBlockPublic(blk)) {
        rawSummary = blk.text.trim();
        break;
      }
    }
  }
  const cleanSummary = rawSummary
    .replace(/@\[([^\]\n]+)\]\([A-Za-z0-9_-]+\)/g, "$1")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/(\*\*|__|~~|==|!!|`)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const summary =
    cleanSummary.length > 110 ? `${cleanSummary.slice(0, 109).trimEnd()}…` : cleanSummary;

  return { coverImage, coverFocus: normalizeCoverFocus(page?.coverFocus), summary, status };
}

export function isSpaRoute(pathname) {
  if (typeof pathname !== "string" || !pathname.startsWith("/")) return false;
  if (pathname === "/") return true;
  if (pathname.startsWith("/api/")) return false;
  if (/\.[a-z0-9]{1,8}$/i.test(pathname)) return false;
  return true;
}
