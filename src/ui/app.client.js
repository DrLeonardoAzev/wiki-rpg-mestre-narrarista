const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

const ALLOWED_RICH_CLASSES = new Set(["rt-mark", "rt-rubric", "rt-code", "rt-mention"]);
const ALLOWED_RICH_TAGS = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "DEL", "MARK", "SPAN", "CODE", "BR", "FONT"]);
const BLOCK_WRAPPER_TAGS = new Set(["DIV", "P", "LI", "H1", "H2", "H3"]);
const DROP_RICH_TAGS = new Set(["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "IMG", "LINK", "META"]);

function sanitizeCssColor(val) {
  const s = String(val || "").trim();
  if (!s) return "";
  if (s === "transparent" || s === "inherit") return s;
  if (/^#[0-9a-f]{3,8}$/i.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/i.test(s)) return s;
  if (/^var\(--[a-z0-9-]+\)$/i.test(s)) return s;
  return "";
}

function sanitizeRichNodes(node) {
  let out = "";
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      out += esc(child.textContent || "");
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const tag = child.tagName.toUpperCase();
    if (DROP_RICH_TAGS.has(tag)) continue;
    if (tag === "BR") {
      out += "<br>";
      continue;
    }
    const inner = sanitizeRichNodes(child);
    if (BLOCK_WRAPPER_TAGS.has(tag)) {
      const cleaned = inner === "<br>" ? "" : inner;
      if (out && !out.endsWith("<br>")) out += "<br>";
      out += cleaned;
      if (child.nextSibling && !out.endsWith("<br>")) out += "<br>";
      continue;
    }
    if (!ALLOWED_RICH_TAGS.has(tag)) {
      out += inner;
      continue;
    }
    let outTag = tag.toLowerCase();
    if (outTag === "strike") outTag = "s";
    if (outTag === "font") outTag = "span";

    if (outTag === "span" && child.classList?.contains("rt-mention")) {
      const mid = String(child.getAttribute("data-mention-id") || "").replace(/[^A-Za-z0-9_-]/g, "");
      const mLabel = (child.textContent || "").trim();
      if (mid && mLabel) {
        out += `<span class="rt-mention" data-mention-id="${esc(mid)}">${esc(mLabel)}</span>`;
      } else {
        out += esc(mLabel);
      }
      continue;
    }

    const cls = Array.from(child.classList || []).filter((c) => ALLOWED_RICH_CLASSES.has(c));
    const styles = [];
    const fg = sanitizeCssColor(child.style?.color || (tag === "FONT" ? child.getAttribute("color") : ""));
    const bg = sanitizeCssColor(child.style?.backgroundColor);
    if (fg) styles.push(`color:${fg}`);
    if (bg) styles.push(`background-color:${bg}`);

    if (outTag === "span" && !cls.length && !styles.length) {
      out += inner;
      continue;
    }
    const attrs = [];
    if (cls.length) attrs.push(`class="${cls.join(" ")}"`);
    if (styles.length) attrs.push(`style="${esc(styles.join(";"))}"`);
    out += `<${outTag}${attrs.length ? " " + attrs.join(" ") : ""}>${inner}</${outTag}>`;
  }
  return out;
}

function sanitizeRichHtml(dirtyHtml) {
  if (!dirtyHtml) return "";
  const tpl = document.createElement("template");
  tpl.innerHTML = String(dirtyHtml);
  return sanitizeRichNodes(tpl.content)
    .replace(/^(?:<br\s*\/?>)+|(?:<br\s*\/?>)+$/gi, "")
    .trim();
}

function hasRichHtml(str) {
  return /<(?:b|strong|i|em|u|s|strike|del|mark|span|code|br|font)\b/i.test(String(str || ""));
}

function decorateMentionsHtml(html, forEditor = false) {
  if (!html) return "";
  return String(html).replace(
    /<span class="rt-mention" data-mention-id="([A-Za-z0-9_-]+)">([^<]*)<\/span>/g,
    (_, id, rawLabel) => {
      const target = pageIndexById(id);
      const label = target?.title || rawLabel;
      if (forEditor) {
        return `<span class="rt-mention" data-mention-id="${esc(id)}" contenteditable="false">${esc(label)}</span>`;
      }
      if (!target) {
        return `<span>${rawLabel}</span>`;
      }
      const dbName = dbById(target.dbId)?.name || "Abrir página";
      return `<span class="rt-mention is-link" data-page="${esc(target.id)}" data-mention-id="${esc(target.id)}" title="${esc(dbName)}">${dbSvg(target.dbId, "ico-mention")}<span>${esc(target.title)}</span></span>`;
    }
  );
}

function renderInlineRichText(raw, opts = {}) {
  if (!raw) return "";
  const withMdMentions = String(raw).replace(
    /@\[([^\]\n]+)\]\(([A-Za-z0-9_-]+)\)/g,
    (_, label, id) => `<span class="rt-mention" data-mention-id="${esc(id)}">${esc(label)}</span>`
  );
  if (hasRichHtml(withMdMentions)) {
    return decorateMentionsHtml(sanitizeRichHtml(withMdMentions), Boolean(opts.forEditor));
  }
  let html = esc(raw);
  html = html.replace(/`([^`\n]+)`/g, '<code class="rt-code">$1</code>');
  html = html.replace(/==([^=\n]+)==/g, '<mark class="rt-mark">$1</mark>');
  html = html.replace(/!!([^!\n]+)!!/g, '<span class="rt-rubric">$1</span>');
  html = html.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/__([^_\n]+)__/g, "<u>$1</u>");
  html = html.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  html = html.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  return html.replace(/\n/g, "<br/>");
}

function svg(body, cls = "ico") {
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
}

const ICONS = {
  sword: (c) => svg(`<path d="M14.5 17.5 3 6V3h3l11.5 11.5"/><path d="m13 19 6-6"/><path d="m16 16 4 4"/><path d="m19 21 2-2"/>`, c),
  eye: (c) => svg(`<path d="M2 12s3.8-6.5 10-6.5S22 12 22 12s-3.8 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="2.8"/>`, c),
  eyeOff: (c) => svg(`<path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/><path d="M10.7 5.2A10.6 10.6 0 0 1 12 5c6.2 0 10 7 10 7a14 14 0 0 1-1.7 2.6"/><path d="M6.6 6.6A13.6 13.6 0 0 0 2 12s3.8 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M2 2 22 22"/>`, c),
  sliders: (c) => svg(`<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>`, c),
  edit: (c) => svg(`<path d="M12 20h9"/><path d="M16.5 3.5 20.5 7.5 7 21H3v-4L16.5 3.5Z"/>`, c),
  save: (c) => svg(`<path d="M19 21H5V3h11l5 5v13Z"/><path d="M17 21v-8H7v8"/><path d="M7 3v5h8"/>`, c),
  check: (c) => svg(`<path d="M20 6 9 17l-5-5"/>`, c),
  users: (c) => svg(`<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="3.5"/><path d="M22 21v-2a4 4 0 0 0-3-3.8"/><path d="M16 3.5a3.5 3.5 0 0 1 0 7"/>`, c),
  search: (c) => svg(`<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>`, c),
  book: (c) => svg(`<path d="M4 19.5V4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/>`, c),
  compass: (c) => svg(`<circle cx="12" cy="12" r="9.5"/><polygon points="16.2 7.8 14 14 7.8 16.2 10 10 16.2 7.8"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2"/>`, c),
  scroll: (c) => svg(`<path d="M19 20H5V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v14Z"/><path d="M17 8h3v10a2 2 0 0 1-2 2"/><path d="M7 9h6M7 13h6"/>`, c),
  shield: (c) => svg(`<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="M12 5v14"/>`, c),
  castle: (c) => svg(`<path d="M21 21v-9H3v9"/><path d="M4 12V4h4v3h4V4h4v3h4V4h1v8"/><path d="M10 21v-5a2 2 0 1 1 4 0v5"/><path d="M2 21h20"/>`, c),
  mapPin: (c) => svg(`<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>`, c),
  sun: (c) => svg(`<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>`, c),
  moon: (c) => svg(`<path d="M12 3a6.5 6.5 0 0 0 9 9A9 9 0 1 1 12 3Z"/>`, c),
  logout: (c) => svg(`<path d="M9 21H5V3h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>`, c),
  trash: (c) => svg(`<path d="M3 6h18"/><path d="M19 6v14H5V6"/><path d="M8 6V3h8v3"/>`, c),
  plus: (c) => svg(`<path d="M12 5v14M5 12h14"/>`, c),
  menu: (c) => svg(`<path d="M3 6h18M3 12h18M3 18h18"/>`, c),
  chevronRight: (c) => svg(`<path d="m9 18 6-6-6-6"/>`, c),
  layers: (c) => svg(`<polygon points="12 2 2 7 12 12 22 7 12 2"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/>`, c),
  feather: (c) => svg(`<path d="M20.2 12.2a6 6 0 0 0-8.5-8.5L5 10.5V19h8.5z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/>`, c),
  crown: (c) => svg(`<path d="m2 5 3 11h14l3-11-6 6-4-6-4 6-6-6Z"/><path d="M5 20h14"/>`, c),
  skull: (c) => svg(`<circle cx="9" cy="11" r="1"/><circle cx="15" cy="11" r="1"/><path d="M8 20v2h8v-2"/><path d="M16 19.5a8 8 0 1 0-8 0"/>`, c),
  lock: (c) => svg(`<rect x="4" y="11" width="16" height="10"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>`, c),
  crosshair: (c) => svg(`<circle cx="12" cy="12" r="7"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/>`, c),
};

function sectionSvg(secId, cls = "ico") {
  if (secId === "seres-vivos") return ICONS.crown(cls);
  if (secId === "atlas-geografico") return ICONS.compass(cls);
  if (secId === "informacoes-mundo") return ICONS.scroll(cls);
  if (secId === "origem") return ICONS.shield(cls);
  return ICONS.book(cls);
}

function dbSvg(dbId, cls = "ico") {
  if (dbId === "personagens") return ICONS.feather(cls);
  if (dbId === "racas") return ICONS.users(cls);
  if (dbId === "familias") return ICONS.crown(cls);
  if (dbId === "classes") return ICONS.sword(cls);
  if (dbId === "criaturas") return ICONS.skull(cls);
  if (dbId === "reinos-cidades") return ICONS.castle(cls);
  if (dbId === "locais" || dbId === "locais-regioes") return ICONS.mapPin(cls);
  if (dbId === "estabelecimentos") return ICONS.mapPin(cls);
  if (dbId === "faccoes") return ICONS.shield(cls);
  if (dbId === "divindades" || dbId === "cultos") return ICONS.sun(cls);
  if (dbId === "guerras" || dbId === "historia") return ICONS.scroll(cls);
  if (dbId === "planos") return ICONS.layers(cls);
  return ICONS.book(cls);
}

const PAGE_LAYOUTS = [
  { id: "default", name: "Enciclopédia Clássica" },
  { id: "city-citadel", name: "Cidade / Reino (Pisos & Distritos)" },
  { id: "location-district", name: "Local / Distrito (Piso & Especificações)" },
  { id: "character-dossier", name: "Dossiê de Personagem" },
  { id: "lore-chronicle", name: "Crônica / Documento" },
];

const ROMAN = ["I", "II", "III", "IV", "V", "VI"];

const state = {
  loading: true,
  needsSetup: false,
  user: null,
  effectiveUser: null,
  schema: null,
  pages: [],
  players: [],
  previewAs: "",
  editMode: false,
  dbViewMode: localStorage.getItem("od2_db_view") || "cards",
  pageViewMode: localStorage.getItem("od2_page_view") || (window.innerWidth <= 860 ? "sheet" : "book"),
  showEmptyProps: false,
  dbFilter: "",
  dbStatusFilter: "",
  dbImportanceFilter: "",
  dbFactionCityId: "",
  navBackStack: [],
  view: { type: "home", dbId: null, pageId: null },
  currentPage: null,
  relMeta: {},
  relFilter: "all",
  pageDirty: false,
  searchQuery: "",
  sidebarOpen: window.innerWidth > 860,
  journalRailOpen: false,
  pageSpreadIdx: 0,
  pendingTurnDir: 0,
  theme: localStorage.getItem("od2_theme_v2") || "parchment",
  authModal: false,
  modal: null,
  focusModal: null,
  sectionModal: null,
  homeDrawer: null,
  lightbox: null,
  lightboxZoom: 1,
  lightboxRot: 0,
  sheetToggles: {},
  railOpenMobile: false,
  toast: "",
  statusMsg: "",
};

const BOOK_CANON_W = 1360;
const BOOK_CANON_H = 820;
const BOOK_MAX_SCALE = 1.28;
const BOOK_BODY_MAX_H = 702;
const BOOK_GALLERY_PER_PAGE = 6;

function isMobileViewport() {
  return window.innerWidth <= 860;
}

function isBookViewerActive() {
  return state.view.type === "page" && !isGmEditMode() && state.pageViewMode === "book";
}

function fitBookToViewport() {
  const vp = $("#heavy-book-viewport");
  const scaler = $("#heavy-book-scaler");
  if (!vp || !scaler) return;
  const availW = Math.max(240, vp.clientWidth - 4);
  const availH = Math.max(200, vp.clientHeight - 4);
  const scale = Math.min(BOOK_MAX_SCALE, availW / BOOK_CANON_W, availH / BOOK_CANON_H);
  scaler.style.transform = Math.abs(scale - 1) > 0.002 ? `scale(${scale.toFixed(4)})` : "";
  const tb = $(".journal-top-bar");
  if (tb) tb.style.maxWidth = `${Math.round(BOOK_CANON_W * scale)}px`;
}

function renderPageViewToggle() {
  if (isGmEditMode() || state.view.type !== "page") return "";
  return `
    <div class="viewer-switch" role="group" aria-label="Modo de visualização">
      <button type="button" class="viewer-switch-btn ${state.pageViewMode === "book" ? "active" : ""}" data-page-view="book" title="Visualização em Livro">${ICONS.book()}<span>Livro</span></button>
      <button type="button" class="viewer-switch-btn ${state.pageViewMode === "sheet" ? "active" : ""}" data-page-view="sheet" title="Visualização em Ficha">${ICONS.scroll()}<span>Ficha</span></button>
    </div>
  `;
}

let lastMobileFlag = isMobileViewport();
let toastTimer = null;
let lastAnimKey = "";
let wasCasebookOpen = false;
let isPageTurning = false;
let lastWheelTurnAt = 0;
let isLightboxClosing = false;
let inlineSaveQueue = Promise.resolve();
let inlineSaveSeq = 0;
let pendingFocusBlockId = "";
let inlineDebounceTimer = null;
let pageHistoryId = "";
let pageUndoStack = [];
let pageRedoStack = [];
const MAX_PAGE_HISTORY = 50;
let isPointerDownGlobal = false;
let activeInlineSession = null;
document.addEventListener("mousedown", () => { isPointerDownGlobal = true; }, true);
window.addEventListener("mouseup", () => { isPointerDownGlobal = false; }, true);
window.addEventListener("blur", () => { isPointerDownGlobal = false; });

function clonePageSnapshot(p) {
  if (!p) return null;
  return JSON.parse(JSON.stringify(p));
}

function pageContentSig(p) {
  if (!p) return "";
  return JSON.stringify({
    title: p.title || "",
    properties: p.properties || {},
    hiddenProperties: p.hiddenProperties || {},
    layoutData: p.layoutData || {},
    blocks: p.blocks || [],
  });
}

function resetPageHistory(pageId = "") {
  pageHistoryId = pageId;
  pageUndoStack = [];
  pageRedoStack = [];
}

function pushPageUndoSnapshot(prevSnap, nextSnap) {
  if (!prevSnap || !nextSnap || prevSnap.id !== nextSnap.id) return;
  if (pageHistoryId !== nextSnap.id) {
    pageHistoryId = nextSnap.id;
    pageUndoStack = [];
    pageRedoStack = [];
  }
  if (pageContentSig(prevSnap) === pageContentSig(nextSnap)) return;
  pageUndoStack.push(clonePageSnapshot(prevSnap));
  if (pageUndoStack.length > MAX_PAGE_HISTORY) pageUndoStack.shift();
  pageRedoStack = [];
}

async function performPageUndo() {
  if (!state.currentPage || !isGm() || isGmEditMode()) return false;
  if (pageHistoryId !== state.currentPage.id || !pageUndoStack.length) return false;
  const target = pageUndoStack.pop();
  pageRedoStack.push(clonePageSnapshot(state.currentPage));
  await persistPageInline(target, { fromHistory: true, toast: "Desfeito (Ctrl+Z)" });
  return true;
}

async function performPageRedo() {
  if (!state.currentPage || !isGm() || isGmEditMode()) return false;
  if (pageHistoryId !== state.currentPage.id || !pageRedoStack.length) return false;
  const target = pageRedoStack.pop();
  pageUndoStack.push(clonePageSnapshot(state.currentPage));
  await persistPageInline(target, { fromHistory: true, toast: "Refeito (Ctrl+Y)" });
  return true;
}

document.body.className = state.theme === "leather" ? "leather" : "parchment";

async function api(path, opts = {}) {
  const isForm = opts.body instanceof FormData;
  const res = await fetch(path, {
    headers: isForm ? opts.headers : { "Content-Type": "application/json", ...(opts.headers || {}) },
    ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

function dbById(id) {
  return state.schema?.databases?.find((d) => d.id === id) || null;
}

function pageIndexById(id) {
  return state.pages.find((p) => p.id === id) || null;
}

function isGm() {
  return state.user?.role === "gm" && !state.previewAs;
}

function isGmEditMode() {
  return isGm() && state.editMode;
}

function isRestrictedVis(v) {
  return Boolean(v && (v.mode === "gm" || v.mode === "players"));
}

function statusClass(val) {
  const s = String(val || "").toLowerCase();
  if (s === "vivo" || s === "ativa") return "status-alive";
  if (s === "morto" || s === "extinta") return "status-dead";
  if (s === "desaparecido") return "status-missing";
  return "";
}

function dangerClass(val) {
  const s = String(val || "").toLowerCase();
  if (s === "seguro") return "safe";
  if (s === "tenso") return "tense";
  return "";
}

function visLabel(v) {
  if (!v || v.mode === "all") return { text: "Todos", cls: "pill-all", mode: "all" };
  if (v.mode === "gm") return { text: "Só Mestre", cls: "pill-gm", mode: "gm" };
  if (v.mode === "inherit") return { text: "Herdar", cls: "", mode: "inherit" };
  return { text: `Específicos (${v.allowUsers?.length || 0})`, cls: "pill-players", mode: "players" };
}

function showToast(msg) {
  state.toast = msg;
  clearTimeout(toastTimer);
  const existing = $(".toast");
  if (existing) {
    existing.textContent = msg;
  } else {
    render();
  }
  toastTimer = setTimeout(() => {
    state.toast = "";
    $(".toast")?.remove();
  }, 2600);
}

function scrollContentTop() {
  const c = $(".content");
  if (c) c.scrollTop = 0;
}

function restoreScrollPos(scrollTop, winScrollY) {
  requestAnimationFrame(() => {
    const c = $(".content");
    if (c) c.scrollTop = Number(scrollTop) || 0;
    if (typeof winScrollY === "number" && winScrollY > 0) window.scrollTo(0, winScrollY);
  });
}

function currentNavLabel() {
  if (state.view.type === "page" && state.currentPage) return state.currentPage.title;
  if (state.view.type === "db" && state.view.dbId) {
    const db = dbById(state.view.dbId);
    if (db?.id === "faccoes" && state.dbFactionCityId && state.dbFactionCityId !== "__all__") {
      if (state.dbFactionCityId === "__none__") return "Facções · Outras";
      const city = pageIndexById(state.dbFactionCityId);
      if (city) return `${db.name} · ${city.title}`;
    }
    return db ? db.name : "Lista";
  }
  if (state.view.type === "wiki") return "Enciclopédia";
  if (state.view.type === "users") return "Jogadores";
  return state.schema?.title || "Início";
}

function pushNavSnapshot() {
  if (!state.view?.type) return;
  const c = $(".content");
  const snap = {
    view: { ...state.view },
    dbFactionCityId: state.dbFactionCityId || "",
    dbViewMode: state.dbViewMode || "cards",
    dbFilter: state.dbFilter || "",
    dbStatusFilter: state.dbStatusFilter || "",
    dbImportanceFilter: state.dbImportanceFilter || "",
    pageSpreadIdx: state.pageSpreadIdx || 0,
    scrollTop: c ? c.scrollTop : 0,
    winScrollY: window.scrollY || 0,
    label: currentNavLabel(),
  };
  const last = state.navBackStack[state.navBackStack.length - 1];
  if (
    last
    && last.view.type === snap.view.type
    && last.view.dbId === snap.view.dbId
    && last.view.pageId === snap.view.pageId
    && last.dbFactionCityId === snap.dbFactionCityId
    && last.dbViewMode === snap.dbViewMode
  ) {
    state.navBackStack[state.navBackStack.length - 1] = snap;
    return;
  }
  state.navBackStack.push(snap);
  if (state.navBackStack.length > 30) state.navBackStack.shift();
}

function getBackButtonTargetLabel() {
  const last = state.navBackStack[state.navBackStack.length - 1];
  if (last?.label) return last.label;
  if (state.view.type === "page" && state.currentPage) {
    if (state.currentPage.dbId === "faccoes") {
      const cIds = Array.isArray(state.currentPage.properties?.["Reinos & Cidades"])
        ? state.currentPage.properties["Reinos & Cidades"]
        : [];
      const city = cIds.map((id) => pageIndexById(id)).find(Boolean);
      if (city) return `Facções · ${city.title}`;
    }
    return dbById(state.currentPage.dbId)?.name || "lista";
  }
  if (state.view.type === "db" && state.view.dbId === "faccoes" && state.dbFactionCityId) {
    return "Cidades";
  }
  return "";
}

async function goBack() {
  if (state.pageDirty && !confirm("Descartar alterações não salvas?")) return;
  if (state.navBackStack.length > 0) {
    const snap = state.navBackStack.pop();
    if (snap.view.type === "db" && snap.view.dbId) {
      openDb(snap.view.dbId, { isBack: true, restoreSnap: snap });
    } else if (snap.view.type === "page" && snap.view.pageId) {
      await openPage(snap.view.pageId, { isBack: true, spreadIdx: snap.pageSpreadIdx, restoreScroll: snap });
    } else if (snap.view.type === "wiki") {
      openWiki({ isBack: true, restoreScroll: snap });
    } else {
      openHome({ isBack: true, restoreScroll: snap });
    }
    return;
  }
  if (state.view.type === "page" && state.currentPage) {
    if (state.currentPage.dbId === "faccoes") {
      const cIds = Array.isArray(state.currentPage.properties?.["Reinos & Cidades"])
        ? state.currentPage.properties["Reinos & Cidades"]
        : [];
      const city = cIds.map((id) => pageIndexById(id)).find(Boolean);
      if (city) {
        openDb("faccoes", { isBack: true, keepCityId: city.id });
        return;
      }
    }
    openDb(state.currentPage.dbId, { isBack: true });
    return;
  }
  if (state.view.type === "db" && state.view.dbId === "faccoes" && state.dbFactionCityId) {
    state.dbFactionCityId = "";
    render();
    scrollContentTop();
  }
}

function focusPos(item) {
  const f = item?.coverFocus;
  const x = f && Number.isFinite(Number(f.x)) ? Math.min(100, Math.max(0, Math.round(Number(f.x)))) : 50;
  const y = f && Number.isFinite(Number(f.y)) ? Math.min(100, Math.max(0, Math.round(Number(f.y)))) : 20;
  return `${x}% ${y}%`;
}

function focusImgStyle(item) {
  return `object-position:${focusPos(item)}`;
}

function gsapAnimate(target, fromVars, toVars) {
  const g = window.gsap;
  if (!g) return;
  const els = typeof target === "string" ? document.querySelectorAll(target) : target;
  if (!els || (els.length !== undefined && els.length === 0)) return;
  g.killTweensOf(els);
  g.fromTo(els, fromVars, { clearProps: "transform,opacity", ...toVars });
}

const CARD_FAN_BASE = [
  { rot: -11, y: 30, z: 11, scale: 0.97 },
  { rot: -5.5, y: 10, z: 12, scale: 0.99 },
  { rot: 0, y: 0, z: 15, scale: 1.04 },
  { rot: 5.5, y: 10, z: 12, scale: 0.99 },
  { rot: 11, y: 30, z: 11, scale: 0.97 },
];

function applyStaticCardFan() {
  const cards = document.querySelectorAll(".card-hand .tarot-card");
  if (!cards.length) return;
  const mobile = window.innerWidth <= 860;
  cards.forEach((c, i) => {
    const b = CARD_FAN_BASE[i] || CARD_FAN_BASE[2];
    if (window.gsap) {
      window.gsap.set(c, mobile
        ? { x: 0, y: 0, rotation: 0, scale: 1, zIndex: 1 }
        : { x: 0, y: b.y, rotation: b.rot, scale: b.scale, zIndex: b.z });
    }
  });
}

function animateActiveView() {
  const g = window.gsap;
  if (!g) {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    return;
  }
  const mobileMode = isMobileViewport();
  const key = `${state.view.type}:${state.view.dbId || ""}:${state.view.pageId || ""}:${state.pageSpreadIdx}:${state.editMode}:${state.dbViewMode}:${state.pageViewMode}:${mobileMode}`;
  if (key === lastAnimKey && !state.pendingTurnDir) {
    if (state.view.type === "home") applyStaticCardFan();
    return;
  }
  lastAnimKey = key;

  const isCasebook = isBookViewerActive();
  if (!isCasebook) wasCasebookOpen = false;

  if (state.view.type === "home") {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    const cards = document.querySelectorAll(".card-hand .tarot-card");
    if (cards.length) {
      g.killTweensOf(cards);
      if (mobileMode) {
        g.fromTo(cards, { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.4, stagger: 0.05, ease: "power2.out" });
      } else {
        cards.forEach((c, i) => {
          const b = CARD_FAN_BASE[i] || CARD_FAN_BASE[2];
          g.fromTo(
            c,
            { opacity: 0, y: 135, x: 0, rotation: 0, scale: 0.92, zIndex: b.z },
            { opacity: 1, y: b.y, x: 0, rotation: b.rot, scale: b.scale, zIndex: b.z, duration: 0.56, delay: i * 0.06, ease: "power3.out" }
          );
        });
      }
    }
    gsapAnimate(".hud-diamonds .diamond-item", { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.42, stagger: 0.07, ease: "power2.out" });
    gsapAnimate(".stage-title-plate, .hud-top-left, .hud-top-right, .hud-bottom-right, .hud-bottom-left", { opacity: 0 }, { opacity: 1, duration: 0.48, ease: "power2.out" });
  } else if (isCasebook) {
    const turnDir = state.pendingTurnDir || 0;
    state.pendingTurnDir = 0;
    if (!wasCasebookOpen) {
      gsapAnimate(".heavy-book", { opacity: 0, rotateX: 4, scale: 0.98 }, { opacity: 1, rotateX: 0, scale: 1, duration: 0.45, ease: "power3.out" });
      wasCasebookOpen = true;
    }

    const spreadEl = $(".heavy-spread");
    if (turnDir && spreadEl) {
      const leaf = document.createElement("div");
      leaf.className = `page-turn-leaf ${turnDir > 0 ? "dir-next" : "dir-prev"}`;
      spreadEl.appendChild(leaf);
      const startDeg = turnDir > 0 ? -90 : 90;
      const endDeg = turnDir > 0 ? -180 : 180;
      g.fromTo(
        leaf,
        { rotationY: startDeg, opacity: 1 },
        {
          rotationY: endDeg,
          opacity: 0.08,
          duration: 0.38,
          ease: "power2.out",
          force3D: true,
          onComplete: () => {
            leaf.remove();
            isPageTurning = false;
          },
        }
      );
      gsapAnimate(".heavy-page-left .heavy-page-body", { opacity: 0.72, x: turnDir > 0 ? 8 : -8 }, { opacity: 1, x: 0, duration: 0.34, ease: "power2.out" });
      gsapAnimate(".heavy-page-right .heavy-page-body", { opacity: 0.72, x: turnDir > 0 ? 10 : -10 }, { opacity: 1, x: 0, duration: 0.36, ease: "power2.out" });
    } else {
      isPageTurning = false;
      gsapAnimate(".heavy-page-left", { opacity: 0.55, x: -8 }, { opacity: 1, x: 0, duration: 0.32, ease: "power2.out" });
      gsapAnimate(".heavy-page-right", { opacity: 0.42, rotateY: -12 }, { opacity: 1, rotateY: 0, duration: 0.42, ease: "power2.out" });
      gsapAnimate(".clipped-photo-card", { opacity: 0, rotation: 6, scale: 0.94 }, { opacity: 1, rotation: 2.1, scale: 1, duration: 0.36, ease: "power2.out" });
      gsapAnimate(".dossier-row, .prose-block, .tier-plate, .spec-entry, .conn-note-card", { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.28, stagger: 0.02, ease: "power2.out" });
      gsapAnimate(".ink-stamp", { opacity: 0, scale: 1.35, rotation: -9 }, { opacity: 0.9, scale: 1, rotation: -3, delay: 0.14, duration: 0.28, ease: "back.out(1.7)" });
      gsapAnimate(".tray-card.is-active", { scale: 0.94 }, { scale: 1, duration: 0.22, ease: "power2.out" });
    }
  } else if (state.view.type === "wiki") {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    gsapAnimate(".notion-title-bar, .notion-tile, .notion-tomo-card", { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.28, stagger: 0.025, ease: "power2.out" });
  } else if (state.view.type === "db") {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    gsapAnimate(".notion-title-bar, .notion-tile, .notion-tile-new, .notion-dark-table-wrap", { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.26, stagger: 0.025, ease: "power2.out" });
  } else if (state.view.type === "page" && !isGmEditMode()) {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    gsapAnimate(".reader-hero, .infobox, .article-sheet", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.05, ease: "power2.out" });
  } else if (state.view.type === "page") {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    gsapAnimate(".editor-bar, .editor-card", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.34, stagger: 0.05, ease: "power2.out" });
  } else if (state.view.type === "users") {
    state.pendingTurnDir = 0;
    isPageTurning = false;
    gsapAnimate(".db-header, .editor-card, .table-wrap", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.36, stagger: 0.06, ease: "power2.out" });
  }
}

async function init() {
  let routed = false;
  try {
    const me = await api("/api/auth/me");
    state.needsSetup = me.needsSetup;
    state.user = me.user;
    if (!me.needsSetup || me.user) {
      await loadBootstrap();
      state.loading = false;
      await applyRouteFromLocation(window.location.pathname);
      routed = true;
    }
  } catch (e) {
    state.statusMsg = e.message;
  } finally {
    state.loading = false;
    if (!routed) render();
  }
}

async function loadBootstrap() {
  const qs = state.previewAs ? `?previewAs=${encodeURIComponent(state.previewAs)}` : "";
  const data = await api(`/api/bootstrap${qs}`);
  state.user = data.user;
  state.effectiveUser = data.effectiveUser;
  state.schema = data.schema;
  state.pages = data.pages || [];
  state.players = data.players || [];
}

async function patchPageVisibility(pageId, visibility) {
  const idx = state.pages.findIndex((x) => x.id === pageId);
  const prevIdxVis = idx >= 0 ? state.pages[idx].visibility : null;
  const prevPageVis = state.currentPage?.id === pageId ? state.currentPage.visibility : null;
  const leftScroll = $(".heavy-page-left")?.scrollTop || 0;
  const rightScroll = $(".heavy-page-right")?.scrollTop || 0;
  const contentScroll = $(".content")?.scrollTop || 0;

  if (idx >= 0) state.pages[idx] = { ...state.pages[idx], visibility };
  if (state.currentPage?.id === pageId) {
    state.currentPage = { ...state.currentPage, visibility };
  }
  render();
  if ($(".heavy-page-left")) $(".heavy-page-left").scrollTop = leftScroll;
  if ($(".heavy-page-right")) $(".heavy-page-right").scrollTop = rightScroll;
  if ($(".content")) $(".content").scrollTop = contentScroll;

  const label = visibility.mode === "all"
    ? "Selo aberto: Todos os jogadores"
    : visibility.mode === "gm"
      ? "Selo lacrado: Só Mestre"
      : "Selo restrito a jogadores";
  showToast(label);

  inlineSaveQueue = inlineSaveQueue.then(async () => {
    try {
      const res = await api(`/api/pages/${encodeURIComponent(pageId)}/visibility`, {
        method: "PATCH",
        body: JSON.stringify({ visibility }),
      });
      const curIdx = state.pages.findIndex((x) => x.id === pageId);
      if (curIdx >= 0) {
        state.pages[curIdx] = { ...state.pages[curIdx], visibility: res.visibility, updatedAt: res.updatedAt };
      }
      if (state.currentPage?.id === pageId) {
        state.currentPage = { ...state.currentPage, visibility: res.visibility, updatedAt: res.updatedAt };
      }
    } catch (err) {
      const curIdx = state.pages.findIndex((x) => x.id === pageId);
      if (curIdx >= 0 && prevIdxVis) state.pages[curIdx] = { ...state.pages[curIdx], visibility: prevIdxVis };
      if (state.currentPage?.id === pageId && prevPageVis) {
        state.currentPage = { ...state.currentPage, visibility: prevPageVis };
      }
      render();
      alert(err.message);
    }
  });
}

async function togglePageVisibility(pageId) {
  const pageObj = state.currentPage?.id === pageId ? state.currentPage : pageIndexById(pageId);
  if (!pageObj) return;
  const curMode = pageObj.visibility?.mode || "all";
  const nextMode = curMode === "all" ? "gm" : "all";
  try {
    await patchPageVisibility(pageId, { mode: nextMode, allowUsers: [] });
  } catch (err) {
    alert(err.message);
  }
}

function getPagePortrait(p, db) {
  if (!p) return { url: "", blockIdUsed: null };
  const directMedia = p.properties?.["Arquivos e mídia"];
  if (typeof directMedia === "string" && directMedia.trim()) {
    return { url: directMedia.trim(), blockIdUsed: null };
  }
  const fields = db?.fields || [];
  const imgField = fields.find((f) => f.type === "image" && p.properties?.[f.key]);
  if (imgField && p.properties?.[imgField.key]) {
    return { url: String(p.properties[imgField.key]).trim(), blockIdUsed: null };
  }
  return { url: "", blockIdUsed: null };
}

function stripHtmlPlain(str) {
  return String(str || "")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
}

function buildPageSections(p, db, portraitBlockId = null) {
  const sections = [];
  const allBlocks = p.blocks || [];
  allBlocks.forEach((b, idx) => {
    if (!b.id) b.id = `blk-auto-${idx}`;
  });
  const blocks = allBlocks.filter((blk) => blk.id !== portraitBlockId);
  let cur = null;

  for (const blk of blocks) {
    if (blk.type === "heading" && (blk.level || 1) === 1 && stripHtmlPlain(blk.text).trim()) {
      cur = {
        id: `sec-${sections.length}`,
        label: stripHtmlPlain(blk.text).trim(),
        kind: "blocks",
        headingBlockId: blk.id,
        visibility: blk.visibility || { mode: "inherit", allowUsers: [] },
        insertAfterBlockId: blk.id,
        blocks: [],
      };
      sections.push(cur);
      continue;
    }
    if (!cur) {
      cur = {
        id: "sec-0",
        label: "História",
        kind: "blocks",
        headingBlockId: null,
        visibility: p.layoutData?.introVisibility || { mode: "inherit", allowUsers: [] },
        insertAfterBlockId: null,
        blocks: [],
      };
      sections.push(cur);
    }
    cur.blocks.push(blk);
    cur.insertAfterBlockId = blk.id;
  }

  if (!sections.length) {
    sections.push({
      id: "sec-0",
      label: "História",
      kind: "blocks",
      headingBlockId: null,
      visibility: p.layoutData?.introVisibility || { mode: "inherit", allowUsers: [] },
      insertAfterBlockId: null,
      blocks: [],
    });
  }

  const ld = p.layoutData || {};
  if (p.layout === "city-citadel" && Array.isArray(ld.tiers) && ld.tiers.length > 0) {
    sections.push({ id: "sec-pisos", label: "Pisos & Distritos", kind: "citadel", tiers: ld.tiers, blocks: [] });
  } else if (p.layout === "location-district" && Array.isArray(ld.specs) && ld.specs.length > 0) {
    sections.push({ id: "sec-specs", label: "Especificações", kind: "district", specs: ld.specs, blocks: [] });
  }

  if (p.dbId === "personagens" && (isGm() || (Array.isArray(ld.relationships) && ld.relationships.length > 0))) {
    sections.push({
      id: "sec-relacoes",
      label: "Relacionamentos",
      kind: "relationships",
      relationships: Array.isArray(ld.relationships) ? ld.relationships : [],
      blocks: [],
    });
  }

  if (isGm() || (!ld.galleryHidden && collectPageGalleryImages(p, db).length > 0)) {
    sections.push({
      id: "sec-galeria",
      label: "Galeria",
      kind: "gallery",
      visibility: ld.galleryVisibility || { mode: "inherit", allowUsers: [] },
      blocks: [],
    });
  }

  return sections;
}

function getBookMeasurerEl() {
  let el = document.getElementById("book-measurer");
  if (!el) {
    el = document.createElement("div");
    el.id = "book-measurer";
    el.className = "heavy-page heavy-page-left heavy-page-measurer";
    el.setAttribute("aria-hidden", "true");
    document.body.appendChild(el);
  }
  return el;
}

function buildCoverHeaderMeasureHtml(p, gm, firstSec) {
  const ld = p.layoutData || {};
  const subTitle = ld.epithet || ld.subtitle || p.properties?.Título || p.properties?.Tipo || "";
  const epigraphText = ld.epigraph || p.properties?.Descrição || "";
  const secRestricted = gm && isRestrictedVis(firstSec?.visibility);
  return `
    ${gm ? `
      <div class="book-gm-strip">
        <span class="btn btn-sm" style="visibility:hidden">Visível</span>
        <span class="btn btn-sm" style="visibility:hidden">Editar página</span>
      </div>
    ` : ""}
    <div class="showcase-header" style="text-align:left">
      <h1 class="showcase-title">${esc(p.title || "")}</h1>
      ${subTitle ? `<p class="showcase-subtitle">${esc(subTitle)}</p>` : ""}
    </div>
    ${epigraphText ? `<p class="showcase-epigraph" style="text-align:left;margin:0 0 12px">“${esc(epigraphText)}”</p>` : ""}
    <div class="story-section-banner ${secRestricted ? "is-sec-restricted" : ""}">
      <span class="sec-banner-main">${ICONS.scroll()}<span class="sec-banner-text">${esc((firstSec?.label || "História").toUpperCase())}</span></span>
    </div>
    ${secRestricted ? `<div class="sec-hidden-notice">${ICONS.lock()}<span>Seção oculta dos jogadores (até o próximo H1)</span></div>` : ""}
  `;
}

function buildSectionBannerMeasureHtml(sec, isCont, gm) {
  const label = isCont ? `CONTINUAÇÃO · ${sec.label}` : sec.label;
  const secRestricted = gm && isRestrictedVis(sec?.visibility);
  return `
    <div class="story-section-banner ${secRestricted ? "is-sec-restricted" : ""}">
      <span class="sec-banner-main">${ICONS.scroll()}<span class="sec-banner-text">${esc(label.toUpperCase())}</span></span>
    </div>
    ${secRestricted ? `<div class="sec-hidden-notice">${ICONS.lock()}<span>Seção oculta dos jogadores (até o próximo H1)</span></div>` : ""}
  `;
}

function measureSingleFragmentHeight(html, useDropCap = false) {
  const measurer = getBookMeasurerEl();
  measurer.innerHTML = `<article class="wiki-article ${useDropCap ? "illuminated-text" : ""}">${html}</article>`;
  const h = measurer.querySelector(".wiki-article")?.offsetHeight || 40;
  measurer.innerHTML = "";
  return h;
}

function collectRichSplitPoints(rootEl, { skipTrailingSentinelBr = false } = {}) {
  const pts = [];
  if (!rootEl) return pts;
  const walker = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
  let node;
  while ((node = walker.nextNode())) {
    if (node.nodeType === Node.ELEMENT_NODE && node.nodeName === "BR" && node.parentNode) {
      const idxInParent = Array.prototype.indexOf.call(node.parentNode.childNodes, node);
      if (idxInParent >= 0) pts.push({ container: node.parentNode, offset: idxInParent, br: node });
    } else if (node.nodeType === Node.TEXT_NODE) {
      const t = node.nodeValue || "";
      let run = 0;
      for (let i = 0; i < t.length; i++) {
        if (/\s/.test(t[i])) {
          if (i > 0 && !/\s/.test(t[i - 1])) pts.push({ container: node, offset: i, br: null });
          run = 0;
        } else {
          run += 1;
          if (run >= 12) {
            pts.push({ container: node, offset: i, br: null });
            run = 0;
          }
        }
      }
      if (t.length > 0) pts.push({ container: node, offset: t.length, br: null });
    }
  }
  if (skipTrailingSentinelBr && pts.length > 0) {
    let lastTextIdx = -1;
    for (let k = pts.length - 1; k >= 0; k--) {
      if (!pts[k].br) {
        lastTextIdx = k;
        break;
      }
    }
    if (lastTextIdx >= 0 && lastTextIdx + 2 < pts.length) {
      pts.length = lastTextIdx + 2;
    }
  }
  return pts;
}

function splitBlockHeadTailForBook(blk, maxHeight, { useDropCap = false, mustTakeOne = false } = {}) {
  if (!blk) return null;
  const origId = blk._splitFromId || blk.id;

  if (blk.type === "list" && Array.isArray(blk.items) && blk.items.length > 1) {
    let lo = 1;
    let hi = blk.items.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const frag = `<div class="prose-block"><ul class="editorial-list">${blk.items.slice(0, mid).map((it) => `<li>${renderInlineRichText(it)}</li>`).join("")}</ul></div>`;
      if (measureSingleFragmentHeight(frag, false) <= maxHeight) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best === 0) {
      if (!mustTakeOne) return null;
      best = 1;
    }
    if (best >= blk.items.length) return null;
    const headItems = blk.items.slice(0, best);
    const tailItems = blk.items.slice(best);
    return [
      { ...blk, items: headItems, _splitFromId: origId },
      { ...blk, items: tailItems, _splitFromId: origId },
    ];
  }

  if (blk.type === "price-table" && Array.isArray(blk.rows) && blk.rows.length > 1) {
    let lo = 1;
    let hi = blk.rows.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const frag = `<div class="prose-block">${renderPriceTableHtml(blk, blk.rows.slice(0, mid), false)}</div>`;
      if (measureSingleFragmentHeight(frag, false) <= maxHeight) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    if (best === 0) {
      if (!mustTakeOne) return null;
      best = 1;
    }
    if (best >= blk.rows.length) return null;
    const headRows = blk.rows.slice(0, best);
    const tailRows = blk.rows.slice(best);
    return [
      { ...blk, rows: headRows, _splitFromId: origId },
      { ...blk, title: blk.title ? `${blk.title} (cont.)` : "", rows: tailRows, _splitFromId: origId },
    ];
  }

  if (blk.type === "paragraph" || blk.type === "callout") {
    const srcHtml = blk._chunkHtml != null ? blk._chunkHtml : renderInlineRichText(blk.text || "");
    const srcDiv = document.createElement("div");
    srcDiv.innerHTML = srcHtml;
    const fullPlain = (srcDiv.textContent || "").replace(/\u200B/g, "").trim();
    if (!fullPlain) return null;

    const pts = collectRichSplitPoints(srcDiv);
    if (pts.length <= 1) return null;

    const wrapFrag = (inner) => blk.type === "callout"
      ? `<div class="prose-block"><div class="callout"><span style="color:var(--rubric);padding-top:2px">${ICONS.scroll("ico-lg")}</span><div>${inner}</div></div></div>`
      : `<div class="prose-block"><p>${inner}</p></div>`;

    let lo = 0;
    let hi = pts.length - 1;
    let bestIdx = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const pt = pts[mid];
      const r = document.createRange();
      r.selectNodeContents(srcDiv);
      r.setEnd(pt.container, pt.offset);
      const candHtml = serializeRangeRich(r);
      if (candHtml && measureSingleFragmentHeight(wrapFrag(candHtml), useDropCap) <= maxHeight) {
        bestIdx = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }

    if (bestIdx < 0) {
      if (!mustTakeOne) return null;
      const tmp = document.createElement("div");
      for (let k = 0; k < pts.length; k++) {
        const pt = pts[k];
        const r = document.createRange();
        r.selectNodeContents(srcDiv);
        r.setEnd(pt.container, pt.offset);
        tmp.innerHTML = serializeRangeRich(r);
        if ((tmp.textContent || "").replace(/\u200B/g, "").trim()) {
          bestIdx = k;
          break;
        }
      }
      if (bestIdx < 0) return null;
    }

    if (bestIdx >= pts.length - 1) return null;

    const bestPt = pts[bestIdx];
    const rBefore = document.createRange();
    rBefore.selectNodeContents(srcDiv);
    rBefore.setEnd(bestPt.container, bestPt.offset);
    const headHtml = serializeRangeRich(rBefore);

    const rAfter = document.createRange();
    rAfter.selectNodeContents(srcDiv);
    if (bestPt.br) rAfter.setStartAfter(bestPt.br);
    else rAfter.setStart(bestPt.container, bestPt.offset);
    let tailHtml = serializeRangeRich(rAfter);
    if (bestPt.br) {
      tailHtml = tailHtml.replace(/^(?:<br\s*\/?>)+/i, "");
    } else if (/^ /.test(tailHtml)) {
      tailHtml = tailHtml.slice(1);
    }

    const chk = document.createElement("div");
    chk.innerHTML = headHtml;
    const headPlain = (chk.textContent || "").replace(/\u200B/g, "").trim();
    chk.innerHTML = tailHtml;
    const tailPlain = (chk.textContent || "").replace(/\u200B/g, "").trim();
    if (!headPlain || !tailPlain || tailPlain.length >= fullPlain.length) return null;

    return [
      { ...blk, _chunkHtml: headHtml, _displayHtml: headHtml, _splitFromId: origId },
      { ...blk, _chunkHtml: tailHtml, _displayHtml: tailHtml, _splitFromId: origId },
    ];
  }

  return null;
}

function splitBlockToPageChunks(blk, firstBudget, nextBudget, useDropCap = false) {
  const out = [];
  let cur = blk;
  while (cur && out.length < 40) {
    const budget = out.length === 0 ? firstBudget : nextBudget;
    const pair = splitBlockHeadTailForBook(cur, budget, {
      useDropCap: out.length === 0 ? useDropCap : false,
      mustTakeOne: true,
    });
    if (!pair) {
      out.push(cur);
      break;
    }
    out.push(pair[0]);
    cur = pair[1];
  }
  return out;
}

function paginateSectionBlocks(blocks, { firstHeaderHtml, contHeaderHtml, gm, isCover = false, secRestricted = false }) {
  const renderable = (blocks || []).filter((b) => Boolean(renderReaderBlock(b, gm)));
  if (!renderable.length) return [[]];

  const effectiveMaxH = BOOK_BODY_MAX_H - (gm ? 48 : 8);
  const measurer = getBookMeasurerEl();
  const queue = [...renderable];
  const pages = [];
  let idx = 0;

  while (idx < queue.length) {
    const useDropCap = pages.length === 0;
    const headerHtml = useDropCap ? firstHeaderHtml : contHeaderHtml;
    const remaining = queue.slice(idx);
    measurer.innerHTML = `
      <div class="heavy-page-body" style="position:relative;overflow:visible;height:auto">
        ${headerHtml}
        <article class="wiki-article ${useDropCap ? "illuminated-text" : ""} ${secRestricted ? "is-sec-hidden-body" : ""}">
          ${remaining.map((b) => renderReaderBlock(b, gm, { sectionRestricted: secRestricted })).join("")}
        </article>
      </div>
    `;
    const article = measurer.querySelector(".wiki-article");
    const children = article ? Array.from(article.children) : [];

    let fitCount = 0;
    let extraImgH = 0;
    for (let j = 0; j < children.length; j++) {
      const child = children[j];
      const blk = remaining[j];
      const imgEl = blk?.type === "image" ? child.querySelector("img") : null;
      const imgUnloaded = Boolean(imgEl && (!imgEl.complete || imgEl.naturalHeight === 0));
      const minImgH = blk?.caption ? 272 : 246;
      const imgPad = blk?.type === "image" && (imgUnloaded || child.offsetHeight < 40)
        ? Math.max(0, minImgH - child.offsetHeight)
        : 0;
      const bottom = child.offsetTop + child.offsetHeight + extraImgH + imgPad;
      if (bottom <= effectiveMaxH) {
        fitCount = j + 1;
        extraImgH += imgPad;
      } else {
        break;
      }
    }

    if (fitCount === 0) {
      const firstChild = children[0];
      const blk = remaining[0];
      const availH = Math.max(80, effectiveMaxH - (firstChild ? firstChild.offsetTop : 120));
      if (isCover && useDropCap && blk?.type === "image" && availH < 245) {
        pages.push([]);
        continue;
      }
      const pair = splitBlockHeadTailForBook(blk, availH, { useDropCap, mustTakeOne: true });
      if (pair) {
        queue.splice(idx, 1, pair[0], pair[1]);
      }
      pages.push([queue[idx]]);
      idx += 1;
      continue;
    }

    if (fitCount < remaining.length) {
      const nextChild = children[fitCount];
      const overflowBlk = remaining[fitCount];
      const availH = effectiveMaxH - ((nextChild ? nextChild.offsetTop : effectiveMaxH) + extraImgH);
      if (overflowBlk && ["paragraph", "callout", "list", "price-table"].includes(overflowBlk.type) && availH >= 48) {
        const pair = splitBlockHeadTailForBook(overflowBlk, availH, { useDropCap: false, mustTakeOne: false });
        if (pair) {
          queue.splice(idx + fitCount, 1, pair[0], pair[1]);
          fitCount += 1;
        }
      }
    }

    pages.push(queue.slice(idx, idx + fitCount));
    idx += fitCount;
  }

  measurer.innerHTML = "";
  return pages.length ? pages : [[]];
}

function buildBookSpreads(p, db, portraitBlockId = null) {
  const gm = isGm();
  state.bookSplitChunks = {};
  const registerSplitChunks = (pgList) => {
    for (const pg of pgList) {
      for (const blk of pg) {
        if (blk && blk._splitFromId) {
          const list = state.bookSplitChunks[blk._splitFromId] || (state.bookSplitChunks[blk._splitFromId] = []);
          blk._splitChunkIdx = list.length;
          list.push(blk);
        }
      }
    }
  };
  const sections = buildPageSections(p, db, portraitBlockId);
  const sec0 = sections[0];
  const sec0Pages = paginateSectionBlocks(sec0.blocks || [], {
    firstHeaderHtml: buildCoverHeaderMeasureHtml(p, gm, sec0),
    contHeaderHtml: buildSectionBannerMeasureHtml(sec0, true, gm),
    gm,
    isCover: true,
    secRestricted: gm && isRestrictedVis(sec0.visibility),
  });
  registerSplitChunks(sec0Pages);

  const spreads = [
    {
      left: {
        kind: "cover-section",
        section: sec0,
        secIdx: 0,
        blocks: sec0Pages[0] || [],
        isLastChunk: sec0Pages.length <= 1,
      },
      right: { kind: "dossier" },
      secIndices: [0],
    },
  ];

  const flowPages = [];
  for (let k = 1; k < sec0Pages.length; k++) {
    flowPages.push({
      kind: "section-part",
      section: sec0,
      secIdx: 0,
      blocks: sec0Pages[k],
      part: "cont",
      isLastChunk: k === sec0Pages.length - 1,
    });
  }

  for (let i = 1; i < sections.length; i++) {
    const sec = sections[i];
    if (sec.kind === "blocks") {
      const chunks = paginateSectionBlocks(sec.blocks || [], {
        firstHeaderHtml: buildSectionBannerMeasureHtml(sec, false, gm),
        contHeaderHtml: buildSectionBannerMeasureHtml(sec, true, gm),
        gm,
        isCover: false,
        secRestricted: gm && isRestrictedVis(sec.visibility),
      });
      registerSplitChunks(chunks);
      chunks.forEach((chunk, k) => {
        flowPages.push({
          kind: chunks.length === 1 ? "section" : "section-part",
          section: sec,
          secIdx: i,
          blocks: chunk,
          part: k === 0 ? "start" : "cont",
          isLastChunk: k === chunks.length - 1,
        });
      });
    } else if (sec.kind === "gallery") {
      const imgs = collectPageGalleryImages(p, db);
      const totalGalPages = Math.max(1, Math.ceil(imgs.length / BOOK_GALLERY_PER_PAGE));
      for (let g = 0; g < totalGalPages; g++) {
        flowPages.push({
          kind: "gallery-page",
          section: sec,
          secIdx: i,
          images: imgs.slice(g * BOOK_GALLERY_PER_PAGE, (g + 1) * BOOK_GALLERY_PER_PAGE),
          part: g === 0 ? "start" : "cont",
          isLastChunk: g === totalGalPages - 1,
        });
      }
    } else if (sec.kind === "citadel") {
      const tiers = sec.tiers || [];
      const perPage = 3;
      const total = Math.max(1, Math.ceil(tiers.length / perPage));
      for (let t = 0; t < total; t++) {
        flowPages.push({
          kind: "citadel-page",
          section: sec,
          secIdx: i,
          tiers: tiers.slice(t * perPage, (t + 1) * perPage),
          part: t === 0 ? "start" : "cont",
          isLastChunk: t === total - 1,
        });
      }
    } else if (sec.kind === "district") {
      const specs = sec.specs || [];
      const perPage = 6;
      const total = Math.max(1, Math.ceil(specs.length / perPage));
      for (let s = 0; s < total; s++) {
        flowPages.push({
          kind: "district-page",
          section: sec,
          secIdx: i,
          specs: specs.slice(s * perPage, (s + 1) * perPage),
          part: s === 0 ? "start" : "cont",
          isLastChunk: s === total - 1,
        });
      }
    } else if (sec.kind === "relationships") {
      flowPages.push({
        kind: "relationships-page",
        section: sec,
        secIdx: i,
        part: "start",
        isLastChunk: true,
      });
    }
  }

  for (let k = 0; k < flowPages.length; k += 2) {
    const left = flowPages[k];
    const right = flowPages[k + 1] || { kind: "blank-notes" };
    const secIndices = [];
    if (typeof left.secIdx === "number") secIndices.push(left.secIdx);
    if (typeof right.secIdx === "number" && !secIndices.includes(right.secIdx)) secIndices.push(right.secIdx);
    spreads.push({ left, right, secIndices });
  }

  return { sections, spreads };
}

function runPageTurnPhase1(dir, onMidpoint) {
  const g = window.gsap;
  const spread = $(".heavy-spread");
  if (!g || !spread || !dir) {
    onMidpoint();
    return;
  }
  isPageTurning = true;
  const safety = setTimeout(() => { isPageTurning = false; }, 1200);
  const leaf = document.createElement("div");
  leaf.className = `page-turn-leaf ${dir > 0 ? "dir-next" : "dir-prev"}`;
  spread.appendChild(leaf);
  g.fromTo(
    leaf,
    { rotationY: 0 },
    {
      rotationY: dir > 0 ? -90 : 90,
      duration: 0.34,
      ease: "sine.in",
      force3D: true,
      onComplete: () => {
        clearTimeout(safety);
        onMidpoint();
      },
    }
  );
}

function buildRoutePath(view = state.view) {
  if (!view || view.type === "home") return "/";
  if (view.type === "wiki") return "/wiki";
  if (view.type === "users") return "/jogadores";
  if (view.type === "db" && view.dbId) return `/${encodeURIComponent(view.dbId)}`;
  if (view.type === "page" && view.pageId) {
    return `/${encodeURIComponent(view.dbId || "pagina")}/${encodeURIComponent(view.pageId)}`;
  }
  return "/";
}

function updateDocumentTitle() {
  const base = state.schema?.title || "Grimório de Campanha";
  if (state.view.type === "wiki") document.title = `Enciclopédia — ${base}`;
  else if (state.view.type === "users") document.title = `Jogadores — ${base}`;
  else if (state.view.type === "db") {
    const db = dbById(state.view.dbId);
    document.title = `${db?.name || "Coleção"} — ${base}`;
  } else if (state.view.type === "page") {
    document.title = `${state.currentPage?.title || "Fólio"} — ${base}`;
  } else {
    document.title = `${base} — Old Dragon II`;
  }
}

function syncRouteUrl(mode = "push") {
  updateDocumentTitle();
  if (mode === "none" || typeof history === "undefined") return;
  const nextPath = buildRoutePath(state.view);
  if (window.location.pathname === nextPath) return;
  if (mode === "replace") {
    history.replaceState({ view: state.view }, "", nextPath);
  } else {
    history.pushState({ view: state.view }, "", nextPath);
  }
}

async function applyRouteFromLocation(pathname = window.location.pathname) {
  const parts = String(pathname || "/")
    .split("/")
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });

  if (parts.length === 0) {
    openHome({ historyMode: "none" });
    return;
  }
  if (parts[0] === "wiki" && parts.length === 1) {
    openWiki({ historyMode: "none" });
    return;
  }
  if (parts[0] === "jogadores" && parts.length === 1) {
    if (isGm()) openUsers({ historyMode: "none" });
    else openHome({ historyMode: "replace" });
    return;
  }
  if (parts.length === 1) {
    const seg = parts[0];
    if (dbById(seg)) {
      openDb(seg, { historyMode: "none" });
      return;
    }
    if (pageIndexById(seg)) {
      await openPage(seg, { historyMode: "replace", silentFallbackHome: true });
      return;
    }
    openHome({ historyMode: "replace" });
    return;
  }

  const [dbSeg, pageSeg] = parts;
  const idxHit = pageIndexById(pageSeg);
  const needCanon = dbSeg === "pagina" || (idxHit && idxHit.dbId !== dbSeg);
  await openPage(pageSeg, {
    historyMode: needCanon ? "replace" : "none",
    silentFallbackHome: true,
    fallbackDbId: dbById(dbSeg) ? dbSeg : "",
  });
}

async function openPage(pageId, opts = {}) {
  if (state.pageDirty && !confirm("Descartar alterações não salvas nesta página?")) return;
  const qs = state.previewAs ? `?previewAs=${encodeURIComponent(state.previewAs)}` : "";
  try {
    const { page, relMeta } = await api(`/api/pages/${encodeURIComponent(pageId)}${qs}`);
    const commit = () => {
      if (page.id !== pageHistoryId) resetPageHistory(page.id);
      state.currentPage = page;
      state.relMeta = relMeta && typeof relMeta === "object" ? relMeta : {};
      state.relFilter = "all";
      state.pageDirty = false;
      state.homeDrawer = null;
      state.journalRailOpen = false;
      state.railOpenMobile = false;
      if (isMobileViewport()) state.sidebarOpen = false;
      state.editMode = Boolean(opts.edit && isGm());
      const db = dbById(page.dbId);
      const portrait = getPagePortrait(page, db);
      const { spreads } = buildBookSpreads(page, db, portrait.blockIdUsed);
      if (opts.spreadIdx === "last") state.pageSpreadIdx = Math.max(0, spreads.length - 1);
      else if (typeof opts.spreadIdx === "number") state.pageSpreadIdx = Math.max(0, Math.min(opts.spreadIdx, spreads.length - 1));
      else state.pageSpreadIdx = 0;
      state.pendingTurnDir = opts.turnDir || 0;
      if (!opts.isBack && opts.historyMode !== "none" && state.view.pageId !== page.id) {
        pushNavSnapshot();
      }
      state.view = { type: "page", dbId: page.dbId, pageId: page.id };
      const targetMode = typeof opts.historyMode === "string" ? opts.historyMode : "push";
      const canonicalPath = buildRoutePath(state.view);
      syncRouteUrl(targetMode === "none" && window.location.pathname !== canonicalPath ? "replace" : targetMode);
      render();
      if (opts.restoreScroll) restoreScrollPos(opts.restoreScroll.scrollTop, opts.restoreScroll.winScrollY);
      else scrollContentTop();
    };
    if (opts.turnDir && !opts.edit && isBookViewerActive()) {
      runPageTurnPhase1(opts.turnDir, commit);
    } else {
      isPageTurning = false;
      commit();
    }
  } catch (e) {
    isPageTurning = false;
    if (opts.silentFallbackHome) {
      if (opts.fallbackDbId) openDb(opts.fallbackDbId, { historyMode: "replace" });
      else openHome({ historyMode: "replace" });
      showToast("Página indisponível ou restrita.");
      return;
    }
    alert(e.message);
  }
}

function watchBookImagesForReflow(rootEl) {
  if (!rootEl || !isBookViewerActive()) return;
  rootEl.querySelectorAll(".heavy-page-body img.block-img").forEach((im) => {
    if (im.dataset.bookImgWatched) return;
    im.dataset.bookImgWatched = "1";
    if (im.complete && im.naturalHeight > 0) return;
    im.addEventListener("load", () => {
      if (!isBookViewerActive() || document.querySelector(".inline-editor-box") || isPageTurning) return;
      const pb = im.closest(".heavy-page-body");
      if (pb && pb.scrollHeight > pb.clientHeight + 4) {
        render();
      }
    }, { once: true });
  });
}

function bindInPlacePageEvents(containerEl) {
  if (!containerEl) return;
  containerEl.querySelectorAll("[data-turn-page]").forEach((btn) =>
    btn.addEventListener("click", () => stepBookSpread(Number(btn.dataset.turnPage)))
  );
  containerEl.querySelectorAll("[data-action='enter-edit']").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (!isGm()) return;
      state.editMode = true;
      render();
      scrollContentTop();
    })
  );
  containerEl.querySelectorAll("[data-action='add-section']").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!isGm()) return;
      state.sectionModal = { open: true };
      render();
      $("#new-section-title")?.focus();
    })
  );
  containerEl.querySelectorAll("[data-vis-toggle]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePageVisibility(btn.dataset.visToggle);
    })
  );
  containerEl.querySelectorAll("[data-vis-modal]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pageId = btn.dataset.visModal;
      const pageObj = state.currentPage?.id === pageId ? state.currentPage : pageIndexById(pageId);
      if (!pageObj) return;
      openVisibilityModal(`Visibilidade: ${pageObj.title}`, pageObj.visibility, false, async (rule) => {
        await patchPageVisibility(pageId, rule);
      });
    })
  );
  containerEl.querySelectorAll("[data-focus-page]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof window.__openFocusModal === "function") window.__openFocusModal(btn.dataset.focusPage);
    })
  );
  containerEl.querySelectorAll("[data-set-portrait]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof window.__pickAndSetPagePortrait === "function") window.__pickAndSetPagePortrait();
    })
  );
  containerEl.querySelectorAll("[data-page]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-unrel], [data-vis-toggle], [data-vis-modal], [data-focus-page], [data-set-portrait]")) return;
      if (el.dataset.page && el.dataset.page !== state.currentPage?.id) {
        openPage(el.dataset.page, { turnDir: 1 });
      }
    })
  );
  containerEl.querySelectorAll("[data-lightbox-url]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-focus-page], [data-set-portrait]")) return;
      if (typeof window.__openLightbox === "function") {
        window.__openLightbox(el.dataset.lightboxUrl, el.dataset.lightboxCaption || "", el);
      }
    })
  );
  if (window.gsap) {
    containerEl.querySelectorAll(".clipped-photo-card").forEach((card) => {
      if (card.dataset.gsapBound) return;
      card.dataset.gsapBound = "1";
      card.addEventListener("mouseenter", () => window.gsap.to(card, { rotation: 0, scale: 1.03, duration: 0.2, ease: "power2.out" }));
      card.addEventListener("mouseleave", () => window.gsap.to(card, { rotation: 2.1, scale: 1, duration: 0.2, ease: "power2.out" }));
    });
  }
  bindInlineEditEvents(containerEl);
  wireRelMapEvents(containerEl);
  watchBookImagesForReflow(containerEl);
}

function selectBookSpread(targetSpreadIdx) {
  if (isPageTurning || state.view.type !== "page" || !state.currentPage || isGmEditMode()) return;
  const p = state.currentPage;
  const db = dbById(p.dbId);
  const portrait = getPagePortrait(p, db);
  const { spreads } = buildBookSpreads(p, db, portrait.blockIdUsed);
  const clamped = Math.max(0, Math.min(targetSpreadIdx, spreads.length - 1));
  if (clamped === state.pageSpreadIdx) return;

  const dir = clamped > state.pageSpreadIdx ? 1 : -1;
  const g = window.gsap;
  const spread = $(".heavy-spread");
  const leftEl = $(".heavy-page-left");
  const rightEl = $(".heavy-page-right");
  if (!g || !spread || !leftEl || !rightEl) {
    state.pageSpreadIdx = clamped;
    render();
    return;
  }

  isPageTurning = true;
  const leaf = document.createElement("div");
  leaf.className = `page-turn-leaf ${dir > 0 ? "dir-next" : "dir-prev"}`;
  spread.appendChild(leaf);
  const safety = setTimeout(() => {
    leaf.remove();
    isPageTurning = false;
  }, 1200);

  const tl = g.timeline({
    onComplete: () => {
      clearTimeout(safety);
      leaf.remove();
      isPageTurning = false;
    },
  });

  tl.fromTo(
    leaf,
    { rotationY: 0, opacity: 1 },
    { rotationY: dir > 0 ? -90 : 90, duration: 0.34, ease: "sine.in", force3D: true }
  );
  tl.call(() => {
    state.pageSpreadIdx = clamped;
    const parts = buildPageReaderParts(p, db, clamped);
    leftEl.innerHTML = parts.leftPageHtml;
    rightEl.innerHTML = parts.rightPageHtml;
    leftEl.scrollTop = 0;
    rightEl.scrollTop = 0;
    bindInPlacePageEvents(leftEl);
    bindInPlacePageEvents(rightEl);

    const activeSet = new Set(parts.activeSpread?.secIndices || []);
    document.querySelectorAll(".folder-tab[data-sec-idx]").forEach((tab) => {
      tab.classList.toggle("is-active", activeSet.has(Number(tab.dataset.secIdx)));
    });
    const firstActiveTab = $("#section-tabs-track .folder-tab.is-active");
    firstActiveTab?.scrollIntoView({ behavior: "smooth", inline: "nearest", block: "nearest" });

    lastAnimKey = `${state.view.type}:${state.view.dbId || ""}:${state.view.pageId || ""}:${state.pageSpreadIdx}:${state.editMode}:${state.dbViewMode}:${state.pageViewMode}:${isMobileViewport()}`;
    const bodyEls = [leftEl.querySelector(".heavy-page-body"), rightEl.querySelector(".heavy-page-body")].filter(Boolean);
    if (bodyEls.length) {
      g.fromTo(bodyEls, { opacity: 0.72, x: dir > 0 ? 8 : -8 }, { opacity: 1, x: 0, duration: 0.32, ease: "power2.out" });
    }
  });
  tl.to(leaf, { rotationY: dir > 0 ? -180 : 180, duration: 0.38, ease: "power2.out", force3D: true });
  tl.to(leaf, { opacity: 0, duration: 0.24, ease: "power1.out" }, "-=0.24");
}

function stepBookSpread(dir) {
  if (isPageTurning || state.view.type !== "page" || !state.currentPage || isGmEditMode()) return;
  const db = dbById(state.currentPage.dbId);
  const portrait = getPagePortrait(state.currentPage, db);
  const { spreads } = buildBookSpreads(state.currentPage, db, portrait.blockIdUsed);
  const nextSpreadIdx = state.pageSpreadIdx + dir;
  if (nextSpreadIdx >= 0 && nextSpreadIdx < spreads.length) {
    selectBookSpread(nextSpreadIdx);
    return;
  }
  const siblings = state.pages.filter((x) => x.dbId === state.currentPage.dbId);
  const curPos = siblings.findIndex((x) => x.id === state.currentPage.id);
  const nextSibling = curPos >= 0 ? siblings[curPos + dir] : null;
  if (nextSibling) {
    openPage(nextSibling.id, { turnDir: dir, spreadIdx: dir < 0 ? "last" : 0 });
  }
}

function openDbInBook(dbId, fallbackSectionId = "") {
  let first = state.pages.find((p) => p.dbId === dbId);
  if (!first && fallbackSectionId) {
    const secDbIds = new Set(
      (state.schema?.databases || []).filter((d) => d.sectionId === fallbackSectionId).map((d) => d.id)
    );
    first = state.pages.find((p) => secDbIds.has(p.dbId));
  }
  if (first) {
    openPage(first.id);
    return;
  }
  openDb(dbId);
}

function openDb(dbId, opts = {}) {
  if (state.pageDirty && !confirm("Descartar alterações não salvas?")) return;
  const historyMode = opts && typeof opts.historyMode === "string" ? opts.historyMode : "push";
  if (!opts?.isBack && historyMode !== "none") pushNavSnapshot();
  state.currentPage = null;
  state.pageDirty = false;
  state.pageSpreadIdx = 0;
  state.pendingTurnDir = 0;
  isPageTurning = false;
  state.homeDrawer = null;
  state.journalRailOpen = false;
  state.railOpenMobile = false;
  if (isMobileViewport()) state.sidebarOpen = false;
  state.editMode = false;
  if (opts?.restoreSnap) {
    state.dbViewMode = opts.restoreSnap.dbViewMode || state.dbViewMode;
    state.dbFilter = opts.restoreSnap.dbFilter || "";
    state.dbStatusFilter = opts.restoreSnap.dbStatusFilter || "";
    state.dbImportanceFilter = opts.restoreSnap.dbImportanceFilter || "";
    state.dbFactionCityId = opts.restoreSnap.dbFactionCityId || "";
  } else {
    state.dbFilter = "";
    state.dbStatusFilter = "";
    state.dbImportanceFilter = "";
    state.dbFactionCityId = typeof opts?.keepCityId === "string" ? opts.keepCityId : "";
  }
  state.view = { type: "db", dbId, pageId: null };
  syncRouteUrl(historyMode);
  render();
  if (opts?.restoreSnap) restoreScrollPos(opts.restoreSnap.scrollTop, opts.restoreSnap.winScrollY);
  else scrollContentTop();
}

function openWiki(opts = {}) {
  if (state.pageDirty && !confirm("Descartar alterações não salvas?")) return;
  const historyMode = opts && typeof opts.historyMode === "string" ? opts.historyMode : "push";
  if (!opts?.isBack && historyMode !== "none") pushNavSnapshot();
  state.currentPage = null;
  state.pageDirty = false;
  state.pageSpreadIdx = 0;
  state.pendingTurnDir = 0;
  isPageTurning = false;
  state.homeDrawer = null;
  state.journalRailOpen = false;
  state.railOpenMobile = false;
  if (isMobileViewport()) state.sidebarOpen = false;
  state.editMode = false;
  state.dbFilter = "";
  state.dbStatusFilter = "";
  state.dbImportanceFilter = "";
  state.dbFactionCityId = "";
  state.view = { type: "wiki", dbId: null, pageId: null };
  syncRouteUrl(historyMode);
  render();
  if (opts?.restoreScroll) restoreScrollPos(opts.restoreScroll.scrollTop, opts.restoreScroll.winScrollY);
  else scrollContentTop();
}

function openHome(opts = {}) {
  if (state.pageDirty && !confirm("Descartar alterações não salvas?")) return;
  const historyMode = opts && typeof opts.historyMode === "string" ? opts.historyMode : "push";
  if (!opts?.isBack && historyMode !== "none") pushNavSnapshot();
  state.currentPage = null;
  state.pageDirty = false;
  state.homeDrawer = null;
  state.journalRailOpen = false;
  state.railOpenMobile = false;
  state.editMode = false;
  state.dbFilter = "";
  state.dbStatusFilter = "";
  state.dbImportanceFilter = "";
  state.dbFactionCityId = "";
  lastAnimKey = "";
  state.view = { type: "home", dbId: null, pageId: null };
  syncRouteUrl(historyMode);
  render();
  if (opts?.restoreScroll) restoreScrollPos(opts.restoreScroll.scrollTop, opts.restoreScroll.winScrollY);
  else scrollContentTop();
}

function openUsers(opts = {}) {
  if (!isGm()) return;
  if (state.pageDirty && !confirm("Descartar alterações não salvas?")) return;
  const historyMode = opts && typeof opts.historyMode === "string" ? opts.historyMode : "push";
  state.currentPage = null;
  state.pageDirty = false;
  state.homeDrawer = null;
  state.journalRailOpen = false;
  state.railOpenMobile = false;
  if (isMobileViewport()) state.sidebarOpen = false;
  state.editMode = false;
  state.view = { type: "users", dbId: null, pageId: null };
  syncRouteUrl(historyMode);
  render();
  scrollContentTop();
}

function renderVisControl(page) {
  if (!isGm() || !page) return "";
  const v = visLabel(page.visibility);
  const iconHtml = v.mode === "all" ? ICONS.eye() : v.mode === "gm" ? ICONS.eyeOff() : ICONS.users();
  return `
    <div class="vis-group" title="Clique no olho para alternar Todos ⇄ Só Mestre">
      <button type="button" class="vis-toggle vis-${v.mode}" data-vis-toggle="${esc(page.id)}">
        ${iconHtml}<span>${esc(v.text)}</span>
      </button>
      <button type="button" class="vis-gear" data-vis-modal="${esc(page.id)}" title="Escolher jogadores específicos">
        ${ICONS.sliders()}
      </button>
    </div>
  `;
}

function renderAuth() {
  const isSetup = state.needsSetup;
  return `
    <div class="auth-wrap">
      <form id="auth-form" class="folio-sheet auth-card">
        <div class="auth-crest">${ICONS.sword("ico-lg")}</div>
        <h1>${esc(state.schema?.title || "Grimório de Campanha")}</h1>
        <p>${isSetup ? "Primeiro acesso: consagre a conta do Mestre da Mesa." : "Old Dragon II — Crônicas & Grimório da Campanha"}</p>
        <div class="field">
          <label>Usuário</label>
          <input class="input" name="username" required autocomplete="username" placeholder="ex: mestre" />
        </div>
        ${isSetup ? `
        <div class="field">
          <label>Nome na Mesa</label>
          <input class="input" name="displayName" placeholder="Mestre da Mesa" />
        </div>` : ""}
        <div class="field">
          <label>Senha</label>
          <input class="input" type="password" name="password" required autocomplete="${isSetup ? "new-password" : "current-password"}" />
        </div>
        <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:8px" type="submit">
          ${isSetup ? "Consagrar Mestre & Iniciar Grimório" : "Abrir os Arquivos"}
        </button>
        ${state.statusMsg ? `<div class="error-msg">${esc(state.statusMsg)}</div>` : ""}
      </form>
    </div>
  `;
}

function renderAuthModal() {
  if (!state.authModal) return "";
  return `
    <div class="modal-bg" id="auth-modal-bg">
      <form id="auth-form" class="folio-sheet auth-card auth-modal-card" style="margin:0">
        <button type="button" class="btn btn-oak btn-sm auth-modal-close" id="btn-close-auth" title="Fechar (Esc)">×</button>
        <div class="auth-crest">${ICONS.sword("ico-lg")}</div>
        <h1>Acesso à Mesa</h1>
        <p>Entre como Jogador ou Mestre da Campanha</p>
        <div class="field">
          <label>Usuário</label>
          <input class="input" name="username" required autocomplete="username" placeholder="Seu usuário" />
        </div>
        <div class="field">
          <label>Senha</label>
          <input class="input" type="password" name="password" required autocomplete="current-password" />
        </div>
        <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:8px" type="submit">Entrar</button>
        ${state.statusMsg ? `<div class="error-msg">${esc(state.statusMsg)}</div>` : ""}
      </form>
    </div>
  `;
}

function renderSidebar() {
  const q = state.searchQuery.trim().toLowerCase();
  const matchingPages = q ? state.pages.filter((p) => p.title.toLowerCase().includes(q)) : [];
  const initial = (state.user?.displayName || state.user?.username || "A").slice(0, 1).toUpperCase();

  return `
    <aside class="sidebar ${state.sidebarOpen ? "" : "collapsed"}">
      <div class="sb-header">
        <div class="sb-brand" data-nav="home" title="Voltar à Tela Inicial (Cartas)">
          <span class="sb-crest">${ICONS.sword()}</span>
          <span class="sb-brand-text">${esc(state.schema?.title || "Grimório")}</span>
        </div>
      </div>
      <div class="sb-search">
        <input class="input" id="sb-search-input" placeholder="Consultar índice..." value="${esc(state.searchQuery)}" />
        <span class="sb-kbd">/</span>
      </div>
      <div class="sb-scroll">
        ${q ? `
          <div class="sb-sec-title">${ICONS.search()}<span>Encontrados (${matchingPages.length})</span></div>
          ${matchingPages.map((p) => `
            <div class="toc-row ${state.view.pageId === p.id ? "active" : ""}" data-page="${esc(p.id)}">
              <span class="toc-label">${dbSvg(p.dbId)}<span>${esc(p.title)}</span></span>
              <span class="toc-dots"></span>
            </div>
          `).join("") || `<div style="padding:10px 8px;font-size:15px;color:var(--oak-muted);font-style:italic">Nenhum pergaminho encontrado</div>`}
        ` : (state.schema?.sections || []).map((sec, idx) => {
          const dbs = (state.schema.databases || []).filter((d) => d.sectionId === sec.id);
          return `
            <div class="sb-section">
              <div class="sb-sec-title">${sectionSvg(sec.id)}<span>${ROMAN[idx] || idx + 1}. ${esc(sec.name)}</span></div>
              ${dbs.map((db) => {
                const count = state.pages.filter((p) => p.dbId === db.id).length;
                return `
                  <div class="toc-row ${state.view.dbId === db.id && state.view.type === "db" ? "active" : ""}" data-db="${esc(db.id)}">
                    <span class="toc-label">${dbSvg(db.id)}<span>${esc(db.name)}</span></span>
                    <span class="toc-dots"></span>
                    <span class="toc-num">${count}</span>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        }).join("")}
      </div>
      <div class="sb-footer">
        ${state.user?.role === "gm" ? `
          <button type="button" class="btn btn-oak btn-sm" style="width:100%;justify-content:center" data-nav="users">
            ${ICONS.users()}<span>Jogadores (${state.players.length})</span>
          </button>
          <select class="input" id="preview-select">
            <option value="">Visão: Mestre</option>
            ${state.players.map((pl) => `<option value="${esc(pl.id)}" ${state.previewAs === pl.id ? "selected" : ""}>Ver como: ${esc(pl.displayName)}</option>`).join("")}
          </select>
        ` : ""}
        <div class="user-card">
          <div class="user-info">
            <div class="avatar">${state.user ? esc(initial) : "V"}</div>
            <div style="min-width:0">
              <div class="user-name">${state.user ? esc(state.user?.displayName || "") : "Visitante"}</div>
              <div class="user-role">${state.user ? (state.user.role === "gm" ? "Mestre da Mesa" : "Aventureiro") : "Leitura pública"}</div>
            </div>
          </div>
          ${state.user ? `<button type="button" class="btn btn-oak btn-sm" id="btn-logout" title="Fechar Grimório">${ICONS.logout()}</button>` : ""}
        </div>
      </div>
    </aside>
    <div class="sb-overlay" id="sb-overlay"></div>
  `;
}

function renderTopbar() {
  const backLabel = getBackButtonTargetLabel();
  const canBack = Boolean(backLabel);
  const backTitle = backLabel ? `Voltar para ${backLabel}` : "Voltar";

  const parts = [];
  if (canBack) {
    parts.push(`<button type="button" class="crumb-back-btn" data-nav-back="1" title="${esc(backTitle)}">← Voltar</button>`);
  }
  parts.push(
    `<span class="crumb" data-nav="home">${ICONS.compass()}<span>${esc(state.schema?.title || "Grimório de Campanha")}</span></span>`
  );
  if (state.view.type === "db" && state.view.dbId) {
    const db = dbById(state.view.dbId);
    if (db?.id === "faccoes" && state.dbFactionCityId && state.dbFactionCityId !== "__all__") {
      parts.push(`<span>›</span><span class="crumb" data-db="${esc(db.id)}">${esc(db.name)}</span>`);
      const cityLabel = state.dbFactionCityId === "__none__" ? "Outras Facções" : (pageIndexById(state.dbFactionCityId)?.title || "");
      if (cityLabel) parts.push(`<span>›</span><span>${esc(cityLabel)}</span>`);
    } else if (db) {
      parts.push(`<span>›</span><span>${esc(db.name)}</span>`);
    }
  } else if (state.view.type === "page" && state.currentPage) {
    const db = dbById(state.currentPage.dbId);
    if (db) parts.push(`<span>›</span><span class="crumb" data-db="${esc(db.id)}">${esc(db.name)}</span>`);
    if (db?.id === "faccoes") {
      const cIds = Array.isArray(state.currentPage.properties?.["Reinos & Cidades"])
        ? state.currentPage.properties["Reinos & Cidades"]
        : [];
      const city = (state.dbFactionCityId && cIds.includes(state.dbFactionCityId) ? pageIndexById(state.dbFactionCityId) : null)
        || cIds.map((id) => pageIndexById(id)).find(Boolean);
      if (city) {
        parts.push(`<span>›</span><span class="crumb" data-open-fac-city="${esc(city.id)}">${esc(city.title)}</span>`);
      }
    }
    parts.push(`<span>›</span><span>${esc(state.currentPage.title)}</span>`);
  } else if (state.view.type === "users") {
    parts.push(`<span>›</span><span>Jogadores</span>`);
  } else if (state.view.type === "wiki") {
    parts.push(`<span>›</span><span>Enciclopédia</span>`);
  }

  let rightActions = "";
  if (state.view.type === "page" && state.currentPage) {
    if (!isGmEditMode()) {
      rightActions = `
        ${renderPageViewToggle()}
        ${isGm() ? `
          ${renderVisControl(state.currentPage)}
          <button type="button" class="btn btn-primary btn-sm" data-action="enter-edit">${ICONS.edit()}<span>Editar página</span></button>
        ` : ""}
      `;
    } else if (isGm()) {
      rightActions = `
        <button type="button" class="btn btn-sm" data-action="exit-edit">${ICONS.eye()}<span>Modo leitura</span></button>
        <button type="button" class="btn btn-sm ${state.pageDirty ? "btn-primary" : ""}" data-action="save-page">${ICONS.save()}<span>Salvar</span></button>
        <button type="button" class="btn btn-primary btn-sm" data-action="save-view">${ICONS.check()}<span>Salvar e ver</span></button>
      `;
    }
  }

  const showSubbar = state.view.type !== "home" || rightActions;

  return `
    <header class="masthead">
      <div class="masthead-left">
        <button type="button" class="btn btn-oak btn-sm" id="btn-toggle-sb" title="Abrir ou recolher índice">${ICONS.menu()}</button>
        <button type="button" class="mast-brand-mobile" data-nav="home" title="Tela Inicial">${esc(state.schema?.title || "Grimório de Campanha")}</button>
        ${canBack ? `
          <button type="button" class="btn btn-oak btn-sm" data-nav-back="1" title="${esc(backTitle)}">← Voltar</button>
        ` : ""}
        <nav class="masthead-nav" aria-label="Navegação do Grimório">
          <button type="button" class="mast-link ${state.view.dbId === "personagens" ? "active" : ""}" data-db="personagens">Personagens</button>
          <button type="button" class="mast-link ${state.view.dbId === "reinos-cidades" ? "active" : ""}" data-db="reinos-cidades">Reinos & Cidades</button>
          <button type="button" class="mast-link ${state.view.dbId === "locais-regioes" ? "active" : ""}" data-db="locais-regioes">Locais</button>
          <button type="button" class="mast-link ${state.view.dbId === "faccoes" ? "active" : ""}" data-db="faccoes">Facções</button>
          <button type="button" class="mast-link ${state.view.dbId === "criaturas" ? "active" : ""}" data-db="criaturas">Criaturas</button>
        </nav>
      </div>
      <div class="masthead-right">
        <button type="button" class="btn btn-oak btn-sm mast-search-mobile" id="btn-mobile-search" title="Buscar na Wiki">${ICONS.search()}</button>
        <button type="button" class="btn btn-oak btn-sm" id="btn-theme" title="Alternar Pergaminho / Couro">
          ${state.theme === "parchment" ? ICONS.moon() : ICONS.sun()}
          <span>${state.theme === "parchment" ? "Couro Escuro" : "Pergaminho"}</span>
        </button>
        ${!state.user && state.view.type !== "page"
          ? `<button type="button" class="btn btn-primary btn-sm" id="btn-open-auth" title="Entrar como Jogador ou Mestre">${ICONS.lock()}<span>Entrar</span></button>`
          : ""}
      </div>
    </header>
    ${showSubbar ? `
      <div class="subbar">
        <div class="breadcrumbs">${parts.join(" ")}</div>
        <div class="subbar-actions">${rightActions}</div>
      </div>
    ` : ""}
    ${state.previewAs ? `
      <div class="preview-banner">
        <span>${ICONS.eye()} Pré-visualizando como <strong>${esc(state.effectiveUser?.displayName)}</strong> (filtrado no servidor).</span>
        <button type="button" class="btn btn-oak btn-sm" id="btn-exit-preview">Voltar para Mestre</button>
      </div>
    ` : ""}
  `;
}

function renderMobileBottomNav() {
  const activeDb = state.view.dbId || state.currentPage?.dbId || "";
  return `
    <nav class="mobile-bottom-nav" aria-label="Navegação rápida">
      <button type="button" class="mobile-bottom-btn" data-nav="home">
        ${ICONS.crown()}
        <span>Início</span>
      </button>
      <button type="button" class="mobile-bottom-btn ${state.view.type === "wiki" ? "active" : ""}" data-nav="wiki">
        ${ICONS.scroll()}
        <span>Wiki</span>
      </button>
      <button type="button" class="mobile-bottom-btn ${activeDb === "personagens" ? "active" : ""}" data-db="personagens">
        ${ICONS.users()}
        <span>Personagens</span>
      </button>
      <button type="button" class="mobile-bottom-btn ${activeDb === "reinos-cidades" ? "active" : ""}" data-db="reinos-cidades">
        ${ICONS.compass()}
        <span>Atlas</span>
      </button>
      <button type="button" class="mobile-bottom-btn ${state.sidebarOpen ? "active" : ""}" data-mobile-open-sb="1">
        ${ICONS.menu()}
        <span>Índice</span>
      </button>
    </nav>
  `;
}

function renderPageCard(p, showDbBadge = false, isLead = false) {
  const db = dbById(p.dbId);
  const gm = isGm();
  return `
    <article class="folio-card ${isLead ? "is-lead" : ""}" data-page="${esc(p.id)}">
      <div class="card-media">
        ${gm ? `<div class="card-vis-float">${renderVisControl(p)}</div>` : ""}
        ${p.coverImage
          ? `<img src="${esc(p.coverImage)}" alt="${esc(p.title)}" style="${focusImgStyle(p)}" loading="lazy" />`
          : `<div class="card-emblem">${dbSvg(p.dbId, "ico-xl")}</div>`}
        ${p.status ? `<span class="card-status ${statusClass(p.status)}">${esc(p.status)}</span>` : ""}
      </div>
      <div class="card-body">
        <div class="card-meta">
          <span>${showDbBadge && db ? esc(db.name) : esc(db?.name || "Registro")}</span>
        </div>
        <h3 class="card-title">${esc(p.title)}</h3>
        ${p.summary ? `<p class="card-summary">${esc(p.summary)}</p>` : ""}
        <div class="card-footer">
          <span>${p.updatedAt ? new Date(p.updatedAt).toLocaleDateString("pt-BR") : "Acervo"}</span>
          <span style="color:var(--rubric)">Ler fólio →</span>
        </div>
      </div>
    </article>
  `;
}

const CELTIC_FRAME_SVG = `
  <svg class="tarot-frame-svg" viewBox="0 0 200 286" preserveAspectRatio="none" fill="none" stroke="currentColor" aria-hidden="true">
    <rect x="3" y="3" width="194" height="280" stroke-width="2"/>
    <rect x="8" y="8" width="184" height="270" stroke-width="1"/>
    <path d="M3 22h19v-19M178 3v19h19M3 264h19v19M178 283v-19h19" stroke-width="1.6"/>
    <rect x="11" y="11" width="7" height="7" stroke-width="1.2"/>
    <rect x="182" y="11" width="7" height="7" stroke-width="1.2"/>
    <rect x="11" y="268" width="7" height="7" stroke-width="1.2"/>
    <rect x="182" y="268" width="7" height="7" stroke-width="1.2"/>
  </svg>
`;

function tarotFallbackSvg(key) {
  if (key === "seres") {
    return `<svg viewBox="0 0 120 150" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M60 18c-16 0-28 13-28 31 0 12 7 23 11 28l-15 47h64L77 77c4-5 11-16 11-28 0-18-12-31-28-31Z"/><circle cx="51" cy="48" r="3" fill="currentColor"/><circle cx="69" cy="48" r="3" fill="currentColor"/><path d="M55 62h10M82 32l24-16-12 30-16 16"/></svg>`;
  }
  if (key === "atlas") {
    return `<svg viewBox="0 0 120 150" fill="none" stroke="currentColor" stroke-width="2"><circle cx="60" cy="74" r="38"/><circle cx="60" cy="74" r="29" stroke-dasharray="3 3"/><polygon points="60,26 68,66 108,74 68,82 60,122 52,82 12,74 52,66" fill="currentColor" fill-opacity="0.16"/><line x1="60" y1="26" x2="60" y2="122"/><line x1="12" y1="74" x2="108" y2="74"/><circle cx="60" cy="74" r="5" fill="currentColor"/></svg>`;
  }
  if (key === "mundo") {
    return `<svg viewBox="0 0 140 150" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M12 75C28 45 48 34 70 34s42 11 58 41c-16 30-36 41-58 41S28 105 12 75Z"/><circle cx="70" cy="75" r="21"/><circle cx="70" cy="75" r="9" fill="currentColor"/><path d="M70 18v10M70 122v10M28 34l8 8M112 34l-8 8M28 116l8-8M112 116l-8-8M48 24l3 9M92 24l-3 9M48 126l3-9M92 126l-3-9"/></svg>`;
  }
  if (key === "origem") {
    return `<svg viewBox="0 0 120 150" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="42" cy="48" r="16"/><circle cx="42" cy="48" r="7"/><path d="M54 59 94 99l-8 8M80 85l-8 8"/><rect x="30" y="64" width="60" height="52" transform="rotate(-14 60 90)" fill="currentColor" fill-opacity="0.06"/><circle cx="66" cy="96" r="9" fill="currentColor" fill-opacity="0.22"/></svg>`;
  }
  return `<svg viewBox="0 0 120 150" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 130h76M28 130V96h64v34M34 96V68h52v28M42 68V42h36v26M52 42V22l8-10 8 10v20"/><path d="M40 96h40M46 68h28M56 130v-18a4 4 0 0 1 8 0v18"/></svg>`;
}

function getHomeAssets() {
  const custom = state.schema?.homeAssets || {};
  const cards = custom.cards || {};
  return {
    bg: custom.bg || "",
    cards: {
      seres: cards.seres || "",
      atlas: cards.atlas || "",
      mundo: cards.mundo || "",
      origem: cards.origem || "",
      featured: cards.featured || cards.elysius || "",
    },
  };
}

function renderHomeStage() {
  const assets = getHomeAssets();
  const initial = (state.user?.displayName || state.user?.username || "M").slice(0, 1).toUpperCase();
  const gm = isGm();

  const diamonds = [...state.pages]
    .sort((a, b) => (b.coverImage ? 1 : 0) - (a.coverImage ? 1 : 0))
    .slice(0, 4);

  const countForSec = (secId) => {
    const dbIds = new Set((state.schema?.databases || []).filter((d) => d.sectionId === secId).map((d) => d.id));
    return state.pages.filter((p) => dbIds.has(p.dbId)).length;
  };
  const featuredCity = state.pages.find((p) => p.dbId === "reinos-cidades");

  const cards = [
    { key: "seres", title: "Seres Vivos", action: "tome", target: "seres-vivos", count: `${countForSec("seres-vivos")} fólios` },
    { key: "atlas", title: "Atlas Geográfico", action: "tome", target: "atlas-geografico", count: `${countForSec("atlas-geografico")} fólios` },
    { key: "mundo", title: "Crônicas do Mundo", action: "tome", target: "informacoes-mundo", count: `${countForSec("informacoes-mundo")} fólios`, center: true },
    { key: "origem", title: "Origens", action: "tome", target: "origem", count: `${countForSec("origem")} fólios` },
    { key: "featured", title: featuredCity ? featuredCity.title : "Reinos & Cidades", action: featuredCity ? "page" : "db", target: featuredCity ? featuredCity.id : "reinos-cidades", count: "Cidade em Destaque" },
  ];

  return `
    <div class="home-stage">
      <img class="stage-bg" src="${esc(assets.bg)}" alt="" onerror="this.style.display='none'" />
      <div class="stage-vignette"></div>
      <div class="stage-candle"></div>
      <canvas id="stage-sparks" class="stage-sparks" aria-hidden="true"></canvas>

      <div class="stage-title-plate">
        <h1>${esc(state.schema?.title || "Grimório de Campanha")}</h1>
        <div class="stage-title-sub">OLD DRAGON II</div>
      </div>

      <div class="hud-top-left">
        <div class="hud-avatar">${state.user ? esc(initial) : "V"}</div>
        <div class="hud-user-meta">
          <div class="hud-user-name">${state.user ? esc(state.user?.displayName || state.user?.username || "") : "Visitante"}</div>
          <div class="hud-seals">
            <span class="hud-seal">${state.user ? (state.user.role === "gm" ? "Mestre" : "Jogador") : "Acervo Público"} · ${state.pages.length} fólios</span>
            ${state.previewAs ? `<button type="button" class="hud-seal hud-preview-tag" id="btn-home-exit-preview">${ICONS.eye()}<span>Vendo: ${esc(state.effectiveUser?.displayName)} ×</span></button>` : ""}
          </div>
        </div>
      </div>

      <div class="hud-top-right">
        <button type="button" class="hud-ico-btn" data-nav="wiki" title="Abrir Página da Wiki (/)">${ICONS.search("ico-lg")}</button>
        ${state.user?.role === "gm"
          ? `<button type="button" class="hud-ico-btn" data-home-drawer="settings" title="Configurações & Artes da Home">${ICONS.sliders("ico-lg")}</button>`
          : `<button type="button" class="hud-ico-btn" id="btn-home-theme" title="Alternar Pergaminho / Couro">${state.theme === "parchment" ? ICONS.moon("ico-lg") : ICONS.sun("ico-lg")}</button>`}
        ${state.user
          ? `<button type="button" class="hud-ico-btn" id="btn-logout" title="Sair">${ICONS.logout("ico-lg")}</button>`
          : `<button type="button" class="btn-entrar-hud" id="btn-open-auth" title="Entrar como Jogador ou Mestre">${ICONS.lock()}<span>Entrar</span></button>`}
      </div>

      <div class="hud-diamonds">
        ${diamonds.map((p) => {
          const db = dbById(p.dbId);
          return `
            <div class="diamond-item" data-page="${esc(p.id)}">
              <div class="diamond-frame">
                ${p.coverImage
                  ? `<img src="${esc(p.coverImage)}" alt="${esc(p.title)}" style="${focusImgStyle(p)}" onerror="this.style.display='none';this.nextElementSibling?.classList.remove('hidden')" /><span class="diamond-fallback hidden">${dbSvg(p.dbId, "ico-lg")}</span>`
                  : `<span class="diamond-fallback">${dbSvg(p.dbId, "ico-lg")}</span>`}
              </div>
              <div class="diamond-label">
                ${esc(p.title)}
                <small>${esc(db?.name || "Fólio")}</small>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="card-hand">
        ${cards.map((c, idx) => `
          <div class="tarot-card ${c.center ? "is-center" : ""}" data-card-idx="${idx}" data-card-action="${c.action}" data-card-target="${esc(c.target)}">
            ${CELTIC_FRAME_SVG}
            <div class="tarot-title">${esc(c.title)}</div>
            <div class="tarot-sigil">${ICONS.compass()}</div>
            <div class="tarot-art">
              <img src="${esc(assets.cards[c.key])}" alt="${esc(c.title)}" onerror="this.style.display='none';this.nextElementSibling?.classList.remove('hidden')" />
              <div class="hidden" style="width:100%;height:100%;display:grid;place-items:center">${tarotFallbackSvg(c.key)}</div>
            </div>
            <div class="tarot-count">${esc(c.count)}</div>
          </div>
        `).join("")}
      </div>

      <div class="hud-bottom-left">
        <button type="button" class="hud-help-btn" data-home-drawer="help" title="Guia do Grimório">?</button>
      </div>

      <div class="hud-bottom-right">
        <button type="button" class="hud-action-btn" data-nav="wiki">
          <span class="hud-action-icon">${ICONS.scroll("ico-lg")}</span>
          <span>Wiki</span>
        </button>
        ${gm ? `
          <button type="button" class="hud-action-btn" data-nav="users">
            <span class="hud-action-icon">${ICONS.users("ico-lg")}</span>
            <span>Jogadores</span>
          </button>
        ` : `
          <button type="button" class="hud-action-btn" data-book-db="reinos-cidades">
            <span class="hud-action-icon">${ICONS.compass("ico-lg")}</span>
            <span>Atlas</span>
          </button>
        `}
      </div>
    </div>
  `;
}

function renderHomeDrawer() {
  if (!state.homeDrawer) return "";
  const { type, sectionId } = state.homeDrawer;

  let heading = "";
  let content = "";

  if (type === "tome") {
    const sec = (state.schema?.sections || []).find((s) => s.id === sectionId);
    const dbs = (state.schema?.databases || []).filter((d) => d.sectionId === sectionId);
    heading = sec ? `${sec.name}` : "Tomo";
    content = `
      <div style="margin-bottom:12px">
        <button type="button" class="btn btn-primary btn-sm" style="width:100%;justify-content:center" data-nav="wiki">${ICONS.feather()}<span>Abrir Página da Wiki →</span></button>
      </div>
    ` + dbs.map((db) => {
      const pages = state.pages.filter((p) => p.dbId === db.id);
      return `
        <div class="tome-db-block">
          <div class="tome-db-title" data-db="${esc(db.id)}">
            <span style="display:inline-flex;align-items:center;gap:7px">${dbSvg(db.id)}<span>${esc(db.name)}</span></span>
            <span style="font-size:12.5px;color:var(--ink-muted)">Abrir arquivo (${pages.length}) →</span>
          </div>
          ${pages.map((p) => `
            <div class="tome-page-item" data-page="${esc(p.id)}">
              <span>${esc(p.title)}</span>
              ${isGm() ? renderVisControl(p) : ""}
            </div>
          `).join("") || `<div style="font-size:14.5px;color:var(--ink-muted);font-style:italic;padding:4px 0">Sem registros visíveis</div>`}
        </div>
      `;
    }).join("");
  } else if (type === "index") {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? state.pages.filter((p) => p.title.toLowerCase().includes(q) || (p.summary || "").toLowerCase().includes(q))
      : state.pages;
    heading = "Índice Geral do Grimório";
    content = `
      <div style="margin-bottom:10px">
        <button type="button" class="btn btn-primary btn-sm" style="width:100%;justify-content:center" data-nav="wiki">${ICONS.feather()}<span>Abrir Página da Wiki →</span></button>
      </div>
      <div class="field">
        <input class="input" id="drawer-search-input" placeholder="Filtrar por nome ou título..." value="${esc(state.searchQuery)}" />
      </div>
      <div>
        ${filtered.map((p) => {
          const db = dbById(p.dbId);
          return `
            <div class="tome-page-item" data-page="${esc(p.id)}">
              <span><strong>${esc(p.title)}</strong> <small style="color:var(--ink-muted)">· ${esc(db?.name || "")}</small></span>
              ${isGm() ? renderVisControl(p) : ""}
            </div>
          `;
        }).join("") || `<div class="empty-lore-card">Nenhum fólio encontrado.</div>`}
      </div>
    `;
  } else if (type === "settings") {
    const assets = getHomeAssets();
    const artSlots = [
      { key: "bg", label: "Fundo do Salão (16:9)" },
      { key: "seres", label: "Carta: Seres Vivos" },
      { key: "atlas", label: "Carta: Atlas Geográfico" },
      { key: "mundo", label: "Carta Central: Crônicas do Mundo" },
      { key: "origem", label: "Carta: Origens" },
      { key: "featured", label: "Carta: Cidade em Destaque" },
    ];
    heading = "Câmara do Mestre";
    content = `
      <div class="editor-card" style="padding:14px">
        <h3 class="editor-sec-title">Visão & Jogadores</h3>
        <div class="field">
          <label>Pré-visualizar como jogador</label>
          <select class="input" id="drawer-preview-select">
            <option value="">Mestre (visão completa)</option>
            ${state.players.map((pl) => `<option value="${esc(pl.id)}" ${state.previewAs === pl.id ? "selected" : ""}>Ver como: ${esc(pl.displayName)}</option>`).join("")}
          </select>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" data-nav="users">${ICONS.users()}<span>Gerenciar Jogadores (${state.players.length})</span></button>
          <button type="button" class="btn btn-sm" id="btn-drawer-theme">${state.theme === "parchment" ? ICONS.moon() : ICONS.sun()}<span>Tema Interno: ${state.theme === "parchment" ? "Pergaminho" : "Couro"}</span></button>
        </div>
      </div>

      <div class="editor-card" style="padding:14px">
        <h3 class="editor-sec-title">Artes da Home (Salvas no R2)</h3>
        <p style="font-size:14.5px;color:var(--ink-muted);margin:0 0 12px">Envie imagens customizadas para o fundo ou para qualquer das 5 cartas.</p>
        ${artSlots.map((slot) => {
          const val = slot.key === "bg" ? assets.bg : assets.cards[slot.key];
          return `
            <div class="home-art-row">
              <div style="min-width:0;flex:1">
                <strong style="font-family:var(--font-sc);font-size:13.5px">${esc(slot.label)}</strong>
                <div style="font-size:12px;color:var(--ink-muted);overflow:hidden;text-overflow:ellipsis">${esc(val)}</div>
              </div>
              <input type="file" accept="image/*" class="home-art-upload" data-art-slot="${slot.key}" style="font-size:12.5px;max-width:195px" />
            </div>
          `;
        }).join("")}
      </div>
    `;
  } else if (type === "help") {
    heading = "Guia do Grimório";
    content = `
      <div class="editor-card">
        <p style="margin-top:0"><strong>Cartas em leque:</strong> abrem os Quatro Tomos da campanha ou levam direto à cidade em destaque.</p>
        <p><strong>Losangos à esquerda:</strong> atalhos diretos para figuras e locais em destaque.</p>
        <p><strong>Controle do Mestre:</strong> clique no ícone do olho para alternar na hora entre <em>Todos</em> e <em>Só Mestre</em> sem abrir o editor. Use a engrenagem no topo para trocar as artes da Home ou testar a visão dos jogadores.</p>
        <p style="margin-bottom:0"><strong>Atalhos:</strong> <kbd>/</kbd> abre o Índice · <kbd>Esc</kbd> fecha janelas.</p>
      </div>
    `;
  }

  return `
    <div class="tome-overlay" id="tome-overlay">
      <aside class="tome-panel">
        <div class="tome-panel-head">
          <h2>${esc(heading)}</h2>
          <button type="button" class="btn btn-oak btn-sm" id="btn-close-drawer">Fechar (Esc)</button>
        </div>
        <div class="tome-panel-body">${content}</div>
      </aside>
    </div>
  `;
}

const PAPERCLIP_SVG = `
  <svg class="paperclip-svg" viewBox="0 0 24 54" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
    <path d="M17 10v28a5 5 0 0 1-10 0V8a3.2 3.2 0 0 1 6.4 0v28a1.4 1.4 0 0 1-2.8 0V12"/>
  </svg>
`;

const PHOTO_CLIP_SVG = `
  <svg class="photo-clip-svg" viewBox="0 0 24 54" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" aria-hidden="true">
    <path d="M17 10v28a5 5 0 0 1-10 0V8a3.2 3.2 0 0 1 6.4 0v28a1.4 1.4 0 0 1-2.8 0V12"/>
  </svg>
`;

function renderCasebookTopbar(showMobileRailBtn = true) {
  return `
    <header class="casebook-topbar">
      <div class="casebook-topbar-left">
        ${showMobileRailBtn ? `<button type="button" class="btn btn-oak btn-sm mobile-rail-btn" id="btn-mobile-rail">${ICONS.menu()}</button>` : ""}
        <button type="button" class="btn btn-oak btn-sm" data-nav="home">${ICONS.compass()}<span>Salão</span></button>
        <div class="casebook-topbar-title" data-nav="home">GRIMÓRIO — ${esc((state.schema?.title || "Grimório de Campanha").toUpperCase())}</div>
      </div>
      <div class="casebook-topbar-right">
        ${state.user?.role === "gm" ? `
          <button type="button" class="btn btn-oak btn-sm" data-nav="users">${ICONS.users()}<span>Jogadores (${state.players.length})</span></button>
          <select class="input" id="preview-select" title="Pré-visualizar como jogador">
            <option value="">Visão: Mestre</option>
            ${state.players.map((pl) => `<option value="${esc(pl.id)}" ${state.previewAs === pl.id ? "selected" : ""}>Ver como: ${esc(pl.displayName)}</option>`).join("")}
          </select>
        ` : ""}
        ${state.user ? `<button type="button" class="btn btn-oak btn-sm" id="btn-logout" title="Sair">${ICONS.logout()}</button>` : ""}
      </div>
    </header>
    ${state.previewAs ? `
      <div class="preview-banner">
        <span>${ICONS.eye()} Pré-visualizando como <strong>${esc(state.effectiveUser?.displayName)}</strong> (filtrado no servidor).</span>
        <button type="button" class="btn btn-oak btn-sm" id="btn-exit-preview">Voltar para Mestre</button>
      </div>
    ` : ""}
  `;
}

function renderJournalRail(activeDbId) {
  const gm = isGm();
  const sections = state.schema?.sections || [];
  const allDbs = state.schema?.databases || [];

  return `
    <aside class="journal-rail ${state.journalRailOpen ? "" : "is-collapsed"}" id="journal-rail">
      <div class="rail-header">
        <div class="rail-brand" data-nav="home" title="Voltar à tela inicial">
          ${ICONS.compass()}
          <span class="rail-brand-title">${esc((state.schema?.title || "Grimório de Campanha").toUpperCase())}</span>
        </div>
        <button type="button" class="rail-collapse-btn" id="btn-toggle-journal-rail" title="Recolher seções">‹</button>
      </div>
      <div class="rail-scroll">
        ${sections.map((sec) => {
          const dbs = allDbs.filter((d) => d.sectionId === sec.id);
          if (!dbs.length) return "";
          return `
            <div class="rail-sec-group">
              <div class="rail-sec-head">
                <span>${esc(sec.name.toUpperCase())}</span>
              </div>
              ${dbs.map((d) => {
                const cnt = state.pages.filter((p) => p.dbId === d.id).length;
                return `
                  <button type="button" class="rail-db-item ${d.id === activeDbId ? "is-active" : ""}" data-book-db="${esc(d.id)}">
                    <span class="rail-db-left">${dbSvg(d.id)}<span>${esc(d.name)}</span></span>
                    <span class="rail-db-count">${cnt}</span>
                  </button>
                `;
              }).join("")}
            </div>
          `;
        }).join("")}
      </div>
      <div class="rail-footer">
        <div class="rail-stat-row">
          <span>COLETADOS</span>
          <span>${state.pages.length} registros</span>
        </div>
        ${gm ? `
          <div class="rail-utility-row">
            <button type="button" class="rail-util-btn" data-nav="users">${ICONS.users()} Jogadores da Mesa</button>
          </div>
        ` : ""}
      </div>
    </aside>
    <div class="rail-overlay" id="rail-overlay"></div>
  `;
}

function renderJournalShell(activeSectionId, activeDbId, activePageId, topTabsHtml, leftPageHtml, rightPageHtml) {
  const gm = isGm();
  const allDbs = state.schema?.databases || [];
  const activeDb = dbById(activeDbId) || allDbs[0];
  const rows = activeDb ? state.pages.filter((p) => p.dbId === activeDb.id) : [];
  const activeIdx = rows.findIndex((p) => p.id === activePageId);

  return `
    <div class="journal-stage">
      ${state.previewAs ? `
        <div class="preview-banner">
          <span>${ICONS.eye()} Pré-visualizando como <strong>${esc(state.effectiveUser?.displayName)}</strong> (filtrado no servidor).</span>
          <button type="button" class="btn btn-oak btn-sm" id="btn-exit-preview">Voltar para Mestre</button>
        </div>
      ` : ""}
      <div class="journal-main">
        ${renderJournalRail(activeDbId)}
        <button type="button" class="rail-edge-tab" id="btn-expand-journal-rail" title="${state.journalRailOpen ? "Recolher menu" : "Abrir menu lateral"}">${state.journalRailOpen ? "‹" : "›"}</button>
        <section class="journal-book-area">
          <div class="journal-top-bar">
            <div class="journal-top-left">
              <button type="button" class="top-back-btn" data-db="${esc(activeDbId)}" title="Voltar para ${esc(activeDb?.name || "coleção")}">← Voltar</button>
              <div class="section-tabs-nav">
                <button type="button" class="tabs-scroll-btn" id="btn-tabs-prev" title="Rolar seções para a esquerda">‹</button>
                <div class="section-tabs-track" id="section-tabs-track">${topTabsHtml}</div>
                <button type="button" class="tabs-scroll-btn" id="btn-tabs-next" title="Rolar seções para a direita">›</button>
              </div>
              ${gm ? `<button type="button" class="folder-tab folder-tab-add" data-action="add-section" title="Adicionar nova seção">${ICONS.plus()}<span>Nova seção</span></button>` : ""}
            </div>
            <div class="journal-top-actions">
              ${renderPageViewToggle()}
              ${state.user?.role === "gm" ? `
                <select class="top-pill-btn" id="preview-select" title="Pré-visualizar como jogador">
                  <option value="">Visão: Mestre</option>
                  ${state.players.map((pl) => `<option value="${esc(pl.id)}" ${state.previewAs === pl.id ? "selected" : ""}>Ver como: ${esc(pl.displayName)}</option>`).join("")}
                </select>
              ` : ""}
              ${state.user ? `<button type="button" class="top-pill-btn" id="btn-logout" title="Sair">${ICONS.logout()}</button>` : ""}
            </div>
          </div>

          <div class="heavy-book-viewport" id="heavy-book-viewport">
            <div class="heavy-book-scaler" id="heavy-book-scaler">
              <div class="heavy-book">
                <div class="heavy-spread">
                  <div class="heavy-page heavy-page-left">${leftPageHtml}</div>
                  <div class="heavy-spine-crease" aria-hidden="true"></div>
                  <div class="heavy-page heavy-page-right">${rightPageHtml}</div>
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      <footer class="collection-tray">
        <div class="tray-header">
          <div class="tray-header-left">
            <span>COLEÇÃO · ${esc((activeDb?.name || "Registros").toUpperCase())}</span>
            <span style="opacity:0.75">${rows.length ? `${(activeIdx >= 0 ? activeIdx : 0) + 1} / ${rows.length}` : "0 registros"}</span>
            ${activeDb ? `<button type="button" class="top-pill-btn" data-db="${esc(activeDb.id)}" title="Ver lista / tabela tipo Notion">${ICONS.layers()}<span>Ver lista</span></button>` : ""}
          </div>
          ${gm && activeDb ? `
            <div style="display:flex;align-items:center;gap:6px">
              ${rows[activeIdx]?.coverImage ? `<button type="button" class="top-pill-btn" data-focus-page="${esc(activePageId)}" title="Ajustar foco da miniatura">${ICONS.crosshair()}<span>Foco</span></button>` : ""}
              <button type="button" class="top-pill-btn" id="btn-new-page-tray">${ICONS.plus()}<span>Novo em ${esc(activeDb.name)}</span></button>
            </div>
          ` : ""}
        </div>
        <div class="tray-carousel">
          <button type="button" class="tray-arrow" id="btn-tray-prev" title="Anterior">‹</button>
          <div class="tray-track" id="tray-track">
            ${rows.map((item) => `
              <button type="button" class="tray-card ${item.id === activePageId ? "is-active" : ""}" data-page="${esc(item.id)}">
                <div class="tray-card-media">
                  ${item.coverImage
                    ? `<img src="${esc(item.coverImage)}" alt="${esc(item.title)}" style="${focusImgStyle(item)}" loading="lazy" />`
                    : dbSvg(item.dbId, "ico-lg")}
                </div>
                <div class="tray-card-cap">${gm && isRestrictedVis(item.visibility) ? "🔒 " : ""}${esc(item.title)}</div>
              </button>
            `).join("") || `<div style="padding:14px;font-family:var(--font-fell);font-style:italic;color:#9c8460">Nenhum registro visível nesta seção ainda.</div>`}
          </div>
          <button type="button" class="tray-arrow" id="btn-tray-next" title="Próximo">›</button>
        </div>
      </footer>
    </div>
  `;
}

function shortImportanceLabel(val) {
  if (val === "Personagem Importante") return "Importante";
  if (val === "Personagem Não Importante") return "Não Importante";
  return String(val || "");
}

function renderNotionTile(p, showDbTag = false) {
  const gm = isGm();
  const db = dbById(p.dbId);
  const impVal = gm ? p.gmMeta?.importancia || "" : "";
  const tagsHtml = [
    showDbTag && db ? `<span class="notion-tile-tag">${esc(db.name)}</span>` : (p.status ? `<span class="notion-tile-tag">${esc(p.status)}</span>` : ""),
    impVal ? `<span class="notion-tile-tag notion-tile-tag-gm" title="Tag visível apenas para o Mestre">${ICONS.lock()}<span>${esc(shortImportanceLabel(impVal))}</span></span>` : "",
  ].filter(Boolean).join("");
  return `
    <article class="notion-tile" data-page="${esc(p.id)}">
      <div class="notion-tile-media">
        ${gm ? `<div class="card-vis-float">${renderVisControl(p)}</div>` : ""}
        ${gm && p.coverImage ? `<button type="button" class="tile-focus-btn" data-focus-page="${esc(p.id)}" title="Ajustar foco da imagem">${ICONS.crosshair()}</button>` : ""}
        ${p.coverImage
          ? `<img src="${esc(p.coverImage)}" alt="${esc(p.title)}" style="${focusImgStyle(p)}" loading="lazy" />`
          : `<div class="notion-tile-emblem">${dbSvg(p.dbId, "ico-xl")}</div>`}
      </div>
      <div class="notion-tile-foot">
        <span class="notion-tile-title">${esc(p.title)}</span>
        ${tagsHtml ? `<span class="notion-tile-tags">${tagsHtml}</span>` : ""}
      </div>
    </article>
  `;
}

function renderWikiHome() {
  const q = state.searchQuery.trim().toLowerCase();
  const sections = state.schema?.sections || [];
  const allDbs = state.schema?.databases || [];
  const bookmarks = ["personagens", "reinos-cidades", "locais-regioes", "faccoes", "criaturas", "conhecimentos-mundanos"]
    .map((id) => dbById(id))
    .filter(Boolean);

  const list = q
    ? state.pages.filter((p) => p.title.toLowerCase().includes(q) || (p.summary || "").toLowerCase().includes(q))
    : state.pages.slice(0, 8);

  return `
    <div class="notion-wrap">
      <div class="notion-title-bar">
        <div class="notion-title-left">
          <div class="notion-title-ico">${ICONS.feather()}</div>
          <div>
            <h1>${esc(state.schema?.title || "Grimório de Campanha")}</h1>
            <p class="notion-subtitle">Enciclopédia da campanha · selecione uma coleção ou busque um registro</p>
          </div>
        </div>
        <input class="notion-search" id="wiki-search-input" placeholder="Buscar na Wiki..." value="${esc(state.searchQuery)}" />
      </div>

      <div class="notion-sec-pills">
        ${bookmarks.map((db) => `
          <button type="button" class="notion-sec-pill" data-db="${esc(db.id)}">
            ${dbSvg(db.id)}<span>${esc(db.name)}</span>
          </button>
        `).join("")}
      </div>

      <div class="notion-toolbar">
        <div class="notion-toolbar-tabs">
          <span class="notion-tab active">${q ? `Resultados (${list.length})` : "Registros em Destaque"}</span>
        </div>
      </div>

      <div class="notion-gallery-grid">
        ${list.map((p) => renderNotionTile(p, true)).join("") || `<div class="notion-empty">Nenhum registro encontrado para esta busca.</div>`}
      </div>

      <div class="notion-tomo-grid">
        ${sections.map((sec, idx) => {
          const dbs = allDbs.filter((d) => d.sectionId === sec.id);
          return `
            <section class="notion-tomo-card">
              <div class="notion-tomo-head">
                ${sectionSvg(sec.id)}
                <span>${ROMAN[idx] || idx + 1}. ${esc(sec.name)}</span>
              </div>
              ${dbs.map((db) => {
                const cnt = state.pages.filter((p) => p.dbId === db.id).length;
                return `
                  <div class="toc-row" data-db="${esc(db.id)}">
                    <span class="toc-label">${dbSvg(db.id)}<span>${esc(db.name)}</span></span>
                    <span class="toc-dots"></span>
                    <span class="toc-num">${cnt}</span>
                  </div>
                `;
              }).join("")}
            </section>
          `;
        }).join("")}
      </div>
    </div>
  `;
}

function normalizeFactionFloorKey(level) {
  const raw = String(level || "").trim();
  const m = raw.match(/(\d+)\s*[º°o]?\s*Piso/i);
  if (m) return `${m[1]}º Piso`;
  return raw || "Sem Piso";
}

function getCityTiersForViewer(city, gm) {
  if (!city) return [];
  const raw = gm ? (city.cityTiers || city.publicTiers || []) : (city.publicTiers || []);
  return Array.isArray(raw) ? raw : [];
}

function renderFactionsHierarchy(rows, gm) {
  const cities = state.pages.filter((p) => p.dbId === "reinos-cidades");
  const rowById = new Map(rows.map((r) => [r.id, r]));

  const buildCityStats = (city) => {
    const tiers = getCityTiersForViewer(city, gm);
    const matchedIds = new Set();
    for (const t of tiers) {
      for (const id of Array.isArray(t?.linkedPageIds) ? t.linkedPageIds : []) {
        if (rowById.has(id)) matchedIds.add(id);
      }
    }
    for (const r of rows) {
      if (Array.isArray(r.cityIds) && r.cityIds.includes(city.id)) matchedIds.add(r.id);
    }
    const floorKeys = new Set(tiers.map((t) => normalizeFactionFloorKey(t.level)));
    return { city, tiers, matchedIds, floorCount: floorKeys.size };
  };

  const cityInfos = cities.map(buildCityStats);
  const assignedIds = new Set();
  for (const info of cityInfos) {
    for (const id of info.matchedIds) assignedIds.add(id);
  }
  const unassigned = rows.filter((r) => !assignedIds.has(r.id));

  if (!state.dbFactionCityId) {
    return `
      <div class="fac-hierarchy-head">
        <span>Escolha uma cidade para ver suas facções organizadas por piso</span>
        <button type="button" class="btn btn-sm" data-fac-city="__all__">Ver todas (${rows.length})</button>
      </div>
      <div class="fac-city-grid">
        ${cityInfos.map(({ city, matchedIds, floorCount }) => `
          <button type="button" class="fac-city-card" data-fac-city="${esc(city.id)}">
            <div class="fac-city-media">
              ${city.coverImage ? `<img src="${esc(city.coverImage)}" alt="${esc(city.title)}" style="${focusImgStyle(city)}" loading="lazy" />` : `<div class="notion-tile-emblem">${dbSvg("reinos-cidades", "ico-lg")}</div>`}
              <span class="fac-city-badge">${matchedIds.size} ${matchedIds.size === 1 ? "facção" : "facções"}${floorCount ? ` · ${floorCount} pisos` : ""}</span>
            </div>
            <div class="fac-city-body">
              <div class="fac-city-title">${esc(city.title)}</div>
              ${city.summary ? `<div class="fac-city-sub">${esc(city.summary)}</div>` : ""}
              <div class="fac-city-cta">Explorar facções por piso →</div>
            </div>
          </button>
        `).join("")}
        ${unassigned.length ? `
          <button type="button" class="fac-city-card fac-city-card-other" data-fac-city="__none__">
            <div class="fac-city-media">
              <div class="notion-tile-emblem">${dbSvg("faccoes", "ico-lg")}</div>
              <span class="fac-city-badge">${unassigned.length} ${unassigned.length === 1 ? "facção" : "facções"}</span>
            </div>
            <div class="fac-city-body">
              <div class="fac-city-title">Outras Facções</div>
              <div class="fac-city-sub">Organizações fora das cidades ou sem local vinculado.</div>
              <div class="fac-city-cta">Abrir lista →</div>
            </div>
          </button>
        ` : ""}
        ${gm ? `
          <button type="button" class="notion-tile-new" id="btn-new-page-card">
            ${ICONS.plus()}<span>Nova facção</span>
          </button>
        ` : ""}
      </div>
    `;
  }

  if (state.dbFactionCityId === "__none__") {
    return `
      <div class="fac-crumb-bar">
        <button type="button" class="btn btn-sm" data-fac-city="">← Cidades</button>
        <span class="fac-crumb-sep">/</span>
        <strong class="fac-crumb-cur">Outras Facções</strong>
        <button type="button" class="btn btn-sm fac-crumb-all" data-fac-city="__all__">Ver todas</button>
      </div>
      <div class="notion-gallery-grid">
        ${unassigned.map((p) => renderNotionTile(p, false)).join("") || `<div class="notion-empty">Nenhuma facção sem cidade vinculada.</div>`}
        ${gm ? `<button type="button" class="notion-tile-new" id="btn-new-page-card">${ICONS.plus()}<span>Nova facção</span></button>` : ""}
      </div>
    `;
  }

  const info = cityInfos.find((c) => c.city.id === state.dbFactionCityId);
  if (!info) {
    state.dbFactionCityId = "";
    return renderFactionsHierarchy(rows, gm);
  }

  const floorGroups = [];
  const floorByKey = new Map();
  const placedFactionIds = new Set();

  for (const t of info.tiers) {
    const key = normalizeFactionFloorKey(t.level);
    let grp = floorByKey.get(key);
    if (!grp) {
      grp = { key, names: [], factions: [] };
      floorByKey.set(key, grp);
      floorGroups.push(grp);
    }
    if (t.name && !grp.names.includes(t.name)) grp.names.push(t.name);
    for (const id of Array.isArray(t.linkedPageIds) ? t.linkedPageIds : []) {
      const fac = rowById.get(id);
      if (fac && !grp.factions.some((x) => x.id === fac.id)) {
        grp.factions.push(fac);
        placedFactionIds.add(fac.id);
      }
    }
  }

  const cityLooseFactions = Array.from(info.matchedIds)
    .filter((id) => !placedFactionIds.has(id))
    .map((id) => rowById.get(id))
    .filter(Boolean);

  return `
    <div class="fac-crumb-bar">
      <button type="button" class="btn btn-sm" data-fac-city="">← Cidades</button>
      <span class="fac-crumb-sep">/</span>
      <strong class="fac-crumb-cur">${esc(info.city.title)}</strong>
      <span class="fac-crumb-meta">${info.matchedIds.size} ${info.matchedIds.size === 1 ? "facção" : "facções"}</span>
      <button type="button" class="btn btn-sm fac-crumb-all" data-fac-city="__all__">Ver todas</button>
    </div>

    <div class="fac-tiers-list">
      ${floorGroups.map((grp) => `
        <section class="fac-tier-group">
          <header class="fac-tier-head">
            <div>
              <h2>Facções do ${esc(grp.key)}</h2>
              ${grp.names.length ? `<p class="fac-tier-sub">${esc(grp.names.join(" · "))}</p>` : ""}
            </div>
            <span class="fac-tier-count">${grp.factions.length} ${grp.factions.length === 1 ? "facção" : "facções"}</span>
          </header>
          ${grp.factions.length ? `
            <div class="notion-gallery-grid">
              ${grp.factions.map((p) => renderNotionTile(p, false)).join("")}
            </div>
          ` : `<div class="fac-tier-empty">Nenhuma facção registrada neste piso.</div>`}
        </section>
      `).join("")}

      ${cityLooseFactions.length ? `
        <section class="fac-tier-group">
          <header class="fac-tier-head">
            <div>
              <h2>Outras Facções de ${esc(info.city.title)}</h2>
              <p class="fac-tier-sub">Vinculadas à cidade sem piso específico</p>
            </div>
            <span class="fac-tier-count">${cityLooseFactions.length} ${cityLooseFactions.length === 1 ? "facção" : "facções"}</span>
          </header>
          <div class="notion-gallery-grid">
            ${cityLooseFactions.map((p) => renderNotionTile(p, false)).join("")}
          </div>
        </section>
      ` : ""}

      ${gm ? `
        <div class="notion-gallery-grid" style="margin-top:14px">
          <button type="button" class="notion-tile-new" id="btn-new-page-card">${ICONS.plus()}<span>Nova facção</span></button>
        </div>
      ` : ""}
    </div>
  `;
}

function renderDb() {
  const db = dbById(state.view.dbId);
  if (!db) return `<div class="notion-wrap"><div class="notion-empty">Arquivo não encontrado.</div></div>`;
  const gm = isGm();
  const f = state.dbFilter.trim().toLowerCase();
  const siblingDbs = (state.schema?.databases || []).filter((d) => d.sectionId === db.sectionId);
  const allRows = state.pages.filter((p) => p.dbId === db.id);
  const statusField = (db.fields || []).find((fld) => fld.key === "Status" && Array.isArray(fld.options));
  const importanceField = gm ? (db.fields || []).find((fld) => fld.key === "Importância" && Array.isArray(fld.options)) : null;

  const rows = allRows.filter((p) => {
    const matchText = !f || p.title.toLowerCase().includes(f) || (p.summary || "").toLowerCase().includes(f) || (p.status || "").toLowerCase().includes(f);
    const matchStatus = !state.dbStatusFilter || p.status === state.dbStatusFilter;
    const matchImportance = !gm || !state.dbImportanceFilter || (p.gmMeta?.importancia || "") === state.dbImportanceFilter;
    return matchText && matchStatus && matchImportance;
  });

  const isFactionHierarchy = db.id === "faccoes"
    && state.dbViewMode === "cards"
    && !f
    && !state.dbStatusFilter
    && !state.dbImportanceFilter
    && state.dbFactionCityId !== "__all__";

  return `
    <div class="notion-wrap">
      ${siblingDbs.length > 1 ? `
        <div class="notion-sec-pills">
          ${siblingDbs.map((s) => `
            <button type="button" class="notion-sec-pill ${s.id === db.id ? "active" : ""}" data-db="${esc(s.id)}">
              ${dbSvg(s.id)}<span>${esc(s.name)}</span>
            </button>
          `).join("")}
        </div>
      ` : ""}

      <div class="notion-title-bar">
        <div class="notion-title-left">
          <div class="notion-title-ico">${dbSvg(db.id, "ico-lg")}</div>
          <div>
            <h1>${esc(db.name)}</h1>
            ${db.description ? `<p class="notion-subtitle">${esc(db.description)}</p>` : ""}
          </div>
        </div>
      </div>

      <div class="notion-toolbar">
        <div class="notion-toolbar-tabs">
          <button type="button" class="notion-tab ${state.dbViewMode === "cards" && !state.dbStatusFilter && !state.dbImportanceFilter && state.dbFactionCityId !== "__all__" ? "active" : ""}" data-db-view="cards" data-db-status="">${ICONS.layers()}<span>${db.id === "faccoes" ? "Por Cidade" : "Galeria"}</span></button>
          ${db.id === "faccoes" ? `<button type="button" class="notion-tab ${state.dbViewMode === "cards" && state.dbFactionCityId === "__all__" && !state.dbStatusFilter && !state.dbImportanceFilter ? "active" : ""}" data-fac-city="__all__"><span>Todas</span></button>` : ""}
          ${statusField ? statusField.options.map((opt) => `
            <button type="button" class="notion-tab ${state.dbStatusFilter === opt ? "active" : ""}" data-db-view="cards" data-db-status="${esc(opt)}">${esc(opt)}</button>
          `).join("") : ""}
          ${importanceField ? importanceField.options.map((opt) => `
            <button type="button" class="notion-tab notion-tab-gm ${state.dbImportanceFilter === opt ? "active" : ""}" data-db-importance="${esc(opt)}" title="Filtro exclusivo do Mestre">${ICONS.lock()}<span>${esc(shortImportanceLabel(opt))}</span></button>
          `).join("") : ""}
          <button type="button" class="notion-tab ${state.dbViewMode === "table" ? "active" : ""}" data-db-view="table" data-db-status="">${ICONS.scroll()}<span>Tabela</span></button>
        </div>
        <div class="notion-toolbar-right">
          <input class="notion-search" id="db-filter-input" placeholder="Filtrar ${esc(db.name)}..." value="${esc(state.dbFilter)}" />
          ${gm ? `<button type="button" class="btn btn-primary btn-sm" id="btn-new-page">${ICONS.plus()}<span>Nova</span></button>` : ""}
        </div>
      </div>

      ${isFactionHierarchy ? renderFactionsHierarchy(rows, gm) : state.dbViewMode === "cards" ? `
        <div class="notion-gallery-grid">
          ${rows.map((p) => renderNotionTile(p, false)).join("") || `<div class="notion-empty">Nenhum registro encontrado nesta seleção.</div>`}
          ${gm ? `
            <button type="button" class="notion-tile-new" id="btn-new-page-card">
              ${ICONS.plus()}<span>Nova página</span>
            </button>
          ` : ""}
        </div>
      ` : `
        <div class="notion-dark-table-wrap">
          <table class="notion-dark-table">
            <thead>
              <tr>
                <th>Nome</th>
                <th>Resumo</th>
                ${statusField ? `<th>Status</th>` : ""}
                ${importanceField ? `<th>Importância</th>` : ""}
                <th>Atualizado</th>
                ${gm ? `<th>Visibilidade</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${rows.map((p) => `
                <tr data-page="${esc(p.id)}">
                  <td>
                    <span class="tbl-entry">
                      <span class="tbl-thumb">
                        ${p.coverImage ? `<img src="${esc(p.coverImage)}" alt="${esc(p.title)}" style="${focusImgStyle(p)}" loading="lazy" />` : dbSvg(p.dbId)}
                      </span>
                      <strong>${esc(p.title)}</strong>
                    </span>
                  </td>
                  <td style="color:#9e8e79;font-style:italic">${esc(p.summary || "—")}</td>
                  ${statusField ? `<td>${p.status ? `<span class="notion-tile-tag">${esc(p.status)}</span>` : "—"}</td>` : ""}
                  ${importanceField ? `<td>${p.gmMeta?.importancia ? `<span class="notion-tile-tag notion-tile-tag-gm">${ICONS.lock()}<span>${esc(shortImportanceLabel(p.gmMeta.importancia))}</span></span>` : "—"}</td>` : ""}
                  <td style="font-family:var(--font-sc);font-size:12.5px;color:#8e7e6a">${p.updatedAt ? new Date(p.updatedAt).toLocaleDateString("pt-BR") : "—"}</td>
                  ${gm ? `<td>${renderVisControl(p)}</td>` : ""}
                </tr>
              `).join("") || `<tr><td colspan="${(gm ? 4 : 3) + (statusField ? 1 : 0) + (importanceField ? 1 : 0)}" style="color:#8f7f6b;text-align:center;padding:24px">Nenhum registro visível encontrado.</td></tr>`}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
}

function hasFilledReaderProp(field, val) {
  if (field.type === "image") return false;
  if (field.type === "relation") {
    const ids = Array.isArray(val) ? val : [];
    return ids.some((id) => Boolean(pageIndexById(id)));
  }
  if (Array.isArray(val)) return val.length > 0;
  return val !== undefined && val !== null && String(val).trim() !== "";
}

function renderReaderPropValue(field, val) {
  if (field.type === "relation") {
    const ids = Array.isArray(val) ? val : [];
    return ids
      .map((id) => {
        const target = pageIndexById(id);
        return target ? `<span class="chip" data-page="${esc(id)}">${dbSvg(target.dbId)}<span>${esc(target.title)}</span></span>` : "";
      })
      .join("");
  }
  if (field.key === "Status") {
    return `<span class="status-badge ${statusClass(val)}">${esc(val)}</span>`;
  }
  if (Array.isArray(val)) {
    return val.map((t) => `<span class="pill" style="margin:2px 4px 2px 0">${esc(t)}</span>`).join("");
  }
  return esc(val);
}

function collectPageGalleryImages(p, db) {
  if (!p || (!isGm() && p.layoutData?.galleryHidden)) return [];
  const seen = new Set();
  const out = [];
  const pushImg = (item) => {
    const url = typeof item?.url === "string" ? item.url.trim() : "";
    if (!url || seen.has(url)) return;
    seen.add(url);
    out.push({ ...item, url });
  };
  const gal = Array.isArray(p.layoutData?.gallery) ? p.layoutData.gallery : [];
  gal.forEach((g) => {
    if (!g) return;
    if (!isGm() && isRestrictedVis(g.visibility)) return;
    pushImg({
      id: g.id || "",
      url: g.url,
      caption: g.caption || "",
      focus: g.focus || null,
      visibility: g.visibility || { mode: "inherit", allowUsers: [] },
      source: "gallery",
    });
  });
  const portrait = getPagePortrait(p, db);
  if (portrait?.url) {
    const pVis = p.hiddenProperties?.["Arquivos e mídia"] || { mode: "all", allowUsers: [] };
    if (isGm() || !isRestrictedVis(pVis)) {
      pushImg({
        id: "portrait-main",
        url: portrait.url,
        caption: "Retrato principal",
        focus: p.coverFocus || pageIndexById(p.id)?.coverFocus || null,
        visibility: pVis,
        source: "portrait",
      });
    }
  }
  let curSecVis = p.layoutData?.introVisibility || { mode: "inherit", allowUsers: [] };
  (p.blocks || []).forEach((blk) => {
    if (blk.type === "heading" && (blk.level || 1) === 1) {
      curSecVis = blk.visibility || { mode: "inherit", allowUsers: [] };
      return;
    }
    if (blk.type === "image" && blk.url) {
      const secLocked = isRestrictedVis(curSecVis);
      const bVis = secLocked ? curSecVis : (blk.visibility || { mode: "inherit", allowUsers: [] });
      if (!isGm() && (secLocked || isRestrictedVis(bVis))) return;
      pushImg({
        id: blk.id || "",
        url: blk.url,
        caption: blk.caption || "Imagem da seção",
        focus: blk.focus || null,
        visibility: bVis,
        source: "block",
      });
    }
  });
  return out;
}

function renderPageGalleryHtml(p, db, gm, imagesOverride = null, showAddTile = true) {
  const images = Array.isArray(imagesOverride) ? imagesOverride : collectPageGalleryImages(p, db);
  const portraitUrl = getPagePortrait(p, db)?.url || "";
  if (!images.length && (!gm || !showAddTile)) {
    return `<div class="empty-lore-card"><p style="margin:0">${gm ? "Nenhuma foto ainda. Clique em + Foto acima para enviar." : "Nenhuma imagem nesta galeria."}</p></div>`;
  }
  return `
    <div class="page-gallery-grid">
      ${images.map((img) => {
        const restricted = gm && isRestrictedVis(img.visibility);
        const isPortrait = img.url === portraitUrl;
        const visKey = `${img.source}:${img.id}`;
        return `
          <div class="page-gallery-card">
            <div class="page-gallery-thumb" data-lightbox-url="${esc(img.url)}" data-lightbox-caption="${esc(img.caption || p.title)}">
              <img src="${esc(img.url)}" alt="${esc(img.caption || p.title)}" style="${focusImgStyle({ coverFocus: img.focus })}" loading="lazy" />
              ${restricted ? `<span class="secret-tag" style="position:absolute;top:6px;left:6px;margin:0">${ICONS.lock()}</span>` : ""}
            </div>
            <div class="page-gallery-cap ${gm && img.source === "gallery" ? "is-inline-editable" : ""}" ${gm && img.source === "gallery" ? `data-gal-cap="${esc(img.id)}" title="Clique para editar legenda"` : ""}>
              ${esc(img.caption || (isPortrait ? "Retrato principal" : "Sem legenda"))}
            </div>
            ${gm ? `
              <div class="page-gallery-actions">
                <div style="display:inline-flex;gap:3px;align-items:center">
                  <button type="button" class="block-tool-btn ${restricted ? "is-restricted" : ""}" data-gal-vis="${esc(visKey)}" title="${restricted ? "Só Mestre (clique para liberar)" : "Visível (clique para ocultar)"}">${restricted ? ICONS.lock() : ICONS.eye()}</button>
                  <button type="button" class="block-tool-btn" data-gal-vis-modal="${esc(visKey)}" title="Permissões desta foto">${ICONS.sliders()}</button>
                  <button type="button" class="block-tool-btn" data-gal-focus="${esc(visKey)}" title="Ajustar foco desta foto">${ICONS.crosshair()}</button>
                  ${!isPortrait ? `
                    <button type="button" class="block-tool-btn" data-gal-portrait="${esc(img.url)}" title="Definir como retrato principal">★</button>
                  ` : `<span style="font-family:var(--font-sc);font-size:10.5px;color:#e0b86b;padding:0 3px">★</span>`}
                </div>
                ${img.source === "gallery" ? `
                  <button type="button" class="block-tool-btn" data-gal-del="${esc(img.id)}" title="Remover da galeria">×</button>
                ` : ""}
              </div>
            ` : ""}
          </div>
        `;
      }).join("")}
      ${gm && showAddTile ? `
        <label class="page-gallery-add" title="Enviar novas fotos para a galeria">
          <input type="file" accept="image/*" multiple data-gal-upload style="display:none" />
          ${ICONS.plus("ico-lg")}
          <span>Adicionar fotos</span>
        </label>
      ` : ""}
    </div>
  `;
}

function normalizePriceTableData(blk) {
  const rawHeaders = Array.isArray(blk?.headers) ? blk.headers : [];
  const headers = [
    String(rawHeaders[0] || "Item / Serviço").trim() || "Item / Serviço",
    String(rawHeaders[1] || "Preço").trim() || "Preço",
    String(rawHeaders[2] || "Observação").trim() || "Observação",
  ];
  const rawRows = Array.isArray(blk?.rows) ? blk.rows : [];
  const rows = rawRows
    .filter((r) => r && typeof r === "object")
    .map((r) => ({
      item: String(r.item || ""),
      price: String(r.price || ""),
      note: String(r.note || ""),
    }))
    .filter((r) => r.item.trim() || r.price.trim() || r.note.trim());
  return {
    title: String(blk?.title || "").trim(),
    headers,
    rows,
  };
}

function renderPriceTableHtml(blk, rowsOverride = null, gm = false) {
  const data = normalizePriceTableData(rowsOverride ? { ...blk, rows: rowsOverride } : blk);
  if (!data.rows.length) {
    if (!gm) return "";
    return `
      <div class="shop-ledger-wrap is-empty" data-edit-price-table="${esc(blk.id || "")}">
        <div class="shop-ledger-head">
          <span>${esc(data.title || "Tabela de Preços & Serviços")}</span>
          <button type="button" class="block-tool-btn" data-edit-price-table="${esc(blk.id || "")}" title="Editar tabela de preços">✎ Preencher</button>
        </div>
        <div class="shop-ledger-empty">Tabela de preços vazia — clique para preencher</div>
      </div>
    `;
  }
  return `
    <div class="shop-ledger-wrap" ${gm && blk.id ? `data-edit-price-table="${esc(blk.id)}" title="Clique para editar tabela de preços"` : ""}>
      ${(data.title || gm) ? `
        <div class="shop-ledger-head">
          <span>${esc(data.title || "Tabela de Preços")}</span>
          ${gm && blk.id ? `<button type="button" class="block-tool-btn" data-edit-price-table="${esc(blk.id)}" title="Editar tabela">✎ Editar</button>` : ""}
        </div>
      ` : ""}
      <table class="shop-ledger">
        <thead>
          <tr>
            <th>${esc(data.headers[0])}</th>
            <th class="col-price">${esc(data.headers[1])}</th>
            <th>${esc(data.headers[2])}</th>
          </tr>
        </thead>
        <tbody>
          ${data.rows.map((r) => `
            <tr>
              <td class="col-item">${renderInlineRichText(r.item || "—")}</td>
              <td class="col-price">${renderInlineRichText(r.price || "—")}</td>
              <td class="col-note">${renderInlineRichText(r.note || "—")}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function renderReaderBlock(blk, gm, opts = {}) {
  let html = "";
  if (blk.type === "heading") {
    const lvl = Math.min(3, Math.max(1, blk.level || 1));
    if (blk.text || (gm && blk.id && blk.id === pendingFocusBlockId)) {
      html = `<h${lvl} class="editorial-h${lvl}">${renderInlineRichText(blk.text || "") || "&nbsp;"}</h${lvl}>`;
    }
  } else if (blk.type === "paragraph") {
    if (blk._displayHtml) html = `<p>${blk._displayHtml}</p>`;
    else if (blk.text?.trim()) html = `<p>${renderInlineRichText(blk.text)}</p>`;
    else if (gm && blk.id && blk.id === pendingFocusBlockId) html = `<p>&nbsp;</p>`;
  } else if (blk.type === "callout") {
    if (blk._displayHtml) {
      html = `<div class="callout"><span style="color:var(--rubric);padding-top:2px">${ICONS.scroll("ico-lg")}</span><div>${blk._displayHtml}</div></div>`;
    } else if (blk.text?.trim()) {
      html = `<div class="callout"><span style="color:var(--rubric);padding-top:2px">${ICONS.scroll("ico-lg")}</span><div>${renderInlineRichText(blk.text)}</div></div>`;
    } else if (gm && blk.id && blk.id === pendingFocusBlockId) {
      html = `<div class="callout"><span style="color:var(--rubric);padding-top:2px">${ICONS.scroll("ico-lg")}</span><div>&nbsp;</div></div>`;
    }
  } else if (blk.type === "list") {
    const items = (blk.items || []).filter((it) => String(it || "").trim());
    if (items.length) html = `<ul class="editorial-list">${items.map((it) => `<li>${renderInlineRichText(it)}</li>`).join("")}</ul>`;
    else if (gm && blk.id && blk.id === pendingFocusBlockId) html = `<ul class="editorial-list"><li>&nbsp;</li></ul>`;
  } else if (blk.type === "price-table") {
    html = renderPriceTableHtml(blk, null, gm);
  } else if (blk.type === "image") {
    if (blk.url) {
      html = `
        <div class="block-img-wrap">
          <img class="block-img" src="${esc(blk.url)}" alt="${esc(blk.caption || "")}" data-lightbox-url="${esc(blk.url)}" data-lightbox-caption="${esc(blk.caption || "")}" />
          ${blk.caption ? `<div class="img-caption">${esc(blk.caption)}</div>` : ""}
        </div>`;
    }
  } else if (blk.type === "divider") {
    html = `<hr class="divider" />`;
  }

  if (!html) return "";
  const v = visLabel(blk.visibility);
  const isSectionHead = blk.type === "heading" && (blk.level || 1) === 1;
  const tag = gm && isRestrictedVis(blk.visibility)
    ? `<div class="secret-tag">${ICONS.lock()}<span>${isSectionHead ? "Seção: " : ""}${esc(v.text)}</span></div>`
    : "";
  const canInline = gm && ["paragraph", "callout", "list", "heading"].includes(blk.type);
  const restricted = gm && isRestrictedVis(blk.visibility);
  const secInheritedCls = gm && opts.sectionRestricted ? "is-inherited-hidden" : "";
  const hoverBar = gm && blk.id ? `
    <div class="block-hover-bar">
      <span class="block-tool-btn block-drag-grip" title="Arraste para reordenar">⋮⋮</span>
      <button type="button" class="block-tool-btn" data-blk-move="-1" title="Mover acima">↑</button>
      <button type="button" class="block-tool-btn" data-blk-move="1" title="Mover abaixo">↓</button>
      <button type="button" class="block-tool-btn ${restricted ? "is-restricted" : ""}" data-blk-vis="${esc(blk.id)}" title="${restricted ? "Bloco/Seção restrito (clique para alternar)" : "Visível (clique para ocultar dos jogadores)"}">${restricted ? ICONS.lock() : ICONS.eye()}</button>
      <button type="button" class="block-tool-btn" data-blk-del="${esc(blk.id)}" title="Excluir bloco">×</button>
    </div>
  ` : "";
  const splitAttr = typeof blk._splitChunkIdx === "number" ? `data-split-chunk="${blk._splitChunkIdx}"` : "";
  return `<div class="prose-block ${canInline ? "is-inline-editable" : ""} ${secInheritedCls}" data-block-id="${esc(blk.id || "")}" ${splitAttr} ${gm && blk.id ? 'draggable="true"' : ""} ${canInline ? 'title="Clique para editar · Arraste para reordenar"' : ""}>${hoverBar}${tag}${html}</div>`;
}

function renderInlineQuickAdd(sec, gm, isEmpty = false) {
  if (!gm || !sec || sec.kind !== "blocks") return "";
  return `
    <div class="inline-quick-add ${isEmpty ? "is-empty-canvas" : ""}" data-sec-id="${esc(sec.id)}" data-insert-after="${esc(sec.insertAfterBlockId || "")}">
      Clique aqui para escrever, ou digite / para comandos...
    </div>
  `;
}

function renderSecVisControl(sec) {
  if (!sec || !isGm()) return "";
  let targetKey = "";
  if (sec.kind === "gallery") targetKey = "gallery";
  else if (sec.headingBlockId) targetKey = `heading:${sec.headingBlockId}`;
  else if (sec.id === "sec-0") targetKey = "intro";
  else return "";

  const rule = sec.visibility || { mode: "inherit", allowUsers: [] };
  const restricted = isRestrictedVis(rule);
  const lbl = restricted ? visLabel(rule).text : "Visível";
  return `
    <div class="vis-control" data-unrel="1">
      <button type="button" class="vis-pill ${restricted ? "pill-gm" : "pill-all"}" data-sec-vis-toggle="${esc(targetKey)}" title="Ligar/desligar visibilidade desta seção inteira">
        ${restricted ? ICONS.lock() : ICONS.eye()}<span>${esc(lbl)}</span>
      </button>
      <button type="button" class="vis-gear" data-sec-vis-modal="${esc(targetKey)}" title="Permissões detalhadas desta seção">${ICONS.sliders()}</button>
    </div>
  `;
}

function collectLinkedPages(p, db) {
  const seen = new Set([p.id]);
  const out = [];
  const addId = (id) => {
    if (seen.has(id)) return;
    const target = pageIndexById(id);
    if (target) {
      seen.add(id);
      out.push(target);
    }
  };
  const fields = db?.fields || [];
  fields.filter((f) => f.type === "relation").forEach((f) => {
    const ids = Array.isArray(p.properties?.[f.key]) ? p.properties[f.key] : [];
    ids.forEach(addId);
  });
  const tiers = Array.isArray(p.layoutData?.tiers) ? p.layoutData.tiers : [];
  tiers.forEach((t) => {
    (Array.isArray(t.linkedPageIds) ? t.linkedPageIds : []).forEach(addId);
  });
  return out;
}

function renderBookConnections(linkedPages) {
  if (!linkedPages.length) return "";
  return `
    <div class="info-section" style="margin-top:16px">
      <div class="info-head">${ICONS.users()}<span>CONEXÕES &amp; NOTAS VINCULADAS</span></div>
      <div class="conn-notes-list">
        ${linkedPages.map((lp) => `
          <button type="button" class="conn-note-card" data-page="${esc(lp.id)}">
            <div class="conn-note-thumb">
              ${lp.coverImage
                ? `<img src="${esc(lp.coverImage)}" alt="${esc(lp.title)}" style="${focusImgStyle(lp)}" loading="lazy" />`
                : dbSvg(lp.dbId)}
            </div>
            <div style="min-width:0">
              <span class="conn-note-name">${esc(lp.title)}</span>
              <span class="conn-note-quote">${esc(lp.summary ? lp.summary : `${dbById(lp.dbId)?.name || "Registro"} · Ver ficha`)}</span>
            </div>
          </button>
        `).join("")}
      </div>
    </div>
  `;
}

function renderEmptyLore(gm) {
  if (gm) return "";
  return `<p style="font-style:italic;opacity:0.65;margin:4px 0">Sem anotações ainda.</p>`;
}

function renderFichaRowsHtml(p, db, gm, variant = "dossier") {
  const nonImgFields = (db?.fields || []).filter((f) => f.type !== "image" && (gm || !f.gmOnly));
  const visibleFields = gm && state.showEmptyProps
    ? nonImgFields
    : nonImgFields.filter((f) => hasFilledReaderProp(f, p.properties?.[f.key]));
  const hiddenEmptyCount = nonImgFields.filter((f) => !hasFilledReaderProp(f, p.properties?.[f.key])).length;

  const rowCls = variant === "infobox" ? "infobox-row" : "dossier-row";
  const keyCls = variant === "infobox" ? "infobox-key" : "dossier-key";
  const valCls = variant === "infobox" ? "infobox-val" : "dossier-val";

  const rowsHtml = visibleFields.map((f) => {
    const val = p.properties?.[f.key];
    const hasVal = hasFilledReaderProp(f, val);
    const propVis = f.gmOnly ? { mode: "gm", allowUsers: [] } : p.hiddenProperties?.[f.key];
    const pvBadge = f.gmOnly ? { text: "Só Mestre" } : visLabel(propVis || { mode: "all" });
    const restricted = gm && (f.gmOnly || isRestrictedVis(propVis));

    let valHtml = "";
    if (f.type === "relation" && gm) {
      const ids = Array.isArray(val) ? val : [];
      const chipsHtml = ids.map((id) => {
        const target = pageIndexById(id);
        if (!target) return "";
        const tiers = Array.isArray(target.cityTiers) ? target.cityTiers : [];
        const curTier = tiers.length
          ? (tiers.find((t) => Array.isArray(t.linkedPageIds) && t.linkedPageIds.includes(p.id))?.level || "")
          : "";
        const tierSelectHtml = tiers.length ? `
          <select class="inline-tier-select ${curTier ? "has-tier" : ""}" data-tier-city="${esc(target.id)}" data-tier-page="${esc(p.id)}" data-prev-tier="${esc(curTier)}" title="Vincular ao piso de ${esc(target.title)}">
            <option value="">Sem piso</option>
            ${tiers.map((t) => `<option value="${esc(t.level)}" ${curTier === t.level ? "selected" : ""}>${esc(t.level)}</option>`).join("")}
          </select>
        ` : "";
        return `
          <span class="prop-chip-wrap">
            <span class="chip" data-page="${esc(id)}">${dbSvg(target.dbId)}<span>${esc(target.title)}</span></span>
            <button type="button" class="prop-chip-x" data-prop-unrel="${esc(f.key)}:${esc(id)}" title="Remover vínculo">×</button>
            ${tierSelectHtml}
          </span>
        `;
      }).filter(Boolean).join("");
      const candidates = state.pages.filter((x) => x.dbId === f.targetDb && !ids.includes(x.id));
      const addSelect = candidates.length ? `
        <select class="inline-prop-rel-add" data-prop-rel-key="${esc(f.key)}" title="Vincular ${esc(f.key)}">
          <option value="">+ Vincular...</option>
          ${candidates.map((c) => `<option value="${esc(c.id)}">${esc(c.title)}</option>`).join("")}
        </select>
      ` : (!chipsHtml ? `<span class="prop-empty-hint">Sem itens disponíveis</span>` : "");
      valHtml = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:4px">${chipsHtml}${addSelect}</div>`;
    } else {
      valHtml = hasVal
        ? renderReaderPropValue(f, val)
        : (gm ? `<span class="prop-empty-hint">+ Definir...</span>` : "—");
    }

    return `
      <div class="${rowCls} ${gm ? "is-prop-editable" : ""}" data-prop-key="${esc(f.key)}">
        <div class="prop-row-head">
          <div class="${keyCls}">
            <span>${esc(f.key)}</span>
            ${restricted ? `<span style="color:var(--rubric)"> ${ICONS.lock()} ${esc(pvBadge.text)}</span>` : ""}
          </div>
          ${gm ? `
            <div class="prop-row-tools">
              ${!f.gmOnly ? `<button type="button" class="block-tool-btn ${restricted ? "is-restricted" : ""}" data-prop-vis="${esc(f.key)}" title="${restricted ? "Restrito (clique para liberar)" : "Visível (clique para ocultar)"}">${restricted ? ICONS.lock() : ICONS.eye()}</button>` : ""}
              ${f.type !== "relation" ? `<button type="button" class="block-tool-btn" data-prop-edit="${esc(f.key)}" title="Editar ${esc(f.key)}">✎</button>` : ""}
            </div>
          ` : ""}
        </div>
        <div class="${valCls}" ${gm && f.type !== "relation" ? `data-prop-val="${esc(f.key)}"` : ""}>${valHtml}</div>
      </div>
    `;
  }).join("");

  return { rowsHtml, hiddenEmptyCount, hasAnyVisible: visibleFields.length > 0 };
}

function renderTierLinksGroupedHtml(linkedPageIds) {
  const links = (linkedPageIds || []).map((id) => pageIndexById(id)).filter(Boolean);
  if (!links.length) return "";
  const grouped = new Map();
  for (const lp of links) {
    const k = lp.dbId || "outros";
    if (!grouped.has(k)) grouped.set(k, []);
    grouped.get(k).push(lp);
  }
  const order = ["personagens", "faccoes", "estabelecimentos", "locais-regioes"];
  const keys = Array.from(grouped.keys()).sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia === -1 && ib === -1) return 0;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });
  return `
    <div class="tier-link-groups">
      ${keys.map((dbId) => {
        const items = grouped.get(dbId) || [];
        const label = dbById(dbId)?.name || "Registros";
        return `
          <div class="tier-link-group">
            <div class="tier-link-group-lbl">${esc(label)}</div>
            <div class="tier-link-group-chips">
              ${items.map((lp) => `<span class="chip" data-page="${esc(lp.id)}">${dbSvg(lp.dbId)}<span>${esc(lp.title)}</span></span>`).join("")}
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;
}

function buildPageReaderParts(p, db, requestedSpreadIdx = state.pageSpreadIdx || 0) {
  const gm = isGm();
  const fields = db?.fields || [];
  const ld = p.layoutData || {};
  const layout = p.layout || "default";

  const siblings = state.pages.filter((x) => x.dbId === p.dbId);
  const posIdx = Math.max(0, siblings.findIndex((x) => x.id === p.id));
  const folioNo = String(posIdx + 1).padStart(2, "0");

  const portrait = getPagePortrait(p, db);
  const portraitUrl = portrait.url;
  const { sections, spreads } = buildBookSpreads(p, db, portrait.blockIdUsed);
  const spreadIdx = Math.min(Math.max(0, requestedSpreadIdx), spreads.length - 1);
  const activeSpread = spreads[spreadIdx];
  const activeSet = new Set(activeSpread?.secIndices || []);

  const filledFields = fields.filter((f) => hasFilledReaderProp(f, p.properties?.[f.key]));
  const statusVal = p.properties?.Status;
  const subTitle = ld.epithet || ld.subtitle || p.properties?.Título || p.properties?.Tipo || "";
  const epigraphText = ld.epigraph || p.properties?.Descrição || "";

  let stampText = "";
  let stampCls = "";
  if (statusVal) {
    stampText = String(statusVal).toUpperCase();
    const sc = statusClass(statusVal);
    if (sc === "status-alive") stampCls = "ok";
    else if (sc === "status-missing") stampCls = "warn";
  } else if (gm && p.visibility?.mode === "gm") {
    stampText = "CONFIDENCIAL · MESTRE";
  }

  const linkedPages = collectLinkedPages(p, db);
  const hasPrev = spreadIdx > 0 || posIdx > 0;
  const hasNext = spreadIdx < spreads.length - 1 || (posIdx >= 0 && posIdx < siblings.length - 1);

  const renderCitadelHtml = (tiersOverride = null) => {
    const allTiers = Array.isArray(ld.tiers) ? ld.tiers : [];
    const tiers = Array.isArray(tiersOverride) ? tiersOverride : allTiers;
    const pop = p.properties?.["População (estimativa)"];
    return `
      <div class="citadel-stats" style="margin-top:8px">
        <div class="citadel-stat-box"><div class="citadel-stat-lbl">População</div><div class="citadel-stat-val">${pop ? Number(pop).toLocaleString("pt-BR") : "Desconhecida"}</div></div>
        <div class="citadel-stat-box"><div class="citadel-stat-lbl">Pisos</div><div class="citadel-stat-val">${allTiers.length || "Em definição"}</div></div>
      </div>
      ${tiers.length ? `
        <div class="tier-stack" style="margin-top:10px">
          ${tiers.map((t) => {
            const tv = visLabel(t.visibility);
            const links = (t.linkedPageIds || []).map((id) => pageIndexById(id)).filter(Boolean);
            return `
              <div class="tier-plate">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                  <span class="tier-level-badge">${esc(t.level || "Piso")}</span>
                  ${gm && isRestrictedVis(t.visibility) ? `<span class="secret-tag">${ICONS.lock()} ${esc(tv.text)}</span>` : ""}
                </div>
                <h4>${esc(t.name || "Sem nome")}</h4>
                ${t.summary ? `<p>${esc(t.summary)}</p>` : ""}
                ${renderTierLinksGroupedHtml(t.linkedPageIds)}
              </div>
            `;
          }).join("")}
        </div>
      ` : ""}
    `;
  };

  const renderDistrictHtml = (specsOverride = null) => {
    const specs = Array.isArray(specsOverride) ? specsOverride : (Array.isArray(ld.specs) ? ld.specs : []);
    return `
      <div class="locale-badges-bar" style="margin-top:8px;margin-bottom:8px">
        ${ld.parentRegion ? `<span class="pill">${ICONS.castle()}<span>${esc(ld.parentRegion)}</span></span>` : ""}
        ${ld.floorOrZone ? `<span class="pill pill-players">${ICONS.layers()}<span>${esc(ld.floorOrZone)}</span></span>` : ""}
        ${ld.dangerLevel ? `<span class="danger-badge ${dangerClass(ld.dangerLevel)}">Perigo: ${esc(ld.dangerLevel)}</span>` : ""}
      </div>
      ${specs.length ? `
        <div class="spec-ledger" style="margin-top:8px">
          ${specs.map((s) => {
            const sv = visLabel(s.visibility);
            return `
              <div class="spec-entry">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                  <div class="spec-entry-lbl">${esc(s.label || "Detalhe")}</div>
                  ${gm && isRestrictedVis(s.visibility) ? `<span class="secret-tag">${ICONS.lock()} ${esc(sv.text)}</span>` : ""}
                </div>
                <div class="spec-entry-val">${esc(s.value || "—")}</div>
              </div>
            `;
          }).join("")}
        </div>
      ` : ""}
    `;
  };

  const headingSecIds = sections.filter((s) => s.kind === "blocks" && s.headingBlockId).map((s) => s.headingBlockId);

  const renderSecBanner = (sec, labelOverride = "", extraToolHtml = "") => {
    const editableHeading = gm && sec.headingBlockId && !labelOverride;
    const text = labelOverride || sec.label;
    const restricted = gm && isRestrictedVis(sec.visibility);
    const headIdx = sec.headingBlockId ? headingSecIds.indexOf(sec.headingBlockId) : -1;
    const canReorder = gm && !labelOverride && headIdx >= 0 && headingSecIds.length >= 2;
    return `
      <div class="story-section-banner ${editableHeading ? "is-inline-editable" : ""} ${restricted ? "is-sec-restricted" : ""}" ${editableHeading ? `data-heading-block-id="${esc(sec.headingBlockId)}" title="Clique no título para renomear seção"` : ""}>
        <span class="sec-banner-main">
          ${ICONS.scroll()}
          <span class="sec-banner-text">${esc(text.toUpperCase())}</span>
        </span>
        ${gm ? `
          <span class="sec-banner-tools">
            ${extraToolHtml}
            ${!labelOverride ? `
              ${canReorder ? `
                <button type="button" class="block-tool-btn" data-sec-move="${esc(sec.headingBlockId)}:-1" ${headIdx <= 0 ? "disabled" : ""} title="Mover seção antes">←</button>
                <button type="button" class="block-tool-btn" data-sec-move="${esc(sec.headingBlockId)}:1" ${headIdx >= headingSecIds.length - 1 ? "disabled" : ""} title="Mover seção depois">→</button>
              ` : ""}
              ${renderSecVisControl(sec)}
            ` : ""}
          </span>
        ` : ""}
      </div>
    `;
  };

  const renderSectionBlocksBody = (sec, blocksList, showQuickAdd = true, isCont = false) => {
    if (sec.kind === "citadel") return renderCitadelHtml();
    if (sec.kind === "district") return renderDistrictHtml();
    if (sec.kind === "relationships") return renderRelationshipsMapHtml(p, gm);
    if (sec.kind === "gallery") return renderPageGalleryHtml(p, db, gm);
    const secRestricted = gm && isRestrictedVis(sec.visibility);
    const secBlocksHtml = (blocksList || [])
      .map((blk) => renderReaderBlock(blk, gm, { sectionRestricted: secRestricted }))
      .filter(Boolean)
      .join("");
    const isEmpty = !secBlocksHtml;
    const hiddenNotice = secRestricted
      ? `<div class="sec-hidden-notice">${ICONS.lock()}<span>Seção oculta dos jogadores (até o próximo H1)</span></div>`
      : "";
    return `
      ${hiddenNotice}
      <article class="wiki-article ${isCont ? "" : "illuminated-text"} ${secRestricted ? "is-sec-hidden-body" : ""}">
        ${secBlocksHtml || renderEmptyLore(gm)}
      </article>
      ${(showQuickAdd || isEmpty) ? renderInlineQuickAdd(sec, gm, isEmpty) : ""}
    `;
  };

  const renderSectionSlot = (slot) => {
    if (!slot) return "";
    if (slot.kind === "cover-section") {
      const sec = slot.section;
      return `
        ${gm ? `
          <div class="book-gm-strip">
            ${renderVisControl(p)}
            <div style="display:flex;align-items:center;gap:6px">
              ${portraitUrl ? `<button type="button" class="btn btn-sm" data-focus-page="${esc(p.id)}" title="Ajustar enquadramento da foto">${ICONS.crosshair()}<span>Foco da foto</span></button>` : ""}
              <button type="button" class="btn btn-primary btn-sm" data-action="enter-edit">${ICONS.edit()}<span>Editar página</span></button>
            </div>
          </div>
        ` : ""}
        <div class="showcase-header" style="text-align:left">
          <div class="title-with-sb">
            <h1 class="showcase-title ${gm ? "is-inline-editable" : ""}" ${gm ? 'data-inline-page-title="1" title="Clique para renomear título"' : ""}>${esc(p.title)}</h1>
            ${renderStatblockBtnHtml(p, gm)}
          </div>
          ${subTitle ? `<p class="showcase-subtitle">${esc(subTitle)}</p>` : ""}
        </div>
        ${epigraphText ? `<p class="showcase-epigraph" style="text-align:left;margin:0 0 12px">“${esc(epigraphText)}”</p>` : ""}
        ${renderSecBanner(sec)}
        ${renderSectionBlocksBody(sec, slot.blocks ?? sec.blocks, Boolean(slot.isLastChunk), false)}
      `;
    }
    if (slot.kind === "section") {
      const sec = slot.section;
      return `
        ${renderSecBanner(sec)}
        ${renderSectionBlocksBody(sec, slot.blocks ?? sec.blocks, slot.isLastChunk !== false, false)}
      `;
    }
    if (slot.kind === "section-part") {
      const sec = slot.section;
      const isStart = slot.part === "start";
      return `
        ${renderSecBanner(sec, isStart ? "" : `CONTINUAÇÃO · ${sec.label}`)}
        ${renderSectionBlocksBody(sec, slot.blocks, Boolean(slot.isLastChunk), !isStart)}
      `;
    }
    if (slot.kind === "gallery-page") {
      const sec = slot.section;
      const isStart = slot.part === "start";
      const uploadPill = gm
        ? `<label class="btn btn-sm" style="cursor:pointer;padding:2px 8px;font-size:11px;margin:0" title="Enviar novas fotos para a galeria"><input type="file" accept="image/*" multiple data-gal-upload style="display:none" />+ Foto</label>`
        : "";
      return `
        ${renderSecBanner(sec, isStart ? "" : `CONTINUAÇÃO · ${sec.label}`, uploadPill)}
        ${renderPageGalleryHtml(p, db, gm, slot.images || [], false)}
      `;
    }
    if (slot.kind === "citadel-page") {
      const sec = slot.section;
      const isStart = slot.part === "start";
      return `
        ${renderSecBanner(sec, isStart ? "" : `CONTINUAÇÃO · ${sec.label}`)}
        ${renderCitadelHtml(slot.tiers)}
      `;
    }
    if (slot.kind === "district-page") {
      const sec = slot.section;
      const isStart = slot.part === "start";
      return `
        ${renderSecBanner(sec, isStart ? "" : `CONTINUAÇÃO · ${sec.label}`)}
        ${renderDistrictHtml(slot.specs)}
      `;
    }
    if (slot.kind === "relationships-page") {
      const sec = slot.section;
      const editBtn = gm ? `<button type="button" class="btn btn-sm" style="padding:2px 8px;font-size:11px;margin:0" data-edit-relationships="1" title="Editar mapa de relacionamentos">✎ Vínculos</button>` : "";
      return `
        ${renderSecBanner(sec, "", editBtn)}
        ${renderRelationshipsMapHtml(p, gm)}
      `;
    }
    if (slot.kind === "blank-notes") {
      return `
        <div class="blank-page-notes">
          <div style="opacity:0.45">${ICONS.feather("ico-xl")}</div>
          <div>Folha em branco neste fólio nº ${folioNo}.</div>
          ${gm ? `<button type="button" class="btn btn-sm" data-action="add-section">${ICONS.plus()}<span>Adicionar seção nesta folha</span></button>` : ""}
        </div>
      `;
    }
    return "";
  };

  const focusSource = p.coverFocus ? p : (pageIndexById(p.id) || p);

  const topTabsHtml = `
    ${sections.map((sec, idx) => {
      const targetSp = spreads.findIndex((sp) => sp.secIndices.includes(idx));
      return `
        <button type="button" class="folder-tab ${activeSet.has(idx) ? "is-active" : ""}" data-spread-idx="${Math.max(0, targetSp)}" data-sec-idx="${idx}">
          <span>${esc(sec.label)}</span>
        </button>
      `;
    }).join("")}
  `;

  const slotBodyAttrs = (slot) => {
    if (!slot || !slot.section || slot.section.kind !== "blocks") return "";
    const blks = slot.blocks || [];
    const lastId = (blks.length && blks[blks.length - 1]?.id) || slot.section.headingBlockId || slot.section.insertAfterBlockId || "";
    return `data-book-sec-id="${esc(slot.section.id || "")}" data-book-last-block-id="${esc(lastId)}"`;
  };

  const leftPageHtml = `
    <div class="heavy-page-body" ${slotBodyAttrs(activeSpread.left)}>
      ${renderSectionSlot(activeSpread.left)}
    </div>

    <div class="book-page-footer">
      <button type="button" class="page-corner-btn" data-turn-page="-1" ${hasPrev ? "" : "disabled"}>‹ Folha anterior</button>
      <span>Folha ${spreadIdx + 1}/${spreads.length} · Pág. ${spreadIdx * 2 + 1} · Fólio nº ${folioNo}</span>
    </div>
  `;

  const eraPill = layout === "lore-chronicle" && ld.era
    ? `<div style="margin-top:8px"><span class="pill">${ICONS.scroll()}<span>Era: ${esc(ld.era)}</span></span></div>`
    : "";

  const ficha = renderFichaRowsHtml(p, db, gm, "dossier");

  const dossierHtml = `
    <div class="right-dossier-grid">
      <div class="info-section" style="margin-bottom:0">
        <div class="info-head ficha-head-row">
          <span style="display:inline-flex;align-items:center;gap:6px">${ICONS.feather()}<span>FICHA &amp; DADOS</span></span>
          ${gm && ficha.hiddenEmptyCount > 0 ? `
            <button type="button" class="ficha-empty-toggle" data-toggle-empty-props>${state.showEmptyProps ? "Ocultar vazios" : `+ Campos (${ficha.hiddenEmptyCount})`}</button>
          ` : ""}
        </div>
        ${ficha.hasAnyVisible ? `
          <div class="dossier-rows ${state.showEmptyProps ? "is-expanded" : ""}">${ficha.rowsHtml}</div>
        ` : `<p style="font-family:var(--font-fell);font-style:italic;color:#4f3822;margin:6px 0 0">Sem atributos preenchidos.${gm ? ' Clique em <strong>+ Campos</strong> para editar.' : ""}</p>`}
        ${eraPill}
      </div>

      ${portraitUrl ? `
        <div class="clipped-photo-card" data-lightbox-url="${esc(portraitUrl)}" data-lightbox-caption="${esc(p.title)}">
          ${PHOTO_CLIP_SVG}
          <span class="photo-tape"></span>
          <img src="${esc(portraitUrl)}" alt="${esc(p.title)}" style="${focusImgStyle(focusSource)}" />
          <div class="clipped-photo-cap">
            ${esc(p.title.toUpperCase())}<br/>CLIQUE P/ AMPLIAR
            ${gm ? `<br/><button type="button" class="btn-portrait-set" data-set-portrait="${esc(p.id)}" title="Alterar foto de perfil desta página">Trocar foto</button>` : ""}
          </div>
        </div>
      ` : `
        <div class="clipped-photo-card" style="cursor:default">
          ${PHOTO_CLIP_SVG}
          <span class="photo-tape"></span>
          <div class="clipped-crest">${dbSvg(p.dbId, "ico-xl")}</div>
          <div class="clipped-photo-cap">
            ${esc((db?.name || "REGISTRO").toUpperCase())}
            ${gm ? `<br/><button type="button" class="btn-portrait-set" data-set-portrait="${esc(p.id)}" title="Definir foto de perfil desta página">Definir foto</button>` : ""}
          </div>
        </div>
      `}
    </div>

    ${stampText ? `
      <div class="showcase-meta-row" style="justify-content:flex-start;margin:10px 0 12px">
        <div class="ink-stamp ${stampCls}">${esc(stampText)}</div>
      </div>
    ` : ""}
  `;

  const rightPageHtml = `
    <div class="heavy-page-body" ${activeSpread.right?.kind === "dossier" ? "" : slotBodyAttrs(activeSpread.right)}>
      ${activeSpread.right?.kind === "dossier" ? dossierHtml : renderSectionSlot(activeSpread.right)}
    </div>

    <div class="book-page-footer">
      <span>Pág. ${spreadIdx * 2 + 2} · Role o mouse p/ virar ↕</span>
      <button type="button" class="page-corner-btn" data-turn-page="1" ${hasNext ? "" : "disabled"}>Próxima folha ›</button>
    </div>
  `;

  return { topTabsHtml, leftPageHtml, rightPageHtml, sections, spreads, spreadIdx, activeSpread, hasPrev, hasNext };
}

function renderPageReader(p, db) {
  const parts = buildPageReaderParts(p, db, state.pageSpreadIdx || 0);
  return renderJournalShell(
    db?.sectionId || "seres-vivos",
    p.dbId,
    p.id,
    parts.topTabsHtml,
    parts.leftPageHtml,
    parts.rightPageHtml
  );
}

function renderLayoutSpecsEditor(p) {
  const layout = p.layout || "default";
  const ld = p.layoutData || {};
  if (layout === "default") return "";

  if (layout === "city-citadel") {
    const tiers = Array.isArray(ld.tiers) ? ld.tiers : [];
    return `
      <div class="editor-card">
        <h3 class="editor-sec-title">Modelo Cidade — Pisos & Distritos</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:14px">
          <div class="field" style="margin:0">
            <label>Subtítulo da Cidadela</label>
            <input class="input ld-field" data-ld-key="subtitle" value="${esc(ld.subtitle || "")}" placeholder="ex: Cidadela Vertical de Quatro Pisos" />
          </div>
          <div class="field" style="margin:0">
            <label>Epígrafe</label>
            <input class="input ld-field" data-ld-key="epigraph" value="${esc(ld.epigraph || "")}" placeholder="Frase curta de abertura..." />
          </div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:8px 0 10px">
          <strong style="font-family:var(--font-sc);font-size:14px;color:var(--rubric)">Pisos / Distritos (${tiers.length})</strong>
          <button type="button" class="btn btn-sm" id="btn-add-tier">${ICONS.plus()}<span>Adicionar Piso</span></button>
        </div>
        ${tiers.map((t, i) => {
          const linked = Array.isArray(t.linkedPageIds) ? t.linkedPageIds : [];
          const visMode = t.visibility?.mode || "all";
          return `
            <div class="tier-edit-row">
              <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
                <input class="input tier-inp" data-tier="${i}" data-tf="level" value="${esc(t.level || "")}" placeholder="ex: 4º Piso" style="width:120px" />
                <input class="input tier-inp" data-tier="${i}" data-tf="name" value="${esc(t.name || "")}" placeholder="Nome do piso / distrito" style="flex:1;min-width:160px" />
                <select class="input tier-vis" data-tier="${i}" style="width:140px">
                  <option value="all" ${visMode === "all" ? "selected" : ""}>Visível: Todos</option>
                  <option value="gm" ${visMode === "gm" ? "selected" : ""}>Só Mestre</option>
                </select>
                <button type="button" class="btn btn-sm btn-danger" data-del-tier="${i}">${ICONS.trash()}</button>
              </div>
              <textarea class="input tier-inp" data-tier="${i}" data-tf="summary" placeholder="Descrição curta deste piso..." style="min-height:54px;margin-bottom:8px">${esc(t.summary || "")}</textarea>
              <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
                ${linked.map((id) => {
                  const tp = pageIndexById(id);
                  return `<span class="chip">${esc(tp?.title || id)} <b data-tier-unlink="${i}:${esc(id)}" style="margin-left:4px;cursor:pointer">×</b></span>`;
                }).join("")}
                <select class="input tier-link-add" data-tier="${i}" style="max-width:240px;padding:4px 8px;font-size:14.5px">
                  <option value="">+ Vincular página (local/facção)...</option>
                  ${state.pages.filter((sp) => sp.id !== p.id && !linked.includes(sp.id)).map((sp) => `<option value="${esc(sp.id)}">${esc(sp.title)}</option>`).join("")}
                </select>
              </div>
            </div>
          `;
        }).join("") || `<div style="font-size:15px;color:var(--ink-muted);font-style:italic">Clique em "+ Adicionar Piso" para estruturar o 1º, 2º, 3º e 4º Piso.</div>`}
      </div>
    `;
  }

  if (layout === "location-district") {
    const specs = Array.isArray(ld.specs) ? ld.specs : [];
    return `
      <div class="editor-card">
        <h3 class="editor-sec-title">Modelo Local — Piso & Especificações</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin-bottom:12px">
          <div class="field" style="margin:0">
            <label>Cidade / Região Pai</label>
            <input class="input ld-field" data-ld-key="parentRegion" value="${esc(ld.parentRegion || "")}" placeholder="ex: Cidade Exemplo" />
          </div>
          <div class="field" style="margin:0">
            <label>Piso / Zona</label>
            <input class="input ld-field" data-ld-key="floorOrZone" value="${esc(ld.floorOrZone || "")}" placeholder="ex: 4º Piso" />
          </div>
          <div class="field" style="margin:0">
            <label>Nível de Perigo</label>
            <select class="input ld-field" data-ld-key="dangerLevel">
              <option value="">—</option>
              ${["Seguro", "Tenso", "Perigoso", "Mortal"].map((lvl) => `<option value="${lvl}" ${ld.dangerLevel === lvl ? "selected" : ""}>${lvl}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="field">
          <label>Epígrafe</label>
          <input class="input ld-field" data-ld-key="epigraph" value="${esc(ld.epigraph || "")}" placeholder="Impressão atmosférica do local..." />
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin:8px 0 10px">
          <strong style="font-family:var(--font-sc);font-size:14px;color:var(--rubric)">Especificações (${specs.length})</strong>
          <button type="button" class="btn btn-sm" id="btn-add-spec">${ICONS.plus()}<span>Adicionar Especificação</span></button>
        </div>
        ${specs.map((s, i) => {
          const visMode = s.visibility?.mode || "all";
          return `
            <div class="spec-edit-row" style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
              <input class="input spec-inp" data-spec="${i}" data-sf="label" value="${esc(s.label || "")}" placeholder="Rótulo (ex: Acesso)" style="width:170px" />
              <input class="input spec-inp" data-spec="${i}" data-sf="value" value="${esc(s.value || "")}" placeholder="Valor / Regra..." style="flex:1;min-width:180px" />
              <select class="input spec-vis" data-spec="${i}" style="width:140px">
                <option value="all" ${visMode === "all" ? "selected" : ""}>Visível: Todos</option>
                <option value="gm" ${visMode === "gm" ? "selected" : ""}>Só Mestre</option>
              </select>
              <button type="button" class="btn btn-sm btn-danger" data-del-spec="${i}">${ICONS.trash()}</button>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  if (layout === "character-dossier") {
    return `
      <div class="editor-card">
        <h3 class="editor-sec-title">Modelo Dossiê de Personagem</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">
          <div class="field" style="margin:0">
            <label>Alcunha / Epíteto</label>
            <input class="input ld-field" data-ld-key="epithet" value="${esc(ld.epithet || "")}" placeholder="ex: O Escritor Púrpura" />
          </div>
          <div class="field" style="margin:0">
            <label>Citação / Epígrafe</label>
            <input class="input ld-field" data-ld-key="epigraph" value="${esc(ld.epigraph || "")}" placeholder="Frase atribuída..." />
          </div>
        </div>
      </div>
    `;
  }

  return `
    <div class="editor-card">
      <h3 class="editor-sec-title">Modelo Crônica / Documento</h3>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px">
        <div class="field" style="margin:0">
          <label>Era / Data Histórica</label>
          <input class="input ld-field" data-ld-key="era" value="${esc(ld.era || "")}" placeholder="ex: Era da Cinza, Ano 412" />
        </div>
        <div class="field" style="margin:0">
          <label>Epígrafe</label>
          <input class="input ld-field" data-ld-key="epigraph" value="${esc(ld.epigraph || "")}" placeholder="Trecho de abertura..." />
        </div>
      </div>
    </div>
  `;
}

function renderEditorPropValue(field, val) {
  if (field.type === "select") {
    return `
      <select class="input prop-input" data-prop-key="${esc(field.key)}">
        <option value="">—</option>
        ${(field.options || []).map((o) => `<option value="${esc(o)}" ${val === o ? "selected" : ""}>${esc(o)}</option>`).join("")}
      </select>
    `;
  }
  if (field.type === "multiselect") {
    const arr = Array.isArray(val) ? val : [];
    return `
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${(field.options || []).map((o) => `
          <label class="pill" style="cursor:pointer">
            <input type="checkbox" class="prop-multi" data-prop-key="${esc(field.key)}" value="${esc(o)}" ${arr.includes(o) ? "checked" : ""} />
            ${esc(o)}
          </label>
        `).join("")}
      </div>
    `;
  }
  if (field.type === "relation") {
    const ids = Array.isArray(val) ? val : [];
    const targetPages = state.pages.filter((p) => p.dbId === field.targetDb);
    return `
      <div>
        <div>
          ${ids.map((id) => {
            const t = pageIndexById(id);
            return `<span class="chip" data-page="${esc(id)}">${esc(t?.title || id)} <b data-unrel="${esc(field.key)}:${esc(id)}" style="margin-left:4px;cursor:pointer">×</b></span>`;
          }).join("")}
        </div>
        <select class="input prop-rel-add" data-prop-key="${esc(field.key)}" style="margin-top:6px;max-width:260px;padding:5px 8px;font-size:14.5px">
          <option value="">+ Vincular...</option>
          ${targetPages.filter((tp) => !ids.includes(tp.id)).map((tp) => `<option value="${esc(tp.id)}">${esc(tp.title)}</option>`).join("")}
        </select>
      </div>
    `;
  }
  if (field.type === "image") {
    return `
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        ${val ? `<img src="${esc(val)}" style="max-height:64px;border:1px solid var(--ink-border)" />` : ""}
        <input type="file" accept="image/*" class="prop-upload" data-prop-key="${esc(field.key)}" style="font-size:13.5px" />
        ${val ? `<button type="button" class="btn btn-sm" data-clear-prop="${esc(field.key)}">Limpar</button>` : ""}
      </div>
    `;
  }
  return `<input class="input prop-input" type="${field.type === "number" ? "number" : "text"}" data-prop-key="${esc(field.key)}" value="${esc(val ?? "")}" />`;
}

function renderEditorBlock(blk, idx, total) {
  const v = visLabel(blk.visibility || { mode: "inherit" });
  let body = "";
  if (blk.type === "heading") {
    body = `
      <div style="display:flex;gap:8px">
        <select class="input blk-level" data-idx="${idx}" style="width:74px">
          <option value="1" ${blk.level === 1 ? "selected" : ""}>H1</option>
          <option value="2" ${blk.level === 2 ? "selected" : ""}>H2</option>
          <option value="3" ${blk.level === 3 ? "selected" : ""}>H3</option>
        </select>
        <input class="input blk-text" data-idx="${idx}" value="${esc(blk.text || "")}" style="font-family:var(--font-sc)" />
      </div>`;
  } else if (blk.type === "paragraph") {
    body = `<textarea class="input blk-text" data-idx="${idx}" placeholder="Escreva o texto...">${esc(blk.text || "")}</textarea>`;
  } else if (blk.type === "callout") {
    body = `
      <div class="callout" style="margin:0">
        <textarea class="input blk-text" data-idx="${idx}" placeholder="Nota / Citação em pergaminho...">${esc(blk.text || "")}</textarea>
      </div>`;
  } else if (blk.type === "list") {
    body = `<textarea class="input blk-items" data-idx="${idx}" placeholder="Um item por linha...">${esc((blk.items || []).join("\n"))}</textarea>`;
  } else if (blk.type === "price-table") {
    const pt = normalizePriceTableData({ ...blk, rows: Array.isArray(blk.rows) && blk.rows.length ? blk.rows : [{ item: "", price: "", note: "" }] });
    const rowsList = Array.isArray(blk.rows) && blk.rows.length ? blk.rows : [{ item: "", price: "", note: "" }];
    body = `
      <div class="pt-editor-block">
        <input class="input blk-pt-title" data-idx="${idx}" placeholder="Título da tabela (ex: Serviços & Preços)..." value="${esc(blk.title || "")}" style="margin-bottom:8px" />
        <div class="pt-edit-grid">
          <input class="input blk-pt-h" data-idx="${idx}" data-col="0" value="${esc(pt.headers[0])}" placeholder="Coluna 1" />
          <input class="input blk-pt-h" data-idx="${idx}" data-col="1" value="${esc(pt.headers[1])}" placeholder="Coluna 2" />
          <input class="input blk-pt-h" data-idx="${idx}" data-col="2" value="${esc(pt.headers[2])}" placeholder="Coluna 3" />
          <span></span>
          ${rowsList.map((r, rIdx) => `
            <input class="input blk-pt-item" data-idx="${idx}" data-ridx="${rIdx}" value="${esc(r.item || "")}" placeholder="Item / Serviço" />
            <input class="input blk-pt-price" data-idx="${idx}" data-ridx="${rIdx}" value="${esc(r.price || "")}" placeholder="Preço" />
            <input class="input blk-pt-note" data-idx="${idx}" data-ridx="${rIdx}" value="${esc(r.note || "")}" placeholder="Efeito / Obs." />
            <button type="button" class="btn btn-sm btn-danger" data-pt-del-row="${idx}:${rIdx}" title="Remover linha">×</button>
          `).join("")}
        </div>
        <button type="button" class="btn btn-sm" data-pt-add-row="${idx}" style="margin-top:8px">+ Linha</button>
      </div>`;
  } else if (blk.type === "image") {
    body = `
      <div>
        ${blk.url ? `<img class="block-img" style="cursor:default;max-height:280px" src="${esc(blk.url)}" />` : ""}
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
          <input type="file" accept="image/*" class="blk-upload" data-idx="${idx}" style="font-size:13.5px" />
          <input class="input blk-caption" data-idx="${idx}" placeholder="Legenda..." value="${esc(blk.caption || "")}" style="max-width:280px" />
        </div>
      </div>`;
  } else if (blk.type === "divider") {
    body = `<hr class="divider" style="margin:8px 0" />`;
  }

  return `
    <div class="block-item block-gm">
      <div class="block-controls">
        <span class="pill" style="font-size:11.5px">${esc(blk.type)}</span>
        <button type="button" class="btn btn-sm" data-vis-block="${idx}">${ICONS.eye()}<span>${esc(v.text)}</span></button>
        ${idx > 0 ? `<button type="button" class="btn btn-sm" data-move-block="${idx}:-1">↑</button>` : ""}
        ${idx < total - 1 ? `<button type="button" class="btn btn-sm" data-move-block="${idx}:1">↓</button>` : ""}
        <button type="button" class="btn btn-sm btn-danger" style="margin-left:auto" data-del-block="${idx}">${ICONS.trash()}</button>
      </div>
      ${body}
    </div>
  `;
}

function renderPageEditor(p, db) {
  const fields = db?.fields || [];
  const curLayout = p.layout || "default";

  return `
    <div class="page-wrap" style="max-width:920px">
      <div class="editor-bar">
        <span class="pill pill-players">${ICONS.edit()}<span>Modo Edição</span></span>
        ${renderVisControl(p)}
        <button type="button" class="btn btn-sm" data-action="save-page">${ICONS.save()}<span>Salvar</span></button>
        <button type="button" class="btn btn-primary btn-sm" data-action="save-view">${ICONS.check()}<span>Salvar e ver</span></button>
        <button type="button" class="btn btn-sm" data-action="exit-edit">${ICONS.eye()}<span>Voltar à leitura</span></button>
        <button type="button" class="btn btn-sm btn-danger" id="btn-del-page" style="margin-left:auto">${ICONS.trash()}<span>Excluir</span></button>
      </div>

      <div class="editor-card">
        <div style="display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:12px;align-items:end">
          <div class="field" style="margin:0">
            <label>Título do Pergaminho</label>
            <input class="input" id="page-title" value="${esc(p.title)}" style="font-family:var(--font-fell);font-size:23px" />
          </div>
          <div class="field" style="margin:0">
            <label>Modelo da Página</label>
            <select class="input" id="page-layout">
              ${PAGE_LAYOUTS.map((l) => `<option value="${l.id}" ${curLayout === l.id ? "selected" : ""}>${esc(l.name)}</option>`).join("")}
            </select>
          </div>
        </div>

        ${fields.length ? `
          <div class="props-table" style="margin-top:16px">
            ${fields.map((f) => {
              const val = p.properties?.[f.key];
              const propVis = p.hiddenProperties?.[f.key];
              const pvBadge = visLabel(propVis || { mode: "all" });
              return `
                <div class="prop-row">
                  <div class="prop-key">${esc(f.key)}</div>
                  <div class="prop-val">${renderEditorPropValue(f, val)}</div>
                  ${f.gmOnly
                    ? `<span class="pill pill-gm" title="Sempre oculto para jogadores">${ICONS.lock()}<span>Só Mestre</span></span>`
                    : `<button type="button" class="btn btn-sm" data-vis-prop="${esc(f.key)}" title="Visibilidade da propriedade">${ICONS.lock()}<span>${esc(pvBadge.text)}</span></button>`}
                </div>
              `;
            }).join("")}
          </div>
        ` : ""}
      </div>

      ${renderLayoutSpecsEditor(p)}

      <div>
        ${(p.blocks || []).map((blk, i) => renderEditorBlock(blk, i, p.blocks.length)).join("")}
      </div>

      <div class="add-block-bar">
        <span style="font-family:var(--font-sc);font-size:13px;color:var(--ink-muted)">+ Adicionar bloco:</span>
        <button type="button" class="btn btn-sm" data-add-block="heading">Título</button>
        <button type="button" class="btn btn-sm" data-add-block="paragraph">Texto</button>
        <button type="button" class="btn btn-sm" data-add-block="callout">Citação / Nota</button>
        <button type="button" class="btn btn-sm" data-add-block="list">Lista</button>
        <button type="button" class="btn btn-sm" data-add-block="price-table">Tabela de Preços</button>
        <button type="button" class="btn btn-sm" data-add-block="image">Imagem</button>
        <button type="button" class="btn btn-sm" data-add-block="divider">Divisor</button>
      </div>
    </div>
  `;
}

function renderMobilePageReader(p, db) {
  const gm = isGm();
  const fields = db?.fields || [];
  const ld = p.layoutData || {};
  const layout = p.layout || "default";
  const portrait = getPagePortrait(p, db);
  const filledFields = fields.filter((f) => hasFilledReaderProp(f, p.properties?.[f.key]));
  const subTitle = ld.epithet || ld.subtitle || p.properties?.Título || p.properties?.Tipo || "";
  const epigraphText = ld.epigraph || p.properties?.Descrição || "";
  const linkedPages = collectLinkedPages(p, db);

  let layoutSpecHtml = "";
  if (layout === "city-citadel") {
    const tiers = Array.isArray(ld.tiers) ? ld.tiers : [];
    const pop = p.properties?.["População (estimativa)"];
    const toggleKey = `${p.id}:citadel-tiers`;
    const tiersOpen = Boolean(state.sheetToggles?.[toggleKey]);
    layoutSpecHtml = `
      <div class="citadel-stats" style="margin-bottom:14px">
        <div class="citadel-stat-box"><div class="citadel-stat-lbl">População</div><div class="citadel-stat-val">${pop ? Number(pop).toLocaleString("pt-BR") : "Desconhecida"}</div></div>
        <div class="citadel-stat-box"><div class="citadel-stat-lbl">Pisos</div><div class="citadel-stat-val">${tiers.length || "Em definição"}</div></div>
      </div>
      ${tiers.length ? `
        <div class="sheet-toggle-section ${tiersOpen ? "is-open" : ""}" data-sheet-toggle-wrap="${esc(toggleKey)}">
          <button type="button" class="sheet-toggle-trigger" data-sheet-toggle="${esc(toggleKey)}" aria-expanded="${tiersOpen ? "true" : "false"}">
            <span class="sheet-toggle-left">
              ${ICONS.layers()}
              <span>Pisos &amp; Distritos</span>
              <span class="sheet-toggle-count">${tiers.length}</span>
            </span>
            <span class="sheet-toggle-chevron">${ICONS.chevronRight()}</span>
          </button>
          <div class="sheet-toggle-body" data-sheet-toggle-body="${esc(toggleKey)}" style="${tiersOpen ? "" : "height:0;opacity:0;overflow:hidden;display:none"}">
            <div class="sheet-toggle-inner">
              <div class="tier-stack">
                ${tiers.map((t) => {
                  const tv = visLabel(t.visibility);
                  const links = (t.linkedPageIds || []).map((id) => pageIndexById(id)).filter(Boolean);
                  return `
                    <div class="tier-plate">
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                        <span class="tier-level-badge">${esc(t.level || "Piso")}</span>
                        ${gm && isRestrictedVis(t.visibility) ? `<span class="secret-tag">${ICONS.lock()} ${esc(tv.text)}</span>` : ""}
                      </div>
                      <h4>${esc(t.name || "Sem nome")}</h4>
                      ${t.summary ? `<p>${esc(t.summary)}</p>` : ""}
                      ${renderTierLinksGroupedHtml(t.linkedPageIds)}
                    </div>
                  `;
                }).join("")}
              </div>
            </div>
          </div>
        </div>
      ` : ""}
    `;
  } else if (layout === "location-district") {
    const specs = Array.isArray(ld.specs) ? ld.specs : [];
    layoutSpecHtml = `
      <div class="locale-badges-bar" style="margin-bottom:12px">
        ${ld.parentRegion ? `<span class="pill">${ICONS.castle()}<span>${esc(ld.parentRegion)}</span></span>` : ""}
        ${ld.floorOrZone ? `<span class="pill pill-players">${ICONS.layers()}<span>${esc(ld.floorOrZone)}</span></span>` : ""}
        ${ld.dangerLevel ? `<span class="danger-badge ${dangerClass(ld.dangerLevel)}">Perigo: ${esc(ld.dangerLevel)}</span>` : ""}
      </div>
      ${specs.length ? `
        <div class="spec-ledger" style="margin-bottom:18px">
          ${specs.map((s) => {
            const sv = visLabel(s.visibility);
            return `
              <div class="spec-entry">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
                  <div class="spec-entry-lbl">${esc(s.label || "Detalhe")}</div>
                  ${gm && isRestrictedVis(s.visibility) ? `<span class="secret-tag">${ICONS.lock()} ${esc(sv.text)}</span>` : ""}
                </div>
                <div class="spec-entry-val">${esc(s.value || "—")}</div>
              </div>
            `;
          }).join("")}
        </div>
      ` : ""}
    `;
  }

  const storyBlocks = (p.blocks || []).filter((blk) => blk.id !== portrait.blockIdUsed);
  const sheetSections = buildPageSections(p, db, portrait.blockIdUsed).filter((s) => s.kind === "blocks");
  const blocksHtml = sheetSections.map((sec, sIdx) => {
    const secRestricted = gm && isRestrictedVis(sec.visibility);
    const inner = (sec.blocks || [])
      .map((blk) => renderReaderBlock(blk, gm, { sectionRestricted: secRestricted }))
      .filter(Boolean)
      .join("");
    if (!inner && !gm && !sec.headingBlockId) return "";
    const showBanner = Boolean(sec.headingBlockId) || sIdx > 0 || gm;
    const banner = showBanner ? `
      <div class="story-section-banner ${gm && sec.headingBlockId ? "is-inline-editable" : ""} ${secRestricted ? "is-sec-restricted" : ""}" ${gm && sec.headingBlockId ? `data-heading-block-id="${esc(sec.headingBlockId)}" title="Clique no título para renomear seção"` : ""}>
        <span class="sec-banner-main">${ICONS.scroll()}<span class="sec-banner-text">${esc(sec.label)}</span></span>
        ${gm ? `<span class="sec-banner-tools">${renderSecVisControl(sec)}</span>` : ""}
      </div>
    ` : "";
    const notice = secRestricted ? `<div class="sec-hidden-notice">${ICONS.lock()}<span>Seção oculta dos jogadores (até o próximo H1)</span></div>` : "";
    return `
      <div style="margin-bottom:14px">
        ${banner}
        ${notice}
        <div class="${secRestricted ? "is-sec-hidden-body" : ""}">
          ${inner || (gm && sec.headingBlockId ? renderInlineQuickAdd(sec, gm, true) : "")}
        </div>
      </div>
    `;
  }).filter(Boolean).join("");
  const statusVal = p.properties?.Status;
  const ficha = renderFichaRowsHtml(p, db, gm, "infobox");

  return `
    <div class="page-wrap">
      <section class="folio-sheet reader-hero">
        <div class="reader-hero-top">
          <div class="reader-title-row">
            <div class="medallion medallion-lg">${dbSvg(p.dbId, "ico-xl")}</div>
            <div style="min-width:0">
              <div class="frontispiece-eyebrow" style="margin-bottom:2px">${esc((db?.name || "FÓLIO").toUpperCase())}</div>
              <div class="title-with-sb">
                <h1 class="hero-title ${gm ? "is-inline-editable" : ""}" ${gm ? 'data-inline-page-title="1" title="Clique para renomear título"' : ""} style="font-size:clamp(22px,4vw,32px);margin-bottom:2px">${esc(p.title)}</h1>
                ${renderStatblockBtnHtml(p, gm)}
              </div>
              ${subTitle ? `<div style="font-family:var(--font-fell);font-style:italic;font-size:17px;color:var(--rubric)">${esc(subTitle)}</div>` : ""}
            </div>
          </div>
          <div class="reader-badges" style="margin-top:0">
            ${statusVal ? `<span class="status-badge ${statusClass(statusVal)}">${esc(statusVal)}</span>` : ""}
            ${layout === "lore-chronicle" && ld.era ? `<span class="pill">${ICONS.scroll()}<span>${esc(ld.era)}</span></span>` : ""}
          </div>
        </div>
        ${epigraphText ? `<p class="reader-epigraph">“${esc(epigraphText)}”</p>` : ""}
      </section>

      <div class="wiki-grid">
        <article class="folio-sheet article-sheet">
          ${layoutSpecHtml}
          <div class="wiki-article illuminated-text">
            ${blocksHtml || renderEmptyLore(gm)}
          </div>
          ${gm ? `
            ${renderInlineQuickAdd({ id: "sec-sheet-end", kind: "blocks", insertAfterBlockId: storyBlocks.length ? storyBlocks[storyBlocks.length - 1].id : "" }, true, !blocksHtml)}
            <div style="margin-top:10px;display:flex;justify-content:flex-end">
              <button type="button" class="btn btn-sm" data-action="add-section">${ICONS.plus()}<span>Nova seção</span></button>
            </div>
          ` : ""}
          ${(p.dbId === "personagens" && (gm || (Array.isArray(ld.relationships) && ld.relationships.length > 0))) ? `
            <div style="margin-top:22px">
              <div class="story-section-banner">
                <span class="sec-banner-main">${ICONS.users()}<span class="sec-banner-text">Relacionamentos</span></span>
                ${gm ? `<span class="sec-banner-tools"><button type="button" class="btn btn-sm" style="padding:2px 8px;font-size:11px;margin:0" data-edit-relationships="1" title="Editar mapa de relacionamentos">✎ Vínculos</button></span>` : ""}
              </div>
              ${renderRelationshipsMapHtml(p, gm)}
            </div>
          ` : ""}
          ${(gm || (!ld.galleryHidden && collectPageGalleryImages(p, db).length > 0)) ? `
            <div style="margin-top:22px">
              <div class="story-section-banner ${gm && isRestrictedVis(ld.galleryVisibility) ? "is-sec-restricted" : ""}">
                <span class="sec-banner-main">${ICONS.layers()}<span class="sec-banner-text">Galeria</span></span>
                ${gm ? `<span class="sec-banner-tools">${renderSecVisControl({ kind: "gallery", visibility: ld.galleryVisibility || { mode: "inherit", allowUsers: [] } })}</span>` : ""}
              </div>
              ${renderPageGalleryHtml(p, db, gm)}
            </div>
          ` : ""}
        </article>

        ${(portrait.url || gm || ficha.hasAnyVisible || (gm && ficha.hiddenEmptyCount > 0)) ? `
          <aside class="infobox">
            ${portrait.url ? `
              <div class="infobox-portrait" data-lightbox-url="${esc(portrait.url)}" data-lightbox-caption="${esc(p.title)}">
                <img src="${esc(portrait.url)}" alt="${esc(p.title)}" style="${focusImgStyle(p.coverFocus ? p : pageIndexById(p.id))}" />
                ${gm ? `<button type="button" class="tile-focus-btn" data-focus-page="${esc(p.id)}" title="Ajustar foco da imagem">${ICONS.crosshair()}</button>` : ""}
                ${gm ? `<div style="text-align:center;padding-top:4px"><button type="button" class="btn-portrait-set" data-set-portrait="${esc(p.id)}" title="Alterar foto de perfil desta página">Trocar foto</button></div>` : ""}
              </div>
            ` : (gm ? `
              <div class="infobox-portrait" style="cursor:default;text-align:center;padding:12px 6px">
                <button type="button" class="btn-portrait-set" style="margin-top:0" data-set-portrait="${esc(p.id)}" title="Definir foto de perfil desta página">Definir foto</button>
              </div>
            ` : "")}
            <div class="infobox-head ficha-head-row">
              <span>FICHA &amp; DADOS</span>
              ${gm && ficha.hiddenEmptyCount > 0 ? `
                <button type="button" class="ficha-empty-toggle" data-toggle-empty-props>${state.showEmptyProps ? "Ocultar vazios" : `+ Campos (${ficha.hiddenEmptyCount})`}</button>
              ` : ""}
            </div>
            <div class="infobox-rows">
              ${ficha.rowsHtml || `<div style="padding:10px 0;font-style:italic;color:var(--ink-muted)">Sem atributos preenchidos.</div>`}
            </div>
          </aside>
        ` : ""}
      </div>
    </div>
  `;
}

function renderPage() {
  const p = state.currentPage;
  if (!p) return "";
  const db = dbById(p.dbId);
  if (isGmEditMode()) return renderPageEditor(p, db);
  return state.pageViewMode === "sheet" ? renderMobilePageReader(p, db) : renderPageReader(p, db);
}

function renderUsers() {
  return `
    <div class="page-wrap" style="max-width:900px">
      <div class="folio-sheet db-header">
        <div class="db-header-left">
          <div class="medallion medallion-lg">${ICONS.users("ico-xl")}</div>
          <div>
            <h1 class="hero-title" style="font-size:26px;margin-bottom:4px">Jogadores da Mesa</h1>
            <p class="frontispiece-epigraph" style="margin:0;text-align:left;font-size:16px">Controle quem pode abrir cada segredo, piso, personagem ou crônica.</p>
          </div>
        </div>
      </div>

      <form id="new-user-form" class="editor-card">
        <h3 class="editor-sec-title">+ Novo Jogador</h3>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(165px,1fr));gap:10px">
          <input class="input" name="username" placeholder="usuario (min 3)" required />
          <input class="input" name="displayName" placeholder="Nome na mesa" required />
          <input class="input" type="password" name="password" placeholder="Senha (min 4)" required />
          <button class="btn btn-primary" style="justify-content:center" type="submit">Criar Jogador</button>
        </div>
      </form>

      <div class="table-wrap">
        <table class="notion-table">
          <thead><tr><th>Nome</th><th>Usuário</th><th>Status</th><th>Ações</th></tr></thead>
          <tbody>
            ${state.players.map((pl) => `
              <tr>
                <td><strong>${esc(pl.displayName)}</strong></td>
                <td style="color:var(--ink-muted)">${esc(pl.username)}</td>
                <td><span class="pill ${pl.active ? "pill-all" : "pill-gm"}">${pl.active ? "Ativo" : "Bloqueado"}</span></td>
                <td style="display:flex;gap:6px;flex-wrap:wrap">
                  <button type="button" class="btn btn-sm" data-toggle-user="${esc(pl.id)}">${pl.active ? "Bloquear" : "Ativar"}</button>
                  <button type="button" class="btn btn-sm" data-pass-user="${esc(pl.id)}">Trocar senha</button>
                  <button type="button" class="btn btn-sm btn-danger" data-del-user="${esc(pl.id)}">Excluir</button>
                </td>
              </tr>
            `).join("") || `<tr><td colspan="4" style="color:var(--ink-muted)">Nenhum jogador cadastrado ainda.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderModal() {
  if (!state.modal) return "";
  const { title, rule, allowInherit } = state.modal;
  const allowSet = new Set(rule?.allowUsers || []);
  return `
    <div class="modal-backdrop" id="modal-bg">
      <div class="modal">
        <h3>${esc(title)}</h3>
        <div class="field">
          <label>Quem pode ver?</label>
          <select class="input" id="vis-mode">
            ${allowInherit ? `<option value="inherit" ${rule.mode === "inherit" ? "selected" : ""}>Herdar da página</option>` : ""}
            <option value="all" ${rule.mode === "all" ? "selected" : ""}>Todos os jogadores</option>
            <option value="gm" ${rule.mode === "gm" ? "selected" : ""}>Oculto (Só Mestre)</option>
            <option value="players" ${rule.mode === "players" ? "selected" : ""}>Jogadores específicos</option>
          </select>
        </div>
        <div id="vis-players-wrap" style="${rule.mode === "players" ? "" : "display:none"}">
          <label style="font-family:var(--font-sc);font-size:12.5px;color:var(--ink-muted)">Selecione os jogadores autorizados:</label>
          <div class="check-list">
            ${state.players.map((pl) => `
              <label class="check-item">
                <input type="checkbox" class="vis-user-cb" value="${esc(pl.id)}" ${allowSet.has(pl.id) ? "checked" : ""} />
                <span>${esc(pl.displayName)} (${esc(pl.username)})</span>
              </label>
            `).join("") || `<span style="font-size:14.5px;color:var(--ink-muted)">Crie jogadores primeiro em Jogadores.</span>`}
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn" id="modal-cancel">Cancelar</button>
          <button type="button" class="btn btn-primary" id="modal-apply">Aplicar</button>
        </div>
      </div>
    </div>
  `;
}

function renderFocusModal() {
  const fm = state.focusModal;
  if (!fm) return "";
  const pos = `${fm.x}% ${fm.y}%`;
  return `
    <div class="modal-backdrop" id="focus-bg">
      <div class="focus-modal">
        <div class="focus-modal-head">
          <h3>${ICONS.crosshair()}<span>FOCO DA IMAGEM · ${esc(fm.title)}</span></h3>
          <button type="button" class="btn btn-oak btn-sm" id="focus-reset">Padrão (50/20)</button>
        </div>
        <div class="focus-stage-wrap">
          <div class="focus-stage" id="focus-stage">
            <img src="${esc(fm.url)}" alt="${esc(fm.title)}" />
            <div class="focus-crosshair" id="focus-crosshair" style="left:${fm.x}%;top:${fm.y}%"></div>
          </div>
        </div>
        <div class="focus-previews">
          ${fm.kind === "gallery" ? `
            <div class="focus-preview-card">
              <div class="focus-preview-box is-sheet"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>GALERIA (4:5)</span>
            </div>
            <div class="focus-preview-card">
              <div class="focus-preview-box is-book-gal"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>LIVRO (4:3)</span>
            </div>
          ` : `
            <div class="focus-preview-card">
              <div class="focus-preview-box is-tray"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>BANDEJA</span>
            </div>
            <div class="focus-preview-card">
              <div class="focus-preview-box is-gal"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>GALERIA</span>
            </div>
            <div class="focus-preview-card">
              <div class="focus-preview-box is-book"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>LIVRO (3:4)</span>
            </div>
            <div class="focus-preview-card">
              <div class="focus-preview-box is-sheet"><img class="focus-live-img" src="${esc(fm.url)}" style="object-position:${pos}" alt="" /></div>
              <span>FICHA (4:5)</span>
            </div>
          `}
        </div>
        <div class="focus-sliders">
          <div class="focus-slider-grp">
            <label><span>Horizontal (X)</span><span id="focus-x-lbl">${fm.x}%</span></label>
            <input type="range" min="0" max="100" value="${fm.x}" id="focus-x" />
          </div>
          <div class="focus-slider-grp">
            <label><span>Vertical (Y)</span><span id="focus-y-lbl">${fm.y}%</span></label>
            <input type="range" min="0" max="100" value="${fm.y}" id="focus-y" />
          </div>
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-oak btn-sm" id="focus-cancel">Cancelar</button>
          <button type="button" class="btn btn-primary btn-sm" id="focus-save">${ICONS.save()}<span>Salvar foco</span></button>
        </div>
      </div>
    </div>
  `;
}

function renderSectionModal() {
  if (!state.sectionModal) return "";
  const presets = ["História", "Aparência", "Personalidade", "Segredos", "Equipamento", "Notas de Sessão"];
  return `
    <div class="modal-backdrop" id="section-modal-bg">
      <div class="focus-modal" style="width:min(460px,94vw)">
        <div class="focus-modal-head">
          <h3>${ICONS.scroll()}<span>NOVA SEÇÃO NO TOMO</span></h3>
        </div>
        <div class="field" style="margin:0">
          <label style="color:#cbb899">Nome da seção</label>
          <input class="input" id="new-section-title" placeholder="Ex: História, Segredos, Equipamento..." style="background:#0d0906;border-color:#594025;color:#efe4cf" />
        </div>
        <div class="section-preset-chips">
          ${presets.map((name) => `<button type="button" class="section-preset-chip" data-section-preset="${esc(name)}">${esc(name)}</button>`).join("")}
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
          <button type="button" class="btn btn-oak btn-sm" id="section-cancel-btn">Cancelar</button>
          <button type="button" class="btn btn-primary btn-sm" id="section-create-btn">${ICONS.plus()}<span>Criar seção</span></button>
        </div>
      </div>
    </div>
  `;
}

function renderLightbox() {
  if (!state.lightbox) return "";
  return `
    <div class="lightbox-backdrop" id="lightbox-bg">
      <div class="lightbox-inner">
        <img id="lightbox-img" src="${esc(state.lightbox.url)}" alt="${esc(state.lightbox.caption || "")}" />
        ${state.lightbox.caption ? `<div class="lightbox-caption">${esc(state.lightbox.caption)}</div>` : ""}
        <div class="lightbox-controls">
          <button type="button" class="btn btn-oak btn-sm" data-lb-action="zoom-out">Zoom -</button>
          <button type="button" class="btn btn-oak btn-sm" data-lb-action="zoom-in">Zoom +</button>
          <button type="button" class="btn btn-oak btn-sm" data-lb-action="rot-left">↺</button>
          <button type="button" class="btn btn-oak btn-sm" data-lb-action="rot-right">↻</button>
          <button type="button" class="btn btn-oak btn-sm" data-lb-action="reset">1:1</button>
          <button type="button" class="btn btn-primary btn-sm" id="lightbox-close">Fechar (Esc)</button>
        </div>
      </div>
    </div>
  `;
}

function render() {
  stopHomeSparks();
  const root = $("#app");
  if (state.loading) {
    root.innerHTML = `<div class="auth-wrap"><div class="folio-sheet auth-card" style="text-align:center"><div class="auth-crest">${ICONS.sword("ico-lg")}</div><p style="margin:0">Abrindo o grimório da campanha...</p></div></div>`;
    return;
  }
  if (state.needsSetup && !state.user) {
    root.innerHTML = renderAuth();
    bindAuthEvents();
    gsapAnimate(".auth-card", { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.42, ease: "power2.out" });
    return;
  }

  if (state.view.type === "home") {
    root.innerHTML = `
      ${renderHomeStage()}
      ${renderHomeDrawer()}
      ${renderAuthModal()}
      ${renderModal()}
      ${renderFocusModal()}
      ${renderLightbox()}
      ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ""}
    `;
    bindHomeEvents();
    initHomeSparks();
    animateActiveView();
    return;
  }

  const useDesktopBook = isBookViewerActive();
  let shellHtml = "";
  if (useDesktopBook) {
    shellHtml = renderPage();
  } else {
    let body = "";
    if (state.view.type === "wiki") body = renderWikiHome();
    else if (state.view.type === "db") body = renderDb();
    else if (state.view.type === "page") body = renderPage();
    else body = renderUsers();

    const isDarkNotion = state.view.type === "db" || state.view.type === "wiki";
    shellHtml = `
      <div class="layout">
        ${renderSidebar()}
        <div class="main">
          ${renderTopbar()}
          <main class="content ${isDarkNotion ? "is-dark-notion" : ""}" id="main-content">${body}</main>
        </div>
        ${!isGmEditMode() ? renderMobileBottomNav() : ""}
      </div>
    `;
  }

  root.innerHTML = `
    ${shellHtml}
    ${renderAuthModal()}
    ${renderModal()}
    ${renderFocusModal()}
    ${renderSectionModal()}
    ${renderLightbox()}
    ${state.toast ? `<div class="toast">${esc(state.toast)}</div>` : ""}
  `;
  bindAppEvents();
  if (useDesktopBook) {
    fitBookToViewport();
    requestAnimationFrame(fitBookToViewport);
  }
  animateActiveView();
}

let homeSparksRaf = 0;
let homeSparksResizeHandler = null;

function stopHomeSparks() {
  if (homeSparksRaf) {
    cancelAnimationFrame(homeSparksRaf);
    homeSparksRaf = 0;
  }
  if (homeSparksResizeHandler) {
    window.removeEventListener("resize", homeSparksResizeHandler);
    homeSparksResizeHandler = null;
  }
}

function initHomeSparks() {
  stopHomeSparks();
  const canvas = document.getElementById("stage-sparks");
  if (!canvas) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let w = 0;
  let h = 0;
  let dpr = 1;
  const resize = () => {
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.max(1, Math.floor(w * dpr));
    canvas.height = Math.max(1, Math.floor(h * dpr));
  };
  resize();
  homeSparksResizeHandler = resize;
  window.addEventListener("resize", homeSparksResizeHandler);

  const colors = [
    "rgba(255, 214, 138,",
    "rgba(255, 162, 68,",
    "rgba(232, 92, 52,",
  ];
  const makeSpark = (initial) => {
    const lifeMax = 240 + Math.random() * 260;
    return {
      x: Math.random() * w,
      y: initial ? h * (0.18 + Math.random() * 0.82) : h * (0.58 + Math.random() * 0.44),
      r: 0.9 + Math.random() * 1.7,
      vy: -(0.16 + Math.random() * 0.34),
      vx: (Math.random() - 0.5) * 0.14,
      phase: Math.random() * Math.PI * 2,
      swayAmp: 0.08 + Math.random() * 0.18,
      swayFreq: 0.012 + Math.random() * 0.016,
      alphaMax: 0.24 + Math.random() * 0.52,
      age: initial ? Math.random() * lifeMax : 0,
      lifeMax,
      color: colors[Math.floor(Math.random() * colors.length)],
    };
  };

  const sparks = Array.from({ length: 48 }, () => makeSpark(true));
  let lastT = performance.now();

  const tick = (now) => {
    if (!document.body.contains(canvas)) {
      stopHomeSparks();
      return;
    }
    const dtScale = Math.min(2.5, Math.max(0.2, ((now - lastT) / 1000) * 60));
    lastT = now;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      s.age += dtScale;
      s.phase += s.swayFreq * dtScale;
      s.x += (s.vx + Math.sin(s.phase) * s.swayAmp) * dtScale;
      s.y += s.vy * dtScale;

      const t = s.age / s.lifeMax;
      if (t >= 1 || s.y < -12 || s.x < -20 || s.x > w + 20) {
        sparks[i] = makeSpark(false);
        continue;
      }

      const fade = t < 0.18 ? (t / 0.18) : (t > 0.72 ? Math.max(0, (1 - t) / 0.28) : 1);
      const twinkle = 0.72 + 0.28 * Math.sin(s.phase * 2.1);
      const alpha = s.alphaMax * fade * twinkle;
      if (alpha <= 0.01) continue;

      const glowR = s.r * 3.8;
      const grad = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, glowR);
      grad.addColorStop(0, `${s.color} ${(alpha * 0.95).toFixed(3)})`);
      grad.addColorStop(0.42, `${s.color} ${(alpha * 0.35).toFixed(3)})`);
      grad.addColorStop(1, `${s.color} 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(s.x, s.y, glowR, 0, Math.PI * 2);
      ctx.fill();
    }

    homeSparksRaf = requestAnimationFrame(tick);
  };

  homeSparksRaf = requestAnimationFrame(tick);
}

function bindHomeFanPhysics() {
  const cards = Array.from(document.querySelectorAll(".card-hand .tarot-card"));
  if (!cards.length || !window.gsap || window.innerWidth <= 860) return;

  const restoreFan = () => {
    cards.forEach((c, j) => {
      const b = CARD_FAN_BASE[j] || CARD_FAN_BASE[2];
      window.gsap.to(c, { x: 0, y: b.y, rotation: b.rot, scale: b.scale, zIndex: b.z, duration: 0.28, ease: "power2.out", overwrite: "auto" });
    });
  };

  cards.forEach((card, i) => {
    card.addEventListener("mouseenter", () => {
      cards.forEach((c, j) => {
        const b = CARD_FAN_BASE[j] || CARD_FAN_BASE[2];
        if (j === i) {
          window.gsap.to(c, { x: 0, y: -44, rotation: 0, scale: 1.09, zIndex: 30, duration: 0.24, ease: "power2.out", overwrite: "auto" });
        } else {
          const push = j < i ? -18 : 18;
          window.gsap.to(c, { x: push, y: b.y, rotation: b.rot, scale: b.scale, zIndex: b.z, duration: 0.24, ease: "power2.out", overwrite: "auto" });
        }
      });
    });
  });

  $(".card-hand")?.addEventListener("mouseleave", restoreFan);
}

function bindCommonEvents() {
  const toggleTheme = () => {
    state.theme = state.theme === "parchment" ? "leather" : "parchment";
    localStorage.setItem("od2_theme_v2", state.theme);
    document.body.className = state.theme;
    render();
  };
  $("#btn-theme")?.addEventListener("click", toggleTheme);
  $("#btn-home-theme")?.addEventListener("click", toggleTheme);
  $("#btn-drawer-theme")?.addEventListener("click", toggleTheme);

  $("#btn-open-auth")?.addEventListener("click", () => {
    state.authModal = true;
    state.statusMsg = "";
    render();
    $("#auth-form input[name='username']")?.focus();
  });
  $("#btn-close-auth")?.addEventListener("click", () => {
    state.authModal = false;
    state.statusMsg = "";
    render();
  });
  $("#auth-modal-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "auth-modal-bg") {
      state.authModal = false;
      state.statusMsg = "";
      render();
    }
  });
  if (state.authModal) bindAuthEvents();

  $("#btn-logout")?.addEventListener("click", async () => {
    await api("/api/auth/logout", { method: "POST" });
    state.user = null;
    state.homeDrawer = null;
    state.previewAs = "";
    state.editMode = false;
    lastAnimKey = "";
    await loadBootstrap();
    if (state.view.type === "users") {
      openHome({ historyMode: "replace" });
      return;
    }
    if (state.view.type === "page" && state.currentPage) {
      await openPage(state.currentPage.id, { historyMode: "none", silentFallbackHome: true });
      return;
    }
    render();
  });

  const handlePreviewChange = async (nextPreviewId, selectEl) => {
    if (state.pageDirty && !confirm("Descartar alterações não salvas antes de trocar de visão?")) {
      if (selectEl) selectEl.value = state.previewAs;
      return;
    }
    state.previewAs = nextPreviewId;
    state.editMode = false;
    state.pageDirty = false;
    await loadBootstrap();
    if (state.view.type === "page" && state.currentPage) {
      try {
        const { page, relMeta } = await api(`/api/pages/${encodeURIComponent(state.currentPage.id)}?previewAs=${encodeURIComponent(state.previewAs)}`);
        state.currentPage = page;
        state.relMeta = relMeta && typeof relMeta === "object" ? relMeta : {};
        updateDocumentTitle();
      } catch {
        openHome({ historyMode: "replace" });
        return;
      }
    }
    render();
  };

  $("#preview-select")?.addEventListener("change", (e) => handlePreviewChange(e.target.value, e.target));
  $("#drawer-preview-select")?.addEventListener("change", (e) => handlePreviewChange(e.target.value, e.target));

  const exitPreview = async () => {
    state.previewAs = "";
    state.editMode = false;
    await loadBootstrap();
    if (state.view.type === "page" && state.currentPage) {
      await openPage(state.currentPage.id, { historyMode: "none", silentFallbackHome: true });
    } else render();
  };
  $("#btn-exit-preview")?.addEventListener("click", exitPreview);
  $("#btn-home-exit-preview")?.addEventListener("click", exitPreview);

  document.querySelectorAll("[data-nav='home']").forEach((el) => el.addEventListener("click", openHome));
  document.querySelectorAll("[data-nav='wiki']").forEach((el) => el.addEventListener("click", openWiki));
  document.querySelectorAll("[data-nav='users']").forEach((el) => el.addEventListener("click", openUsers));
  document.querySelectorAll("[data-db]").forEach((el) => el.addEventListener("click", () => openDb(el.dataset.db)));
  document.querySelectorAll("[data-book-db]").forEach((el) => el.addEventListener("click", () => openDbInBook(el.dataset.bookDb)));
  document.querySelectorAll("[data-nav-back]").forEach((el) => el.addEventListener("click", () => goBack()));
  document.querySelectorAll("[data-open-fac-city]").forEach((el) =>
    el.addEventListener("click", () => openDb("faccoes", { keepCityId: el.dataset.openFacCity }))
  );

  document.querySelectorAll("[data-vis-toggle]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePageVisibility(btn.dataset.visToggle);
    })
  );

  document.querySelectorAll("[data-vis-modal]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pageId = btn.dataset.visModal;
      const pageObj = state.currentPage?.id === pageId ? state.currentPage : pageIndexById(pageId);
      if (!pageObj) return;
      openVisibilityModal(`Visibilidade: ${pageObj.title}`, pageObj.visibility, false, async (rule) => {
        if (isGmEditMode() && state.currentPage?.id === pageId) {
          state.currentPage.visibility = rule;
          state.pageDirty = true;
        } else {
          await patchPageVisibility(pageId, rule);
        }
      });
    })
  );

  const openFocusModal = (pageId) => {
    if (!isGm()) return;
    const item = state.currentPage?.id === pageId ? state.currentPage : pageIndexById(pageId);
    const idxEntry = pageIndexById(pageId);
    const db = item ? dbById(item.dbId) : null;
    const url = item?.coverImage || (item ? getPagePortrait(item, db).url : "") || idxEntry?.coverImage || "";
    if (!url) {
      showToast("Esta página ainda não tem foto para ajustar foco.");
      return;
    }
    const f = item?.coverFocus || idxEntry?.coverFocus || { x: 50, y: 20 };
    state.focusModal = {
      pageId,
      title: item?.title || idxEntry?.title || "Fólio",
      url,
      x: Math.min(100, Math.max(0, Math.round(Number(f.x) ?? 50))),
      y: Math.min(100, Math.max(0, Math.round(Number(f.y) ?? 20))),
    };
    render();
    gsapAnimate(".focus-modal", { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: "power2.out" });
  };
  window.__openFocusModal = openFocusModal;

  const openGalleryFocusModal = (visKey) => {
    if (!isGm() || !state.currentPage) return;
    const p = state.currentPage;
    const db = dbById(p.dbId);
    const images = collectPageGalleryImages(p, db);
    const img = images.find((it) => `${it.source}:${it.id}` === visKey);
    if (!img) return;
    if (img.source === "portrait") {
      openFocusModal(p.id);
      return;
    }
    const f = img.focus || { x: 50, y: 20 };
    state.focusModal = {
      kind: "gallery",
      pageId: p.id,
      visKey,
      source: img.source,
      itemId: img.id,
      url: img.url,
      title: img.caption || p.title || "Foto da Galeria",
      x: Math.min(100, Math.max(0, Math.round(Number(f.x) ?? 50))),
      y: Math.min(100, Math.max(0, Math.round(Number(f.y) ?? 20))),
    };
    render();
    gsapAnimate(".focus-modal", { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: "power2.out" });
  };
  window.__openGalleryFocusModal = openGalleryFocusModal;

  document.querySelectorAll("[data-focus-page]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openFocusModal(btn.dataset.focusPage);
    })
  );

  const pickAndSetPagePortrait = () => {
    if (!state.currentPage || !isGm()) return;
    const inp = document.createElement("input");
    inp.type = "file";
    inp.accept = "image/*";
    inp.addEventListener("change", async () => {
      const file = inp.files?.[0];
      if (!file) return;
      try {
        const url = await uploadImageFile(file);
        const curProps = { ...(state.currentPage.properties || {}), "Arquivos e mídia": url };
        await persistPageInline({ ...state.currentPage, properties: curProps }, { toast: "Foto de perfil atualizada!" });
      } catch (err) {
        alert(err.message);
      }
    });
    inp.click();
  };
  window.__pickAndSetPagePortrait = pickAndSetPagePortrait;

  document.querySelectorAll("[data-set-portrait]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      pickAndSetPagePortrait();
    })
  );

  const syncFocusDom = (nx, ny) => {
    if (!state.focusModal) return;
    const x = Math.min(100, Math.max(0, Math.round(nx)));
    const y = Math.min(100, Math.max(0, Math.round(ny)));
    state.focusModal.x = x;
    state.focusModal.y = y;
    const ch = $("#focus-crosshair");
    if (ch) { ch.style.left = `${x}%`; ch.style.top = `${y}%`; }
    const rx = $("#focus-x"); const ry = $("#focus-y");
    if (rx) rx.value = String(x);
    if (ry) ry.value = String(y);
    const lx = $("#focus-x-lbl"); const ly = $("#focus-y-lbl");
    if (lx) lx.textContent = `${x}%`;
    if (ly) ly.textContent = `${y}%`;
    document.querySelectorAll(".focus-live-img").forEach((im) => {
      im.style.objectPosition = `${x}% ${y}%`;
    });
  };

  const focusStage = $("#focus-stage");
  if (focusStage) {
    let draggingFocus = false;
    const applyPtr = (e) => {
      const r = focusStage.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const pctX = ((e.clientX - r.left) / r.width) * 100;
      const pctY = ((e.clientY - r.top) / r.height) * 100;
      syncFocusDom(pctX, pctY);
    };
    focusStage.addEventListener("pointerdown", (e) => {
      draggingFocus = true;
      focusStage.setPointerCapture?.(e.pointerId);
      applyPtr(e);
    });
    focusStage.addEventListener("pointermove", (e) => {
      if (draggingFocus) applyPtr(e);
    });
    focusStage.addEventListener("pointerup", () => { draggingFocus = false; });
    focusStage.addEventListener("pointercancel", () => { draggingFocus = false; });
  }
  $("#focus-x")?.addEventListener("input", (e) => syncFocusDom(e.target.value, state.focusModal?.y ?? 20));
  $("#focus-y")?.addEventListener("input", (e) => syncFocusDom(state.focusModal?.x ?? 50, e.target.value));
  $("#focus-reset")?.addEventListener("click", () => syncFocusDom(50, 20));
  $("#focus-cancel")?.addEventListener("click", () => { state.focusModal = null; render(); });
  $("#focus-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "focus-bg") {
      state.focusModal = null;
      render();
    }
  });
  $("#focus-save")?.addEventListener("click", async () => {
    if (!state.focusModal) return;
    const { kind, pageId, source, itemId, url, x, y } = state.focusModal;
    if (kind === "gallery") {
      const p = state.currentPage;
      if (!p) return;
      state.focusModal = null;
      if (source === "gallery") {
        const curGal = Array.isArray(p.layoutData?.gallery) ? p.layoutData.gallery : [];
        const nextGal = curGal.map((g) => (itemId ? g.id === itemId : g.url === url) ? { ...g, focus: { x, y } } : g);
        await persistPageInline({ ...p, layoutData: { ...(p.layoutData || {}), gallery: nextGal } }, { toast: "Foco da foto salvo!" });
      } else if (source === "block") {
        const nextBlocks = (p.blocks || []).map((b) => (itemId ? b.id === itemId : b.url === url) ? { ...b, focus: { x, y } } : b);
        await persistPageInline({ ...p, blocks: nextBlocks }, { toast: "Foco da foto salvo!" });
      }
      return;
    }
    try {
      const res = await api(`/api/pages/${encodeURIComponent(pageId)}/focus`, {
        method: "PATCH",
        body: JSON.stringify({ x, y }),
      });
      const saved = res.coverFocus || { x, y };
      const idxEntry = pageIndexById(pageId);
      if (idxEntry) idxEntry.coverFocus = saved;
      if (state.currentPage?.id === pageId) state.currentPage.coverFocus = saved;
      state.focusModal = null;
      render();
      showToast("Foco da imagem salvo!");
    } catch (err) {
      alert(err.message);
    }
  });

  const submitNewSection = async () => {
    const inp = $("#new-section-title");
    const title = inp?.value.trim();
    if (!title || !state.currentPage) return;
    const newHeading = {
      id: `blk-${Math.random().toString(36).slice(2, 8)}`,
      type: "heading",
      level: 1,
      text: title,
      visibility: { mode: "inherit", allowUsers: [] },
    };
    state.sectionModal = null;
    await persistPageBlocksInline([...(state.currentPage.blocks || []), newHeading], {
      focusHeadingBlockId: newHeading.id,
      openQuickComposer: true,
      toast: "Seção criada!",
    });
  };
  $("#section-cancel-btn")?.addEventListener("click", () => { state.sectionModal = null; render(); });
  $("#section-modal-bg")?.addEventListener("click", (e) => {
    if (e.target.id === "section-modal-bg") {
      state.sectionModal = null;
      render();
    }
  });
  document.querySelectorAll("[data-section-preset]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const inp = $("#new-section-title");
      if (inp) {
        inp.value = btn.dataset.sectionPreset || "";
        inp.focus();
      }
    })
  );
  $("#section-create-btn")?.addEventListener("click", submitNewSection);
  $("#new-section-title")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); submitNewSection(); }
  });

  document.querySelectorAll("[data-page]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-unrel], [data-vis-toggle], [data-vis-modal], [data-focus-page], [data-set-portrait]")) return;
      const targetId = el.dataset.page;
      if (!targetId) return;
      if (state.view.type === "page" && !isGmEditMode() && targetId === state.currentPage?.id) return;
      let turnDir = 0;
      if (state.view.type === "page" && !isGmEditMode() && state.currentPage) {
        if (el.classList.contains("tray-card")) {
          const sibs = state.pages.filter((x) => x.dbId === state.currentPage.dbId);
          const curIdx = sibs.findIndex((x) => x.id === state.currentPage.id);
          const nextIdx = sibs.findIndex((x) => x.id === targetId);
          turnDir = nextIdx >= 0 && curIdx >= 0 ? (nextIdx >= curIdx ? 1 : -1) : 1;
        } else if (el.classList.contains("conn-note-card") || el.classList.contains("chip") || el.classList.contains("rt-mention") || el.classList.contains("rel-node")) {
          turnDir = 1;
        }
      }
      openPage(targetId, turnDir ? { turnDir } : {});
    })
  );

  wireRelMapEvents(document);

  function computeLightboxFlipDelta(imgEl, originRect) {
    if (!imgEl || !originRect) return null;
    const prevTransform = imgEl.style.transform;
    imgEl.style.transform = "none";
    const r = imgEl.getBoundingClientRect();
    imgEl.style.transform = prevTransform;
    if (r.width < 10 || r.height < 10) return null;
    const dx = originRect.left + originRect.width / 2 - (r.left + r.width / 2);
    const dy = originRect.top + originRect.height / 2 - (r.top + r.height / 2);
    const s = Math.min(Math.max(originRect.width / r.width, 0.16), 0.92);
    return { dx, dy, scale: s };
  }

  function bindLightboxElEvents(bg) {
    if (!bg || bg.dataset.lbBound) return;
    bg.dataset.lbBound = "1";
    bg.querySelectorAll("[data-lb-action]").forEach((btn) =>
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = btn.dataset.lbAction;
        if (act === "zoom-in") state.lightboxZoom = Math.min(2.8, state.lightboxZoom + 0.25);
        else if (act === "zoom-out") state.lightboxZoom = Math.max(0.5, state.lightboxZoom - 0.25);
        else if (act === "rot-left") state.lightboxRot -= 15;
        else if (act === "rot-right") state.lightboxRot += 15;
        else if (act === "reset") { state.lightboxZoom = 1; state.lightboxRot = 0; }
        const img = $("#lightbox-img");
        if (img) {
          if (window.gsap) {
            window.gsap.to(img, { scale: state.lightboxZoom, rotation: state.lightboxRot, duration: 0.24, ease: "power2.out" });
          } else {
            img.style.transform = `scale(${state.lightboxZoom}) rotate(${state.lightboxRot}deg)`;
          }
        }
      })
    );
    bg.addEventListener("click", (e) => {
      if (e.target.id === "lightbox-bg" || e.target.id === "lightbox-close") {
        closeLightbox();
        return;
      }
      if (e.target.id === "lightbox-img") {
        if (Math.abs(state.lightboxZoom - 1) > 0.05 || state.lightboxRot !== 0) {
          state.lightboxZoom = 1;
          state.lightboxRot = 0;
          if (window.gsap) {
            window.gsap.to(e.target, { scale: 1, rotation: 0, duration: 0.28, ease: "power2.out" });
          } else {
            e.target.style.transform = "scale(1) rotate(0deg)";
          }
        } else {
          closeLightbox();
        }
      }
    });
    bg.addEventListener("wheel", (e) => {
      e.preventDefault();
      if (isLightboxClosing) return;
      const step = e.deltaY < 0 ? 0.2 : -0.2;
      state.lightboxZoom = Math.min(2.8, Math.max(0.5, Number((state.lightboxZoom + step).toFixed(2))));
      const img = $("#lightbox-img");
      if (img) {
        if (window.gsap) {
          window.gsap.to(img, { scale: state.lightboxZoom, rotation: state.lightboxRot, duration: 0.22, ease: "power2.out" });
        } else {
          img.style.transform = `scale(${state.lightboxZoom}) rotate(${state.lightboxRot}deg)`;
        }
      }
    }, { passive: false });
  }

  function openLightbox(url, caption, sourceEl) {
    if (!url || isLightboxClosing) return;
    const rectSource = sourceEl?.querySelector?.("img") || sourceEl;
    const rect = rectSource?.getBoundingClientRect ? rectSource.getBoundingClientRect() : null;
    const originRect = rect && rect.width > 0 ? {
      left: rect.left, top: rect.top, width: rect.width, height: rect.height,
    } : null;

    state.lightbox = { url, caption: caption || "", originRect };
    state.lightboxZoom = 1;
    state.lightboxRot = 0;

    $("#lightbox-bg")?.remove();
    const tpl = document.createElement("div");
    tpl.innerHTML = renderLightbox().trim();
    const mountedBg = tpl.firstElementChild;
    const host = $("#app") || document.body;
    if (mountedBg) host.appendChild(mountedBg);

    const g = window.gsap;
    const bg = $("#lightbox-bg");
    const img = $("#lightbox-img");
    if (bg) bindLightboxElEvents(bg);
    if (!g || !bg || !img) return;

    g.fromTo(bg, { opacity: 0 }, { opacity: 1, duration: 0.36, ease: "power2.out" });
    g.fromTo(
      ".lightbox-caption, .lightbox-controls",
      { opacity: 0, y: 12 },
      { opacity: 1, y: 0, delay: 0.14, duration: 0.28, ease: "power2.out" }
    );

    const runImgOpen = () => {
      const flip = computeLightboxFlipDelta(img, originRect);
      if (flip) {
        g.fromTo(
          img,
          { x: flip.dx, y: flip.dy, scale: flip.scale, rotation: 2.5, opacity: 0.35 },
          { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, duration: 0.46, ease: "power3.out" }
        );
      } else {
        g.fromTo(
          img,
          { y: 24, scale: 0.35, opacity: 0.2 },
          { y: 0, scale: 1, opacity: 1, duration: 0.44, ease: "power3.out" }
        );
      }
    };

    if (img.complete && img.naturalWidth > 0) {
      requestAnimationFrame(runImgOpen);
    } else {
      img.style.opacity = "0";
      img.addEventListener("load", () => requestAnimationFrame(runImgOpen), { once: true });
    }
  }

  function closeLightbox() {
    if (!state.lightbox || isLightboxClosing) return;
    const g = window.gsap;
    const bg = $("#lightbox-bg");
    const img = $("#lightbox-img");
    if (!g || !bg || !img) {
      state.lightbox = null;
      bg?.remove();
      return;
    }

    isLightboxClosing = true;
    const finish = () => {
      if (!isLightboxClosing) return;
      isLightboxClosing = false;
      state.lightbox = null;
      $("#lightbox-bg")?.remove();
    };
    const safety = setTimeout(finish, 600);

    g.to(".lightbox-caption, .lightbox-controls", { opacity: 0, y: 10, duration: 0.18, ease: "power2.in" });

    const originRect = state.lightbox.originRect;
    const flip = computeLightboxFlipDelta(img, originRect);
    if (flip) {
      g.to(img, {
        x: flip.dx,
        y: flip.dy,
        scale: flip.scale,
        rotation: 2.1,
        opacity: 0.15,
        duration: 0.4,
        ease: "power3.inOut",
      });
    } else {
      g.to(img, { y: 20, scale: 0.35, opacity: 0, duration: 0.34, ease: "power3.in" });
    }

    g.to(bg, {
      opacity: 0,
      duration: 0.36,
      ease: "power2.inOut",
      onComplete: () => {
        clearTimeout(safety);
        finish();
      },
    });
  }

  window.__openLightbox = openLightbox;
  window.__closeLightbox = closeLightbox;

  document.querySelectorAll("[data-lightbox-url]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (e.target.closest("[data-focus-page], [data-set-portrait]")) return;
      openLightbox(el.dataset.lightboxUrl, el.dataset.lightboxCaption || "", el);
    })
  );
  if ($("#lightbox-bg")) bindLightboxElEvents($("#lightbox-bg"));

  $("#vis-mode")?.addEventListener("change", (e) => {
    $("#vis-players-wrap").style.display = e.target.value === "players" ? "" : "none";
  });
  $("#modal-cancel")?.addEventListener("click", () => { state.modal = null; render(); });
  $("#modal-apply")?.addEventListener("click", async () => {
    const mode = $("#vis-mode").value;
    const allowUsers = mode === "players"
      ? Array.from(document.querySelectorAll(".vis-user-cb:checked")).map((c) => c.value)
      : [];
    const fn = state.modal.onSave;
    state.modal = null;
    try {
      await fn({ mode, allowUsers });
    } catch (err) {
      alert(err.message);
    }
    render();
  });
}

function bindHomeEvents() {
  bindCommonEvents();
  bindHomeFanPhysics();

  document.querySelectorAll(".tarot-card").forEach((card) =>
    card.addEventListener("click", () => {
      const action = card.dataset.cardAction;
      const target = card.dataset.cardTarget;
      if (action === "tome") {
        const preferred = {
          "seres-vivos": "personagens",
          "atlas-geografico": "reinos-cidades",
          "informacoes-mundo": "conhecimentos-mundanos",
          origem: "comunidades",
        }[target];
        const dbsInSec = (state.schema?.databases || []).filter((d) => d.sectionId === target);
        const withPages = dbsInSec.find((d) => state.pages.some((p) => p.dbId === d.id));
        const dbId = (preferred && dbById(preferred) && (state.pages.some((p) => p.dbId === preferred) || !withPages)
          ? preferred
          : (withPages || dbsInSec[0])?.id) || "";
        if (dbId) openDb(dbId);
        else openWiki();
      } else if (action === "page") {
        openPage(target);
      } else if (action === "db") {
        openDb(target);
      }
    })
  );

  document.querySelectorAll("[data-home-drawer]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const val = btn.dataset.homeDrawer;
      if (val.startsWith("tome:")) {
        state.homeDrawer = { type: "tome", sectionId: val.slice(5) };
      } else {
        state.homeDrawer = { type: val };
      }
      render();
      gsapAnimate(".tome-panel", { x: 40, opacity: 0 }, { x: 0, opacity: 1, duration: 0.28, ease: "power2.out" });
      if (val === "index") $("#drawer-search-input")?.focus();
    })
  );

  $("#btn-close-drawer")?.addEventListener("click", () => { state.homeDrawer = null; render(); });
  $("#tome-overlay")?.addEventListener("click", (e) => {
    if (e.target.id === "tome-overlay") {
      state.homeDrawer = null;
      render();
    }
  });

  $("#drawer-search-input")?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    rerenderKeepingFocus("drawer-search-input", e.target.selectionStart);
  });

  document.querySelectorAll(".home-art-upload").forEach((inp) =>
    inp.addEventListener("change", async () => {
      if (!inp.files?.[0]) return;
      try {
        const url = await uploadImageFile(inp.files[0]);
        const slot = inp.dataset.artSlot;
        const cur = getHomeAssets();
        const payload = slot === "bg"
          ? { bg: url, cards: cur.cards }
          : { bg: cur.bg, cards: { ...cur.cards, [slot]: url } };
        const res = await api("/api/schema/home-assets", { method: "PATCH", body: JSON.stringify(payload) });
        state.schema.homeAssets = res.homeAssets;
        render();
        showToast("Arte da Home atualizada!");
      } catch (err) {
        alert(err.message);
      }
    })
  );
}

function bindAuthEvents() {
  $("#auth-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = Object.fromEntries(fd.entries());
    try {
      state.statusMsg = "";
      const endpoint = state.needsSetup ? "/api/auth/setup" : "/api/auth/login";
      const data = await api(endpoint, { method: "POST", body: JSON.stringify(payload) });
      state.user = data.user;
      state.needsSetup = false;
      state.authModal = false;
      await loadBootstrap();
      if (state.view.type === "page" && state.currentPage) {
        await openPage(state.currentPage.id, { historyMode: "none" });
      } else {
        updateDocumentTitle();
        render();
      }
      showToast("Sessão iniciada!");
    } catch (err) {
      state.statusMsg = err.message;
      render();
    }
  });
}

function openVisibilityModal(title, currentRule, allowInherit, onSave) {
  state.modal = {
    title,
    rule: { mode: currentRule?.mode || (allowInherit ? "inherit" : "all"), allowUsers: [...(currentRule?.allowUsers || [])] },
    allowInherit,
    onSave,
  };
  render();
  gsapAnimate(".modal", { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: "power2.out" });
}

async function saveCurrentPage(switchToReader = false) {
  if (!state.currentPage) return;
  try {
    const { page, relMeta } = await api(`/api/pages/${encodeURIComponent(state.currentPage.id)}`, {
      method: "PUT",
      body: JSON.stringify(state.currentPage),
    });
    state.currentPage = page;
    if (relMeta && typeof relMeta === "object") state.relMeta = relMeta;
    state.pageDirty = false;
    if (switchToReader) state.editMode = false;
    await loadBootstrap();
    render();
    showToast("Alterações seladas no grimório!");
  } catch (e) {
    alert(e.message);
  }
}

async function persistPageInline(nextPage, opts = {}) {
  if (!state.currentPage || !isGm()) return;
  const pageId = state.currentPage.id;
  const prevPage = state.currentPage;
  const idxEntry = pageIndexById(pageId);
  const prevIdxSnapshot = idxEntry ? { ...idxEntry } : null;
  const prevSpreadIdx = state.pageSpreadIdx || 0;
  const leftScroll = $(".heavy-page-left")?.scrollTop || 0;
  const rightScroll = $(".heavy-page-right")?.scrollTop || 0;
  const contentScroll = $(".content")?.scrollTop || 0;

  const db = dbById(nextPage.dbId);
  const portrait = getPagePortrait(nextPage, db);
  if (!opts.fromHistory) {
    pushPageUndoSnapshot(opts.historyPrevPage || prevPage, nextPage);
  }
  state.currentPage = nextPage;
  state.pageDirty = false;
  updateDocumentTitle();
  if (idxEntry) {
    if (nextPage.title) idxEntry.title = nextPage.title;
    if (nextPage.visibility) idxEntry.visibility = nextPage.visibility;
    if (nextPage.coverFocus) idxEntry.coverFocus = nextPage.coverFocus;
    if (portrait?.url !== undefined) idxEntry.coverImage = portrait.url || "";
    if (nextPage.properties?.Status !== undefined) idxEntry.status = String(nextPage.properties.Status || "");
    if (nextPage.properties?.["Importância"] !== undefined) {
      const imp = String(nextPage.properties["Importância"] || "").trim();
      if (imp) idxEntry.gmMeta = { ...(idxEntry.gmMeta || {}), importancia: imp };
      else if (idxEntry.gmMeta) delete idxEntry.gmMeta.importancia;
    }
    const firstPara = (nextPage.blocks || []).find((b) => (b.type === "paragraph" || b.type === "callout") && b.text?.trim());
    if (firstPara) {
      idxEntry.summary = firstPara.text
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
        .trim()
        .slice(0, 140);
    }
  }

  let openSecId = "";
  let focusBlkId = opts.focusBlockId || "";
  pendingFocusBlockId = focusBlkId;
  if (state.view.type === "page") {
    const { sections, spreads } = buildBookSpreads(nextPage, db, portrait.blockIdUsed);
    const targetHid = opts.focusHeadingBlockId || opts.trackHeadingBlockId;
    if (targetHid) {
      const targetSecIdx = sections.findIndex((s) => s.headingBlockId === targetHid);
      if (targetSecIdx >= 0) {
        if (opts.openQuickComposer) {
          openSecId = sections[targetSecIdx].id;
          const lastSpIdx = spreads.findIndex((sp) =>
            (sp.left?.secIdx === targetSecIdx && sp.left?.isLastChunk !== false) ||
            (sp.right?.secIdx === targetSecIdx && sp.right?.isLastChunk !== false)
          );
          const firstSpIdx = spreads.findIndex((sp) => sp.secIndices.includes(targetSecIdx));
          const pickIdx = lastSpIdx >= 0 ? lastSpIdx : firstSpIdx;
          if (pickIdx >= 0) state.pageSpreadIdx = pickIdx;
        } else {
          const targetSpIdx = spreads.findIndex((sp) => sp.secIndices.includes(targetSecIdx));
          if (targetSpIdx >= 0) state.pageSpreadIdx = targetSpIdx;
        }
      }
    } else if (focusBlkId) {
      const targetSpIdx = spreads.findIndex((sp) => {
        return (sp.left?.blocks || []).some((b) => b.id === focusBlkId) ||
          (sp.right?.blocks || []).some((b) => b.id === focusBlkId) ||
          (sp.left?.part !== "cont" && sp.left?.section?.headingBlockId === focusBlkId) ||
          (sp.right?.part !== "cont" && sp.right?.section?.headingBlockId === focusBlkId);
      });
      if (targetSpIdx >= 0) state.pageSpreadIdx = targetSpIdx;
    } else {
      state.pageSpreadIdx = Math.min(Math.max(0, state.pageSpreadIdx || 0), Math.max(0, spreads.length - 1));
    }
  }

  activeInlineSession = null;
  pendingFocusBlockId = focusBlkId;
  render();
  pendingFocusBlockId = "";

  if ((state.pageSpreadIdx || 0) === prevSpreadIdx) {
    if ($(".heavy-page-left")) $(".heavy-page-left").scrollTop = leftScroll;
    if ($(".heavy-page-right")) $(".heavy-page-right").scrollTop = rightScroll;
    if ($(".content")) $(".content").scrollTop = contentScroll;
  }
  if (!opts.silentToast && opts.toast !== "") showToast(opts.toast || "Salvo!");
  if (focusBlkId) {
    const blkEl = document.querySelector(`.prose-block[data-block-id="${CSS.escape(focusBlkId)}"]`);
    if (blkEl) openInlineBlockEditor(blkEl, { cursorPos: opts.cursorPos ?? 0, isVirgin: Boolean(opts.isVirgin) });
  } else if (openSecId) {
    const quickEl = document.querySelector(`.inline-quick-add[data-sec-id="${CSS.escape(openSecId)}"]`);
    if (quickEl) openInlineQuickComposer(quickEl, "paragraph");
  }

  const mySeq = ++inlineSaveSeq;
  inlineSaveQueue = inlineSaveQueue.then(async () => {
    try {
      const { page, relMeta } = await api(`/api/pages/${encodeURIComponent(pageId)}`, {
        method: "PUT",
        body: JSON.stringify(nextPage),
      });
      if (mySeq === inlineSaveSeq && state.currentPage?.id === pageId && !pendingFocusBlockId) {
        const activeEditing = $(".inline-editor-box");
        if (relMeta && typeof relMeta === "object") state.relMeta = relMeta;
        if (!activeEditing) {
          state.currentPage = page;
          if (relMeta && typeof relMeta === "object" && document.querySelector(".rel-map-wrap")) {
            refreshRelMapInPlace();
          }
        }
        const curIdx = pageIndexById(pageId);
        if (curIdx) curIdx.updatedAt = page.updatedAt;
      }
    } catch (e) {
      if (mySeq === inlineSaveSeq) {
        state.currentPage = prevPage;
        if (prevIdxSnapshot) {
          const curIdx = pageIndexById(pageId);
          if (curIdx) Object.assign(curIdx, prevIdxSnapshot);
        }
        render();
        alert(e.message);
      }
    }
  });
}

function scheduleQuietBlockSave(nextPage) {
  if (!nextPage || !isGm()) return;
  state.currentPage = nextPage;
  clearTimeout(inlineDebounceTimer);
  const pageId = nextPage.id;
  const mySeq = ++inlineSaveSeq;
  inlineDebounceTimer = setTimeout(() => {
    inlineSaveQueue = inlineSaveQueue.then(async () => {
      try {
        const { page } = await api(`/api/pages/${encodeURIComponent(pageId)}`, {
          method: "PUT",
          body: JSON.stringify(nextPage),
        });
        if (mySeq === inlineSaveSeq) {
          const curIdx = pageIndexById(pageId);
          if (curIdx) curIdx.updatedAt = page.updatedAt;
        }
      } catch (e) {
        console.error(e);
      }
    });
  }, 450);
}

async function persistPageBlocksInline(nextBlocks, opts = {}) {
  if (!state.currentPage || !isGm()) return;
  clearTimeout(inlineDebounceTimer);
  await persistPageInline({ ...state.currentPage, blocks: nextBlocks }, opts);
}

let activeRtMenuEl = null;
let rtMenuCleanup = null;

function closeRtContextMenu() {
  if (typeof rtMenuCleanup === "function") {
    rtMenuCleanup();
    rtMenuCleanup = null;
  }
  if (activeRtMenuEl) {
    activeRtMenuEl.remove();
    activeRtMenuEl = null;
  }
}

function getCaretWordRangeIfCollapsed(ce) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!ce.contains(r.startContainer)) return null;
  if (!r.collapsed) return r.cloneRange();
  if (r.startContainer.nodeType !== Node.TEXT_NODE) return r.cloneRange();
  const text = r.startContainer.textContent || "";
  let s = r.startOffset;
  let e = r.startOffset;
  while (s > 0 && /\S/.test(text[s - 1])) s--;
  while (e < text.length && /\S/.test(text[e])) e++;
  const expanded = document.createRange();
  expanded.setStart(r.startContainer, s);
  expanded.setEnd(r.startContainer, e);
  return expanded;
}

function setCaretAtCharOffset(el, targetOffset) {
  if (!el) return;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
  let remaining = Math.max(0, Number(targetOffset) || 0);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.nodeType === Node.ELEMENT_NODE) {
      if (node.nodeName === "BR") {
        const r = document.createRange();
        if (remaining === 0) {
          r.setStartBefore(node);
          r.collapse(true);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(r);
          return;
        }
        remaining -= 1;
        if (remaining === 0) {
          r.setStartAfter(node);
          r.collapse(true);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(r);
          return;
        }
      }
      continue;
    }
    const mentionChip = node.parentElement?.closest?.(".rt-mention[contenteditable='false']");
    const len = node.nodeValue.length;
    if (mentionChip) {
      if (remaining < len) {
        const r = document.createRange();
        if (remaining <= len / 2) r.setStartBefore(mentionChip);
        else r.setStartAfter(mentionChip);
        r.collapse(true);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(r);
        return;
      }
      remaining -= len;
      continue;
    }
    if (remaining <= len) {
      const r = document.createRange();
      r.setStart(node, remaining);
      r.collapse(true);
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(r);
      return;
    }
    remaining -= len;
  }
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = window.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

function rangeToPlainWithBreaks(range) {
  const div = document.createElement("div");
  div.appendChild(range.cloneContents());
  div.querySelectorAll("br").forEach((br) => br.replaceWith("\n"));
  div.querySelectorAll("div,p,li").forEach((el) => {
    if (el.previousSibling) el.prepend("\n");
  });
  return (div.textContent || "").replace(/\u200B/g, "").replace(/\u00A0/g, " ");
}

function getTextBeforeCaret(ce) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount) return "";
  const r = sel.getRangeAt(0);
  if (!ce.contains(r.startContainer)) return "";
  const pre = document.createRange();
  pre.selectNodeContents(ce);
  pre.setEnd(r.startContainer, r.startOffset);
  return rangeToPlainWithBreaks(pre);
}

function getCaretPlainOffset(ce) {
  return getTextBeforeCaret(ce).length;
}

function getCePlainText(ce) {
  if (!ce) return "";
  const r = document.createRange();
  r.selectNodeContents(ce);
  return rangeToPlainWithBreaks(r);
}

function deleteCharsBeforeCaret(ce, charCount) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || charCount <= 0) return;
  const cur = sel.getRangeAt(0);
  if (!ce.contains(cur.startContainer)) return;

  const walker = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT, null);
  const segments = [];
  let total = 0;
  let reachedEnd = false;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const endPos = node === cur.startContainer ? cur.startOffset : node.nodeValue.length;
    if (endPos > 0) {
      segments.push({ node, len: endPos });
      total += endPos;
    }
    if (node === cur.startContainer) {
      reachedEnd = true;
      break;
    }
  }
  if (!reachedEnd && cur.startContainer.nodeType !== Node.TEXT_NODE) {
    // fallback via offset when caret is on element boundary
    const targetStart = Math.max(0, getCaretPlainOffset(ce) - charCount);
    const delR = document.createRange();
    let seen = 0;
    const w2 = document.createTreeWalker(ce, NodeFilter.SHOW_TEXT, null);
    while (w2.nextNode()) {
      const n = w2.currentNode;
      const nLen = n.nodeValue.length;
      if (seen + nLen >= targetStart) {
        delR.setStart(n, targetStart - seen);
        delR.setEnd(cur.startContainer, cur.startOffset);
        sel.removeAllRanges();
        sel.addRange(delR);
        document.execCommand("delete", false, null);
        return;
      }
      seen += nLen;
    }
    return;
  }

  let rem = Math.min(charCount, total);
  let startNode = cur.startContainer;
  let startOff = cur.startOffset;
  for (let i = segments.length - 1; i >= 0; i--) {
    const seg = segments[i];
    if (rem <= seg.len) {
      startNode = seg.node;
      startOff = seg.len - rem;
      rem = 0;
      break;
    }
    rem -= seg.len;
  }
  const delRange = document.createRange();
  delRange.setStart(startNode, startOff);
  delRange.setEnd(cur.startContainer, cur.startOffset);
  sel.removeAllRanges();
  sel.addRange(delRange);
  document.execCommand("delete", false, null);
}

function serializeRangeRich(range) {
  if (!range) return "";
  const div = document.createElement("div");
  div.appendChild(range.cloneContents());
  return sanitizeRichHtml(div.innerHTML);
}

function extractCeValue(ce, typeVal) {
  if (!ce) return typeVal === "list" ? [] : "";
  const cleaned = sanitizeRichHtml(ce.innerHTML);
  if (typeVal === "list") {
    if (!cleaned) return [];
    const probe = document.createElement("div");
    return cleaned
      .split(/<br\s*\/?>/i)
      .map((line) => line.replace(/^(?:<br\s*\/?>)+|(?:<br\s*\/?>)+$/gi, "").trim())
      .filter((line) => {
        if (!line) return false;
        probe.innerHTML = line;
        return probe.textContent.replace(/\u200B/g, "").trim().length > 0;
      });
  }
  const probe = document.createElement("div");
  probe.innerHTML = cleaned;
  return probe.textContent.replace(/\u200B/g, "").trim() ? cleaned : "";
}

function openRtContextMenu({ x, y, ce, onApplied }) {
  closeRtContextMenu();
  const savedRange = getCaretWordRangeIfCollapsed(ce);
  if (!savedRange) return;

  const menu = document.createElement("div");
  menu.className = "rt-context-menu";
  menu.innerHTML = `
    <div class="rt-ctx-group">
      <div class="rt-ctx-label">Formatação</div>
      <div class="rt-ctx-row">
        <button type="button" class="rt-ctx-btn" data-rt-cmd="bold" title="Negrito (Ctrl+B)"><strong>B</strong></button>
        <button type="button" class="rt-ctx-btn" data-rt-cmd="italic" title="Itálico (Ctrl+I)"><em>I</em></button>
        <button type="button" class="rt-ctx-btn" data-rt-cmd="underline" title="Sublinhado (Ctrl+U)"><u>U</u></button>
        <button type="button" class="rt-ctx-btn" data-rt-cmd="strikeThrough" title="Tachado"><s>S</s></button>
        <button type="button" class="rt-ctx-btn" data-rt-cmd="clear" title="Limpar estilo (Ctrl+Z desfaz)" style="margin-left:auto;font-size:11.5px">Limpar</button>
      </div>
    </div>
    <div class="rt-ctx-sep"></div>
    <div class="rt-ctx-group">
      <div class="rt-ctx-label">Marcador (fundo)</div>
      <div class="rt-ctx-row">
        <button type="button" class="rt-ctx-swatch" data-rt-bg="rgba(235, 184, 62, 0.46)" style="background:rgba(235, 184, 62, 0.72)" title="Marcador Ouro"></button>
        <button type="button" class="rt-ctx-swatch" data-rt-bg="rgba(196, 62, 54, 0.34)" style="background:rgba(196, 62, 54, 0.65)" title="Marcador Rubrica"></button>
        <button type="button" class="rt-ctx-swatch" data-rt-bg="rgba(68, 158, 98, 0.36)" style="background:rgba(68, 158, 98, 0.65)" title="Marcador Esmeralda"></button>
        <button type="button" class="rt-ctx-swatch" data-rt-bg="rgba(64, 126, 198, 0.36)" style="background:rgba(64, 126, 198, 0.65)" title="Marcador Safira"></button>
        <button type="button" class="rt-ctx-swatch" data-rt-bg="rgba(148, 92, 196, 0.36)" style="background:rgba(148, 92, 196, 0.65)" title="Marcador Ametista"></button>
        <button type="button" class="rt-ctx-swatch" data-rt-bg="transparent" style="background:transparent" title="Remover marcador">×</button>
      </div>
    </div>
    <div class="rt-ctx-sep"></div>
    <div class="rt-ctx-group">
      <div class="rt-ctx-label">Cor do texto</div>
      <div class="rt-ctx-row">
        <button type="button" class="rt-ctx-swatch" data-rt-fg="inherit" style="background:#2b2117" title="Cor padrão">A</button>
        <button type="button" class="rt-ctx-swatch" data-rt-fg="#b53028" style="background:#4a1815;color:#f28b82" title="Rubrica">A</button>
        <button type="button" class="rt-ctx-swatch" data-rt-fg="#9a6c16" style="background:#382810;color:#efc163" title="Dourado">A</button>
        <button type="button" class="rt-ctx-swatch" data-rt-fg="#236b3d" style="background:#132f1e;color:#6fd494" title="Esmeralda">A</button>
        <button type="button" class="rt-ctx-swatch" data-rt-fg="#245694" style="background:#142842;color:#7cb8f7" title="Safira">A</button>
        <button type="button" class="rt-ctx-swatch" data-rt-fg="#6e6255" style="background:#26211c;color:#b8ab9a" title="Cinza">A</button>
      </div>
    </div>
  `;
  document.body.appendChild(menu);
  activeRtMenuEl = menu;

  const rect = menu.getBoundingClientRect();
  const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
  const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;

  const applyWithSelection = (fn) => {
    ce.focus();
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(savedRange);
    try {
      document.execCommand("styleWithCSS", false, true);
    } catch {}
    fn();
    if (onApplied) onApplied();
    closeRtContextMenu();
  };

  menu.querySelectorAll("[data-rt-cmd]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const cmd = btn.dataset.rtCmd;
      applyWithSelection(() => {
        if (cmd === "clear") {
          document.execCommand("removeFormat", false, null);
          document.execCommand("hiliteColor", false, "transparent");
        } else {
          document.execCommand(cmd, false, null);
        }
      });
    })
  );

  menu.querySelectorAll("[data-rt-bg]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const color = btn.dataset.rtBg || "transparent";
      applyWithSelection(() => {
        document.execCommand("hiliteColor", false, color);
      });
    })
  );

  menu.querySelectorAll("[data-rt-fg]").forEach((btn) =>
    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const color = btn.dataset.rtFg || "inherit";
      applyWithSelection(() => {
        document.execCommand("foreColor", false, color);
      });
    })
  );

  const onOutsideDown = (e) => {
    if (menu.contains(e.target)) return;
    closeRtContextMenu();
    if (document.activeElement && !ce.contains(document.activeElement)) {
      ce.dispatchEvent(new FocusEvent("blur"));
    }
  };
  const onAnyScroll = () => closeRtContextMenu();
  setTimeout(() => {
    if (activeRtMenuEl !== menu) return;
    document.addEventListener("mousedown", onOutsideDown, true);
    window.addEventListener("scroll", onAnyScroll, true);
  }, 0);
  rtMenuCleanup = () => {
    document.removeEventListener("mousedown", onOutsideDown, true);
    window.removeEventListener("scroll", onAnyScroll, true);
  };
}

const SLASH_COMMANDS = [
  { cmd: "/h1", label: "Título de Seção H1", hint: "Nova seção no livro", action: "h1" },
  { cmd: "/h2", label: "Subtítulo H2", hint: "Cabeçalho médio", action: "h2" },
  { cmd: "/h3", label: "Tópico H3", hint: "Cabeçalho menor", action: "h3" },
  { cmd: "/texto", label: "Parágrafo", hint: "Texto comum", action: "paragraph" },
  { cmd: "/nota", label: "Nota / Destaque", hint: "Caixa em destaque", action: "callout" },
  { cmd: "/lista", label: "Lista", hint: "1 item por linha", action: "list" },
  { cmd: "/precos", label: "Tabela de Preços", hint: "Template único de loja", action: "__price_table__" },
  { cmd: "/imagem", label: "Inserir imagem", hint: "Enviar foto", action: "__image__" },
  { cmd: "/div", label: "Linha divisória", hint: "Separador horizontal", action: "__divider__" },
];

function encodeBlockTypeVal(type, level = 1) {
  if (type === "heading") {
    const l = Math.min(3, Math.max(1, Number(level) || 1));
    return `h${l}`;
  }
  return ["callout", "list"].includes(type) ? type : "paragraph";
}

function decodeBlockTypeVal(val) {
  if (val === "h1") return { type: "heading", level: 1 };
  if (val === "h2") return { type: "heading", level: 2 };
  if (val === "h3") return { type: "heading", level: 3 };
  if (val === "callout") return { type: "callout" };
  if (val === "list") return { type: "list" };
  return { type: "paragraph" };
}

function renderNotionTypeOptions(selectedVal) {
  const opts = [
    ["paragraph", "Parágrafo (/texto)"],
    ["h1", "Seção H1 (/h1)"],
    ["h2", "Subtítulo H2 (/h2)"],
    ["h3", "Tópico H3 (/h3)"],
    ["callout", "Nota / Destaque (/nota)"],
    ["list", "Lista (/lista)"],
  ];
  return opts.map(([v, lbl]) => `<option value="${v}" ${selectedVal === v ? "selected" : ""}>${lbl}</option>`).join("");
}

function pickAndInsertBlockImage(insertAfterId, toastMsg = "Imagem inserida!") {
  if (!state.currentPage || !isGm()) return;
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = "image/*";
  inp.addEventListener("change", async () => {
    const file = inp.files?.[0];
    if (!file) return;
    try {
      const url = await uploadImageFile(file);
      const newBlk = {
        id: `blk-${Math.random().toString(36).slice(2, 8)}`,
        type: "image",
        url,
        caption: "",
        visibility: { mode: "inherit", allowUsers: [] },
      };
      const nextBlocks = [...(state.currentPage.blocks || [])];
      if (insertAfterId) {
        const pos = nextBlocks.findIndex((b) => b.id === insertAfterId);
        if (pos >= 0) nextBlocks.splice(pos + 1, 0, newBlk);
        else nextBlocks.push(newBlk);
      } else {
        nextBlocks.push(newBlk);
      }
      await persistPageBlocksInline(nextBlocks, { toast: toastMsg });
    } catch (err) {
      alert(err.message);
    }
  });
  inp.click();
}

const REL_LEVELS = {
  ama: { label: "Ama", icon: "♥", color: "#d43b5c", dash: "", width: 3.2 },
  gosta: { label: "Gosta", icon: "✓", color: "#329e6e", dash: "", width: 2.4 },
  neutro: { label: "Neutro", icon: "•", color: "#8e99a8", dash: "4 4", width: 2.0 },
  desgosta: { label: "Não gosta", icon: "−", color: "#df8026", dash: "6 4", width: 2.4 },
  odeia: { label: "Odeia", icon: "✕", color: "#d63636", dash: "3 3", width: 3.0 },
};

function getRelCoords(idx, total) {
  if (total === 1) return { x: 80, y: 48 };
  if (total === 2) return idx === 0 ? { x: 20, y: 48 } : { x: 80, y: 48 };
  if (total === 3) {
    return [
      { x: 50, y: 17 },
      { x: 20, y: 74 },
      { x: 80, y: 74 },
    ][idx];
  }
  const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / total;
  return {
    x: Number((50 + 35 * Math.cos(angle)).toFixed(2)),
    y: Number((50 + 33 * Math.sin(angle)).toFixed(2)),
  };
}

function computePixelRelLayout(items, W, H, hasBranches) {
  const cx = W / 2;
  const cy = H / 2;
  const n = items.length;
  if (!n) return { cx, cy, coords: [] };

  const coords = new Array(n);

  if (!hasBranches) {
    if (n === 1) {
      coords[0] = { x: cx + Math.min(145, W * 0.28), y: cy };
    } else if (n === 2) {
      const dx = Math.min(155, W * 0.3);
      coords[0] = { x: cx - dx, y: cy };
      coords[1] = { x: cx + dx, y: cy };
    } else {
      const rx = Math.min(W * 0.36, 210);
      const ry = Math.min(H * 0.36, 125);
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        coords[i] = { x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) };
      }
    }
  } else {
    const factionGroups = new Map();
    items.forEach((it, idx) => {
      if (it.relId && it.isFaction) {
        factionGroups.set(it.relId, { hubIdx: idx, memberIdxs: [] });
      }
    });
    const assigned = new Set();
    items.forEach((it, idx) => {
      if (it.parentFacId && factionGroups.has(it.parentFacId)) {
        factionGroups.get(it.parentFacId).memberIdxs.push(idx);
        assigned.add(idx);
      }
    });

    const groups = [];
    items.forEach((it, idx) => {
      if (assigned.has(idx)) return;
      if (it.relId && it.isFaction && factionGroups.has(it.relId)) {
        groups.push(factionGroups.get(it.relId));
      } else {
        groups.push({ hubIdx: idx, memberIdxs: [] });
      }
    });

    const totalWeight = groups.reduce(
      (s, g) => s + (g.memberIdxs.length ? Math.max(1.4, g.memberIdxs.length + 0.5) : 1),
      0
    );
    let cursor = -Math.PI / 2;
    const r1x = Math.max(96, Math.min(W * 0.24, 132));
    const r1y = Math.max(94, Math.min(H * 0.23, 106));
    const branchDist = Math.min(98, Math.max(84, Math.min(W, H) * 0.21));

    for (const g of groups) {
      const w = g.memberIdxs.length ? Math.max(1.4, g.memberIdxs.length + 0.5) : 1;
      const span = (w / totalWeight) * 2 * Math.PI;
      const theta = cursor + span / 2;
      cursor += span;

      if (!g.memberIdxs.length) {
        coords[g.hubIdx] = {
          x: cx + Math.min(W * 0.35, 195) * Math.cos(theta),
          y: cy + Math.min(H * 0.35, 145) * Math.sin(theta),
        };
        continue;
      }

      const fx = cx + r1x * Math.cos(theta);
      const fy = cy + r1y * Math.sin(theta);
      coords[g.hubIdx] = { x: fx, y: fy };

      const m = g.memberIdxs.length;
      if (m === 1) {
        const tilt = Math.abs(Math.sin(theta)) > 0.72 ? (Math.cos(theta) >= 0 ? 0.38 : -0.38) : 0.22;
        const ma = theta + tilt;
        coords[g.memberIdxs[0]] = {
          x: fx + branchDist * Math.cos(ma),
          y: fy + branchDist * Math.sin(ma),
        };
      } else {
        const spread = Math.min(1.42, 0.85 * (m - 1) + 0.15);
        g.memberIdxs.forEach((mIdx, j) => {
          const ma = theta - spread / 2 + (j / (m - 1)) * spread;
          coords[mIdx] = {
            x: fx + branchDist * Math.cos(ma),
            y: fy + branchDist * Math.sin(ma),
          };
        });
      }
    }
  }

  const minX = 56;
  const maxX = Math.max(minX + 10, W - 56);
  const minY = 42;
  const maxY = Math.max(minY + 10, H - 56);
  const minPairDist = 80;
  const minCenterDist = 94;

  for (let iter = 0; iter < 30; iter++) {
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = coords[j].x - coords[i].x;
        let dy = coords[j].y - coords[i].y;
        let d = Math.hypot(dx, dy);
        if (d < minPairDist) {
          if (d < 0.01) { dx = 1; dy = 0; d = 1; }
          const push = (minPairDist - d) * 0.55;
          coords[i].x -= (dx / d) * push;
          coords[i].y -= (dy / d) * push;
          coords[j].x += (dx / d) * push;
          coords[j].y += (dy / d) * push;
        }
      }
      let cdx = coords[i].x - cx;
      let cdy = coords[i].y - cy;
      let cd = Math.hypot(cdx, cdy);
      if (cd < minCenterDist) {
        if (cd < 0.01) { cdx = 1; cdy = 0; cd = 1; }
        const push = minCenterDist - cd;
        coords[i].x += (cdx / cd) * push;
        coords[i].y += (cdy / cd) * push;
      }
      coords[i].x = Math.min(maxX, Math.max(minX, coords[i].x));
      coords[i].y = Math.min(maxY, Math.max(minY, coords[i].y));
    }
  }

  for (let i = 0; i < n; i++) {
    coords[i].x = Math.round(coords[i].x);
    coords[i].y = Math.round(coords[i].y);
  }
  return { cx: Math.round(cx), cy: Math.round(cy), coords };
}

function buildReversePixelCurveD(nx, ny, cx, cy, centerR = 32) {
  const dx = cx - nx;
  const dy = cy - ny;
  const dist = Math.hypot(dx, dy) || 1;
  const ux = dx / dist;
  const uy = dy / dist;
  const px = -uy;
  const py = ux;
  const offset = Math.min(54, Math.max(28, dist * 0.24));
  const qx = (nx + cx) / 2 + px * offset;
  const qy = (ny + cy) / 2 + py * offset;
  const tdx = cx - qx;
  const tdy = cy - qy;
  const tlen = Math.hypot(tdx, tdy) || 1;
  const stopDist = Math.min(dist * 0.45, centerR + 5);
  const ex = cx - (tdx / tlen) * stopDist;
  const ey = cy - (tdy / tlen) * stopDist;
  return `M ${nx} ${ny} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${ex.toFixed(1)} ${ey.toFixed(1)}`;
}

function layoutRelMapWrap(wrap) {
  if (!wrap) return;
  const canvas = wrap.querySelector(".rel-graph-canvas");
  const stage = canvas?.querySelector(".rel-graph-stage") || canvas;
  const svg = stage?.querySelector(".rel-graph-svg");
  const centerNode = stage?.querySelector(".rel-node-center");
  if (!canvas || !svg) return;

  const nodeEls = [...stage.querySelectorAll(".rel-node[data-rel-idx]")];
  const W = Math.max(320, Math.round(canvas.clientWidth || 540));
  const H = Math.max(280, Math.round(canvas.clientHeight || (canvas.classList.contains("is-clustered") ? 460 : 310)));
  if (stage !== canvas) {
    stage.style.width = `${W}px`;
    stage.style.height = `${H}px`;
    stage.dataset.baseW = String(W);
    stage.dataset.baseH = String(H);
  }
  const hasBranches = canvas.classList.contains("is-clustered");

  const items = nodeEls.map((el) => ({
    el,
    idx: el.dataset.relIdx,
    relId: el.dataset.relId || "",
    parentFacId: el.dataset.parentFac || "",
    isFaction: Boolean(el.querySelector(".rel-bubble.is-faction")),
    fwdKey: el.dataset.fwdLevel || "neutro",
    revKey: el.dataset.revLevel || "",
  }));

  const { cx, cy, coords } = computePixelRelLayout(items, W, H, hasBranches);
  if (centerNode) {
    centerNode.dataset.baseX = String(cx);
    centerNode.dataset.baseY = String(cy);
    centerNode.style.left = `${cx}px`;
    centerNode.style.top = `${cy}px`;
  }

  const idxByFacId = new Map();
  items.forEach((it, i) => {
    it.el.dataset.baseX = String(coords[i].x);
    it.el.dataset.baseY = String(coords[i].y);
    it.el.style.left = `${coords[i].x}px`;
    it.el.style.top = `${coords[i].y}px`;
    if (it.isFaction && it.relId) idxByFacId.set(it.relId, i);
  });

  const hoveredIdx = wrap.querySelector(".rel-node.is-hovered")?.dataset.relIdx || "";

  const defsHtml = Object.entries(REL_LEVELS).map(([k, v]) => `
    <marker id="rel-arrow-${k}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="8" markerHeight="8" orient="auto" markerUnits="userSpaceOnUse">
      <path d="M 0 1 L 9 5 L 0 9 z" fill="${v.color}" />
    </marker>
  `).join("");

  const edgesHtml = items.map((it, i) => {
    const lvl = REL_LEVELS[it.fwdKey] || REL_LEVELS.neutro;
    const pIdx = it.parentFacId && idxByFacId.has(it.parentFacId) ? idxByFacId.get(it.parentFacId) : -1;
    const x1 = pIdx >= 0 ? coords[pIdx].x : cx;
    const y1 = pIdx >= 0 ? coords[pIdx].y : cy;
    const x2 = coords[i].x;
    const y2 = coords[i].y;
    const cls = `rel-edge${hoveredIdx && hoveredIdx === String(it.idx) ? " is-hovered" : ""}`;
    return `<line class="${cls}" data-rel-idx="${esc(it.idx)}" ${pIdx >= 0 ? `data-parent-idx="${esc(items[pIdx].idx)}"` : ""} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${lvl.color}" stroke-width="${lvl.width}" ${lvl.dash ? `stroke-dasharray="${lvl.dash}"` : ""} stroke-opacity="0.88" />`;
  }).join("");

  const returnHtml = items.map((it, i) => {
    if (!it.revKey || !REL_LEVELS[it.revKey]) return "";
    const revLvl = REL_LEVELS[it.revKey];
    const d = buildReversePixelCurveD(coords[i].x, coords[i].y, cx, cy, 32);
    const cls = `rel-return-edge${hoveredIdx && hoveredIdx === String(it.idx) ? " is-hovered" : ""}`;
    return `<path class="${cls}" data-return-idx="${esc(it.idx)}" d="${d}" stroke="${revLvl.color}" stroke-width="2.6" stroke-dasharray="6 4" marker-end="url(#rel-arrow-${it.revKey})" />`;
  }).join("");

  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
  svg.innerHTML = `<defs>${defsHtml}</defs>${edgesHtml}${returnHtml}`;
}

function renderRelationshipsMapHtml(p, gm) {
  const allRels = (Array.isArray(p?.layoutData?.relationships) ? p.layoutData.relationships : []).filter(
    (r) => r && (r.targetId || r.targetName)
  );
  if (!allRels.length) {
    if (!gm) return "";
    return `
      <div class="rel-empty-card">
        <div>Nenhum vínculo emocional definido ainda.</div>
        <button type="button" class="btn btn-sm" data-edit-relationships="1">${ICONS.plus()}<span>Adicionar vínculos</span></button>
      </div>
    `;
  }

  const filterMode = ["all", "personagens", "faccoes"].includes(state.relFilter) ? state.relFilter : "all";
  const allItems = allRels.map((r) => {
    const target = r.targetId ? pageIndexById(r.targetId) : null;
    const dbId = target?.dbId || "personagens";
    const isPerson = dbId === "personagens" || !r.targetId;
    return { raw: r, target, dbId, isPerson, isFaction: dbId === "faccoes" };
  });

  const allCount = allItems.length;
  const peopleCount = allItems.filter((it) => it.isPerson).length;
  const factionCount = allItems.filter((it) => it.isFaction).length;

  const filteredItems = allItems.filter((it) => {
    if (filterMode === "personagens") return it.isPerson;
    if (filterMode === "faccoes") return it.isFaction;
    return true;
  });

  const relMeta = state.relMeta && typeof state.relMeta === "object" ? state.relMeta : {};
  const presentFactions = new Set(
    filterMode === "all"
      ? filteredItems.filter((it) => it.target?.id && it.isFaction).map((it) => it.target.id)
      : []
  );

  const centerPortrait = p.properties?.["Arquivos e mídia"] || pageIndexById(p.id)?.coverImage || "";
  let hasBranches = false;
  const nodes = filteredItems.map((it, i) => {
    const r = it.raw;
    const lvlKey = REL_LEVELS[r.level] ? r.level : "neutro";
    const lvl = REL_LEVELS[lvlKey];
    const revRaw = it.target?.id ? relMeta?.[it.target.id]?.reverse : null;
    const revLvlKey = revRaw && REL_LEVELS[revRaw.level] ? revRaw.level : null;
    const rev = revLvlKey ? { lvlKey: revLvlKey, lvl: REL_LEVELS[revLvlKey], note: revRaw.note || "" } : null;
    let parentFacId = "";
    if (filterMode === "all" && it.dbId === "personagens" && it.target?.id) {
      const fList = relMeta?.[it.target.id]?.factions;
      if (Array.isArray(fList)) {
        parentFacId = fList.find((fid) => presentFactions.has(fid)) || "";
        if (parentFacId) hasBranches = true;
      }
    }
    return {
      idx: i,
      raw: r,
      target: it.target,
      relId: it.target?.id || "",
      parentFacId,
      isFaction: it.isFaction,
      name: it.target?.title || r.targetName || "Desconhecido",
      img: it.target?.coverImage || "",
      dbId: it.dbId,
      lvlKey,
      lvl,
      rev,
    };
  });

  const legendHtml = Object.entries(REL_LEVELS)
    .map(([k, v]) => `<span class="rel-legend-item"><span class="rel-dot lvl-${k}">${v.icon}</span><span>${esc(v.label)}</span></span>`)
    .join("");

  const filterBarHtml = `
    <div class="rel-filter-bar" role="tablist" aria-label="Filtrar relacionamentos">
      <button type="button" class="rel-filter-btn ${filterMode === "all" ? "is-active" : ""}" data-rel-filter="all">Geral (${allCount})</button>
      <button type="button" class="rel-filter-btn ${filterMode === "personagens" ? "is-active" : ""}" data-rel-filter="personagens">Pessoas (${peopleCount})</button>
      <button type="button" class="rel-filter-btn ${filterMode === "faccoes" ? "is-active" : ""}" data-rel-filter="faccoes">Facções (${factionCount})</button>
    </div>
  `;

  if (!nodes.length) {
    return `
      <div class="rel-map-wrap" data-center-name="${esc(p.title)}">
        <div class="rel-toolbar">${filterBarHtml}<div class="rel-legend">${legendHtml}</div></div>
        <div class="rel-empty-filtered">Nenhum vínculo nesta categoria.</div>
      </div>
    `;
  }

  return `
    <div class="rel-map-wrap" data-center-name="${esc(p.title)}">
      <div class="rel-toolbar">
        ${filterBarHtml}
        <div class="rel-legend">${legendHtml}</div>
      </div>
      <div class="rel-graph-canvas ${hasBranches ? "is-clustered" : ""}">
        <div class="rel-graph-stage">
          <svg class="rel-graph-svg" aria-hidden="true"></svg>
          <div class="rel-node rel-node-center" style="left:50%;top:50%">
            <div class="rel-bubble is-center">
              ${centerPortrait
                ? `<img src="${esc(centerPortrait)}" alt="${esc(p.title)}" style="${focusImgStyle(p.coverFocus ? p : pageIndexById(p.id))}" />`
                : `<span class="rel-bubble-ico">${dbSvg(p.dbId, "ico-lg")}</span>`}
            </div>
            <span class="rel-node-name is-center">${esc(p.title)}</span>
          </div>
          ${nodes.map((n) => `
            <div class="rel-node ${n.target ? "is-clickable" : ""} ${n.parentFacId ? "is-subnode" : ""}" style="left:50%;top:50%" tabindex="0"
              data-rel-idx="${n.idx}" data-rel-id="${esc(n.relId)}" data-parent-fac="${esc(n.parentFacId)}"
              data-fwd-level="${esc(n.lvlKey)}" data-rel-name="${esc(n.name)}" data-fwd-note="${esc(n.raw.note || "")}"
              data-rev-level="${esc(n.rev?.lvlKey || "")}" data-rev-note="${esc(n.rev?.note || "")}"
              ${n.target ? `data-page="${esc(n.target.id)}"` : ""}
              title="${esc(`${n.lvl.label}: ${n.name}${n.raw.note ? ` — ${n.raw.note}` : ""}${n.rev ? ` | Retorno: ${n.rev.lvl.label}${n.rev.note ? ` — ${n.rev.note}` : ""}` : ""}`)}">
              <div class="rel-bubble lvl-${n.lvlKey} ${n.isFaction ? "is-faction" : ""}">
                ${n.img
                  ? `<img src="${esc(n.img)}" alt="${esc(n.name)}" style="${focusImgStyle(n.target)}" />`
                  : `<span class="rel-bubble-ico">${dbSvg(n.dbId, "ico")}</span>`}
                <span class="rel-badge lvl-${n.lvlKey}">${n.lvl.icon}</span>
              </div>
              <span class="rel-node-name">${esc(n.name)}</span>
            </div>
          `).join("")}
        </div>
        <div class="rel-zoom-controls" aria-label="Controles do mapa">
          <span class="rel-zoom-label">Zoom</span>
          <button type="button" class="rel-zoom-btn" data-rel-zoom="out" title="Diminuir zoom">−</button>
          <button type="button" class="rel-zoom-btn is-reset" data-rel-zoom="reset" title="Centralizar e resetar zoom (100%)">100%</button>
          <button type="button" class="rel-zoom-btn" data-rel-zoom="in" title="Aumentar zoom">+</button>
        </div>
      </div>
      <div class="rel-hover-banner">Arraste para mover · Role para dar zoom · Passe o mouse em uma bolinha para ver o retorno.</div>
      <div class="rel-notes-list">
        ${nodes.map((n) => `
          <div class="rel-note-row" data-rel-idx="${n.idx}">
            <span class="rel-pill lvl-${n.lvlKey}">${n.lvl.icon} ${esc(n.lvl.label)}</span>
            ${n.target
              ? `<button type="button" class="rel-note-target" data-page="${esc(n.target.id)}">${esc(n.name)}</button>`
              : `<span class="rel-note-target is-static">${esc(n.name)}</span>`}
            ${n.raw.note ? `<span class="rel-note-txt">— ${esc(n.raw.note)}</span>` : ""}
            ${gm && isRestrictedVis(n.raw.visibility) ? `<span class="secret-tag" style="margin-left:auto">${ICONS.lock()} Só Mestre</span>` : ""}
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function buildRelHoverBannerHtml(centerName, node) {
  const targetName = node.dataset.relName || "";
  const fwdKey = node.dataset.fwdLevel || "neutro";
  const fwdLvl = REL_LEVELS[fwdKey] || REL_LEVELS.neutro;
  const fwdNote = node.dataset.fwdNote || "";
  const revKey = node.dataset.revLevel || "";
  const revLvl = revKey ? REL_LEVELS[revKey] : null;
  const revNote = node.dataset.revNote || "";

  const fwdHtml = `<span class="rel-hover-item"><span class="rel-hover-dir">${esc(centerName)} → ${esc(targetName)}:</span> <span class="rel-pill lvl-${fwdKey}">${fwdLvl.icon} ${esc(fwdLvl.label)}</span>${fwdNote ? `<span class="rel-hover-note">${esc(fwdNote)}</span>` : ""}</span>`;
  const revHtml = revLvl
    ? `<span class="rel-hover-item"><span class="rel-hover-dir">Retorno:</span> <span class="rel-pill lvl-${revKey}">${revLvl.icon} ${esc(revLvl.label)}</span>${revNote ? `<span class="rel-hover-note">${esc(revNote)}</span>` : ""}</span>`
    : `<span class="rel-hover-item"><span class="rel-hover-dir">Retorno:</span> <span class="rel-hover-note">Sem retorno registrado.</span></span>`;
  return `${fwdHtml}<span class="rel-hover-sep">·</span>${revHtml}`;
}

function bindSingleRelWrap(wrap) {
  if (!wrap || wrap.dataset.relBound) return;
  wrap.dataset.relBound = "1";
  layoutRelMapWrap(wrap);

  const canvas = wrap.querySelector(".rel-graph-canvas");
  const stage = canvas?.querySelector(".rel-graph-stage");
  const svg = stage?.querySelector(".rel-graph-svg");
  const zoomResetBtn = canvas?.querySelector('[data-rel-zoom="reset"]');
  const isInBook = Boolean(wrap.closest(".heavy-book"));

  const getCanvasCssScale = () => {
    if (!canvas) return 1;
    const rect = canvas.getBoundingClientRect();
    return canvas.clientWidth > 0 && rect.width > 0 ? rect.width / canvas.clientWidth : 1;
  };

  let scale = 1;
  let tx = 0;
  let ty = 0;
  const MIN_SCALE = 0.55;
  const MAX_SCALE = 2.4;
  let suppressClickUntil = 0;

  const applyTransform = () => {
    if (!canvas || !stage) return;
    const W = Math.max(320, Math.round(canvas.clientWidth || 540));
    const H = Math.max(280, Math.round(canvas.clientHeight || (canvas.classList.contains("is-clustered") ? 460 : 310)));
    tx = Math.min(W * 0.75, Math.max(-W * scale * 0.75, tx));
    ty = Math.min(H * 0.75, Math.max(-H * scale * 0.75, ty));
    stage.style.setProperty("--rel-scale", scale.toFixed(4));
    const fontScale = Math.min(1.45, Math.max(0.78, Math.pow(scale, 0.55)));
    stage.style.setProperty("--rel-font-scale", fontScale.toFixed(4));
    if (svg) {
      const vbX = -tx / scale;
      const vbY = -ty / scale;
      const vbW = W / scale;
      const vbH = H / scale;
      svg.setAttribute("viewBox", `${vbX.toFixed(2)} ${vbY.toFixed(2)} ${vbW.toFixed(2)} ${vbH.toFixed(2)}`);
    }
    stage.querySelectorAll(".rel-node").forEach((el) => {
      const bx = parseFloat(el.dataset.baseX);
      const by = parseFloat(el.dataset.baseY);
      if (!Number.isFinite(bx) || !Number.isFinite(by)) return;
      el.style.left = `${(bx * scale + tx).toFixed(1)}px`;
      el.style.top = `${(by * scale + ty).toFixed(1)}px`;
    });
    const gridStep = Math.max(16, Math.min(80, 32 * scale));
    const gs = `${gridStep.toFixed(1)}px ${gridStep.toFixed(1)}px`;
    const gp = `${tx.toFixed(1)}px ${ty.toFixed(1)}px`;
    canvas.style.backgroundSize = `${gs}, ${gs}, 100% 100%, cover`;
    canvas.style.backgroundPosition = `${gp}, ${gp}, 0 0, center center`;
    if (zoomResetBtn) zoomResetBtn.textContent = `${Math.round(scale * 100)}%`;
  };

  const zoomAt = (factor, focalX, focalY) => {
    const nextScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale * factor));
    const ratio = nextScale / scale;
    tx = focalX - (focalX - tx) * ratio;
    ty = focalY - (focalY - ty) * ratio;
    scale = nextScale;
    applyTransform();
  };

  const resetCamera = () => {
    scale = 1;
    tx = 0;
    ty = 0;
    applyTransform();
  };

  if (canvas && typeof ResizeObserver === "function") {
    let lastW = Math.round(canvas.clientWidth || 0);
    const ro = new ResizeObserver(() => {
      if (!canvas.isConnected) {
        ro.disconnect();
        return;
      }
      const curW = Math.round(canvas.clientWidth || 0);
      if (curW > 0 && Math.abs(curW - lastW) > 3) {
        lastW = curW;
        layoutRelMapWrap(wrap);
        applyTransform();
      }
    });
    ro.observe(canvas);
  }

  const hoverBanner = wrap.querySelector(".rel-hover-banner");
  if (hoverBanner && isInBook) {
    hoverBanner.textContent = "Arraste para mover · Use + / − para dar zoom · Passe o mouse em uma bolinha para ver o retorno.";
  }
  const defaultBanner = hoverBanner ? hoverBanner.textContent : "";
  const centerName = wrap.dataset.centerName || state.currentPage?.title || "";

  const clearHover = () => {
    wrap.classList.remove("has-hover");
    wrap.querySelectorAll(".is-hovered, .is-parent-hovered, .is-child-hovered").forEach((el) => {
      el.classList.remove("is-hovered", "is-parent-hovered", "is-child-hovered");
    });
    if (hoverBanner) {
      hoverBanner.textContent = defaultBanner;
      hoverBanner.title = "";
    }
  };
  const setHover = (idx) => {
    if (canvas?.classList.contains("is-dragging")) return;
    clearHover();
    const sIdx = String(idx ?? "");
    if (!sIdx) return;
    const node = wrap.querySelector(`.rel-node[data-rel-idx="${sIdx}"]`);
    const edge = wrap.querySelector(`.rel-edge[data-rel-idx="${sIdx}"]`);
    const ret = wrap.querySelector(`.rel-return-edge[data-return-idx="${sIdx}"]`);
    const row = wrap.querySelector(`.rel-note-row[data-rel-idx="${sIdx}"]`);
    if (!node && !row) return;
    wrap.classList.add("has-hover");
    [node, edge, ret, row].forEach((el) => el?.classList.add("is-hovered"));

    const parentFacId = node?.dataset.parentFac || "";
    if (parentFacId) {
      const parentNode = wrap.querySelector(`.rel-node[data-rel-id="${CSS.escape(parentFacId)}"]`);
      parentNode?.classList.add("is-parent-hovered");
      const parentEdge = parentNode?.dataset.relIdx != null
        ? wrap.querySelector(`.rel-edge[data-rel-idx="${CSS.escape(parentNode.dataset.relIdx)}"]`)
        : null;
      parentEdge?.classList.add("is-parent-hovered");
    }

    const relId = node?.dataset.relId || "";
    if (relId && node?.querySelector(".rel-bubble.is-faction")) {
      wrap.querySelectorAll(`.rel-node[data-parent-fac="${CSS.escape(relId)}"]`).forEach((childNode) => {
        childNode.classList.add("is-child-hovered");
        const cEdge = childNode.dataset.relIdx != null
          ? wrap.querySelector(`.rel-edge[data-rel-idx="${CSS.escape(childNode.dataset.relIdx)}"]`)
          : null;
        cEdge?.classList.add("is-child-hovered");
      });
    }

    if (hoverBanner && node) {
      hoverBanner.innerHTML = buildRelHoverBannerHtml(centerName, node);
      hoverBanner.title = node.title || "";
    }
  };

  if (canvas && stage) {
    applyTransform();

    canvas.addEventListener(
      "click",
      (e) => {
        if (Date.now() < suppressClickUntil) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
      true
    );

    if (!isInBook) {
      canvas.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          const rect = canvas.getBoundingClientRect();
          const cs = getCanvasCssScale();
          const mx = (e.clientX - rect.left) / cs;
          const my = (e.clientY - rect.top) / cs;
          zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, mx, my);
        },
        { passive: false }
      );
    }

    canvas.addEventListener("dblclick", (e) => {
      if (e.target.closest(".rel-node, .rel-zoom-controls")) return;
      resetCamera();
    });

    canvas.querySelectorAll("[data-rel-zoom]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        const act = btn.dataset.relZoom;
        const W = Math.max(320, Math.round(canvas.clientWidth || 540));
        const H = Math.max(280, Math.round(canvas.clientHeight || (canvas.classList.contains("is-clustered") ? 460 : 310)));
        if (act === "in") zoomAt(1.2, W / 2, H / 2);
        else if (act === "out") zoomAt(1 / 1.2, W / 2, H / 2);
        else resetCamera();
      });
    });

    const activePointers = new Map();
    let dragStart = null;
    let pinchState = null;
    let moved = false;

    const getPinchMetrics = () => {
      const pts = [...activePointers.values()];
      const p0 = pts[0];
      const p1 = pts[1];
      const rect = canvas.getBoundingClientRect();
      const cs = getCanvasCssScale();
      return {
        dist: Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1,
        midX: ((p0.x + p1.x) / 2 - rect.left) / cs,
        midY: ((p0.y + p1.y) / 2 - rect.top) / cs,
      };
    };

    const detachWindowListeners = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    const onPointerMove = (e) => {
      if (!canvas.isConnected) {
        activePointers.clear();
        detachWindowListeners();
        return;
      }
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size >= 2) {
        const cur = getPinchMetrics();
        if (pinchState) {
          if (!moved) {
            moved = true;
            canvas.classList.add("is-dragging");
            clearHover();
          }
          tx += cur.midX - pinchState.midX;
          ty += cur.midY - pinchState.midY;
          zoomAt(cur.dist / pinchState.dist, cur.midX, cur.midY);
        }
        pinchState = cur;
        return;
      }

      if (activePointers.size === 1 && dragStart) {
        const cs = getCanvasCssScale();
        const dx = (e.clientX - dragStart.px) / cs;
        const dy = (e.clientY - dragStart.py) / cs;
        if (!moved && Math.hypot(dx, dy) > 5) {
          moved = true;
          canvas.classList.add("is-dragging");
          clearHover();
        }
        if (moved) {
          tx = dragStart.tx + dx;
          ty = dragStart.ty + dy;
          applyTransform();
        }
      }
    };

    const onPointerUp = (e) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.delete(e.pointerId);
      if (activePointers.size === 1) {
        const rem = [...activePointers.values()][0];
        dragStart = { px: rem.x, py: rem.y, tx, ty };
        pinchState = null;
      } else if (activePointers.size === 0) {
        canvas.classList.remove("is-dragging");
        if (moved) suppressClickUntil = Date.now() + 200;
        dragStart = null;
        pinchState = null;
        moved = false;
        detachWindowListeners();
      }
    };

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      if (e.target.closest(".rel-zoom-controls")) return;
      const wasEmpty = activePointers.size === 0;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointers.size === 1) {
        moved = false;
        dragStart = { px: e.clientX, py: e.clientY, tx, ty };
        pinchState = null;
      } else if (activePointers.size === 2) {
        pinchState = getPinchMetrics();
        dragStart = null;
      }
      if (wasEmpty) {
        window.addEventListener("pointermove", onPointerMove);
        window.addEventListener("pointerup", onPointerUp);
        window.addEventListener("pointercancel", onPointerUp);
      }
    });
  }

  wrap.querySelectorAll(".rel-node[data-rel-idx], .rel-note-row[data-rel-idx]").forEach((el) => {
    el.addEventListener("mouseenter", () => setHover(el.dataset.relIdx));
    el.addEventListener("mouseleave", clearHover);
    el.addEventListener("focusin", () => setHover(el.dataset.relIdx));
    el.addEventListener("focusout", clearHover);
  });

  wrap.querySelectorAll("[data-rel-filter]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const nextFilter = btn.dataset.relFilter || "all";
      if (state.relFilter === nextFilter || !state.currentPage) return;
      state.relFilter = nextFilter;
      refreshRelMapInPlace(wrap);
    });
  });
}

function wireRelMapEvents(root = document) {
  if (!root) return;
  if (root.matches?.(".rel-map-wrap")) {
    bindSingleRelWrap(root);
    return;
  }
  root.querySelectorAll(".rel-map-wrap").forEach(bindSingleRelWrap);
}

function refreshRelMapInPlace(targetWrap = null) {
  if (!state.currentPage) return;
  const wraps = targetWrap ? [targetWrap] : [...document.querySelectorAll(".rel-map-wrap")];
  for (const wrap of wraps) {
    const tpl = document.createElement("div");
    tpl.innerHTML = renderRelationshipsMapHtml(state.currentPage, isGm()).trim();
    const nextWrap = tpl.firstElementChild;
    if (!nextWrap) continue;
    wrap.replaceWith(nextWrap);
    nextWrap.querySelectorAll("[data-page]").forEach((pEl) =>
      pEl.addEventListener("click", (ev) => {
        const targetId = pEl.dataset.page;
        if (!targetId || (!isGmEditMode() && targetId === state.currentPage?.id)) return;
        openPage(targetId, !isGmEditMode() ? { turnDir: 1 } : {});
      })
    );
    nextWrap.querySelectorAll("[data-edit-relationships]").forEach((eBtn) =>
      eBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        openRelationshipsModal();
      })
    );
    bindSingleRelWrap(nextWrap);
  }
}

function openRelationshipsModal() {
  if (!state.currentPage || !isGm()) return;
  $("#rel-modal-bg")?.remove();
  const p = state.currentPage;
  const candidates = (state.pages || [])
    .filter((pg) => pg.id !== p.id && ["personagens", "faccoes", "estabelecimentos", "familias", "divindades"].includes(pg.dbId))
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));

  let rels = (Array.isArray(p.layoutData?.relationships) ? p.layoutData.relationships : []).map((r) => ({
    id: r.id || `rel-${Math.random().toString(36).slice(2, 8)}`,
    targetId: r.targetId || "",
    targetName: r.targetName || "",
    level: REL_LEVELS[r.level] ? r.level : "neutro",
    note: r.note || "",
    visibility: r.visibility || { mode: "inherit", allowUsers: [] },
  }));
  if (!rels.length) {
    rels.push({ id: `rel-${Math.random().toString(36).slice(2, 8)}`, targetId: "", targetName: "", level: "neutro", note: "", visibility: { mode: "inherit", allowUsers: [] } });
  }

  const bg = document.createElement("div");
  bg.className = "modal-backdrop";
  bg.id = "rel-modal-bg";

  const renderInner = () => {
    bg.innerHTML = `
      <div class="modal rel-modal">
        <h3>Mapa de Relacionamentos · ${esc(p.title)}</h3>
        <div class="rel-edit-rows">
          ${rels.map((r, i) => `
            <div class="rel-edit-row" data-r="${i}">
              <select class="input rel-ed-target" data-r="${i}">
                <option value="">Outro (digitar nome livre)...</option>
                ${candidates.map((c) => `<option value="${esc(c.id)}" ${r.targetId === c.id ? "selected" : ""}>${esc(c.title)} (${esc(dbById(c.dbId)?.name || "")})</option>`).join("")}
              </select>
              <input class="input rel-ed-name" data-r="${i}" value="${esc(r.targetName)}" placeholder="Nome se não tiver página" style="${r.targetId ? "display:none" : ""}" />
              <select class="input rel-ed-level" data-r="${i}">
                ${Object.entries(REL_LEVELS).map(([k, v]) => `<option value="${k}" ${r.level === k ? "selected" : ""}>${v.icon} ${esc(v.label)}</option>`).join("")}
              </select>
              <input class="input rel-ed-note" data-r="${i}" value="${esc(r.note)}" placeholder="Motivo / Nota curta..." />
              <select class="input rel-ed-vis" data-r="${i}" title="Visibilidade do vínculo">
                <option value="inherit" ${r.visibility?.mode !== "gm" ? "selected" : ""}>Visível</option>
                <option value="gm" ${r.visibility?.mode === "gm" ? "selected" : ""}>Só Mestre</option>
              </select>
              <button type="button" class="btn btn-sm btn-danger rel-ed-del" data-r="${i}" title="Remover vínculo">×</button>
            </div>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" id="rel-add-row">+ Adicionar vínculo</button>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn" id="rel-cancel">Cancelar</button>
            <button type="button" class="btn btn-primary" id="rel-save">Salvar vínculos</button>
          </div>
        </div>
      </div>
    `;

    const syncRows = () => {
      rels = rels.map((prev, i) => {
        const targetId = bg.querySelector(`.rel-ed-target[data-r="${i}"]`)?.value || "";
        const targetName = targetId
          ? (pageIndexById(targetId)?.title || "")
          : (bg.querySelector(`.rel-ed-name[data-r="${i}"]`)?.value || "");
        const level = bg.querySelector(`.rel-ed-level[data-r="${i}"]`)?.value || "neutro";
        const note = bg.querySelector(`.rel-ed-note[data-r="${i}"]`)?.value || "";
        const visMode = bg.querySelector(`.rel-ed-vis[data-r="${i}"]`)?.value === "gm" ? "gm" : "inherit";
        return {
          id: prev.id,
          targetId,
          targetName,
          level,
          note,
          visibility: { mode: visMode, allowUsers: [] },
        };
      });
    };

    bg.querySelectorAll(".rel-ed-target").forEach((sel) =>
      sel.addEventListener("change", () => {
        const i = Number(sel.dataset.r);
        const nameInp = bg.querySelector(`.rel-ed-name[data-r="${i}"]`);
        if (nameInp) nameInp.style.display = sel.value ? "none" : "";
      })
    );
    bg.querySelector("#rel-add-row")?.addEventListener("click", () => {
      syncRows();
      rels.push({ id: `rel-${Math.random().toString(36).slice(2, 8)}`, targetId: "", targetName: "", level: "neutro", note: "", visibility: { mode: "inherit", allowUsers: [] } });
      renderInner();
    });
    bg.querySelectorAll(".rel-ed-del").forEach((btn) =>
      btn.addEventListener("click", () => {
        syncRows();
        rels.splice(Number(btn.dataset.r), 1);
        renderInner();
      })
    );
    bg.querySelector("#rel-cancel")?.addEventListener("click", () => bg.remove());
    bg.querySelector("#rel-save")?.addEventListener("click", async () => {
      syncRows();
      const cleaned = rels.filter((r) => r.targetId || r.targetName.trim());
      const nextLd = { ...(state.currentPage.layoutData || {}), relationships: cleaned };
      bg.remove();
      await persistPageInline({ ...state.currentPage, layoutData: nextLd }, { toast: "Relacionamentos atualizados!" });
    });
  };

  bg.addEventListener("click", (e) => {
    if (e.target === bg) bg.remove();
  });
  document.body.appendChild(bg);
  renderInner();
}

function isStatblockEligible(page) {
  return page?.dbId === "personagens" || page?.dbId === "criaturas";
}

function normalizeStatblockClient(sb) {
  if (!sb || typeof sb !== "object" || Array.isArray(sb)) {
    return { concept: "", xp: "", dv: "", pv: "", ca: "", jp: "", mv: "", mo: "", attacks: [], traits: [] };
  }
  return {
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
}

function hasStatblockData(sb) {
  const n = normalizeStatblockClient(sb);
  return Boolean(n.concept || n.xp || n.dv || n.pv || n.ca || n.jp || n.mv || n.mo || n.attacks.length || n.traits.length);
}

function renderStatblockBtnHtml(p, gm) {
  if (!gm || !isStatblockEligible(p)) return "";
  const hasSb = hasStatblockData(p?.layoutData?.statblock);
  return `<button type="button" class="sb-trigger-btn ${hasSb ? "has-data" : ""}" data-open-statblock="1" title="${hasSb ? "Abrir Ficha de Monstro (OD2 · Só Mestre)" : "Criar Ficha de Monstro (OD2 · Só Mestre)"}">${ICONS.sword()}</button>`;
}

function formatStatblockTraitHtml(line) {
  const s = String(line || "").trim();
  const idx = s.indexOf(":");
  if (idx > 0 && idx < 42) {
    return `<strong>${esc(s.slice(0, idx + 1))}</strong>${esc(s.slice(idx + 1))}`;
  }
  return esc(s);
}

function openStatblockModal(forceEdit = false) {
  if (!state.currentPage || !isGm() || !isStatblockEligible(state.currentPage)) return;
  $("#statblock-modal-bg")?.remove();
  const p = state.currentPage;
  let sb = normalizeStatblockClient(p.layoutData?.statblock);
  let editing = Boolean(forceEdit) || !hasStatblockData(sb);

  const bg = document.createElement("div");
  bg.className = "modal-backdrop";
  bg.id = "statblock-modal-bg";

  const renderInner = () => {
    if (!editing) {
      const stats = [
        ["DV", sb.dv || "—"],
        ["PV", sb.pv || "—"],
        ["CA", sb.ca || "—"],
        ["JP", sb.jp || "—"],
        ["MV", sb.mv || "—"],
        ["MO", sb.mo || "—"],
      ];
      bg.innerHTML = `
        <div class="modal sb-modal">
          <div class="sb-card-head">
            <div style="min-width:0">
              <h3 style="margin:0">${esc(p.title)}</h3>
              ${sb.concept ? `<div class="sb-concept">${esc(sb.concept)}</div>` : ""}
            </div>
            <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
              ${sb.xp ? `<span class="sb-xp-badge">${esc(sb.xp)}</span>` : ""}
              <span class="pill pill-gm" title="Visível apenas para o Mestre">${ICONS.lock()}<span>Só Mestre</span></span>
            </div>
          </div>

          <div class="sb-stats-bar">
            ${stats.map(([lbl, val]) => `
              <div class="sb-stat-box">
                <span class="sb-stat-lbl">${lbl}</span>
                <span class="sb-stat-val">${esc(val)}</span>
              </div>
            `).join("")}
          </div>

          ${sb.attacks.length ? `
            <div class="sb-section">
              <div class="sb-sec-title">Ataques</div>
              <ul class="sb-atk-list">
                ${sb.attacks.map((a) => `<li>${esc(a)}</li>`).join("")}
              </ul>
            </div>
          ` : ""}

          ${sb.traits.length ? `
            <div class="sb-section">
              <div class="sb-sec-title">Habilidades &amp; Notas</div>
              <ul class="sb-trait-list">
                ${sb.traits.map((t) => `<li>${formatStatblockTraitHtml(t)}</li>`).join("")}
              </ul>
            </div>
          ` : ""}

          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
            <button type="button" class="btn btn-sm" id="sb-edit-btn">${ICONS.edit()}<span>Editar Ficha</span></button>
            <button type="button" class="btn btn-primary btn-sm" id="sb-close-btn">Fechar</button>
          </div>
        </div>
      `;
      bg.querySelector("#sb-edit-btn")?.addEventListener("click", () => {
        editing = true;
        renderInner();
      });
      bg.querySelector("#sb-close-btn")?.addEventListener("click", () => bg.remove());
      return;
    }

    bg.innerHTML = `
      <div class="modal sb-modal">
        <div class="sb-card-head">
          <h3 style="margin:0">Ficha OD2 · ${esc(p.title)}</h3>
          <span class="pill pill-gm">${ICONS.lock()}<span>Só Mestre</span></span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 110px;gap:8px;margin-bottom:10px">
          <div class="field" style="margin:0">
            <label>Conceito / Tamanho / Alinhamento</label>
            <input class="input" id="sb-concept" value="${esc(sb.concept)}" placeholder="Ex: Orc Veterano · Humanoide, Médio · Neutro" />
          </div>
          <div class="field" style="margin:0">
            <label>XP</label>
            <input class="input" id="sb-xp" value="${esc(sb.xp)}" placeholder="Ex: 125 XP" />
          </div>
        </div>
        <div class="sb-form-grid">
          <div class="field" style="margin:0"><label>DV</label><input class="input" id="sb-dv" value="${esc(sb.dv)}" placeholder="4+2" /></div>
          <div class="field" style="margin:0"><label>PV</label><input class="input" id="sb-pv" value="${esc(sb.pv)}" placeholder="28" /></div>
          <div class="field" style="margin:0"><label>CA</label><input class="input" id="sb-ca" value="${esc(sb.ca)}" placeholder="12" /></div>
          <div class="field" style="margin:0"><label>JP</label><input class="input" id="sb-jp" value="${esc(sb.jp)}" placeholder="6" /></div>
          <div class="field" style="margin:0"><label>MV</label><input class="input" id="sb-mv" value="${esc(sb.mv)}" placeholder="9" /></div>
          <div class="field" style="margin:0"><label>MO</label><input class="input" id="sb-mo" value="${esc(sb.mo)}" placeholder="10" /></div>
        </div>
        <div class="field" style="margin:10px 0 8px">
          <label>Ataques (1 por linha)</label>
          <textarea class="input" id="sb-attacks" rows="3" placeholder="1 × Clava Ferrada +6 (1d8+4 impactante)">${esc(sb.attacks.join("\n"))}</textarea>
        </div>
        <div class="field" style="margin:0">
          <label>Habilidades &amp; Comportamento (1 por linha)</label>
          <textarea class="input" id="sb-traits" rows="4" placeholder="Infravisão: 18 metros.">${esc(sb.traits.join("\n"))}</textarea>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;flex-wrap:wrap">
          ${hasStatblockData(p.layoutData?.statblock) ? `<button type="button" class="btn btn-sm btn-danger" id="sb-clear-btn">Limpar</button>` : `<span></span>`}
          <div style="display:flex;gap:8px">
            <button type="button" class="btn" id="sb-cancel-btn">Cancelar</button>
            <button type="button" class="btn btn-primary" id="sb-save-btn">Salvar Ficha</button>
          </div>
        </div>
      </div>
    `;

    bg.querySelector("#sb-cancel-btn")?.addEventListener("click", () => {
      if (hasStatblockData(p.layoutData?.statblock)) {
        sb = normalizeStatblockClient(p.layoutData?.statblock);
        editing = false;
        renderInner();
      } else {
        bg.remove();
      }
    });
    bg.querySelector("#sb-clear-btn")?.addEventListener("click", async () => {
      const nextLd = { ...(state.currentPage.layoutData || {}) };
      delete nextLd.statblock;
      bg.remove();
      await persistPageInline({ ...state.currentPage, layoutData: nextLd }, { toast: "Ficha OD2 removida." });
    });
    bg.querySelector("#sb-save-btn")?.addEventListener("click", async () => {
      const nextSb = normalizeStatblockClient({
        concept: bg.querySelector("#sb-concept")?.value,
        xp: bg.querySelector("#sb-xp")?.value,
        dv: bg.querySelector("#sb-dv")?.value,
        pv: bg.querySelector("#sb-pv")?.value,
        ca: bg.querySelector("#sb-ca")?.value,
        jp: bg.querySelector("#sb-jp")?.value,
        mv: bg.querySelector("#sb-mv")?.value,
        mo: bg.querySelector("#sb-mo")?.value,
        attacks: (bg.querySelector("#sb-attacks")?.value || "").split("\n"),
        traits: (bg.querySelector("#sb-traits")?.value || "").split("\n"),
      });
      const nextLd = { ...(state.currentPage.layoutData || {}) };
      if (hasStatblockData(nextSb)) nextLd.statblock = nextSb;
      else delete nextLd.statblock;
      sb = nextSb;
      await persistPageInline({ ...state.currentPage, layoutData: nextLd }, { toast: "Ficha OD2 salva!" });
      if (hasStatblockData(nextSb)) {
        editing = false;
        renderInner();
      } else {
        bg.remove();
      }
    });
  };

  bg.addEventListener("click", (e) => {
    if (e.target === bg) bg.remove();
  });
  document.body.appendChild(bg);
  renderInner();
}

function openPriceTableModal(blockId) {
  if (!state.currentPage || !isGm()) return;
  const blk = (state.currentPage.blocks || []).find((b) => b.id === blockId && b.type === "price-table");
  if (!blk) return;

  $("#price-table-modal-bg")?.remove();
  const pt = normalizePriceTableData(blk);
  let rows = pt.rows.length ? pt.rows.map((r) => ({ ...r })) : [{ item: "", price: "", note: "" }];

  const bg = document.createElement("div");
  bg.className = "modal-backdrop";
  bg.id = "price-table-modal-bg";

  const renderInner = () => {
    bg.innerHTML = `
      <div class="modal pt-modal">
        <h3>Tabela de Preços & Serviços</h3>
        <div class="field" style="margin-bottom:10px">
          <label>Título da Tabela</label>
          <input class="input" id="ptm-title" value="${esc(pt.title)}" placeholder="Ex: Atendimento Precário & Remédios" />
        </div>
        <div class="pt-edit-grid" id="ptm-grid">
          <input class="input" id="ptm-h0" value="${esc(pt.headers[0])}" placeholder="Coluna 1" />
          <input class="input" id="ptm-h1" value="${esc(pt.headers[1])}" placeholder="Coluna 2" />
          <input class="input" id="ptm-h2" value="${esc(pt.headers[2])}" placeholder="Coluna 3" />
          <span></span>
          ${rows.map((r, i) => `
            <input class="input ptm-item" data-r="${i}" value="${esc(r.item)}" placeholder="Item / Serviço" />
            <input class="input ptm-price" data-r="${i}" value="${esc(r.price)}" placeholder="Preço" />
            <input class="input ptm-note" data-r="${i}" value="${esc(r.note)}" placeholder="Efeito / Observação" />
            <button type="button" class="btn btn-sm btn-danger ptm-del" data-r="${i}" title="Remover linha">×</button>
          `).join("")}
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:14px;flex-wrap:wrap">
          <button type="button" class="btn btn-sm" id="ptm-add-row">+ Adicionar linha</button>
          <div style="display:flex;gap:8px">
            <button type="button" class="btn" id="ptm-cancel">Cancelar</button>
            <button type="button" class="btn btn-primary" id="ptm-save">Salvar tabela</button>
          </div>
        </div>
      </div>
    `;

    const syncInputsToRows = () => {
      pt.title = bg.querySelector("#ptm-title")?.value || "";
      pt.headers = [
        bg.querySelector("#ptm-h0")?.value || "Item / Serviço",
        bg.querySelector("#ptm-h1")?.value || "Preço",
        bg.querySelector("#ptm-h2")?.value || "Observação",
      ];
      rows = rows.map((_, i) => ({
        item: bg.querySelector(`.ptm-item[data-r="${i}"]`)?.value || "",
        price: bg.querySelector(`.ptm-price[data-r="${i}"]`)?.value || "",
        note: bg.querySelector(`.ptm-note[data-r="${i}"]`)?.value || "",
      }));
    };

    bg.querySelector("#ptm-add-row")?.addEventListener("click", () => {
      syncInputsToRows();
      rows.push({ item: "", price: "", note: "" });
      renderInner();
      const inputs = bg.querySelectorAll(".ptm-item");
      inputs[inputs.length - 1]?.focus();
    });
    bg.querySelectorAll(".ptm-del").forEach((btn) =>
      btn.addEventListener("click", () => {
        syncInputsToRows();
        const rIdx = Number(btn.dataset.r);
        rows.splice(rIdx, 1);
        if (!rows.length) rows.push({ item: "", price: "", note: "" });
        renderInner();
      })
    );
    bg.querySelector("#ptm-cancel")?.addEventListener("click", () => bg.remove());
    bg.querySelector("#ptm-save")?.addEventListener("click", async () => {
      syncInputsToRows();
      const cleanRows = rows.filter((r) => r.item.trim() || r.price.trim() || r.note.trim());
      const nextBlocks = (state.currentPage.blocks || []).map((b) =>
        b.id === blockId
          ? {
              ...b,
              title: pt.title.trim(),
              headers: pt.headers.map((h, i) => h.trim() || ["Item / Serviço", "Preço", "Observação"][i]),
              rows: cleanRows,
            }
          : b
      );
      bg.remove();
      await persistPageBlocksInline(nextBlocks, { toast: "Tabela de preços salva!" });
    });
  };

  bg.addEventListener("click", (e) => {
    if (e.target === bg) bg.remove();
  });
  document.body.appendChild(bg);
  renderInner();
}

async function insertPriceTableAfter(insertAfterId) {
  if (!state.currentPage || !isGm()) return;
  const newId = `blk-${Math.random().toString(36).slice(2, 8)}`;
  const newBlk = {
    id: newId,
    type: "price-table",
    title: "Serviços & Preços",
    headers: ["Item / Serviço", "Preço", "Observação"],
    rows: [{ item: "", price: "", note: "" }],
    visibility: { mode: "inherit", allowUsers: [] },
  };
  const nextBlocks = [...(state.currentPage.blocks || [])];
  if (insertAfterId) {
    const pos = nextBlocks.findIndex((b) => b.id === insertAfterId);
    if (pos >= 0) nextBlocks.splice(pos + 1, 0, newBlk);
    else nextBlocks.push(newBlk);
  } else {
    nextBlocks.push(newBlk);
  }
  await persistPageBlocksInline(nextBlocks, { toast: "Tabela de preços inserida!" });
  openPriceTableModal(newId);
}

function insertDividerAfter(insertAfterId) {
  if (!state.currentPage || !isGm()) return;
  const newBlk = {
    id: `blk-${Math.random().toString(36).slice(2, 8)}`,
    type: "divider",
    visibility: { mode: "inherit", allowUsers: [] },
  };
  const nextBlocks = [...(state.currentPage.blocks || [])];
  if (insertAfterId) {
    const pos = nextBlocks.findIndex((b) => b.id === insertAfterId);
    if (pos >= 0) nextBlocks.splice(pos + 1, 0, newBlk);
    else nextBlocks.push(newBlk);
  } else {
    nextBlocks.push(newBlk);
  }
  return persistPageBlocksInline(nextBlocks, { toast: "Divisória inserida!" });
}

function attachNotionEditorControls({ box, ce, getType, setType, anchorBlockId, onCancelAction, onEnter, onBackspace, onInputSync, onCheckOverflow, onExit, recordCeSnapshot, scheduleCeSnapshot, onUndo, onRedo }) {
  let menuMode = "";
  let slashMatches = [];
  let mentionMatches = [];
  let triggerLen = 0;
  let activeMenuIdx = 0;
  let menuEl = null;

  const normalizeSearch = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const syncBoxTypeClass = () => {
    box.classList.remove("is-type-h1", "is-type-h2", "is-type-h3", "is-type-paragraph", "is-type-callout", "is-type-list");
    box.classList.add(`is-type-${getType()}`);
  };
  syncBoxTypeClass();

  const closeSlashMenu = () => {
    if (menuEl) {
      menuEl.remove();
      menuEl = null;
    }
    menuMode = "";
    slashMatches = [];
    mentionMatches = [];
    triggerLen = 0;
    activeMenuIdx = 0;
  };

  const applySlashCommand = (cmdObj) => {
    if (!cmdObj) return;
    if (recordCeSnapshot) recordCeSnapshot(true);
    if (triggerLen > 0) {
      ce.focus();
      deleteCharsBeforeCaret(ce, triggerLen);
    }
    closeSlashMenu();
    if (cmdObj.action === "__image__") {
      if (onCancelAction) onCancelAction();
      pickAndInsertBlockImage(anchorBlockId);
      return;
    }
    if (cmdObj.action === "__divider__") {
      if (onCancelAction) onCancelAction();
      insertDividerAfter(anchorBlockId);
      return;
    }
    if (cmdObj.action === "__price_table__") {
      if (onCancelAction) onCancelAction();
      insertPriceTableAfter(anchorBlockId);
      return;
    }
    setType(cmdObj.action);
    syncBoxTypeClass();
    if (recordCeSnapshot) recordCeSnapshot(true);
    if (onInputSync) onInputSync();
    ce.focus();
  };

  const applyMentionPick = (pg) => {
    if (!pg) return;
    if (recordCeSnapshot) recordCeSnapshot(true);
    if (triggerLen > 0) {
      ce.focus();
      deleteCharsBeforeCaret(ce, triggerLen);
    }
    closeSlashMenu();
    const sel = window.getSelection();
    if (sel && sel.rangeCount) {
      const r = sel.getRangeAt(0);
      r.deleteContents();
      const span = document.createElement("span");
      span.className = "rt-mention";
      span.setAttribute("data-mention-id", pg.id);
      span.setAttribute("contenteditable", "false");
      span.textContent = pg.title;
      const space = document.createTextNode(" ");
      r.insertNode(space);
      r.insertNode(span);
      const after = document.createRange();
      after.setStartAfter(space);
      after.collapse(true);
      sel.removeAllRanges();
      sel.addRange(after);
    }
    if (recordCeSnapshot) recordCeSnapshot(true);
    if (onCheckOverflow && onCheckOverflow()) return;
    if (onInputSync) onInputSync();
    ce.focus();
  };

  const renderPopupMenu = () => {
    const items = menuMode === "mention" ? mentionMatches : slashMatches;
    if (!menuMode || !items.length) {
      closeSlashMenu();
      return;
    }
    if (!menuEl) {
      menuEl = document.createElement("div");
      menuEl.className = "slash-menu";
      box.appendChild(menuEl);
    }
    if (menuMode === "mention") {
      menuEl.innerHTML = mentionMatches.map((pg, idx) => {
        const dbName = dbById(pg.dbId)?.name || "Registro";
        return `
          <button type="button" class="slash-item ${idx === activeMenuIdx ? "is-active" : ""}" data-menu-idx="${idx}">
            <span style="display:inline-flex;align-items:center;gap:6px;min-width:0">${dbSvg(pg.dbId, "ico-mention")}<strong>${esc(pg.title)}</strong></span>
            <span class="slash-cmd-badge">${esc(dbName)}</span>
          </button>
        `;
      }).join("");
    } else {
      menuEl.innerHTML = slashMatches.map((item, idx) => `
        <button type="button" class="slash-item ${idx === activeMenuIdx ? "is-active" : ""}" data-menu-idx="${idx}">
          <span><strong>${esc(item.label)}</strong> <span style="opacity:0.7;font-size:12.5px">· ${esc(item.hint)}</span></span>
          <span class="slash-cmd-badge">${esc(item.cmd)}</span>
        </button>
      `).join("");
    }
    menuEl.querySelectorAll("[data-menu-idx]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => {
        e.preventDefault();
        const idx = Number(btn.dataset.menuIdx);
        if (menuMode === "mention") applyMentionPick(mentionMatches[idx]);
        else applySlashCommand(slashMatches[idx]);
      });
    });
  };

  const detectShortcutsAndSlash = () => {
    const beforeCursor = getTextBeforeCaret(ce);
    const mdRules = [
      [/^### $/, "h3"],
      [/^## $/, "h2"],
      [/^# $/, "h1"],
      [/^> $/, "callout"],
      [/^[-*] $/, "list"],
    ];
    for (const [re, nextVal] of mdRules) {
      if (re.test(beforeCursor)) {
        if (recordCeSnapshot) recordCeSnapshot(true);
        deleteCharsBeforeCaret(ce, beforeCursor.length);
        setType(nextVal);
        syncBoxTypeClass();
        closeSlashMenu();
        if (recordCeSnapshot) recordCeSnapshot(true);
        if (onInputSync) onInputSync();
        return;
      }
    }
    if (/^--- $/.test(beforeCursor)) {
      closeSlashMenu();
      if (onCancelAction) onCancelAction();
      insertDividerAfter(anchorBlockId);
      return;
    }

    const mm = beforeCursor.match(/(^|[\s([{"'])@([^@\n]{0,30})$/);
    if (mm) {
      const q = normalizeSearch(mm[2].trim());
      const curId = state.currentPage?.id || "";
      const filtered = (state.pages || [])
        .filter((pg) => pg.id !== curId && (!q || normalizeSearch(pg.title).includes(q)))
        .sort((a, b) => {
          const sa = normalizeSearch(a.title).startsWith(q) ? 0 : 1;
          const sb = normalizeSearch(b.title).startsWith(q) ? 0 : 1;
          return sa - sb || a.title.localeCompare(b.title, "pt-BR");
        })
        .slice(0, 8);
      if (filtered.length) {
        menuMode = "mention";
        mentionMatches = filtered;
        slashMatches = [];
        triggerLen = mm[2].length + 1;
        activeMenuIdx = 0;
        renderPopupMenu();
        return;
      }
    }

    const m = beforeCursor.match(/(^|\s)(\/[a-z0-9]*)$/i);
    if (m) {
      const token = m[2].toLowerCase();
      const filtered = SLASH_COMMANDS.filter((c) => c.cmd.startsWith(token) || c.label.toLowerCase().includes(token.slice(1)));
      if (filtered.length) {
        menuMode = "slash";
        slashMatches = filtered;
        mentionMatches = [];
        triggerLen = m[2].length;
        activeMenuIdx = 0;
        renderPopupMenu();
        return;
      }
    }
    closeSlashMenu();
  };

  ce.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (recordCeSnapshot) recordCeSnapshot(true);
    openRtContextMenu({
      x: e.clientX,
      y: e.clientY,
      ce,
      onApplied: () => {
        if (recordCeSnapshot) recordCeSnapshot(true);
        if (onInputSync) onInputSync();
      },
    });
  });

  ce.addEventListener("paste", (e) => {
    e.preventDefault();
    if (recordCeSnapshot) recordCeSnapshot(true);
    const txt = e.clipboardData?.getData("text/plain") || "";
    if (txt) document.execCommand("insertText", false, txt);
    if (recordCeSnapshot) recordCeSnapshot(true);
    if (onCheckOverflow && onCheckOverflow()) return;
    if (onInputSync) onInputSync();
  });

  ce.addEventListener("input", () => {
    if (ce.innerHTML === "<br>" || (getCePlainText(ce) === "" && ce.innerHTML.trim() !== "")) {
      ce.innerHTML = "";
    }
    detectShortcutsAndSlash();
    const beforeTxt = getTextBeforeCaret(ce);
    if (/[ .,;!?]$/.test(beforeTxt)) {
      if (recordCeSnapshot) recordCeSnapshot(false);
    } else if (scheduleCeSnapshot) {
      scheduleCeSnapshot();
    }
    if (onCheckOverflow && onCheckOverflow()) return;
    if (onInputSync) onInputSync();
  });

  ce.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        if (onUndo) onUndo();
        return;
      }
      if (k === "y" || (k === "z" && e.shiftKey)) {
        e.preventDefault();
        e.stopPropagation();
        if (onRedo) onRedo();
        return;
      }
    }
    const activeList = menuMode === "mention" ? mentionMatches : slashMatches;
    if (menuEl && menuMode && activeList.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        activeMenuIdx = (activeMenuIdx + 1) % activeList.length;
        renderPopupMenu();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        activeMenuIdx = (activeMenuIdx - 1 + activeList.length) % activeList.length;
        renderPopupMenu();
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        const picked = activeList[activeMenuIdx] || activeList[0];
        if (menuMode === "mention") applyMentionPick(picked);
        else applySlashCommand(picked);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeSlashMenu();
        return;
      }
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "b") {
      e.preventDefault();
      if (recordCeSnapshot) recordCeSnapshot(true);
      try { document.execCommand("styleWithCSS", false, true); } catch {}
      document.execCommand("bold", false, null);
      if (recordCeSnapshot) recordCeSnapshot(true);
      if (onInputSync) onInputSync();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "i") {
      e.preventDefault();
      if (recordCeSnapshot) recordCeSnapshot(true);
      try { document.execCommand("styleWithCSS", false, true); } catch {}
      document.execCommand("italic", false, null);
      if (recordCeSnapshot) recordCeSnapshot(true);
      if (onInputSync) onInputSync();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      if (recordCeSnapshot) recordCeSnapshot(true);
      try { document.execCommand("styleWithCSS", false, true); } catch {}
      document.execCommand("underline", false, null);
      if (recordCeSnapshot) recordCeSnapshot(true);
      if (onInputSync) onInputSync();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "h") {
      e.preventDefault();
      if (recordCeSnapshot) recordCeSnapshot(true);
      try { document.execCommand("styleWithCSS", false, true); } catch {}
      document.execCommand("hiliteColor", false, "rgba(235, 184, 62, 0.46)");
      if (recordCeSnapshot) recordCeSnapshot(true);
      if (onInputSync) onInputSync();
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (activeRtMenuEl) {
        closeRtContextMenu();
        return;
      }
      if (onExit) onExit();
      return;
    }
    if (e.key === "Backspace" && onBackspace) {
      onBackspace(e);
      if (e.defaultPrevented) return;
    }
    if (e.key === "Enter" && e.shiftKey && onCheckOverflow) {
      requestAnimationFrame(() => onCheckOverflow());
      return;
    }
    if (e.key === "Enter" && !e.shiftKey && onEnter) {
      onEnter(e);
    }
  });
}

function buildUpdatedBlockObject(prevBlk, typeVal, value) {
  const parsed = decodeBlockTypeVal(typeVal);
  if (parsed.type === "list") {
    const items = Array.isArray(value)
      ? value.filter(Boolean)
      : sanitizeRichHtml(String(value || ""))
          .split(/<br\s*\/?>/i)
          .map((s) => s.trim())
          .filter(Boolean);
    return {
      ...prevBlk,
      type: "list",
      items,
    };
  }
  const cleanHtml = sanitizeRichHtml(String(value || ""));
  if (parsed.type === "heading") {
    return {
      ...prevBlk,
      type: "heading",
      level: parsed.level,
      text: cleanHtml,
    };
  }
  return {
    ...prevBlk,
    type: parsed.type,
    text: cleanHtml,
  };
}

async function openInlineBlockEditor(blockEl, opts = {}) {
  if (!isGm() || isGmEditMode() || !state.currentPage) return;
  if (!blockEl || blockEl.classList.contains("is-editing")) return;
  const blockId = blockEl.dataset.blockId;
  if (activeInlineSession && activeInlineSession.blockId !== blockId) {
    const prevSess = activeInlineSession;
    if (prevSess.isDirty() || prevSess.isVirgin) {
      await prevSess.commit({ focusBlockId: blockId, cursorPos: opts.cursorPos ?? 99999 });
      return;
    }
    prevSess.restoreInPlace();
  }
  const blocks = state.currentPage.blocks || [];
  const idx = blocks.findIndex((b) => b.id === blockId);
  if (idx < 0) return;

  const preEditPageSnapshot = clonePageSnapshot(state.currentPage);
  const blk = blocks[idx];
  const origNodes = Array.from(blockEl.childNodes);
  const wasDraggable = blockEl.draggable;
  blockEl.classList.add("is-editing");
  blockEl.draggable = false;
  let currentTypeVal = encodeBlockTypeVal(blk.type, blk.level);

  blockEl.innerHTML = `
    <div class="inline-editor-box is-type-${currentTypeVal}">
      <span class="inline-callout-ico" contenteditable="false">${ICONS.scroll("ico-lg")}</span>
      <div class="notion-ce" contenteditable="true" spellcheck="true" data-placeholder="Escreva ou digite / (/h1, /h2, /nota, /lista, /imagem)..."></div>
    </div>
  `;

  const box = blockEl.querySelector(".inline-editor-box");
  const ce = box.querySelector(".notion-ce");
  if (blk.type === "list") {
    ce.innerHTML = (blk.items || []).map((it) => renderInlineRichText(it, { forEditor: true })).join("<br>");
  } else {
    ce.innerHTML = blk.text ? renderInlineRichText(blk.text, { forEditor: true }) : "";
  }
  const initialCeHtml = ce.innerHTML;
  const initialTypeVal = currentTypeVal;
  ce.focus();
  const cPos = typeof opts.cursorPos === "number" ? opts.cursorPos : 99999;
  setCaretAtCharOffset(ce, cPos);

  let committed = false;
  let blurTimer = null;

  const ceHistory = [{ html: ce.innerHTML, caret: getCaretPlainOffset(ce) }];
  let ceHistIdx = 0;
  let ceHistTimer = null;

  const recordCeSnapshot = () => {
    clearTimeout(ceHistTimer);
    const html = ce.innerHTML;
    const caret = getCaretPlainOffset(ce);
    const cur = ceHistory[ceHistIdx];
    if (cur && cur.html === html) return;
    ceHistory.splice(ceHistIdx + 1);
    ceHistory.push({ html, caret });
    if (ceHistory.length > 80) ceHistory.shift();
    ceHistIdx = ceHistory.length - 1;
  };

  const scheduleCeSnapshot = () => {
    clearTimeout(ceHistTimer);
    ceHistTimer = setTimeout(() => recordCeSnapshot(), 320);
  };

  const syncLiveBlockToServer = () => {
    if (committed || !state.currentPage) return;
    const curBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
    const tIdx = curBlocks.findIndex((b) => b.id === blockId);
    if (tIdx < 0) return;
    const val = extractCeValue(ce, currentTypeVal);
    curBlocks[tIdx] = buildUpdatedBlockObject(curBlocks[tIdx], currentTypeVal, val);
    scheduleQuietBlockSave({ ...state.currentPage, blocks: curBlocks });
  };

  const applyCeHistoryStep = (delta) => {
    clearTimeout(ceHistTimer);
    if (delta < 0) {
      const cur = ceHistory[ceHistIdx];
      if (!cur || cur.html !== ce.innerHTML) {
        recordCeSnapshot();
      }
    }
    const nextIdx = ceHistIdx + delta;
    if (nextIdx < 0) return false;
    if (nextIdx >= ceHistory.length) return true;
    ceHistIdx = nextIdx;
    const snap = ceHistory[ceHistIdx];
    ce.innerHTML = snap.html;
    ce.focus();
    setCaretAtCharOffset(ce, snap.caret);
    syncLiveBlockToServer();
    return true;
  };

  const buildNextBlocksSnapshot = (overrideVal = null) => {
    const val = overrideVal !== null ? overrideVal : extractCeValue(ce, currentTypeVal);
    const nextBlocks = (state.currentPage?.blocks || []).map((b) => ({ ...b }));
    const targetIdx = nextBlocks.findIndex((b) => b.id === blockId);
    if (targetIdx < 0) return null;
    const isEmpty = Array.isArray(val) ? val.length === 0 : !val;
    if (isEmpty) {
      nextBlocks.splice(targetIdx, 1);
      return { nextBlocks, deleted: true, targetIdx };
    }
    nextBlocks[targetIdx] = buildUpdatedBlockObject(nextBlocks[targetIdx], currentTypeVal, val);
    return { nextBlocks, deleted: false, targetIdx };
  };

  const releaseSession = () => {
    clearTimeout(blurTimer);
    clearTimeout(ceHistTimer);
    closeRtContextMenu();
    clearTimeout(inlineDebounceTimer);
    if (activeInlineSession?.blockId === blockId) activeInlineSession = null;
  };

  const restoreInPlace = () => {
    if (committed) return;
    committed = true;
    releaseSession();
    blockEl.classList.remove("is-editing");
    blockEl.draggable = wasDraggable;
    blockEl.replaceChildren(...origNodes);
  };

  const commitAndExit = async (extraOpts = {}) => {
    if (committed) return;
    committed = true;
    releaseSession();
    const isDirty = Boolean(opts.isVirgin) || ce.innerHTML !== initialCeHtml || currentTypeVal !== initialTypeVal;
    const snap = buildNextBlocksSnapshot();
    if (!snap) return;
    if (!isDirty && !snap.deleted && !extraOpts.focusBlockId) {
      blockEl.classList.remove("is-editing");
      blockEl.draggable = wasDraggable;
      blockEl.replaceChildren(...origNodes);
      return;
    }
    const trackH1 = !snap.deleted && currentTypeVal === "h1" ? blockId : "";
    await persistPageBlocksInline(snap.nextBlocks, {
      ...extraOpts,
      ...(trackH1 ? { trackHeadingBlockId: trackH1 } : {}),
      historyPrevPage: preEditPageSnapshot,
      silentToast: true,
    });
  };

  activeInlineSession = {
    blockId,
    isVirgin: Boolean(opts.isVirgin),
    isDirty: () => ce.innerHTML !== initialCeHtml || currentTypeVal !== initialTypeVal,
    commit: (extraOpts) => commitAndExit(extraOpts),
    restoreInPlace,
    flushIntoBlocks: (targetBlocks) => {
      committed = true;
      releaseSession();
      const tIdx = targetBlocks.findIndex((b) => b.id === blockId);
      if (tIdx < 0) return;
      const val = extractCeValue(ce, currentTypeVal);
      const isEmpty = Array.isArray(val) ? val.length === 0 : !val;
      if (isEmpty) targetBlocks.splice(tIdx, 1);
      else targetBlocks[tIdx] = buildUpdatedBlockObject(targetBlocks[tIdx], currentTypeVal, val);
    },
    release: releaseSession,
  };

  const lockBookScrollZero = () => {
    const pageBody = blockEl.closest(".heavy-page-body");
    if (pageBody) {
      pageBody.scrollTop = 0;
      pageBody.scrollLeft = 0;
    }
    const heavyPage = blockEl.closest(".heavy-page");
    if (heavyPage) {
      heavyPage.scrollTop = 0;
      heavyPage.scrollLeft = 0;
    }
  };

  const handleLiveBookOverflow = () => {
    if (committed || !isBookViewerActive() || !state.currentPage) return false;
    const pageBody = blockEl.closest(".heavy-page-body");
    if (!pageBody) return false;
    lockBookScrollZero();

    const bodyRect = pageBody.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    if (bodyRect.height < 20 || boxRect.bottom <= bodyRect.bottom - 10) return false;

    const fullCaretPos = getCaretPlainOffset(ce);
    const moveWholeBlockToNextPage = () => {
      if (pageBody.querySelectorAll(".prose-block").length <= 1) return false;
      const snap = buildNextBlocksSnapshot();
      if (!snap || snap.deleted) return false;
      committed = true;
      releaseSession();
      persistPageBlocksInline(snap.nextBlocks, {
        focusBlockId: blockId,
        cursorPos: fullCaretPos,
        historyPrevPage: preEditPageSnapshot,
        silentToast: true,
      });
      return true;
    };

    if (currentTypeVal === "h1" || currentTypeVal === "h2" || currentTypeVal === "h3") {
      return moveWholeBlockToNextPage();
    }

    const scale = box.offsetHeight > 0 ? (boxRect.height / box.offsetHeight) : 1;
    const maxBoxUnscaledH = ((bodyRect.bottom - 10) - boxRect.top) / scale;
    if (maxBoxUnscaledH < 24) return moveWholeBlockToNextPage();

    const probeHost = blockEl.parentElement || pageBody;
    const probeBox = document.createElement("div");
    probeBox.className = `inline-editor-box is-type-${currentTypeVal}`;
    probeBox.style.cssText = `position:absolute;top:0;left:-9999px;width:${box.offsetWidth}px;visibility:hidden;pointer-events:none;margin:0;`;
    const probeCe = document.createElement("div");
    probeCe.className = "notion-ce";
    probeBox.appendChild(probeCe);
    probeHost.appendChild(probeBox);

    try {
      const fitsHtml = (html) => {
        probeCe.innerHTML = html;
        return probeBox.offsetHeight <= maxBoxUnscaledH;
      };

      const contBudget = Math.max(120, BOOK_BODY_MAX_H - 72);

      if (currentTypeVal === "list") {
        const cleaned = sanitizeRichHtml(ce.innerHTML);
        const rawLines = cleaned.split(/<br\s*\/?>/i);
        if (rawLines.length <= 1) return moveWholeBlockToNextPage();

        let lo = 1;
        let hi = rawLines.length - 1;
        let best = 0;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          if (fitsHtml(rawLines.slice(0, mid).join("<br>"))) {
            best = mid;
            lo = mid + 1;
          } else {
            hi = mid - 1;
          }
        }
        if (best <= 0) return moveWholeBlockToNextPage();

        const probeTmp = document.createElement("div");
        const itemsPlainLen = (items) => (items || []).reduce((acc, it) => {
          probeTmp.innerHTML = it;
          return acc + probeTmp.textContent.replace(/\u200B/g, "").length;
        }, 0) + Math.max(0, (items || []).length - 1);
        const toItems = (arr) => arr.map((s) => s.trim()).filter((line) => {
          if (!line) return false;
          probeTmp.innerHTML = line;
          return probeTmp.textContent.replace(/\u200B/g, "").trim().length > 0;
        });
        const keepItems = toItems(rawLines.slice(0, best));
        const tailItems = toItems(rawLines.slice(best));
        if (!keepItems.length) return moveWholeBlockToNextPage();

        const beforePlainLen = itemsPlainLen(keepItems);
        const nextBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
        const tIdx = nextBlocks.findIndex((b) => b.id === blockId);
        if (tIdx < 0) return false;
        const baseVis = { ...(nextBlocks[tIdx].visibility || { mode: "inherit", allowUsers: [] }) };
        nextBlocks[tIdx] = buildUpdatedBlockObject(nextBlocks[tIdx], "list", keepItems);

        const tailChunks = tailItems.length
          ? splitBlockToPageChunks({ id: "tmp", type: "list", items: tailItems, visibility: baseVis }, contBudget, contBudget, false)
          : [{ type: "list", items: [] }];
        const tailBlocks = tailChunks.map((ch) => ({
          id: `blk-${Math.random().toString(36).slice(2, 8)}`,
          type: "list",
          items: ch.items || [],
          visibility: { ...baseVis },
        }));
        nextBlocks.splice(tIdx + 1, 0, ...tailBlocks);

        committed = true;
        clearTimeout(ceHistTimer);
        closeRtContextMenu();
        clearTimeout(inlineDebounceTimer);
        const inTail = fullCaretPos >= beforePlainLen + 1;
        let targetFocusId = blockId;
        let targetPos = fullCaretPos;
        if (inTail) {
          let rem = Math.max(0, fullCaretPos - (beforePlainLen + 1));
          targetFocusId = tailBlocks[0].id;
          for (let ci = 0; ci < tailBlocks.length; ci++) {
            const cLen = itemsPlainLen(tailBlocks[ci].items);
            if (rem <= cLen || ci === tailBlocks.length - 1) {
              targetFocusId = tailBlocks[ci].id;
              targetPos = Math.min(rem, cLen);
              break;
            }
            rem -= (cLen + 1);
          }
        }
        persistPageBlocksInline(nextBlocks, {
          focusBlockId: targetFocusId,
          cursorPos: targetPos,
          isVirgin: inTail && tailItems.length === 0,
          historyPrevPage: preEditPageSnapshot,
          silentToast: true,
        });
        return true;
      }

      const pts = collectRichSplitPoints(ce, { skipTrailingSentinelBr: true });
      if (!pts.length) return moveWholeBlockToNextPage();

      let lo = 0;
      let hi = pts.length - 1;
      let bestIdx = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const pt = pts[mid];
        const r = document.createRange();
        r.selectNodeContents(ce);
        r.setEnd(pt.container, pt.offset);
        if (fitsHtml(sanitizeRichNodes(r.cloneContents()))) {
          bestIdx = mid;
          lo = mid + 1;
        } else {
          hi = mid - 1;
        }
      }
      if (bestIdx < 0) return moveWholeBlockToNextPage();

      const bestPt = pts[bestIdx];
      const rBefore = document.createRange();
      rBefore.selectNodeContents(ce);
      rBefore.setEnd(bestPt.container, bestPt.offset);
      const beforeHtml = serializeRangeRich(rBefore);
      const chkDiv = document.createElement("div");
      chkDiv.innerHTML = beforeHtml;
      if (!chkDiv.textContent.replace(/\u200B/g, "").trim()) {
        return moveWholeBlockToNextPage();
      }

      const rAfter = document.createRange();
      rAfter.selectNodeContents(ce);
      if (bestPt.br) rAfter.setStartAfter(bestPt.br);
      else rAfter.setStart(bestPt.container, bestPt.offset);
      let afterHtml = serializeRangeRich(rAfter);
      if (bestPt.br) {
        afterHtml = afterHtml.replace(/^<br\s*\/?>/i, "");
      }
      const trimmedLeadSpace = !bestPt.br && /^ /.test(afterHtml);
      if (trimmedLeadSpace) afterHtml = afterHtml.slice(1);

      const sel = window.getSelection();
      const curRange = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
      const caretInTail = curRange && ce.contains(curRange.startContainer) &&
        curRange.compareBoundaryPoints(Range.START_TO_START, rAfter) >= 0;
      let tailOffset = 0;
      if (caretInTail) {
        const rToCaret = document.createRange();
        rToCaret.setStart(rAfter.startContainer, rAfter.startOffset);
        rToCaret.setEnd(curRange.startContainer, curRange.startOffset);
        tailOffset = rangeToPlainWithBreaks(rToCaret).length;
        if (trimmedLeadSpace && tailOffset > 0) tailOffset -= 1;
      }

      const nextBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
      const tIdx = nextBlocks.findIndex((b) => b.id === blockId);
      if (tIdx < 0) return false;
      const baseVis = { ...(nextBlocks[tIdx].visibility || { mode: "inherit", allowUsers: [] }) };
      const parsedCur = decodeBlockTypeVal(currentTypeVal);
      const tailType = parsedCur.type === "callout" ? "callout" : "paragraph";
      nextBlocks[tIdx] = buildUpdatedBlockObject(nextBlocks[tIdx], currentTypeVal, beforeHtml);

      let tailBlocks = [];
      if (afterHtml) {
        const chunks = splitBlockToPageChunks(
          { id: "tmp", type: tailType, text: afterHtml, _chunkHtml: afterHtml, visibility: baseVis },
          contBudget,
          contBudget,
          false
        );
        tailBlocks = chunks.map((ch) => buildUpdatedBlockObject(
          { id: `blk-${Math.random().toString(36).slice(2, 8)}`, visibility: { ...baseVis } },
          tailType,
          ch._chunkHtml ?? ch.text ?? ""
        ));
      } else {
        tailBlocks = [{
          id: `blk-${Math.random().toString(36).slice(2, 8)}`,
          type: tailType,
          text: "",
          visibility: { ...baseVis },
        }];
      }
      nextBlocks.splice(tIdx + 1, 0, ...tailBlocks);

      let targetFocusId = blockId;
      let targetCursorPos = fullCaretPos;
      if (caretInTail) {
        let rem = tailOffset;
        targetFocusId = tailBlocks[0].id;
        targetCursorPos = tailOffset;
        for (let ci = 0; ci < tailBlocks.length; ci++) {
          chkDiv.innerHTML = tailBlocks[ci].text || "";
          const rr = document.createRange();
          rr.selectNodeContents(chkDiv);
          const cLen = rangeToPlainWithBreaks(rr).length;
          if (rem <= cLen || ci === tailBlocks.length - 1) {
            targetFocusId = tailBlocks[ci].id;
            targetCursorPos = Math.min(rem, cLen);
            break;
          }
          rem -= cLen;
        }
      }

      committed = true;
      clearTimeout(ceHistTimer);
      closeRtContextMenu();
      clearTimeout(inlineDebounceTimer);
      persistPageBlocksInline(nextBlocks, {
        focusBlockId: targetFocusId,
        cursorPos: targetCursorPos,
        isVirgin: caretInTail && !afterHtml,
        historyPrevPage: preEditPageSnapshot,
        silentToast: true,
      });
      return true;
    } finally {
      probeBox.remove();
    }
  };

  const scheduleBlurCommit = () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      if (committed || activeRtMenuEl) return;
      if (document.activeElement && box.contains(document.activeElement)) return;
      commitAndExit();
    }, 16);
  };

  ce.addEventListener("blur", () => {
    if (committed || activeRtMenuEl) return;
    if (isPointerDownGlobal) {
      const onUp = () => {
        window.removeEventListener("mouseup", onUp, true);
        scheduleBlurCommit();
      };
      window.addEventListener("mouseup", onUp, true);
    } else {
      scheduleBlurCommit();
    }
  });

  box.addEventListener("click", (e) => e.stopPropagation());

  attachNotionEditorControls({
    box,
    ce,
    getType: () => currentTypeVal,
    setType: (v) => { currentTypeVal = v; },
    anchorBlockId: blockId,
    recordCeSnapshot,
    scheduleCeSnapshot,
    onCheckOverflow: handleLiveBookOverflow,
    onUndo: () => {
      if (applyCeHistoryStep(-1)) return;
      if (pageHistoryId === state.currentPage?.id && pageUndoStack.length) {
        committed = true;
        releaseSession();
        state.currentPage = preEditPageSnapshot;
        performPageUndo();
      }
    },
    onRedo: () => {
      applyCeHistoryStep(1);
    },
    onCancelAction: () => { committed = true; releaseSession(); },
    onExit: commitAndExit,
    onInputSync: syncLiveBlockToServer,
    onBackspace: (e) => {
      if (getCePlainText(ce).trim() !== "" || getCaretPlainOffset(ce) !== 0) return;
      e.preventDefault();
      committed = true;
      releaseSession();
      const nextBlocks = (state.currentPage?.blocks || []).map((b) => ({ ...b }));
      const tIdx = nextBlocks.findIndex((b) => b.id === blockId);
      if (tIdx < 0) return;
      nextBlocks.splice(tIdx, 1);
      let prevId = "";
      for (let i = tIdx - 1; i >= 0; i--) {
        if (["paragraph", "callout", "list", "heading"].includes(nextBlocks[i].type)) {
          prevId = nextBlocks[i].id;
          break;
        }
      }
      persistPageBlocksInline(nextBlocks, {
        focusBlockId: prevId,
        cursorPos: 99999,
        historyPrevPage: preEditPageSnapshot,
        silentToast: true,
      });
    },
    onEnter: (e) => {
      const sel = window.getSelection();
      const caretRange = sel && sel.rangeCount ? sel.getRangeAt(0) : null;

      if (currentTypeVal === "list" && !(e.ctrlKey || e.metaKey)) {
        const beforePlain = getTextBeforeCaret(ce);
        const fullPlain = getCePlainText(ce);
        const atEnd = beforePlain.length >= fullPlain.length;
        const lines = beforePlain.split("\n");
        const lastEmpty = lines.length >= 2 && lines[lines.length - 1].trim() === "";
        if (!(atEnd && lastEmpty)) {
          e.preventDefault();
          recordCeSnapshot();
          document.execCommand("insertLineBreak", false, null);
          recordCeSnapshot();
          if (handleLiveBookOverflow()) return;
          return;
        }
        e.preventDefault();
        committed = true;
        releaseSession();
        const cleanedItems = extractCeValue(ce, "list");
        const nextBlocks = (state.currentPage?.blocks || []).map((b) => ({ ...b }));
        const tIdx = nextBlocks.findIndex((b) => b.id === blockId);
        if (tIdx < 0) return;
        if (cleanedItems.length) {
          nextBlocks[tIdx] = buildUpdatedBlockObject(nextBlocks[tIdx], "list", cleanedItems);
        } else {
          nextBlocks.splice(tIdx, 1);
        }
        const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
        const insertPos = cleanedItems.length ? tIdx + 1 : tIdx;
        nextBlocks.splice(insertPos, 0, {
          id: virginId,
          type: "paragraph",
          text: "",
          visibility: { mode: "inherit", allowUsers: [] },
        });
        persistPageBlocksInline(nextBlocks, {
          focusBlockId: virginId,
          cursorPos: 0,
          isVirgin: true,
          historyPrevPage: preEditPageSnapshot,
          silentToast: true,
        });
        return;
      }

      e.preventDefault();
      committed = true;
      releaseSession();

      let beforeHtml = "";
      let afterHtml = "";
      if (caretRange && ce.contains(caretRange.startContainer)) {
        const rBefore = document.createRange();
        rBefore.selectNodeContents(ce);
        rBefore.setEnd(caretRange.startContainer, caretRange.startOffset);
        beforeHtml = serializeRangeRich(rBefore);

        const rAfter = document.createRange();
        rAfter.selectNodeContents(ce);
        rAfter.setStart(caretRange.endContainer, caretRange.endOffset);
        afterHtml = serializeRangeRich(rAfter);
      } else {
        beforeHtml = sanitizeRichHtml(ce.innerHTML);
      }

      const probe = document.createElement("div");
      probe.innerHTML = beforeHtml;
      const hadBefore = probe.textContent.replace(/\u200B/g, "").trim().length > 0;

      const nextBlocks = (state.currentPage?.blocks || []).map((b) => ({ ...b }));
      const tIdx = nextBlocks.findIndex((b) => b.id === blockId);
      if (tIdx < 0) return;

      if (hadBefore) {
        nextBlocks[tIdx] = buildUpdatedBlockObject(nextBlocks[tIdx], currentTypeVal, beforeHtml);
      } else {
        nextBlocks.splice(tIdx, 1);
      }

      const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
      const insertPos = hadBefore ? tIdx + 1 : tIdx;
      nextBlocks.splice(insertPos, 0, {
        id: virginId,
        type: "paragraph",
        text: afterHtml,
        visibility: { mode: "inherit", allowUsers: [] },
      });
      const trackH1 = hadBefore && currentTypeVal === "h1" ? blockId : "";
      persistPageBlocksInline(nextBlocks, {
        ...(trackH1 ? { trackHeadingBlockId: trackH1 } : {}),
        focusBlockId: virginId,
        cursorPos: 0,
        isVirgin: true,
        historyPrevPage: preEditPageSnapshot,
        silentToast: true,
      });
    },
  });
}

function openInlineHeadingEditor(bannerEl) {
  if (!isGm() || isGmEditMode() || !state.currentPage) return;
  if (!bannerEl || bannerEl.classList.contains("is-editing")) return;
  const blockId = bannerEl.dataset.headingBlockId;
  let hadDirtyPrev = false;
  if (activeInlineSession) {
    if (activeInlineSession.isDirty() || activeInlineSession.isVirgin) {
      hadDirtyPrev = true;
      activeInlineSession.flushIntoBlocks(state.currentPage.blocks || []);
    } else {
      activeInlineSession.restoreInPlace();
    }
  }
  const blocks = state.currentPage.blocks || [];
  const blk = blocks.find((b) => b.id === blockId);
  if (!blk) return;

  bannerEl.classList.add("is-editing");
  bannerEl.innerHTML = `
    <input class="input" data-inline-head-inp value="${esc(blk.text || "")}" style="flex:1;min-width:160px;padding:3px 8px;font-family:inherit;font-size:inherit;font-weight:inherit;color:inherit;letter-spacing:inherit;background:transparent;border:none;border-bottom:1.5px solid var(--rubric);border-radius:0;outline:none" />
  `;
  const inp = bannerEl.querySelector("[data-inline-head-inp]");
  inp.focus();
  inp.select();

  let committed = false;
  const commitHeading = async (spawnVirginLine = false) => {
    if (committed) return;
    committed = true;
    const val = inp.value.trim() || blk.text || "Seção";
    const nextBlocks = (state.currentPage.blocks || []).map((b) =>
      b.id === blockId ? { ...b, text: val } : { ...b }
    );
    if (!spawnVirginLine) {
      await persistPageBlocksInline(nextBlocks, { trackHeadingBlockId: blockId, silentToast: !hadDirtyPrev });
      return;
    }
    const hIdx = nextBlocks.findIndex((b) => b.id === blockId);
    const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
    nextBlocks.splice(hIdx >= 0 ? hIdx + 1 : nextBlocks.length, 0, {
      id: virginId,
      type: "paragraph",
      text: "",
      visibility: { mode: "inherit", allowUsers: [] },
    });
    await persistPageBlocksInline(nextBlocks, {
      trackHeadingBlockId: blockId,
      focusBlockId: virginId,
      cursorPos: 0,
      isVirgin: true,
      silentToast: true,
    });
  };
  inp.addEventListener("click", (e) => e.stopPropagation());
  inp.addEventListener("blur", () => commitHeading(false));
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); commitHeading(false); }
    if (e.key === "Enter") { e.preventDefault(); commitHeading(true); }
  });
}

function openInlineQuickComposer(boxEl, initialType = "paragraph") {
  if (!isGm() || isGmEditMode() || !state.currentPage || !boxEl) return;
  if (activeInlineSession) {
    if (activeInlineSession.isDirty() || activeInlineSession.isVirgin) {
      activeInlineSession.flushIntoBlocks(state.currentPage.blocks || []);
    } else {
      activeInlineSession.restoreInPlace();
    }
  }
  const insertAfterId = boxEl.dataset.insertAfter || "";
  if (initialType === "image") {
    pickAndInsertBlockImage(insertAfterId);
    return;
  }
  const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
  const newBlk = {
    id: virginId,
    type: initialType === "h1" ? "heading" : initialType,
    ...(initialType === "h1" ? { level: 1 } : {}),
    text: "",
    visibility: { mode: "inherit", allowUsers: [] },
  };
  const nextBlocks = [...(state.currentPage.blocks || [])];
  if (insertAfterId) {
    const pos = nextBlocks.findIndex((b) => b.id === insertAfterId);
    if (pos >= 0) nextBlocks.splice(pos + 1, 0, newBlk);
    else nextBlocks.push(newBlk);
  } else {
    nextBlocks.push(newBlk);
  }
  persistPageBlocksInline(nextBlocks, {
    focusBlockId: virginId,
    cursorPos: 0,
    isVirgin: true,
    silentToast: true,
  });
}

async function moveBlockByDelta(blockId, delta) {
  if (!state.currentPage || !isGm()) return;
  const nextBlocks = [...(state.currentPage.blocks || [])];
  const idx = nextBlocks.findIndex((b) => b.id === blockId);
  const to = idx + delta;
  if (idx < 0 || to < 0 || to >= nextBlocks.length) return;
  [nextBlocks[idx], nextBlocks[to]] = [nextBlocks[to], nextBlocks[idx]];
  await persistPageBlocksInline(nextBlocks, { toast: "Ordem atualizada!" });
}

async function reorderBlockDrop(dragId, targetId, placeAfter) {
  if (!state.currentPage || !isGm() || !dragId || !targetId || dragId === targetId) return;
  const nextBlocks = [...(state.currentPage.blocks || [])];
  const fromIdx = nextBlocks.findIndex((b) => b.id === dragId);
  if (fromIdx < 0) return;
  const [moved] = nextBlocks.splice(fromIdx, 1);
  const toIdx = nextBlocks.findIndex((b) => b.id === targetId);
  if (toIdx < 0) return;
  nextBlocks.splice(placeAfter ? toIdx + 1 : toIdx, 0, moved);
  await persistPageBlocksInline(nextBlocks, { toast: "Bloco reordenado!" });
}

async function moveSectionByHeading(headingBlockId, delta) {
  if (!state.currentPage || !isGm()) return;
  const blocks = state.currentPage.blocks || [];
  const intro = [];
  const slices = [];
  let cur = null;
  for (const b of blocks) {
    if (b.type === "heading" && (b.level || 1) === 1 && b.text?.trim()) {
      cur = { id: b.id, blocks: [b] };
      slices.push(cur);
    } else if (cur) {
      cur.blocks.push(b);
    } else {
      intro.push(b);
    }
  }
  const sIdx = slices.findIndex((s) => s.id === headingBlockId);
  const toIdx = sIdx + delta;
  if (sIdx < 0 || toIdx < 0 || toIdx >= slices.length) return;
  [slices[sIdx], slices[toIdx]] = [slices[toIdx], slices[sIdx]];
  const nextBlocks = [...intro, ...slices.flatMap((s) => s.blocks)];
  await persistPageBlocksInline(nextBlocks, {
    trackHeadingBlockId: headingBlockId,
    toast: "Ordem das seções atualizada!",
  });
}

function readSectionVisibilityRule(targetKey) {
  const p = state.currentPage;
  if (!p) return { mode: "inherit", allowUsers: [] };
  if (targetKey === "gallery") return p.layoutData?.galleryVisibility || { mode: "inherit", allowUsers: [] };
  if (targetKey === "intro") return p.layoutData?.introVisibility || { mode: "inherit", allowUsers: [] };
  if (targetKey.startsWith("heading:")) {
    const bid = targetKey.slice(8);
    const blk = (p.blocks || []).find((b) => b.id === bid);
    return blk?.visibility || { mode: "inherit", allowUsers: [] };
  }
  return { mode: "inherit", allowUsers: [] };
}

async function updateSectionVisibility(targetKey, nextRule) {
  if (!state.currentPage || !isGm()) return;
  const p = state.currentPage;
  const restricted = nextRule.mode === "gm" || nextRule.mode === "players";
  if (targetKey === "gallery") {
    const nextLd = { ...(p.layoutData || {}), galleryVisibility: nextRule };
    await persistPageInline({ ...p, layoutData: nextLd }, {
      toast: restricted ? "Galeria ocultada dos jogadores." : "Galeria liberada!",
    });
    return;
  }
  if (targetKey === "intro") {
    const nextLd = { ...(p.layoutData || {}), introVisibility: nextRule };
    await persistPageInline({ ...p, layoutData: nextLd }, {
      toast: restricted ? "Seção ocultada dos jogadores." : "Seção liberada!",
    });
    return;
  }
  if (targetKey.startsWith("heading:")) {
    const bid = targetKey.slice(8);
    const nextBlocks = (p.blocks || []).map((b) => (b.id === bid ? { ...b, visibility: nextRule } : b));
    await persistPageBlocksInline(nextBlocks, {
      trackHeadingBlockId: bid,
      toast: restricted ? "Seção ocultada dos jogadores." : "Seção liberada!",
    });
  }
}

let draggedBlockId = "";

function bindInlineEditEvents(scopeEl = document) {
  if (!scopeEl || !isGm() || isGmEditMode()) return;

  scopeEl.querySelectorAll(".prose-block[data-block-id]").forEach((el) => {
    if (el.dataset.dndBound) return;
    el.dataset.dndBound = "1";
    const bid = el.dataset.blockId;
    if (!bid) return;
    el.addEventListener("dragstart", (e) => {
      if (el.classList.contains("is-editing")) { e.preventDefault(); return; }
      draggedBlockId = bid;
      el.classList.add("is-dragging");
      e.dataTransfer?.setData("text/plain", bid);
    });
    el.addEventListener("dragend", () => {
      draggedBlockId = "";
      el.classList.remove("is-dragging");
      document.querySelectorAll(".is-drop-before, .is-drop-after").forEach((n) => n.classList.remove("is-drop-before", "is-drop-after"));
    });
    el.addEventListener("dragover", (e) => {
      if (!draggedBlockId || draggedBlockId === bid) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const after = e.clientY > rect.top + rect.height / 2;
      el.classList.toggle("is-drop-after", after);
      el.classList.toggle("is-drop-before", !after);
    });
    el.addEventListener("dragleave", () => {
      el.classList.remove("is-drop-before", "is-drop-after");
    });
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      const after = el.classList.contains("is-drop-after");
      el.classList.remove("is-drop-before", "is-drop-after");
      const srcId = draggedBlockId || e.dataTransfer?.getData("text/plain") || "";
      draggedBlockId = "";
      if (srcId && srcId !== bid) reorderBlockDrop(srcId, bid, after);
    });
  });

  scopeEl.querySelectorAll("[data-open-statblock]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openStatblockModal();
    })
  );

  scopeEl.querySelectorAll("[data-edit-relationships]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      openRelationshipsModal();
    })
  );

  scopeEl.querySelectorAll("[data-blk-move]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const blkEl = btn.closest(".prose-block[data-block-id]");
      if (blkEl?.dataset.blockId) moveBlockByDelta(blkEl.dataset.blockId, Number(btn.dataset.blkMove));
    })
  );
  scopeEl.querySelectorAll("[data-blk-vis]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const bid = btn.dataset.blkVis;
      const blk = (state.currentPage?.blocks || []).find((b) => b.id === bid);
      if (!blk) return;
      const nextRule = isRestrictedVis(blk.visibility)
        ? { mode: "inherit", allowUsers: [] }
        : { mode: "gm", allowUsers: [] };
      const nextBlocks = (state.currentPage.blocks || []).map((b) =>
        b.id === bid ? { ...b, visibility: nextRule } : b
      );
      persistPageBlocksInline(nextBlocks, {
        toast: nextRule.mode === "gm" ? "Ocultado dos jogadores." : "Visível aos jogadores.",
      });
    })
  );
  scopeEl.querySelectorAll("[data-edit-price-table]").forEach((el) =>
    el.addEventListener("click", (e) => {
      if (!isGm() || isGmEditMode()) return;
      if (e.target.closest(".block-hover-bar")) return;
      e.stopPropagation();
      const bid = el.dataset.editPriceTable || el.closest(".prose-block[data-block-id]")?.dataset.blockId || "";
      if (bid) openPriceTableModal(bid);
    })
  );

  scopeEl.querySelectorAll("[data-blk-del]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const bid = btn.dataset.blkDel;
      const nextBlocks = (state.currentPage?.blocks || []).filter((b) => b.id !== bid);
      persistPageBlocksInline(nextBlocks, { toast: "Bloco removido." });
    })
  );

  scopeEl.querySelectorAll("[data-sec-move]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const [hid, dirStr] = (btn.dataset.secMove || "").split(":");
      if (hid) moveSectionByHeading(hid, Number(dirStr));
    })
  );
  scopeEl.querySelectorAll("[data-sec-vis-toggle]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.secVisToggle;
      const cur = readSectionVisibilityRule(key);
      const nextRule = isRestrictedVis(cur)
        ? { mode: "inherit", allowUsers: [] }
        : { mode: "gm", allowUsers: [] };
      updateSectionVisibility(key, nextRule);
    })
  );
  scopeEl.querySelectorAll("[data-sec-vis-modal]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.secVisModal;
      openVisibilityModal("Visibilidade da seção", readSectionVisibilityRule(key), true, async (rule) => {
        await updateSectionVisibility(key, rule);
      });
    })
  );

  scopeEl.querySelectorAll("[data-gal-upload]").forEach((inp) =>
    inp.addEventListener("change", async () => {
      const files = [...(inp.files || [])];
      if (!files.length || !state.currentPage) return;
      try {
        const added = [];
        for (const f of files) {
          const url = await uploadImageFile(f);
          added.push({
            id: `gal-${Math.random().toString(36).slice(2, 8)}`,
            url,
            caption: f.name.replace(/\.[^.]+$/, ""),
            visibility: { mode: "inherit", allowUsers: [] },
          });
        }
        const curGal = Array.isArray(state.currentPage.layoutData?.gallery) ? state.currentPage.layoutData.gallery : [];
        const nextLd = { ...(state.currentPage.layoutData || {}), gallery: [...curGal, ...added] };
        await persistPageInline({ ...state.currentPage, layoutData: nextLd }, {
          toast: `${added.length} foto(s) adicionada(s) à Galeria!`,
        });
      } catch (err) {
        alert(err.message);
      }
    })
  );
  const readGalleryPhotoVisibility = (visKey) => {
    const p = state.currentPage;
    if (!p || !visKey) return { mode: "inherit", allowUsers: [] };
    const sep = visKey.indexOf(":");
    const source = sep >= 0 ? visKey.slice(0, sep) : "gallery";
    const gid = sep >= 0 ? visKey.slice(sep + 1) : visKey;
    if (source === "portrait") return p.hiddenProperties?.["Arquivos e mídia"] || { mode: "all", allowUsers: [] };
    if (source === "block") {
      const blk = (p.blocks || []).find((b) => b.id === gid);
      return blk?.visibility || { mode: "inherit", allowUsers: [] };
    }
    const item = (p.layoutData?.gallery || []).find((g) => g.id === gid);
    return item?.visibility || { mode: "inherit", allowUsers: [] };
  };

  const updateGalleryPhotoVisibility = async (visKey, nextRule) => {
    const p = state.currentPage;
    if (!p || !visKey) return;
    const sep = visKey.indexOf(":");
    const source = sep >= 0 ? visKey.slice(0, sep) : "gallery";
    const gid = sep >= 0 ? visKey.slice(sep + 1) : visKey;
    const msg = isRestrictedVis(nextRule) ? "Foto ocultada dos jogadores." : "Foto visível aos jogadores!";
    if (source === "portrait") {
      const nextHidden = { ...(p.hiddenProperties || {}), "Arquivos e mídia": nextRule };
      await persistPageInline({ ...p, hiddenProperties: nextHidden }, { toast: msg });
      return;
    }
    if (source === "block") {
      const nextBlocks = (p.blocks || []).map((b) => (b.id === gid ? { ...b, visibility: nextRule } : b));
      await persistPageBlocksInline(nextBlocks, { toast: msg });
      return;
    }
    const curGal = Array.isArray(p.layoutData?.gallery) ? p.layoutData.gallery : [];
    const nextGal = curGal.map((g) => (g.id === gid ? { ...g, visibility: nextRule } : g));
    const nextLd = { ...(p.layoutData || {}), gallery: nextGal };
    await persistPageInline({ ...p, layoutData: nextLd }, { toast: msg });
  };

  scopeEl.querySelectorAll("[data-gal-vis]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const visKey = btn.dataset.galVis;
      const cur = readGalleryPhotoVisibility(visKey);
      const sep = visKey.indexOf(":");
      const source = sep >= 0 ? visKey.slice(0, sep) : "gallery";
      const nextRule = isRestrictedVis(cur)
        ? { mode: source === "portrait" ? "all" : "inherit", allowUsers: [] }
        : { mode: "gm", allowUsers: [] };
      updateGalleryPhotoVisibility(visKey, nextRule);
    })
  );
  scopeEl.querySelectorAll("[data-gal-vis-modal]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const visKey = btn.dataset.galVisModal;
      const sep = visKey.indexOf(":");
      const source = sep >= 0 ? visKey.slice(0, sep) : "gallery";
      openVisibilityModal("Visibilidade desta foto", readGalleryPhotoVisibility(visKey), source !== "portrait", async (rule) => {
        await updateGalleryPhotoVisibility(visKey, rule);
      });
    })
  );
  scopeEl.querySelectorAll("[data-gal-focus]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (typeof window.__openGalleryFocusModal === "function") {
        window.__openGalleryFocusModal(btn.dataset.galFocus);
      }
    })
  );
  scopeEl.querySelectorAll("[data-gal-cap]").forEach((el) =>
    el.addEventListener("click", async (e) => {
      e.stopPropagation();
      const gid = el.dataset.galCap;
      const curGal = Array.isArray(state.currentPage?.layoutData?.gallery) ? state.currentPage.layoutData.gallery : [];
      const item = curGal.find((g) => g.id === gid);
      if (!item) return;
      const caption = prompt("Legenda da imagem:", item.caption || "");
      if (caption === null) return;
      const nextGal = curGal.map((g) => (g.id === gid ? { ...g, caption: caption.trim() } : g));
      const nextLd = { ...(state.currentPage.layoutData || {}), gallery: nextGal };
      await persistPageInline({ ...state.currentPage, layoutData: nextLd }, { toast: "Legenda atualizada!" });
    })
  );
  scopeEl.querySelectorAll("[data-gal-portrait]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const url = btn.dataset.galPortrait;
      if (!url || !state.currentPage) return;
      const nextProps = { ...(state.currentPage.properties || {}), "Arquivos e mídia": url };
      await persistPageInline({ ...state.currentPage, properties: nextProps }, { toast: "Retrato principal atualizado!" });
    })
  );
  scopeEl.querySelectorAll("[data-gal-del]").forEach((btn) =>
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const gid = btn.dataset.galDel;
      const curGal = Array.isArray(state.currentPage?.layoutData?.gallery) ? state.currentPage.layoutData.gallery : [];
      const nextGal = curGal.filter((g) => g.id !== gid);
      const nextLd = { ...(state.currentPage.layoutData || {}), gallery: nextGal };
      await persistPageInline({ ...state.currentPage, layoutData: nextLd }, { toast: "Imagem removida da galeria." });
    })
  );

  const getClickTextOffsetInBlock = (blockEl, e) => {
    const root = blockEl.querySelector(".callout > div, ul.editorial-list, p, h1, h2, h3");
    if (!root || !e || (!e.clientX && !e.clientY)) return 99999;
    const rect = root.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return 99999;
    if (e.clientY < rect.top - 4) return 0;
    if (e.clientY > rect.bottom + 8) return 99999;
    const x = Math.max(rect.left + 2, Math.min(rect.right - 2, e.clientX));
    const y = Math.max(rect.top + 2, Math.min(rect.bottom - 2, e.clientY));
    let hitNode = null;
    let hitOffset = 0;
    if (typeof document.caretPositionFromPoint === "function") {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) {
        hitNode = pos.offsetNode;
        hitOffset = pos.offset;
      }
    } else if (typeof document.caretRangeFromPoint === "function") {
      const rng = document.caretRangeFromPoint(x, y);
      if (rng) {
        hitNode = rng.startContainer;
        hitOffset = rng.startOffset;
      }
    }
    if (!hitNode || !root.contains(hitNode)) {
      return e.clientY <= rect.top + rect.height / 2 ? 0 : 99999;
    }
    try {
      const r = document.createRange();
      r.selectNodeContents(root);
      r.setEnd(hitNode, hitOffset);
      return rangeToPlainWithBreaks(r).length;
    } catch {
      return 99999;
    }
  };

  scopeEl.querySelectorAll(".prose-block.is-inline-editable").forEach((el) => {
    if (el.dataset.inlineBound) return;
    el.dataset.inlineBound = "1";
    el.addEventListener("click", async (e) => {
      if (e.target.closest("a, button, input, textarea, select, .inline-editor-box, .block-hover-bar, .rt-mention[data-page]")) return;
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;
      const clickOffset = getClickTextOffsetInBlock(el, e);
      const splitRaw = el.dataset.splitChunk;
      const bid = el.dataset.blockId || "";
      if (splitRaw != null && splitRaw !== "" && bid) {
        const chunks = state.bookSplitChunks?.[bid];
        const chunkIdx = Number(splitRaw);
        if (Array.isArray(chunks) && chunks.length > 1 && state.currentPage) {
          const prevSnap = clonePageSnapshot(state.currentPage);
          const nextBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
          if (activeInlineSession && activeInlineSession.blockId !== bid) {
            if (activeInlineSession.isDirty() || activeInlineSession.isVirgin) {
              activeInlineSession.flushIntoBlocks(nextBlocks);
            } else {
              activeInlineSession.restoreInPlace();
            }
          }
          const tIdx = nextBlocks.findIndex((b) => b.id === bid);
          if (tIdx >= 0) {
            const origBlk = nextBlocks[tIdx];
            const materialized = chunks.map((ch, idx) => {
              const cid = idx === 0 ? bid : `blk-${Math.random().toString(36).slice(2, 8)}`;
              const tVal = encodeBlockTypeVal(ch.type || origBlk.type, ch.level || origBlk.level);
              const val = (ch.type || origBlk.type) === "list"
                ? [...(ch.items || [])]
                : (ch._chunkHtml ?? ch.text ?? "");
              return buildUpdatedBlockObject({ ...origBlk, id: cid }, tVal, val);
            });
            nextBlocks.splice(tIdx, 1, ...materialized);
            const focusId = materialized[chunkIdx]?.id || bid;
            await persistPageBlocksInline(nextBlocks, {
              focusBlockId: focusId,
              cursorPos: clickOffset,
              historyPrevPage: prevSnap,
              silentToast: true,
            });
            return;
          }
        }
      }
      openInlineBlockEditor(el, { cursorPos: clickOffset });
    });
  });

  scopeEl.querySelectorAll(".prose-block[data-block-id]:not(.is-inline-editable)").forEach((el) => {
    if (el.dataset.inlineImgSideBound) return;
    el.dataset.inlineImgSideBound = "1";
    el.addEventListener("click", async (e) => {
      if (!isGm() || isGmEditMode() || !state.currentPage) return;
      if (e.target.closest("img, a, button, input, textarea, select, .inline-editor-box, .block-hover-bar, .img-caption, .secret-tag, .shop-ledger-wrap")) return;
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;
      const bid = el.dataset.blockId || "";
      if (!bid) return;
      const nextBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
      if (activeInlineSession) {
        if (activeInlineSession.isDirty() || activeInlineSession.isVirgin) {
          activeInlineSession.flushIntoBlocks(nextBlocks);
        } else {
          activeInlineSession.restoreInPlace();
        }
      }
      const pos = nextBlocks.findIndex((b) => b.id === bid);
      if (pos < 0) return;
      const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
      nextBlocks.splice(pos + 1, 0, {
        id: virginId,
        type: "paragraph",
        text: "",
        visibility: { mode: "inherit", allowUsers: [] },
      });
      await persistPageBlocksInline(nextBlocks, {
        focusBlockId: virginId,
        cursorPos: 0,
        isVirgin: true,
        silentToast: true,
      });
    });
  });

  scopeEl.querySelectorAll(".heavy-page-body[data-book-sec-id]").forEach((pageBody) => {
    if (pageBody.dataset.inlineBlankBound) return;
    pageBody.dataset.inlineBlankBound = "1";
    pageBody.addEventListener("click", async (e) => {
      if (!isGm() || isGmEditMode() || !state.currentPage) return;
      if (pageBody.querySelector(".inline-editor-box")) return;
      if (e.target.closest(".prose-block, .inline-editor-box, .inline-quick-add, .story-section-banner, .book-gm-strip, .showcase-header, .showcase-epigraph, .sec-hidden-notice, button, a, input, textarea, select, img, .blank-page-notes, .clipped-photo-card, .dossier-rows, .info-section")) return;
      if (window.getSelection && window.getSelection().toString().trim().length > 0) return;

      const quickEl = pageBody.querySelector(".inline-quick-add");
      if (quickEl) {
        openInlineQuickComposer(quickEl, "paragraph");
        return;
      }

      const proseEls = Array.from(pageBody.querySelectorAll(".prose-block"));
      const bodyRect = pageBody.getBoundingClientRect();
      if (proseEls.length > 0) {
        const lastRect = proseEls[proseEls.length - 1].getBoundingClientRect();
        if (e.clientY <= lastRect.bottom + 4) return;
        if (bodyRect.bottom - lastRect.bottom < 18) return;
      }

      const afterId = pageBody.dataset.bookLastBlockId || "";
      const virginId = `blk-${Math.random().toString(36).slice(2, 8)}`;
      const newBlk = {
        id: virginId,
        type: "paragraph",
        text: "",
        visibility: { mode: "inherit", allowUsers: [] },
      };
      const nextBlocks = (state.currentPage.blocks || []).map((b) => ({ ...b }));
      if (activeInlineSession) {
        if (activeInlineSession.isDirty() || activeInlineSession.isVirgin) {
          activeInlineSession.flushIntoBlocks(nextBlocks);
        } else {
          activeInlineSession.restoreInPlace();
        }
      }
      if (afterId) {
        const pos = nextBlocks.findIndex((b) => b.id === afterId);
        if (pos >= 0) nextBlocks.splice(pos + 1, 0, newBlk);
        else nextBlocks.push(newBlk);
      } else {
        nextBlocks.unshift(newBlk);
      }
      await persistPageBlocksInline(nextBlocks, {
        focusBlockId: virginId,
        cursorPos: 0,
        isVirgin: true,
        silentToast: true,
      });
    });
  });
  scopeEl.querySelectorAll(".story-section-banner.is-inline-editable[data-heading-block-id] .sec-banner-main").forEach((el) => {
    if (el.dataset.inlineBound) return;
    el.dataset.inlineBound = "1";
    el.addEventListener("click", (e) => {
      if (e.target.closest("button, input, textarea")) return;
      const banner = el.closest(".story-section-banner[data-heading-block-id]");
      if (banner) openInlineHeadingEditor(banner);
    });
  });
  scopeEl.querySelectorAll(".inline-quick-add").forEach((box) => {
    if (box.dataset.inlineBound) return;
    box.dataset.inlineBound = "1";
    box.addEventListener("click", (e) => {
      if (e.target.closest(".inline-editor-box")) return;
      const typeBtn = e.target.closest("[data-quick-type]");
      openInlineQuickComposer(box, typeBtn ? typeBtn.dataset.quickType : "paragraph");
    });
  });

  scopeEl.querySelectorAll("[data-inline-page-title]").forEach((titleEl) => {
    if (titleEl.dataset.inlineBound) return;
    titleEl.dataset.inlineBound = "1";
    titleEl.addEventListener("click", (e) => {
      if (titleEl.classList.contains("is-editing") || e.target.closest("input, button")) return;
      const origHtml = titleEl.innerHTML;
      titleEl.classList.add("is-editing");
      titleEl.innerHTML = `<input class="input" data-title-inp value="${esc(state.currentPage?.title || "")}" style="font-size:inherit;font-family:inherit;padding:2px 8px;width:100%" />`;
      const inp = titleEl.querySelector("[data-title-inp]");
      inp.focus();
      inp.select();
      let done = false;
      const cancel = () => {
        if (done) return;
        done = true;
        titleEl.classList.remove("is-editing");
        titleEl.innerHTML = origHtml;
      };
      const save = () => {
        if (done) return;
        const nextTitle = inp.value.trim();
        if (!nextTitle || nextTitle === state.currentPage?.title) return cancel();
        done = true;
        persistPageInline({ ...state.currentPage, title: nextTitle }, { silentToast: true });
      };
      inp.addEventListener("click", (ev) => ev.stopPropagation());
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); cancel(); }
        if (ev.key === "Enter") { ev.preventDefault(); save(); }
      });
      inp.addEventListener("blur", save);
    });
  });

  scopeEl.querySelectorAll("[data-toggle-empty-props]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const leftScroll = $(".heavy-page-left")?.scrollTop || 0;
      const rightScroll = $(".heavy-page-right")?.scrollTop || 0;
      const contentScroll = $(".content")?.scrollTop || 0;
      state.showEmptyProps = !state.showEmptyProps;
      render();
      if ($(".heavy-page-left")) $(".heavy-page-left").scrollTop = leftScroll;
      if ($(".heavy-page-right")) $(".heavy-page-right").scrollTop = rightScroll;
      if ($(".content")) $(".content").scrollTop = contentScroll;
    })
  );

  scopeEl.querySelectorAll("[data-prop-vis]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.propVis;
      if (!key || !state.currentPage) return;
      const curRule = state.currentPage.hiddenProperties?.[key];
      const nextRule = isRestrictedVis(curRule) ? { mode: "all", allowUsers: [] } : { mode: "gm", allowUsers: [] };
      const nextHidden = { ...(state.currentPage.hiddenProperties || {}), [key]: nextRule };
      persistPageInline({ ...state.currentPage, hiddenProperties: nextHidden }, {
        toast: nextRule.mode === "gm" ? `${key}: só Mestre` : `${key}: visível`,
      });
    })
  );

  scopeEl.querySelectorAll("[data-prop-unrel]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const raw = btn.dataset.propUnrel || "";
      const sep = raw.lastIndexOf(":");
      if (sep < 0 || !state.currentPage) return;
      const key = raw.slice(0, sep);
      const id = raw.slice(sep + 1);
      const curList = Array.isArray(state.currentPage.properties?.[key]) ? state.currentPage.properties[key] : [];
      const nextProps = { ...(state.currentPage.properties || {}), [key]: curList.filter((x) => x !== id) };
      persistPageInline({ ...state.currentPage, properties: nextProps }, { silentToast: true });
    })
  );

  scopeEl.querySelectorAll(".inline-prop-rel-add").forEach((sel) =>
    sel.addEventListener("change", (e) => {
      e.stopPropagation();
      const key = sel.dataset.propRelKey;
      const addId = sel.value;
      if (!key || !addId || !state.currentPage) return;
      const curList = Array.isArray(state.currentPage.properties?.[key]) ? state.currentPage.properties[key] : [];
      if (curList.includes(addId)) return;
      const nextProps = { ...(state.currentPage.properties || {}), [key]: [...curList, addId] };
      persistPageInline({ ...state.currentPage, properties: nextProps }, { silentToast: true });
    })
  );

  scopeEl.querySelectorAll(".inline-tier-select").forEach((sel) =>
    sel.addEventListener("change", async (e) => {
      e.stopPropagation();
      const cityId = sel.dataset.tierCity;
      const pageId = sel.dataset.tierPage;
      const prevTier = sel.dataset.prevTier || "";
      const tierLevel = sel.value || "";
      if (!cityId || !pageId) return;
      sel.disabled = true;
      try {
        const res = await api(`/api/pages/${encodeURIComponent(cityId)}/tier-link`, {
          method: "PATCH",
          body: JSON.stringify({ pageId, tierLevel }),
        });
        const cityEntry = pageIndexById(cityId);
        if (cityEntry && Array.isArray(res.cityTiers)) {
          cityEntry.cityTiers = res.cityTiers;
        }
        sel.dataset.prevTier = tierLevel;
        sel.classList.toggle("has-tier", Boolean(tierLevel));
        showToast(tierLevel ? `Vinculado ao ${tierLevel}!` : "Removido dos pisos.");
      } catch (err) {
        sel.value = prevTier;
        alert(err.message);
      } finally {
        sel.disabled = false;
      }
    })
  );

  const openInlinePropEditor = (rowEl, fieldKey) => {
    if (!rowEl || !fieldKey || !state.currentPage) return;
    const db = dbById(state.currentPage.dbId);
    const field = (db?.fields || []).find((f) => f.key === fieldKey);
    const valBox = rowEl.querySelector("[data-prop-val]") || rowEl.querySelector(".dossier-val, .infobox-val");
    if (!field || !valBox || field.type === "relation" || valBox.classList.contains("is-editing")) return;

    const origHtml = valBox.innerHTML;
    valBox.classList.add("is-editing");
    const curVal = state.currentPage.properties?.[fieldKey];
    let done = false;
    const cancel = () => {
      if (done) return;
      done = true;
      valBox.classList.remove("is-editing");
      valBox.innerHTML = origHtml;
    };
    const commitVal = (nextVal) => {
      if (done) return;
      done = true;
      const nextProps = { ...(state.currentPage.properties || {}), [fieldKey]: nextVal };
      persistPageInline({ ...state.currentPage, properties: nextProps }, { silentToast: true });
    };

    if (field.type === "select") {
      valBox.innerHTML = `
        <div class="inline-prop-wrap">
          <select class="inline-prop-input">
            <option value="">— Vazio —</option>
            ${(field.options || []).map((o) => `<option value="${esc(o)}" ${curVal === o ? "selected" : ""}>${esc(o)}</option>`).join("")}
          </select>
        </div>
      `;
      const sel = valBox.querySelector("select");
      sel.focus();
      sel.addEventListener("change", () => commitVal(sel.value));
      sel.addEventListener("blur", cancel);
      sel.addEventListener("keydown", (ev) => { if (ev.key === "Escape") { ev.preventDefault(); cancel(); } });
    } else if (field.type === "multiselect") {
      const selected = new Set(Array.isArray(curVal) ? curVal : []);
      valBox.innerHTML = `
        <div class="inline-prop-wrap" tabindex="-1" style="flex-direction:column;align-items:flex-start">
          <div style="display:flex;flex-wrap:wrap;gap:6px;font-size:13px">
            ${(field.options || []).map((o) => `
              <label style="display:inline-flex;align-items:center;gap:4px;cursor:pointer">
                <input type="checkbox" value="${esc(o)}" ${selected.has(o) ? "checked" : ""} />
                <span>${esc(o)}</span>
              </label>
            `).join("")}
          </div>
        </div>
      `;
      const wrap = valBox.querySelector(".inline-prop-wrap");
      wrap.focus();
      const saveMulti = () => {
        const vals = [...valBox.querySelectorAll("input:checked")].map((c) => c.value);
        commitVal(vals);
      };
      wrap.addEventListener("focusout", () => {
        setTimeout(() => {
          if (done) return;
          if (document.activeElement && wrap.contains(document.activeElement)) return;
          saveMulti();
        }, 0);
      });
      wrap.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); cancel(); }
        if (ev.key === "Enter") { ev.preventDefault(); saveMulti(); }
      });
    } else {
      valBox.innerHTML = `
        <div class="inline-prop-wrap">
          <input class="inline-prop-input" type="${field.type === "number" ? "number" : "text"}" value="${esc(curVal ?? "")}" />
        </div>
      `;
      const inp = valBox.querySelector("input");
      inp.focus();
      inp.select();
      const saveInp = () => {
        const raw = inp.value.trim();
        const nextVal = field.type === "number" && raw !== "" ? Number(raw) : raw;
        if (String(nextVal ?? "") === String(curVal ?? "")) return cancel();
        commitVal(nextVal);
      };
      inp.addEventListener("click", (ev) => ev.stopPropagation());
      inp.addEventListener("blur", saveInp);
      inp.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); cancel(); }
        if (ev.key === "Enter") { ev.preventDefault(); saveInp(); }
      });
    }
  };

  scopeEl.querySelectorAll("[data-prop-edit]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const row = btn.closest("[data-prop-key]");
      if (row) openInlinePropEditor(row, btn.dataset.propEdit);
    })
  );
  scopeEl.querySelectorAll("[data-prop-val]").forEach((valEl) =>
    valEl.addEventListener("click", (e) => {
      if (e.target.closest("a, button, input, select, .chip")) return;
      const row = valEl.closest("[data-prop-key]");
      if (row) openInlinePropEditor(row, valEl.dataset.propVal);
    })
  );
}

async function uploadImageFile(file) {
  const fd = new FormData();
  fd.append("file", file);
  const res = await api("/api/media", { method: "POST", body: fd });
  return res.url;
}

function rerenderKeepingFocus(inputId, pos) {
  render();
  const inp = $(`#${inputId}`);
  if (inp) {
    inp.focus();
    const p = typeof pos === "number" ? pos : inp.value.length;
    inp.setSelectionRange(p, p);
  }
}

function bindAppEvents() {
  bindCommonEvents();

  $("#btn-toggle-sb")?.addEventListener("click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    render();
  });

  $("#btn-mobile-search")?.addEventListener("click", () => {
    state.sidebarOpen = true;
    render();
    setTimeout(() => $("#sb-search-input")?.focus(), 40);
  });

  document.querySelectorAll("[data-mobile-open-sb]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.sidebarOpen = !state.sidebarOpen;
      render();
    })
  );

  $("#sb-overlay")?.addEventListener("click", () => {
    state.sidebarOpen = false;
    render();
  });

  const bookVp = $("#heavy-book-viewport");
  if (bookVp && isBookViewerActive()) {
    let touchX0 = 0;
    let touchY0 = 0;
    bookVp.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1) return;
      touchX0 = e.touches[0].clientX;
      touchY0 = e.touches[0].clientY;
    }, { passive: true });
    bookVp.addEventListener("touchend", (e) => {
      if (!touchX0 || e.changedTouches.length !== 1) return;
      if (e.target.closest("input, textarea, select, button, .inline-editor-box")) return;
      const dx = e.changedTouches[0].clientX - touchX0;
      const dy = e.changedTouches[0].clientY - touchY0;
      touchX0 = 0;
      touchY0 = 0;
      if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepBookSpread(dx < 0 ? 1 : -1);
      }
    }, { passive: true });
  }

  $("#sb-search-input")?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    rerenderKeepingFocus("sb-search-input", e.target.selectionStart);
  });

  $("#wiki-search-input")?.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    rerenderKeepingFocus("wiki-search-input", e.target.selectionStart);
  });

  $("#db-filter-input")?.addEventListener("input", (e) => {
    state.dbFilter = e.target.value;
    rerenderKeepingFocus("db-filter-input", e.target.selectionStart);
  });

  document.querySelectorAll("[data-db-view], [data-db-status]").forEach((btn) =>
    btn.addEventListener("click", () => {
      if (btn.dataset.dbView) {
        state.dbViewMode = btn.dataset.dbView;
        localStorage.setItem("od2_db_view", state.dbViewMode);
      }
      if (btn.hasAttribute("data-db-status")) {
        state.dbStatusFilter = btn.dataset.dbStatus || "";
      }
      if (!btn.dataset.dbStatus && btn.dataset.dbView === "cards") {
        state.dbImportanceFilter = "";
        state.dbFactionCityId = "";
      }
      render();
    })
  );

  document.querySelectorAll("[data-fac-city]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const nextCity = btn.dataset.facCity || "";
      if (state.dbFactionCityId !== nextCity) pushNavSnapshot();
      state.dbViewMode = "cards";
      localStorage.setItem("od2_db_view", "cards");
      state.dbStatusFilter = "";
      state.dbImportanceFilter = "";
      state.dbFactionCityId = nextCity;
      render();
      scrollContentTop();
    })
  );

  document.querySelectorAll("[data-db-importance]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const val = btn.dataset.dbImportance || "";
      state.dbImportanceFilter = state.dbImportanceFilter === val ? "" : val;
      render();
    })
  );

  document.querySelectorAll("[data-page-view]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const mode = btn.dataset.pageView;
      if (!mode || state.pageViewMode === mode) return;
      state.pageViewMode = mode;
      localStorage.setItem("od2_page_view", mode);
      render();
    })
  );

  const toggleJournalRail = () => {
    state.journalRailOpen = !state.journalRailOpen;
    render();
  };
  $("#btn-toggle-journal-rail")?.addEventListener("click", toggleJournalRail);
  $("#btn-expand-journal-rail")?.addEventListener("click", toggleJournalRail);

  $("#rail-overlay")?.addEventListener("click", () => {
    state.journalRailOpen = false;
    state.railOpenMobile = false;
    render();
  });

  const trayTrack = $("#tray-track");
  if (trayTrack) {
    const activeTrayCard = trayTrack.querySelector(".tray-card.is-active");
    if (activeTrayCard) {
      requestAnimationFrame(() => activeTrayCard.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }));
    }
    const stepTray = (dir) => {
      if (trayTrack.scrollWidth > trayTrack.clientWidth + 8) {
        trayTrack.scrollBy({ left: dir * 320, behavior: "smooth" });
        return;
      }
      const cards = [...trayTrack.querySelectorAll(".tray-card[data-page]")];
      const idx = cards.findIndex((c) => c.classList.contains("is-active"));
      const next = cards[idx + dir];
      if (next?.dataset.page) openPage(next.dataset.page, { turnDir: dir });
    };
    $("#btn-tray-prev")?.addEventListener("click", () => stepTray(-1));
    $("#btn-tray-next")?.addEventListener("click", () => stepTray(1));
  }

  const tabsTrack = $("#section-tabs-track");
  if (tabsTrack) {
    const activeTab = tabsTrack.querySelector(".folder-tab.is-active");
    if (activeTab) {
      requestAnimationFrame(() => activeTab.scrollIntoView({ inline: "nearest", block: "nearest" }));
    }
    $("#btn-tabs-prev")?.addEventListener("click", () => tabsTrack.scrollBy({ left: -220, behavior: "smooth" }));
    $("#btn-tabs-next")?.addEventListener("click", () => tabsTrack.scrollBy({ left: 220, behavior: "smooth" }));
    tabsTrack.addEventListener("wheel", (e) => {
      if (Math.abs(e.deltaY) > 0) {
        e.preventDefault();
        tabsTrack.scrollLeft += e.deltaY;
      }
    }, { passive: false });
  }

  document.querySelectorAll("[data-spread-idx]").forEach((btn) =>
    btn.addEventListener("click", () => selectBookSpread(Number(btn.dataset.spreadIdx)))
  );

  document.querySelectorAll("[data-action='add-section']").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!isGm()) return;
      state.sectionModal = { open: true };
      render();
      $("#new-section-title")?.focus();
    })
  );

  bindInlineEditEvents(document);
  if (isBookViewerActive()) watchBookImagesForReflow(document);

  document.querySelectorAll("[data-sheet-toggle]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const key = btn.dataset.sheetToggle;
      if (!key) return;
      const nextOpen = !Boolean(state.sheetToggles[key]);
      state.sheetToggles[key] = nextOpen;
      const wrap = document.querySelector(`[data-sheet-toggle-wrap="${CSS.escape(key)}"]`);
      const bodyEl = document.querySelector(`[data-sheet-toggle-body="${CSS.escape(key)}"]`);
      btn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      wrap?.classList.toggle("is-open", nextOpen);
      if (!bodyEl) return;
      const g = window.gsap;
      if (g) {
        g.killTweensOf(bodyEl);
        if (nextOpen) {
          bodyEl.style.display = "block";
          bodyEl.style.overflow = "hidden";
          const targetH = bodyEl.scrollHeight;
          g.fromTo(
            bodyEl,
            { height: 0, opacity: 0, y: -6 },
            {
              height: targetH,
              opacity: 1,
              y: 0,
              duration: 0.34,
              ease: "power2.out",
              onComplete: () => {
                bodyEl.style.height = "auto";
                bodyEl.style.overflow = "";
                bodyEl.style.transform = "";
              },
            }
          );
        } else {
          bodyEl.style.height = `${bodyEl.offsetHeight}px`;
          bodyEl.style.overflow = "hidden";
          g.to(bodyEl, {
            height: 0,
            opacity: 0,
            y: -4,
            duration: 0.26,
            ease: "power2.inOut",
            onComplete: () => {
              bodyEl.style.display = "none";
              bodyEl.style.transform = "";
            },
          });
        }
      } else {
        bodyEl.style.display = nextOpen ? "block" : "none";
        bodyEl.style.height = nextOpen ? "auto" : "0";
        bodyEl.style.opacity = nextOpen ? "1" : "0";
        bodyEl.style.overflow = nextOpen ? "" : "hidden";
      }
    })
  );

  document.querySelectorAll("[data-turn-page]").forEach((btn) =>
    btn.addEventListener("click", () => stepBookSpread(Number(btn.dataset.turnPage)))
  );

  const bookEl = $(".heavy-book");
  if (bookEl && isBookViewerActive()) {
    bookEl.addEventListener("wheel", (e) => {
      if (e.target.closest("textarea, input, select, .inline-editor-box")) return;
      if (e.ctrlKey || Math.abs(e.deltaY) < 18) return;
      e.preventDefault();
      const now = Date.now();
      if (isPageTurning || now - lastWheelTurnAt < 820) return;
      lastWheelTurnAt = now;
      stepBookSpread(e.deltaY > 0 ? 1 : -1);
    }, { passive: false });
  }

  // Interactive GSAP hover micro-animations for Journal tabs, clipped photo & tray cards
  if (window.gsap) {
    document.querySelectorAll(".folder-tab").forEach((tab) => {
      tab.addEventListener("mouseenter", () => window.gsap.to(tab, { y: -3, duration: 0.16, ease: "power2.out" }));
      tab.addEventListener("mouseleave", () => window.gsap.to(tab, { y: 0, duration: 0.16, ease: "power2.out" }));
    });
    document.querySelectorAll(".tray-card").forEach((card) => {
      card.addEventListener("mouseenter", () => window.gsap.to(card, { y: -4, scale: 1.03, duration: 0.16, ease: "power2.out" }));
      card.addEventListener("mouseleave", () => window.gsap.to(card, { y: 0, scale: 1, duration: 0.16, ease: "power2.out" }));
    });
    const clippedPhoto = $(".clipped-photo-card");
    if (clippedPhoto) {
      clippedPhoto.addEventListener("mouseenter", () => window.gsap.to(clippedPhoto, { rotation: 0, scale: 1.03, duration: 0.2, ease: "power2.out" }));
      clippedPhoto.addEventListener("mouseleave", () => window.gsap.to(clippedPhoto, { rotation: 2.1, scale: 1, duration: 0.2, ease: "power2.out" }));
    }
  }

  // DB new page
  const createNewPage = async () => {
    const title = prompt("Nome da nova página:");
    if (!title) return;
    const { page } = await api("/api/pages", {
      method: "POST",
      body: JSON.stringify({ dbId: state.view.dbId, title }),
    });
    await loadBootstrap();
    state.currentPage = page;
    state.pageDirty = false;
    state.editMode = true;
    state.view = { type: "page", dbId: page.dbId, pageId: page.id };
    syncRouteUrl("push");
    render();
    scrollContentTop();
    showToast("Pergaminho criado!");
  };
  $("#btn-new-page")?.addEventListener("click", createNewPage);
  $("#btn-new-page-card")?.addEventListener("click", createNewPage);
  $("#btn-new-page-book")?.addEventListener("click", createNewPage);
  $("#btn-new-page-tray")?.addEventListener("click", createNewPage);

  // Reader <-> Editor & Save
  const enterEdit = () => {
    if (!isGm()) return;
    state.editMode = true;
    render();
    scrollContentTop();
  };
  const exitEdit = () => {
    if (state.pageDirty && !confirm("Descartar alterações não salvas e voltar à leitura?")) return;
    state.editMode = false;
    state.pageDirty = false;
    openPage(state.currentPage.id, { edit: false, historyMode: "none" });
  };

  document.querySelectorAll("[data-action='enter-edit']").forEach((btn) => btn.addEventListener("click", enterEdit));
  document.querySelectorAll("[data-action='exit-edit']").forEach((btn) => btn.addEventListener("click", exitEdit));
  document.querySelectorAll("[data-action='save-page']").forEach((btn) => btn.addEventListener("click", () => saveCurrentPage(false)));
  document.querySelectorAll("[data-action='save-view']").forEach((btn) => btn.addEventListener("click", () => saveCurrentPage(true)));

  $("#btn-del-page")?.addEventListener("click", async () => {
    if (!confirm(`Excluir "${state.currentPage.title}" permanentemente?`)) return;
    const dbId = state.currentPage.dbId;
    await api(`/api/pages/${encodeURIComponent(state.currentPage.id)}`, { method: "DELETE" });
    state.currentPage = null;
    state.pageDirty = false;
    state.editMode = false;
    await loadBootstrap();
    openDb(dbId, { historyMode: "replace" });
    showToast("Página excluída.");
  });

  $("#page-title")?.addEventListener("input", (e) => { state.currentPage.title = e.target.value; state.pageDirty = true; });
  $("#page-layout")?.addEventListener("change", (e) => {
    state.currentPage.layout = e.target.value;
    state.currentPage.layoutData = state.currentPage.layoutData || {};
    state.pageDirty = true;
    render();
  });

  // Layout Data Editors
  document.querySelectorAll(".ld-field").forEach((el) => {
    const ev = el.tagName === "SELECT" ? "change" : "input";
    el.addEventListener(ev, () => {
      state.currentPage.layoutData = state.currentPage.layoutData || {};
      state.currentPage.layoutData[el.dataset.ldKey] = el.value;
      state.pageDirty = true;
    });
  });

  $("#btn-add-tier")?.addEventListener("click", () => {
    state.currentPage.layoutData = state.currentPage.layoutData || {};
    const tiers = Array.isArray(state.currentPage.layoutData.tiers) ? state.currentPage.layoutData.tiers : [];
    tiers.push({
      id: `tier-${Date.now().toString(36)}`,
      level: `${tiers.length + 1}º Piso`,
      name: "",
      summary: "",
      linkedPageIds: [],
      visibility: { mode: "all", allowUsers: [] },
    });
    state.currentPage.layoutData.tiers = tiers;
    state.pageDirty = true;
    render();
  });

  document.querySelectorAll("[data-del-tier]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.currentPage.layoutData.tiers.splice(Number(btn.dataset.delTier), 1);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll(".tier-inp").forEach((el) =>
    el.addEventListener("input", () => {
      const idx = Number(el.dataset.tier);
      state.currentPage.layoutData.tiers[idx][el.dataset.tf] = el.value;
      state.pageDirty = true;
    })
  );

  document.querySelectorAll(".tier-vis").forEach((sel) =>
    sel.addEventListener("change", () => {
      const idx = Number(sel.dataset.tier);
      state.currentPage.layoutData.tiers[idx].visibility = { mode: sel.value, allowUsers: [] };
      state.pageDirty = true;
    })
  );

  document.querySelectorAll(".tier-link-add").forEach((sel) =>
    sel.addEventListener("change", () => {
      if (!sel.value) return;
      const t = state.currentPage.layoutData.tiers[Number(sel.dataset.tier)];
      t.linkedPageIds = Array.isArray(t.linkedPageIds) ? t.linkedPageIds : [];
      if (!t.linkedPageIds.includes(sel.value)) t.linkedPageIds.push(sel.value);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll("[data-tier-unlink]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [idxStr, id] = btn.dataset.tierUnlink.split(":");
      const t = state.currentPage.layoutData.tiers[Number(idxStr)];
      t.linkedPageIds = (t.linkedPageIds || []).filter((x) => x !== id);
      state.pageDirty = true;
      render();
    })
  );

  $("#btn-add-spec")?.addEventListener("click", () => {
    state.currentPage.layoutData = state.currentPage.layoutData || {};
    const specs = Array.isArray(state.currentPage.layoutData.specs) ? state.currentPage.layoutData.specs : [];
    specs.push({ id: `sp-${Date.now().toString(36)}`, label: "", value: "", visibility: { mode: "all", allowUsers: [] } });
    state.currentPage.layoutData.specs = specs;
    state.pageDirty = true;
    render();
  });

  document.querySelectorAll("[data-del-spec]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.currentPage.layoutData.specs.splice(Number(btn.dataset.delSpec), 1);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll(".spec-inp").forEach((el) =>
    el.addEventListener("input", () => {
      state.currentPage.layoutData.specs[Number(el.dataset.spec)][el.dataset.sf] = el.value;
      state.pageDirty = true;
    })
  );

  document.querySelectorAll(".spec-vis").forEach((sel) =>
    sel.addEventListener("change", () => {
      state.currentPage.layoutData.specs[Number(sel.dataset.spec)].visibility = { mode: sel.value, allowUsers: [] };
      state.pageDirty = true;
    })
  );

  // Properties editing
  document.querySelectorAll("[data-vis-prop]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const k = btn.dataset.visProp;
      const cur = state.currentPage.hiddenProperties?.[k] || { mode: "all", allowUsers: [] };
      openVisibilityModal(`Visibilidade: ${k}`, cur, false, (rule) => {
        state.currentPage.hiddenProperties = state.currentPage.hiddenProperties || {};
        state.currentPage.hiddenProperties[k] = rule;
        state.pageDirty = true;
      });
    })
  );

  document.querySelectorAll(".prop-input").forEach((el) =>
    el.addEventListener("input", () => {
      const k = el.dataset.propKey;
      state.currentPage.properties[k] = el.type === "number" && el.value !== "" ? Number(el.value) : el.value;
      state.pageDirty = true;
    })
  );

  document.querySelectorAll(".prop-multi").forEach((cb) =>
    cb.addEventListener("change", () => {
      const k = cb.dataset.propKey;
      const checked = Array.from(document.querySelectorAll(`.prop-multi[data-prop-key="${CSS.escape(k)}"]:checked`)).map((c) => c.value);
      state.currentPage.properties[k] = checked;
      state.pageDirty = true;
    })
  );

  document.querySelectorAll(".prop-rel-add").forEach((sel) =>
    sel.addEventListener("change", () => {
      if (!sel.value) return;
      const k = sel.dataset.propKey;
      const cur = Array.isArray(state.currentPage.properties[k]) ? state.currentPage.properties[k] : [];
      if (!cur.includes(sel.value)) cur.push(sel.value);
      state.currentPage.properties[k] = cur;
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll("[data-unrel]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const [k, id] = btn.dataset.unrel.split(":");
      state.currentPage.properties[k] = (state.currentPage.properties[k] || []).filter((x) => x !== id);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll(".prop-upload").forEach((inp) =>
    inp.addEventListener("change", async () => {
      if (!inp.files?.[0]) return;
      const url = await uploadImageFile(inp.files[0]);
      state.currentPage.properties[inp.dataset.propKey] = url;
      state.pageDirty = true;
      render();
      showToast("Imagem carregada!");
    })
  );

  document.querySelectorAll("[data-clear-prop]").forEach((btn) =>
    btn.addEventListener("click", () => {
      delete state.currentPage.properties[btn.dataset.clearProp];
      state.pageDirty = true;
      render();
    })
  );

  // Blocks editing
  document.querySelectorAll("[data-add-block]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const type = btn.dataset.addBlock;
      const base = { id: `blk-${Date.now().toString(36)}`, type, visibility: { mode: "inherit", allowUsers: [] } };
      if (type === "heading") Object.assign(base, { level: 1, text: "Novo título" });
      else if (type === "paragraph") Object.assign(base, { text: "" });
      else if (type === "callout") Object.assign(base, { icon: "", text: "" });
      else if (type === "list") Object.assign(base, { items: [""] });
      else if (type === "price-table") Object.assign(base, { title: "Serviços & Preços", headers: ["Item / Serviço", "Preço", "Observação"], rows: [{ item: "", price: "", note: "" }] });
      else if (type === "image") Object.assign(base, { url: "", caption: "" });
      state.currentPage.blocks.push(base);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll("[data-vis-block]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.visBlock);
      const blk = state.currentPage.blocks[idx];
      openVisibilityModal("Visibilidade do Bloco", blk.visibility, true, (rule) => {
        blk.visibility = rule;
        state.pageDirty = true;
      });
    })
  );

  document.querySelectorAll("[data-move-block]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [idxStr, dirStr] = btn.dataset.moveBlock.split(":");
      const idx = Number(idxStr);
      const to = idx + Number(dirStr);
      const arr = state.currentPage.blocks;
      if (to < 0 || to >= arr.length) return;
      [arr[idx], arr[to]] = [arr[to], arr[idx]];
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll("[data-del-block]").forEach((btn) =>
    btn.addEventListener("click", () => {
      state.currentPage.blocks.splice(Number(btn.dataset.delBlock), 1);
      state.pageDirty = true;
      render();
    })
  );

  document.querySelectorAll(".blk-level").forEach((el) =>
    el.addEventListener("change", () => { state.currentPage.blocks[Number(el.dataset.idx)].level = Number(el.value); state.pageDirty = true; })
  );
  document.querySelectorAll(".blk-text").forEach((el) =>
    el.addEventListener("input", () => { state.currentPage.blocks[Number(el.dataset.idx)].text = el.value; state.pageDirty = true; })
  );
  document.querySelectorAll(".blk-caption").forEach((el) =>
    el.addEventListener("input", () => { state.currentPage.blocks[Number(el.dataset.idx)].caption = el.value; state.pageDirty = true; })
  );
  document.querySelectorAll(".blk-items").forEach((el) =>
    el.addEventListener("input", () => { state.currentPage.blocks[Number(el.dataset.idx)].items = el.value.split("\n"); state.pageDirty = true; })
  );
  const ensurePtRows = (blk) => {
    if (!Array.isArray(blk.headers) || blk.headers.length !== 3) blk.headers = ["Item / Serviço", "Preço", "Observação"];
    if (!Array.isArray(blk.rows) || !blk.rows.length) blk.rows = [{ item: "", price: "", note: "" }];
  };
  document.querySelectorAll(".blk-pt-title").forEach((el) =>
    el.addEventListener("input", () => { state.currentPage.blocks[Number(el.dataset.idx)].title = el.value; state.pageDirty = true; })
  );
  document.querySelectorAll(".blk-pt-h").forEach((el) =>
    el.addEventListener("input", () => {
      const blk = state.currentPage.blocks[Number(el.dataset.idx)];
      ensurePtRows(blk);
      blk.headers[Number(el.dataset.col)] = el.value;
      state.pageDirty = true;
    })
  );
  document.querySelectorAll(".blk-pt-item, .blk-pt-price, .blk-pt-note").forEach((el) =>
    el.addEventListener("input", () => {
      const blk = state.currentPage.blocks[Number(el.dataset.idx)];
      ensurePtRows(blk);
      const rIdx = Number(el.dataset.ridx);
      if (!blk.rows[rIdx]) blk.rows[rIdx] = { item: "", price: "", note: "" };
      if (el.classList.contains("blk-pt-item")) blk.rows[rIdx].item = el.value;
      else if (el.classList.contains("blk-pt-price")) blk.rows[rIdx].price = el.value;
      else blk.rows[rIdx].note = el.value;
      state.pageDirty = true;
    })
  );
  document.querySelectorAll("[data-pt-add-row]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const blk = state.currentPage.blocks[Number(btn.dataset.ptAddRow)];
      ensurePtRows(blk);
      blk.rows.push({ item: "", price: "", note: "" });
      state.pageDirty = true;
      render();
    })
  );
  document.querySelectorAll("[data-pt-del-row]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const [idxStr, rIdxStr] = btn.dataset.ptDelRow.split(":");
      const blk = state.currentPage.blocks[Number(idxStr)];
      ensurePtRows(blk);
      blk.rows.splice(Number(rIdxStr), 1);
      if (!blk.rows.length) blk.rows.push({ item: "", price: "", note: "" });
      state.pageDirty = true;
      render();
    })
  );
  document.querySelectorAll(".blk-upload").forEach((inp) =>
    inp.addEventListener("change", async () => {
      if (!inp.files?.[0]) return;
      const url = await uploadImageFile(inp.files[0]);
      state.currentPage.blocks[Number(inp.dataset.idx)].url = url;
      state.pageDirty = true;
      render();
      showToast("Imagem carregada!");
    })
  );

  // Users management
  $("#new-user-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const payload = Object.fromEntries(new FormData(e.target).entries());
    try {
      await api("/api/users", { method: "POST", body: JSON.stringify(payload) });
      await loadBootstrap();
      render();
      showToast("Jogador registrado!");
    } catch (err) {
      alert(err.message);
    }
  });

  document.querySelectorAll("[data-toggle-user]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const pl = state.players.find((u) => u.id === btn.dataset.toggleUser);
      await api(`/api/users/${encodeURIComponent(pl.id)}`, { method: "PATCH", body: JSON.stringify({ active: !pl.active }) });
      await loadBootstrap();
      render();
    })
  );

  document.querySelectorAll("[data-pass-user]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const password = prompt("Nova senha (min 4 caracteres):");
      if (!password) return;
      await api(`/api/users/${encodeURIComponent(btn.dataset.passUser)}`, { method: "PATCH", body: JSON.stringify({ password }) });
      showToast("Senha atualizada!");
    })
  );

  document.querySelectorAll("[data-del-user]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!confirm("Remover este jogador?")) return;
      await api(`/api/users/${encodeURIComponent(btn.dataset.delUser)}`, { method: "DELETE" });
      await loadBootstrap();
      render();
      showToast("Jogador removido.");
    })
  );
}

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !state.authModal && !state.modal && !state.lightbox && !state.homeDrawer && !state.sectionModal && !state.focusModal) {
    const active = document.activeElement;
    const tag = active?.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !active?.isContentEditable) {
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey && state.view.type === "page" && isGm() && !isGmEditMode() && pageUndoStack.length) {
        e.preventDefault();
        performPageUndo();
        return;
      }
      if ((k === "y" || (k === "z" && e.shiftKey)) && state.view.type === "page" && isGm() && !isGmEditMode() && pageRedoStack.length) {
        e.preventDefault();
        performPageRedo();
        return;
      }
    }
  }
  if (e.key === "Escape") {
    if (activeRtMenuEl) {
      closeRtContextMenu();
      return;
    }
    if (state.authModal) {
      state.authModal = false;
      state.statusMsg = "";
      render();
      return;
    }
    if (state.lightbox) {
      if (typeof window.__closeLightbox === "function") window.__closeLightbox();
      else {
        state.lightbox = null;
        $("#lightbox-bg")?.remove();
      }
      return;
    }
    if (state.focusModal) {
      state.focusModal = null;
      render();
      return;
    }
    if (state.sectionModal) {
      state.sectionModal = null;
      render();
      return;
    }
    if (state.modal) {
      state.modal = null;
      render();
      return;
    }
    if (state.homeDrawer) {
      state.homeDrawer = null;
      render();
      return;
    }
  }
  if (e.key === "/" && !state.authModal && !state.needsSetup) {
    const active = document.activeElement;
    const tag = active?.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !active?.isContentEditable) {
      e.preventDefault();
      if (state.view.type === "home") {
        state.homeDrawer = { type: "index" };
        render();
        $("#drawer-search-input")?.focus();
        return;
      }
      if ($("#wiki-search-input")) { $("#wiki-search-input").focus(); return; }
      if ($("#db-filter-input")) { $("#db-filter-input").focus(); return; }
      if ($("#sb-search-input")) {
        if (isMobileViewport() && !state.sidebarOpen) {
          state.sidebarOpen = true;
          render();
        }
        $("#sb-search-input")?.focus();
      }
    }
  }
  if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && !state.authModal && !state.modal && !state.lightbox && !state.homeDrawer && !state.sectionModal && !state.focusModal) {
    const active = document.activeElement;
    const tag = active?.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT" && !active?.isContentEditable && isBookViewerActive()) {
      e.preventDefault();
      stepBookSpread(e.key === "ArrowRight" ? 1 : -1);
    }
  }
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  if (isBookViewerActive()) requestAnimationFrame(fitBookToViewport);
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    const nowMobile = isMobileViewport();
    if (nowMobile !== lastMobileFlag) {
      lastMobileFlag = nowMobile;
      if (state.view.type === "page" || state.view.type === "home" || state.view.type === "db") {
        render();
      }
    }
  }, 160);
});

window.addEventListener("popstate", () => {
  closeRtContextMenu();
  state.homeDrawer = null;
  state.lightbox = null;
  state.authModal = false;
  state.modal = null;
  state.focusModal = null;
  state.sectionModal = null;
  if (!state.loading && (!state.needsSetup || state.user)) {
    applyRouteFromLocation(window.location.pathname);
  }
});

init();
