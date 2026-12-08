import indexHtml from "./ui/index.html";
import stylesCss from "./ui/styles.css";
import appJs from "./ui/app.client.js";
import { SEED_SCHEMA, SEED_PAGES } from "./seed.js";
import {
  canView,
  clearSessionCookie,
  extractPublicMeta,
  extractTargetRelMeta,
  filterIndexForUser,
  filterPageForUser,
  filterSchemaForUser,
  hashPassword,
  isSpaRoute,
  makeSessionCookie,
  normalizeCoverFocus,
  normalizeLayout,
  normalizeLayoutData,
  normalizeVisibility,
  parseCookie,
  signSession,
  timingSafeEqualStr,
  verifyPassword,
  verifySession,
} from "./lib.js";

const KEYS = {
  users: "meta/users.json",
  schema: "meta/schema.json",
  index: "meta/index.json",
  page: (id) => `pages/${id}.json`,
  media: (name) => `media/${name}`,
};

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const SESSION_TTL_SEC = 60 * 60 * 24 * 7;
const GUEST_USER = { id: "__guest__", role: "guest" };

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers },
  });
}

function err(message, status = 400) {
  return json({ error: message }, status);
}

async function readJson(bucket, key) {
  const obj = await bucket.get(key);
  if (!obj) return null;
  return obj.json();
}

async function writeJson(bucket, key, value) {
  await bucket.put(key, JSON.stringify(value), {
    httpMetadata: { contentType: "application/json; charset=utf-8" },
  });
}

function defaultLayoutForPage(page) {
  if (page?.layout) return normalizeLayout(page.layout);
  if (page?.dbId === "reinos-cidades") return "city-citadel";
  if (page?.dbId === "locais") return "location-district";
  if (page?.dbId === "personagens") return "character-dossier";
  return "default";
}

function normalizeLayoutDataForSave(data) {
  const ld = normalizeLayoutData(data);
  if (ld.introVisibility !== undefined) {
    ld.introVisibility = normalizeVisibility(ld.introVisibility, "inherit");
  }
  if (ld.galleryVisibility !== undefined) {
    ld.galleryVisibility = normalizeVisibility(ld.galleryVisibility, "inherit");
  }
  if (Array.isArray(ld.gallery)) {
    ld.gallery = ld.gallery
      .filter((g) => g && typeof g.url === "string" && g.url.trim())
      .map((g) => ({
        id: g.id || `gal-${crypto.randomUUID().slice(0, 6)}`,
        url: g.url.trim(),
        caption: String(g.caption || ""),
        visibility: normalizeVisibility(g.visibility, "inherit"),
        ...(g.focus ? { focus: normalizeCoverFocus(g.focus) } : {}),
      }));
  }
  if (Array.isArray(ld.tiers)) {
    ld.tiers = ld.tiers.map((t) => ({
      ...t,
      visibility: normalizeVisibility(t?.visibility, "all"),
    }));
  }
  if (Array.isArray(ld.specs)) {
    ld.specs = ld.specs.map((s) => ({
      ...s,
      visibility: normalizeVisibility(s?.visibility, "all"),
    }));
  }
  if (ld.statblock && typeof ld.statblock === "object" && !Array.isArray(ld.statblock)) {
    const sb = ld.statblock;
    const norm = {
      concept: String(sb.concept || "").trim(),
      xp: String(sb.xp || "").trim(),
      dv: String(sb.dv || "").trim(),
      pv: String(sb.pv || "").trim(),
      ca: String(sb.ca || "").trim(),
      jp: String(sb.jp || "").trim(),
      mv: String(sb.mv || "").trim(),
      mo: String(sb.mo || "").trim(),
      attacks: Array.isArray(sb.attacks) ? sb.attacks.map((x) => String(x || "").trim()).filter(Boolean) : [],
      traits: Array.isArray(sb.traits) ? sb.traits.map((x) => String(x || "").trim()).filter(Boolean) : [],
    };
    const hasAny = norm.concept || norm.xp || norm.dv || norm.pv || norm.ca || norm.jp || norm.mv || norm.mo || norm.attacks.length || norm.traits.length;
    if (hasAny) ld.statblock = norm;
    else delete ld.statblock;
  } else if (ld.statblock !== undefined) {
    delete ld.statblock;
  }
  if (Array.isArray(ld.relationships)) {
    const allowedLevels = new Set(["ama", "gosta", "neutro", "desgosta", "odeia"]);
    ld.relationships = ld.relationships
      .filter((r) => r && typeof r === "object")
      .map((r) => ({
        id: String(r.id || `rel-${crypto.randomUUID().slice(0, 6)}`),
        targetId: sanitizeId(r.targetId),
        targetName: String(r.targetName || "").trim(),
        level: allowedLevels.has(r.level) ? r.level : "neutro",
        note: String(r.note || "").trim(),
        visibility: normalizeVisibility(r.visibility, "inherit"),
      }))
      .filter((r) => r.targetId || r.targetName);
  }
  return ld;
}

function enforceGmOnlyHiddenProps(db, hiddenProperties) {
  const out = hiddenProperties && typeof hiddenProperties === "object" ? { ...hiddenProperties } : {};
  for (const f of db?.fields || []) {
    if (f?.gmOnly) {
      out[f.key] = { mode: "gm", allowUsers: [] };
    }
  }
  return out;
}

function toIndexEntry(page) {
  const imp = typeof page?.properties?.["Importância"] === "string" ? page.properties["Importância"].trim() : "";
  const rawTiers = Array.isArray(page?.layoutData?.tiers) ? page.layoutData.tiers : [];
  const cityTiers = rawTiers.length
    ? rawTiers.map((t) => ({
        level: String(t?.level || "").trim(),
        name: String(t?.name || "").trim(),
        linkedPageIds: Array.isArray(t?.linkedPageIds) ? t.linkedPageIds : [],
      }))
    : null;
  const publicTiers = rawTiers.length
    ? rawTiers
        .filter((t) => {
          const mode = normalizeVisibility(t?.visibility, "all").mode;
          return mode === "all" || mode === "inherit";
        })
        .map((t) => ({
          level: String(t?.level || "").trim(),
          name: String(t?.name || "").trim(),
          linkedPageIds: Array.isArray(t?.linkedPageIds) ? t.linkedPageIds : [],
        }))
    : null;
  const cityPropPublic = normalizeVisibility(page?.hiddenProperties?.["Reinos & Cidades"], "all").mode === "all";
  const rawCities = cityPropPublic && Array.isArray(page?.properties?.["Reinos & Cidades"])
    ? page.properties["Reinos & Cidades"].filter((id) => typeof id === "string" && id.trim())
    : [];
  const cityIds = rawCities.length ? rawCities : null;
  return {
    id: page.id,
    dbId: page.dbId,
    title: page.title,
    icon: page.icon || "📄",
    layout: defaultLayoutForPage(page),
    visibility: normalizeVisibility(page.visibility, "all"),
    updatedAt: page.updatedAt,
    ...(imp ? { gmMeta: { importancia: imp } } : {}),
    ...(cityTiers ? { cityTiers } : {}),
    ...(publicTiers ? { publicTiers } : {}),
    ...(cityIds ? { cityIds } : {}),
    ...extractPublicMeta(page),
  };
}

async function loadRelMeta(bucket, filteredPage, effectiveUser, visibleIds, schema) {
  const rels = Array.isArray(filteredPage?.layoutData?.relationships) ? filteredPage.layoutData.relationships : [];
  const ids = [...new Set(rels.map((r) => sanitizeId(r?.targetId)).filter((id) => id && visibleIds.has(id)))];
  if (!ids.length) return {};
  const loaded = await Promise.all(ids.map((id) => readJson(bucket, KEYS.page(id))));
  const relMeta = {};
  for (const tp of loaded) {
    if (!tp || !tp.id) continue;
    const meta = extractTargetRelMeta(tp, filteredPage.id, effectiveUser, visibleIds, schema);
    if (meta) relMeta[tp.id] = meta;
  }
  return relMeta;
}

async function ensureSeeded(bucket) {
  const existing = await readJson(bucket, KEYS.schema);
  if (existing) return existing;
  await writeJson(bucket, KEYS.schema, SEED_SCHEMA);
  const index = SEED_PAGES.map(toIndexEntry);
  await Promise.all([
    writeJson(bucket, KEYS.index, index),
    ...SEED_PAGES.map((p) => writeJson(bucket, KEYS.page(p.id), p)),
  ]);
  console.log(JSON.stringify({ event: "wiki_seeded", pages: SEED_PAGES.length }));
  return SEED_SCHEMA;
}

function sanitizeUser(u) {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    active: u.active !== false,
    createdAt: u.createdAt,
  };
}

function sanitizeFilename(raw) {
  const base = String(raw || "").split(/[/\\]/).pop() || "";
  const clean = base.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
  return clean.slice(0, 120) || `upload_${Date.now()}.bin`;
}

function sanitizeId(raw) {
  return String(raw || "").replace(/[^A-Za-z0-9_-]/g, "");
}

function cookieForRequest(request, rawCookie) {
  const isHttp = new URL(request.url).protocol === "http:";
  return isHttp ? rawCookie.replace(/;\s*Secure/i, "") : rawCookie;
}

async function getAuthUser(request, env) {
  const token = parseCookie(request.headers.get("Cookie"), "od2_session");
  if (!token || !env.SESSION_SECRET) return null;
  const session = await verifySession(token, env.SESSION_SECRET);
  if (!session?.uid) return null;
  const users = await readJson(env.WIKI_R2, KEYS.users);
  if (!Array.isArray(users)) return null;
  const user = users.find((u) => u.id === session.uid);
  if (!user || user.active === false) return null;
  return sanitizeUser(user);
}

async function parseBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

function resolveEffectiveUser(authUser, users, previewAsId) {
  if (authUser.role !== "gm" || !previewAsId) return authUser;
  const target = users.find((u) => u.id === previewAsId && u.role !== "gm");
  return target ? sanitizeUser(target) : authUser;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // Static UI
      if (method === "GET" && pathname === "/") {
        return new Response(indexHtml, {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }
      if (method === "GET" && pathname === "/styles.css") {
        return new Response(stylesCss, {
          headers: { "Content-Type": "text/css; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }
      if (method === "GET" && pathname === "/app.js") {
        return new Response(appJs, {
          headers: { "Content-Type": "application/javascript; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }

      // Temporary initial media seed endpoint (disabled unless SEED_TOKEN secret exists)
      if (method === "POST" && pathname.startsWith("/api/seed/media/")) {
        if (!env.SEED_TOKEN) return err("Not found", 404);
        const auth = request.headers.get("Authorization") || "";
        const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
        if (!timingSafeEqualStr(token, env.SEED_TOKEN)) return err("Unauthorized", 401);
        const filename = sanitizeFilename(decodeURIComponent(pathname.slice("/api/seed/media/".length)));
        const buf = await request.arrayBuffer();
        if (!buf.byteLength || buf.byteLength > MAX_UPLOAD_BYTES) return err("Invalid size", 400);
        const ct = request.headers.get("Content-Type") || "image/png";
        await env.WIKI_R2.put(KEYS.media(filename), buf, { httpMetadata: { contentType: ct } });
        return json({ ok: true, filename, url: `/api/media/${encodeURIComponent(filename)}` });
      }

      // Auth endpoints
      if (method === "GET" && pathname === "/api/auth/me") {
        const users = await readJson(env.WIKI_R2, KEYS.users);
        const needsSetup = !Array.isArray(users) || users.length === 0;
        const user = needsSetup ? null : await getAuthUser(request, env);
        return json({ needsSetup, user });
      }

      if (method === "POST" && pathname === "/api/auth/setup") {
        const existing = await readJson(env.WIKI_R2, KEYS.users);
        if (Array.isArray(existing) && existing.length > 0) {
          return err("Setup já concluído.", 409);
        }
        const body = await parseBody(request);
        const username = String(body?.username || "").trim().toLowerCase();
        const displayName = String(body?.displayName || username).trim();
        const password = String(body?.password || "");
        if (!/^[a-z0-9._-]{3,32}$/.test(username) || password.length < 6) {
          return err("Usuário (3-32 chars [a-z0-9._-]) e senha (min 6 chars) obrigatórios.", 400);
        }
        const { saltHex, hashHex } = await hashPassword(password);
        const gmUser = {
          id: `usr_${crypto.randomUUID().slice(0, 8)}`,
          username,
          displayName: displayName || username,
          role: "gm",
          active: true,
          saltHex,
          hashHex,
          createdAt: new Date().toISOString(),
        };
        await writeJson(env.WIKI_R2, KEYS.users, [gmUser]);
        await ensureSeeded(env.WIKI_R2);
        const token = await signSession(
          { uid: gmUser.id, role: gmUser.role, exp: Date.now() + SESSION_TTL_SEC * 1000 },
          env.SESSION_SECRET
        );
        console.log(JSON.stringify({ event: "gm_setup", uid: gmUser.id }));
        return json(
          { user: sanitizeUser(gmUser) },
          201,
          { "Set-Cookie": cookieForRequest(request, makeSessionCookie(token, SESSION_TTL_SEC)) }
        );
      }

      if (method === "POST" && pathname === "/api/auth/login") {
        const body = await parseBody(request);
        const username = String(body?.username || "").trim().toLowerCase();
        const password = String(body?.password || "");
        const users = (await readJson(env.WIKI_R2, KEYS.users)) || [];
        const user = users.find((u) => u.username === username);
        if (!user || user.active === false || !(await verifyPassword(password, user.saltHex, user.hashHex))) {
          return err("Credenciais inválidas.", 401);
        }
        if (user.role === "gm") await ensureSeeded(env.WIKI_R2);
        const token = await signSession(
          { uid: user.id, role: user.role, exp: Date.now() + SESSION_TTL_SEC * 1000 },
          env.SESSION_SECRET
        );
        console.log(JSON.stringify({ event: "login", uid: user.id, role: user.role }));
        return json(
          { user: sanitizeUser(user) },
          200,
          { "Set-Cookie": cookieForRequest(request, makeSessionCookie(token, SESSION_TTL_SEC)) }
        );
      }

      if (method === "POST" && pathname === "/api/auth/logout") {
        return json(
          { ok: true },
          200,
          { "Set-Cookie": cookieForRequest(request, clearSessionCookie()) }
        );
      }

      // Public read-only & authenticated /api/* routes
      if (pathname.startsWith("/api/")) {
        const authUser = await getAuthUser(request, env);

        // Media GET (public read-only for wiki imagery)
        if (method === "GET" && pathname.startsWith("/api/media/")) {
          const filename = sanitizeFilename(decodeURIComponent(pathname.slice("/api/media/".length)));
          const obj = await env.WIKI_R2.get(KEYS.media(filename));
          if (!obj) return err("Mídia não encontrada.", 404);
          return new Response(obj.body, {
            headers: {
              "Content-Type": obj.httpMetadata?.contentType || "application/octet-stream",
              "Cache-Control": "public, max-age=3600",
            },
          });
        }

        // Bootstrap (public guests receive strictly public index without player lists)
        if (method === "GET" && pathname === "/api/bootstrap") {
          const [schemaRaw, indexRaw, usersRaw] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.schema),
            readJson(env.WIKI_R2, KEYS.index),
            authUser ? readJson(env.WIKI_R2, KEYS.users) : Promise.resolve(null),
          ]);
          const schema = schemaRaw || (authUser?.role === "gm" ? await ensureSeeded(env.WIKI_R2) : SEED_SCHEMA);
          let index = indexRaw || (authUser?.role === "gm" ? await readJson(env.WIKI_R2, KEYS.index) : null) || [];
          if (authUser && Array.isArray(index) && index.some((item) => item.coverImage === undefined || item.layout === undefined || (item.layout === "city-citadel" && item.cityTiers === undefined))) {
            index = await Promise.all(
              index.map(async (item) => {
                if (item.coverImage !== undefined && item.layout !== undefined && !(item.layout === "city-citadel" && item.cityTiers === undefined)) return item;
                const fullPage = await readJson(env.WIKI_R2, KEYS.page(item.id));
                return fullPage
                  ? toIndexEntry(fullPage)
                  : { ...item, layout: defaultLayoutForPage(item), coverImage: item.coverImage || "", summary: item.summary || "", status: item.status || "" };
              })
            );
            await writeJson(env.WIKI_R2, KEYS.index, index);
          }
          const users = Array.isArray(usersRaw) ? usersRaw : [];
          const previewAs = authUser ? url.searchParams.get("previewAs") || "" : "";
          const effectiveUser = authUser ? resolveEffectiveUser(authUser, users, previewAs) : null;
          const pages = filterIndexForUser(index, effectiveUser || GUEST_USER);
          const payload = {
            user: authUser || null,
            effectiveUser,
            schema: filterSchemaForUser(schema, effectiveUser || GUEST_USER),
            pages,
          };
          if (authUser?.role === "gm") {
            payload.players = users.filter((u) => u.role !== "gm").map(sanitizeUser);
          }
          return json(payload);
        }

        // Get page (public guests receive strictly filtered public content; hidden pages -> 404)
        if (method === "GET" && pathname.startsWith("/api/pages/")) {
          const pageId = sanitizeId(decodeURIComponent(pathname.slice("/api/pages/".length)));
          if (!pageId) return err("ID inválido.", 400);
          const [page, index, schema, users] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.page(pageId)),
            readJson(env.WIKI_R2, KEYS.index),
            readJson(env.WIKI_R2, KEYS.schema),
            authUser ? readJson(env.WIKI_R2, KEYS.users) : Promise.resolve(null),
          ]);
          if (!page) return err("Página não encontrada.", 404);
          const pageWithDefaults = {
            ...page,
            layout: defaultLayoutForPage(page),
            layoutData: normalizeLayoutData(page.layoutData),
          };
          const previewAs = authUser ? url.searchParams.get("previewAs") || "" : "";
          const effectiveUser = authUser ? resolveEffectiveUser(authUser, users || [], previewAs) : GUEST_USER;
          const visibleIds = new Set(filterIndexForUser(index || [], effectiveUser).map((p) => p.id));
          const db = (schema?.databases || []).find((d) => d.id === pageWithDefaults.dbId);
          const relationKeys = (db?.fields || []).filter((f) => f.type === "relation").map((f) => f.key);
          const gmOnlyKeys = (db?.fields || []).filter((f) => f.gmOnly).map((f) => f.key);
          const filtered = filterPageForUser(pageWithDefaults, effectiveUser, visibleIds, relationKeys, gmOnlyKeys);
          if (!filtered) return err("Página não encontrada.", 404);
          const relMeta = await loadRelMeta(env.WIKI_R2, filtered, effectiveUser, visibleIds, schema);
          return json({ page: filtered, relMeta });
        }

        // All mutating & user-management endpoints require authentication
        if (!authUser) return err("Não autenticado.", 401);

        // Media POST (GM only)
        if (method === "POST" && pathname === "/api/media") {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode enviar mídias.", 403);
          const ct = request.headers.get("Content-Type") || "";
          let fileBuf;
          let contentType = "application/octet-stream";
          let filename;
          if (ct.includes("multipart/form-data")) {
            const form = await request.formData();
            const file = form.get("file");
            if (!file || typeof file.arrayBuffer !== "function") return err("Arquivo ausente.", 400);
            if (file.size > MAX_UPLOAD_BYTES) return err("Arquivo excede 8MB.", 413);
            fileBuf = await file.arrayBuffer();
            contentType = file.type || contentType;
            filename = `${Date.now()}_${sanitizeFilename(file.name)}`;
          } else {
            fileBuf = await request.arrayBuffer();
            if (!fileBuf.byteLength || fileBuf.byteLength > MAX_UPLOAD_BYTES) return err("Tamanho inválido (max 8MB).", 400);
            contentType = ct || contentType;
            const rawName = url.searchParams.get("filename") || "imagem.png";
            filename = `${Date.now()}_${sanitizeFilename(rawName)}`;
          }
          await env.WIKI_R2.put(KEYS.media(filename), fileBuf, { httpMetadata: { contentType } });
          return json({ filename, url: `/api/media/${encodeURIComponent(filename)}` }, 201);
        }

        // Instant visibility toggle (GM only)
        if (method === "PATCH" && pathname.startsWith("/api/pages/") && pathname.endsWith("/visibility")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode alterar visibilidade.", 403);
          const rawId = pathname.slice("/api/pages/".length, -"/visibility".length);
          const pageId = sanitizeId(decodeURIComponent(rawId));
          if (!pageId) return err("ID inválido.", 400);
          const body = await parseBody(request);
          if (!body || !body.visibility) return err("Visibilidade obrigatória.", 400);
          const [existing, indexRaw] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.page(pageId)),
            readJson(env.WIKI_R2, KEYS.index),
          ]);
          if (!existing) return err("Página não encontrada.", 404);
          const updated = {
            ...existing,
            layout: defaultLayoutForPage(existing),
            layoutData: normalizeLayoutData(existing.layoutData),
            visibility: normalizeVisibility(body.visibility, "all"),
            updatedAt: new Date().toISOString(),
          };
          const index = Array.isArray(indexRaw) ? indexRaw : [];
          const entry = toIndexEntry(updated);
          const pos = index.findIndex((p) => p.id === pageId);
          if (pos >= 0) index[pos] = entry;
          else index.push(entry);
          await Promise.all([
            writeJson(env.WIKI_R2, KEYS.page(pageId), updated),
            writeJson(env.WIKI_R2, KEYS.index, index),
          ]);
          return json({ ok: true, id: pageId, visibility: updated.visibility, updatedAt: updated.updatedAt });
        }

        // Quick focal-point update (GM only, updates page + index immediately)
        if (method === "PATCH" && pathname.startsWith("/api/pages/") && pathname.endsWith("/focus")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode ajustar o foco.", 403);
          const rawId = pathname.slice("/api/pages/".length, -"/focus".length);
          const pageId = sanitizeId(decodeURIComponent(rawId));
          if (!pageId) return err("ID inválido.", 400);
          const body = await parseBody(request);
          if (!body || typeof body !== "object") return err("Foco inválido.", 400);
          const [existing, indexRaw] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.page(pageId)),
            readJson(env.WIKI_R2, KEYS.index),
          ]);
          if (!existing) return err("Página não encontrada.", 404);
          const updated = {
            ...existing,
            layout: defaultLayoutForPage(existing),
            layoutData: normalizeLayoutData(existing.layoutData),
            coverFocus: normalizeCoverFocus(body),
            updatedAt: new Date().toISOString(),
          };
          const index = Array.isArray(indexRaw) ? indexRaw : [];
          const entry = toIndexEntry(updated);
          const pos = index.findIndex((p) => p.id === pageId);
          if (pos >= 0) index[pos] = entry;
          else index.push(entry);
          await Promise.all([
            writeJson(env.WIKI_R2, KEYS.page(pageId), updated),
            writeJson(env.WIKI_R2, KEYS.index, index),
          ]);
          return json({ ok: true, id: pageId, coverFocus: updated.coverFocus, updatedAt: updated.updatedAt });
        }

        // Link/unlink a page to a city tier directly from a character/location/shop card (GM only)
        if (method === "PATCH" && pathname.startsWith("/api/pages/") && pathname.endsWith("/tier-link")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode vincular pisos.", 403);
          const rawId = pathname.slice("/api/pages/".length, -"/tier-link".length);
          const cityId = sanitizeId(decodeURIComponent(rawId));
          if (!cityId) return err("ID da cidade inválido.", 400);
          const body = await parseBody(request);
          const pageId = sanitizeId(body?.pageId);
          const tierLevel = typeof body?.tierLevel === "string" ? body.tierLevel.trim() : "";
          if (!pageId) return err("pageId obrigatório.", 400);

          const [cityPage, indexRaw] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.page(cityId)),
            readJson(env.WIKI_R2, KEYS.index),
          ]);
          if (!cityPage) return err("Cidade não encontrada.", 404);
          const rawTiers = cityPage.layoutData?.tiers;
          if (!Array.isArray(rawTiers) || !rawTiers.length) return err("Página não possui pisos configurados.", 400);

          const nextTiers = rawTiers.map((t) => ({
            ...t,
            linkedPageIds: Array.isArray(t?.linkedPageIds) ? t.linkedPageIds.filter((x) => x !== pageId) : [],
          }));
          if (tierLevel) {
            const targetTier = nextTiers.find((t) => String(t?.level || "").trim() === tierLevel);
            if (!targetTier) return err("Piso não encontrado.", 404);
            targetTier.linkedPageIds.push(pageId);
          }

          const updated = {
            ...cityPage,
            layout: defaultLayoutForPage(cityPage),
            layoutData: normalizeLayoutData({ ...(cityPage.layoutData || {}), tiers: nextTiers }),
            updatedAt: new Date().toISOString(),
          };
          const index = Array.isArray(indexRaw) ? indexRaw : [];
          const entry = toIndexEntry(updated);
          const pos = index.findIndex((p) => p.id === cityId);
          if (pos >= 0) index[pos] = entry;
          else index.push(entry);

          await Promise.all([
            writeJson(env.WIKI_R2, KEYS.page(cityId), updated),
            writeJson(env.WIKI_R2, KEYS.index, index),
          ]);
          return json({ ok: true, cityId, pageId, tierLevel, cityTiers: entry.cityTiers || [], updatedAt: updated.updatedAt });
        }

        // Create page (GM only)
        if (method === "POST" && pathname === "/api/pages") {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode criar páginas.", 403);
          const body = await parseBody(request);
          const dbId = sanitizeId(body?.dbId);
          const title = String(body?.title || "").trim() || "Sem título";
          const schema = (await readJson(env.WIKI_R2, KEYS.schema)) || SEED_SCHEMA;
          const db = (schema.databases || []).find((d) => d.id === dbId);
          if (!db) return err("Base de dados não encontrada.", 404);

          const id = `${dbId.slice(0, 3)}-${crypto.randomUUID().slice(0, 8)}`;
          const defaultBlocks = (db.templateBlocks || []).map((blk, i) => ({
            ...blk,
            id: `blk-${crypto.randomUUID().slice(0, 6)}-${i}`,
            visibility: normalizeVisibility(blk.visibility, "inherit"),
          }));
          const page = {
            id,
            dbId,
            title,
            icon: String(body?.icon || db.icon || "📄"),
            layout: body?.layout ? normalizeLayout(body.layout) : defaultLayoutForPage({ id, dbId }),
            layoutData: normalizeLayoutDataForSave(body?.layoutData),
            visibility: normalizeVisibility(body?.visibility, "gm"),
            properties: body?.properties && typeof body.properties === "object" ? body.properties : {},
            hiddenProperties: enforceGmOnlyHiddenProps(
              db,
              body?.hiddenProperties && typeof body.hiddenProperties === "object" ? body.hiddenProperties : {}
            ),
            blocks: Array.isArray(body?.blocks) ? body.blocks : defaultBlocks,
            updatedAt: new Date().toISOString(),
          };
          const index = (await readJson(env.WIKI_R2, KEYS.index)) || [];
          index.push(toIndexEntry(page));
          await Promise.all([
            writeJson(env.WIKI_R2, KEYS.page(id), page),
            writeJson(env.WIKI_R2, KEYS.index, index),
          ]);
          return json({ page }, 201);
        }

        // Update / Delete page (GM only)
        if ((method === "PUT" || method === "DELETE") && pathname.startsWith("/api/pages/")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre pode editar páginas.", 403);
          const pageId = sanitizeId(decodeURIComponent(pathname.slice("/api/pages/".length)));
          if (!pageId) return err("ID inválido.", 400);
          const index = (await readJson(env.WIKI_R2, KEYS.index)) || [];

          if (method === "DELETE") {
            const nextIndex = index.filter((p) => p.id !== pageId);
            await Promise.all([
              env.WIKI_R2.delete(KEYS.page(pageId)),
              writeJson(env.WIKI_R2, KEYS.index, nextIndex),
            ]);
            return json({ ok: true });
          }

          const [existing, schemaRaw] = await Promise.all([
            readJson(env.WIKI_R2, KEYS.page(pageId)),
            readJson(env.WIKI_R2, KEYS.schema),
          ]);
          if (!existing) return err("Página não encontrada.", 404);
          const body = await parseBody(request);
          if (!body) return err("JSON inválido.", 400);
          const schema = schemaRaw || SEED_SCHEMA;
          const db = (schema?.databases || []).find((d) => d.id === existing.dbId);
          const rawHidden =
            body.hiddenProperties && typeof body.hiddenProperties === "object"
              ? Object.fromEntries(
                  Object.entries(body.hiddenProperties).map(([k, v]) => [k, normalizeVisibility(v, "all")])
                )
              : existing.hiddenProperties || {};

          const updated = {
            ...existing,
            title: typeof body.title === "string" && body.title.trim() ? body.title.trim() : existing.title,
            icon: typeof body.icon === "string" ? body.icon : existing.icon,
            layout: body.layout ? normalizeLayout(body.layout) : defaultLayoutForPage(existing),
            layoutData: body.layoutData !== undefined ? normalizeLayoutDataForSave(body.layoutData) : normalizeLayoutData(existing.layoutData),
            coverFocus: body.coverFocus !== undefined ? normalizeCoverFocus(body.coverFocus) : normalizeCoverFocus(existing.coverFocus),
            visibility: body.visibility ? normalizeVisibility(body.visibility, "all") : existing.visibility,
            properties: body.properties && typeof body.properties === "object" ? body.properties : existing.properties,
            hiddenProperties: enforceGmOnlyHiddenProps(db, rawHidden),
            blocks: Array.isArray(body.blocks)
              ? body.blocks.map((blk) => ({
                  ...blk,
                  id: blk.id || `blk-${crypto.randomUUID().slice(0, 6)}`,
                  visibility: normalizeVisibility(blk.visibility, "inherit"),
                  ...(blk.focus ? { focus: normalizeCoverFocus(blk.focus) } : {}),
                }))
              : existing.blocks,
            updatedAt: new Date().toISOString(),
          };

          const entry = toIndexEntry(updated);
          const pos = index.findIndex((p) => p.id === pageId);
          if (pos >= 0) index[pos] = entry;
          else index.push(entry);

          const visibleIds = new Set(index.map((p) => p.id));
          const [,, relMeta] = await Promise.all([
            writeJson(env.WIKI_R2, KEYS.page(pageId), updated),
            writeJson(env.WIKI_R2, KEYS.index, index),
            loadRelMeta(env.WIKI_R2, updated, authUser, visibleIds, schema),
          ]);
          return json({ page: updated, relMeta });
        }

        // Home page custom art assets (GM only)
        if (method === "PATCH" && pathname === "/api/schema/home-assets") {
          if (authUser.role !== "gm") return err("Apenas o Mestre.", 403);
          const body = await parseBody(request);
          if (!body || typeof body !== "object") return err("JSON inválido.", 400);
          const schema = (await readJson(env.WIKI_R2, KEYS.schema)) || { ...SEED_SCHEMA };
          const cur = schema.homeAssets && typeof schema.homeAssets === "object" ? schema.homeAssets : {};
          const curCards = cur.cards && typeof cur.cards === "object" ? cur.cards : {};
          const cleanUrl = (v, fb = "") => {
            if (typeof v !== "string") return fb;
            const s = v.trim();
            return s === "" || s.startsWith("/api/media/") ? s : fb;
          };
          const inCards = body.cards && typeof body.cards === "object" ? body.cards : {};
          const featuredUrl = cleanUrl(inCards.featured ?? inCards.elysius, cleanUrl(curCards.featured ?? curCards.elysius));
          schema.homeAssets = {
            bg: cleanUrl(body.bg, cleanUrl(cur.bg)),
            cards: {
              seres: cleanUrl(inCards.seres, cleanUrl(curCards.seres)),
              atlas: cleanUrl(inCards.atlas, cleanUrl(curCards.atlas)),
              mundo: cleanUrl(inCards.mundo, cleanUrl(curCards.mundo)),
              origem: cleanUrl(inCards.origem, cleanUrl(curCards.origem)),
              featured: featuredUrl,
              elysius: featuredUrl,
            },
          };
          await writeJson(env.WIKI_R2, KEYS.schema, schema);
          return json({ homeAssets: schema.homeAssets });
        }

        // User management (GM only)
        if (pathname === "/api/users" && (method === "GET" || method === "POST")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre.", 403);
          const users = (await readJson(env.WIKI_R2, KEYS.users)) || [];
          if (method === "GET") return json({ users: users.map(sanitizeUser) });

          const body = await parseBody(request);
          const username = String(body?.username || "").trim().toLowerCase();
          const displayName = String(body?.displayName || username).trim();
          const password = String(body?.password || "");
          if (!/^[a-z0-9._-]{3,32}$/.test(username) || password.length < 4) {
            return err("Usuário (3-32 chars [a-z0-9._-]) e senha (min 4 chars) obrigatórios.", 400);
          }
          if (users.some((u) => u.username === username)) return err("Usuário já existe.", 409);

          const { saltHex, hashHex } = await hashPassword(password);
          const newUser = {
            id: `usr_${crypto.randomUUID().slice(0, 8)}`,
            username,
            displayName: displayName || username,
            role: "player",
            active: true,
            saltHex,
            hashHex,
            createdAt: new Date().toISOString(),
          };
          users.push(newUser);
          await writeJson(env.WIKI_R2, KEYS.users, users);
          return json({ user: sanitizeUser(newUser) }, 201);
        }

        if (pathname.startsWith("/api/users/") && (method === "PATCH" || method === "DELETE")) {
          if (authUser.role !== "gm") return err("Apenas o Mestre.", 403);
          const uid = sanitizeId(decodeURIComponent(pathname.slice("/api/users/".length)));
          const users = (await readJson(env.WIKI_R2, KEYS.users)) || [];
          const idx = users.findIndex((u) => u.id === uid);
          if (idx === -1) return err("Usuário não encontrado.", 404);
          if (users[idx].role === "gm") return err("Não é permitido alterar/remover conta do Mestre por esta rota.", 400);

          if (method === "DELETE") {
            users.splice(idx, 1);
            await writeJson(env.WIKI_R2, KEYS.users, users);
            return json({ ok: true });
          }

          const body = await parseBody(request);
          if (typeof body?.displayName === "string" && body.displayName.trim()) {
            users[idx].displayName = body.displayName.trim();
          }
          if (typeof body?.active === "boolean") {
            users[idx].active = body.active;
          }
          if (typeof body?.password === "string" && body.password.length >= 4) {
            const { saltHex, hashHex } = await hashPassword(body.password);
            users[idx].saltHex = saltHex;
            users[idx].hashHex = hashHex;
          }
          await writeJson(env.WIKI_R2, KEYS.users, users);
          return json({ user: sanitizeUser(users[idx]) });
        }

        return err("Rota não encontrada.", 404);
      }

      if (method === "GET" && isSpaRoute(pathname)) {
        return new Response(indexHtml, {
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" },
        });
      }

      return err("Not found", 404);
    } catch (e) {
      console.error(JSON.stringify({ event: "worker_error", path: pathname, error: e instanceof Error ? e.message : String(e) }));
      return err("Erro interno no servidor.", 500);
    }
  },
};
