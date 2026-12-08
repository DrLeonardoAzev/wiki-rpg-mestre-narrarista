import test from "node:test";
import assert from "node:assert/strict";
import {
  canView,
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
  parseCookie,
  signSession,
  verifyPassword,
  verifySession,
} from "../src/lib.js";

test("password hash and verify", async () => {
  const { saltHex, hashHex } = await hashPassword("espada-do-dragao-2");
  assert.equal(await verifyPassword("espada-do-dragao-2", saltHex, hashHex), true);
  assert.equal(await verifyPassword("errada", saltHex, hashHex), false);
});

test("session sign, verify and tamper rejection", async () => {
  const secret = "test-secret-32-bytes-minimum-key";
  const token = await signSession({ uid: "usr_1", role: "player", exp: Date.now() + 60000 }, secret);
  const parsed = await verifySession(token, secret);
  assert.equal(parsed.uid, "usr_1");
  assert.equal(parsed.role, "player");

  const tampered = token.slice(0, -4) + "AAAA";
  assert.equal(await verifySession(tampered, secret), null);

  const expired = await signSession({ uid: "usr_1", role: "player", exp: Date.now() - 1000 }, secret);
  assert.equal(await verifySession(expired, secret), null);
});

test("cookie helpers", () => {
  const cookie = makeSessionCookie("abc.def", 3600);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.equal(parseCookie(`foo=1; ${cookie.split(";")[0]}`, "od2_session"), "abc.def");
});

test("visibility filtering for GM vs Players", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const p1 = { id: "usr_p1", role: "player" };
  const p2 = { id: "usr_p2", role: "player" };

  assert.equal(canView({ mode: "gm" }, gm), true);
  assert.equal(canView({ mode: "gm" }, p1), false);
  assert.equal(canView({ mode: "players", allowUsers: ["usr_p1"] }, p1), true);
  assert.equal(canView({ mode: "players", allowUsers: ["usr_p1"] }, p2), false);

  const index = [
    { id: "pg-public", dbId: "personagens", title: "Publico", visibility: { mode: "all" } },
    { id: "pg-secret", dbId: "personagens", title: "Secreto", visibility: { mode: "gm" } },
    { id: "pg-p1", dbId: "faccoes", title: "Guilda", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
  ];

  assert.equal(filterIndexForUser(index, gm).length, 3);
  assert.deepEqual(
    filterIndexForUser(index, p1).map((x) => x.id),
    ["pg-public", "pg-p1"]
  );
  assert.deepEqual(
    filterIndexForUser(index, p2).map((x) => x.id),
    ["pg-public"]
  );

  const fullPage = {
    id: "pg-public",
    dbId: "personagens",
    title: "Publico",
    visibility: { mode: "all" },
    properties: {
      Título: "O Sem Rosto",
      SegredoProp: "Informação secreta",
      Facções: ["pg-p1", "pg-secret"],
      Tags: ["Famoso", "Nobre"],
    },
    hiddenProperties: {
      SegredoProp: { mode: "gm" },
    },
    blocks: [
      { id: "b1", type: "paragraph", text: "Visível", visibility: { mode: "inherit" } },
      { id: "b2", type: "paragraph", text: "Só mestre", visibility: { mode: "gm" } },
      { id: "b3", type: "paragraph", text: "Só P1", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
    ],
  };

  assert.equal(filterPageForUser({ ...fullPage, visibility: { mode: "gm" } }, p1, new Set(["pg-public"])), null);

  const p1Visible = new Set(["pg-public", "pg-p1"]);
  const viewP1 = filterPageForUser(fullPage, p1, p1Visible, ["Facções"]);
  assert.equal("visibility" in viewP1, false);
  assert.equal("hiddenProperties" in viewP1, false);
  assert.equal("SegredoProp" in viewP1.properties, false);
  assert.deepEqual(viewP1.properties.Facções, ["pg-p1"]);
  assert.deepEqual(viewP1.properties.Tags, ["Famoso", "Nobre"]);
  assert.deepEqual(viewP1.blocks.map((b) => b.id), ["b1", "b3"]);

  const p2Visible = new Set(["pg-public"]);
  const viewP2 = filterPageForUser(fullPage, p2, p2Visible, ["Facções"]);
  assert.deepEqual(viewP2.properties.Facções, []);
  assert.deepEqual(viewP2.blocks.map((b) => b.id), ["b1"]);

  const viewGm = filterPageForUser(fullPage, gm, new Set(["pg-public", "pg-p1", "pg-secret"]), ["Facções"]);
  assert.equal(viewGm.blocks.length, 3);
  assert.equal(viewGm.properties.SegredoProp, "Informação secreta");
});

test("extractPublicMeta respects hidden properties and blocks", () => {
  const publicPage = {
    properties: {
      "Arquivos e mídia": "/api/media/hero.png",
      Status: "Vivo",
      Título: "O Viajante",
      Tipo: "Nobre",
      Descrição: "Um texto muito longo que ultrapassa facilmente o limite de cento e dez caracteres estabelecido para o resumo dos cards da wiki.",
    },
    hiddenProperties: {
      Título: { mode: "all" },
    },
    blocks: [
      { id: "b1", type: "paragraph", text: "Texto fallback", visibility: { mode: "inherit" } },
    ],
  };

  const meta1 = extractPublicMeta(publicPage);
  assert.equal(meta1.coverImage, "/api/media/hero.png");
  assert.equal(meta1.status, "Vivo");
  assert.ok(meta1.summary.startsWith("O Viajante · Nobre · "));
  assert.ok(meta1.summary.length <= 110);
  assert.ok(meta1.summary.endsWith("…"));

  const restrictedPage = {
    properties: {
      "Arquivos e mídia": "/api/media/secret.png",
      FotoSecreta: "/api/media/player-only.png",
      Status: "Morto",
      Título: "Segredo do Mestre",
      Tipo: "Visível",
    },
    hiddenProperties: {
      "Arquivos e mídia": { mode: "gm" },
      FotoSecreta: { mode: "players", allowUsers: ["usr_p1"] },
      Status: { mode: "gm" },
      Título: { mode: "players", allowUsers: ["usr_p1"] },
    },
    blocks: [
      { id: "b-gm-img", type: "image", url: "/api/media/gm-map.png", visibility: { mode: "gm" } },
      { id: "b-p1-img", type: "image", url: "/api/media/p1-clue.png", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
      { id: "b-pub-img", type: "image", url: "/api/media/public-map.png", visibility: { mode: "all" } },
      { id: "b-gm-txt", type: "paragraph", text: "Segredo oculto", visibility: { mode: "gm" } },
    ],
  };

  const meta2 = extractPublicMeta(restrictedPage);
  assert.equal(meta2.coverImage, "");
  assert.equal(meta2.status, "");
  assert.equal(meta2.summary, "Visível");

  const inlineOnlyPage = {
    properties: {},
    blocks: [
      { id: "b-sec-img", type: "image", url: "/api/media/section-art.png", visibility: { mode: "all" } },
    ],
  };
  assert.equal(extractPublicMeta(inlineOnlyPage).coverImage, "");
  assert.equal(
    extractPublicMeta({
      ...inlineOnlyPage,
      properties: { "Arquivos e mídia": "/api/media/portrait.png" },
    }).coverImage,
    "/api/media/portrait.png"
  );

  const blockOnlyPage = {
    properties: {
      Status: "Desconhecido",
      Título: "Oculto",
    },
    hiddenProperties: {
      Título: { mode: "gm" },
    },
    blocks: [
      { id: "b1", type: "paragraph", text: "Parágrafo secreto", visibility: { mode: "gm" } },
      { id: "b2", type: "paragraph", text: "História pública da cidade.", visibility: { mode: "inherit" } },
    ],
  };

  const meta3 = extractPublicMeta(blockOnlyPage);
  assert.equal(meta3.coverImage, "");
  assert.equal(meta3.status, "Desconhecido");
  assert.equal(meta3.summary, "História pública da cidade.");
});

test("layout normalization and layoutData visibility filtering", () => {
  assert.equal(normalizeLayout("city-citadel"), "city-citadel");
  assert.equal(normalizeLayout("unknown-layout"), "default");
  assert.deepEqual(normalizeLayoutData(null), {});
  assert.deepEqual(normalizeLayoutData(["bad"]), {});

  const gm = { id: "usr_gm", role: "gm" };
  const p1 = { id: "usr_p1", role: "player" };
  const page = {
    id: "rei-cidade-real",
    dbId: "reinos-cidades",
    title: "Cidade Real",
    layout: "city-citadel",
    visibility: { mode: "all" },
    layoutData: {
      epigraph: "Vertical como uma torre.",
      tiers: [
        {
          id: "t1",
          level: "1º Piso",
          name: "Coroa Dourada",
          summary: "Nobreza e guildas altas",
          linkedPageIds: ["loc-1", "loc-secret"],
          visibility: { mode: "all" },
        },
        {
          id: "t4",
          level: "4º Piso",
          name: "Fosso Proibido",
          summary: "Segredo oculto do Mestre",
          linkedPageIds: ["loc-secret"],
          visibility: { mode: "gm" },
        },
      ],
      specs: [
        { id: "s1", label: "Clima", value: "Neblina densa", visibility: { mode: "all" } },
        { id: "s2", label: "Armadilha", value: "Gás arcano", visibility: { mode: "gm" } },
      ],
    },
    properties: {},
    blocks: [],
  };

  const visibleIds = new Set(["rei-cidade-real", "loc-1"]);
  const playerView = filterPageForUser(page, p1, visibleIds, []);
  assert.equal(playerView.layout, "city-citadel");
  assert.equal(playerView.layoutData.tiers.length, 1);
  assert.equal(playerView.layoutData.tiers[0].level, "1º Piso");
  assert.deepEqual(playerView.layoutData.tiers[0].linkedPageIds, ["loc-1"]);
  assert.equal("visibility" in playerView.layoutData.tiers[0], false);
  assert.equal(playerView.layoutData.specs.length, 1);
  assert.equal(playerView.layoutData.specs[0].label, "Clima");
  assert.equal("visibility" in playerView.layoutData.specs[0], false);

  const gmView = filterPageForUser(page, gm, new Set(["rei-cidade-real", "loc-1", "loc-secret"]), []);
  assert.equal(gmView.layoutData.tiers.length, 2);
  assert.equal(gmView.layoutData.specs.length, 2);
});

test("normalizeCoverFocus defaults and clamping", () => {
  assert.deepEqual(normalizeCoverFocus(null), { x: 50, y: 20 });
  assert.deepEqual(normalizeCoverFocus({ x: -12, y: 145 }), { x: 0, y: 100 });
  assert.deepEqual(normalizeCoverFocus({ x: 38.6, y: 64.2 }), { x: 39, y: 64 });
  const meta = extractPublicMeta({ coverFocus: { x: 42, y: 78 }, properties: {}, blocks: [] });
  assert.deepEqual(meta.coverFocus, { x: 42, y: 78 });
});

test("section visibility cascade and gallery visibility filtering", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const p1 = { id: "usr_p1", role: "player" };
  const p2 = { id: "usr_p2", role: "player" };
  const page = {
    id: "per-test-sec",
    dbId: "personagens",
    title: "Teste Seções",
    visibility: { mode: "all" },
    layoutData: {
      introVisibility: { mode: "gm" },
      galleryVisibility: { mode: "all" },
      gallery: [
        { id: "g1", url: "/api/media/pub.png", caption: "Pública", visibility: { mode: "inherit" } },
        { id: "g2", url: "/api/media/sec.png", caption: "Secreta", visibility: { mode: "gm" } },
      ],
    },
    properties: {},
    blocks: [
      { id: "b-intro", type: "paragraph", text: "Intro oculta", visibility: { mode: "inherit" } },
      { id: "h-secret", type: "heading", level: 1, text: "Segredos", visibility: { mode: "gm" } },
      { id: "b-secret", type: "paragraph", text: "Conteúdo secreto **forte**", visibility: { mode: "inherit" } },
      { id: "h-p1", type: "heading", level: 1, text: "Diário p1", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
      { id: "b-p1", type: "paragraph", text: "Segredo só do p1", visibility: { mode: "inherit" } },
      { id: "h-pub", type: "heading", level: 1, text: "Público", visibility: { mode: "all" } },
      { id: "b-pub", type: "paragraph", text: "**Texto** ==marcado== público.", visibility: { mode: "inherit" } },
    ],
  };

  const vP1 = filterPageForUser(page, p1, new Set(["per-test-sec"]), []);
  assert.deepEqual(vP1.blocks.map((b) => b.id), ["h-p1", "b-p1", "h-pub", "b-pub"]);
  assert.equal(vP1.layoutData.gallery.length, 1);
  assert.equal(vP1.layoutData.gallery[0].id, "g1");

  const vP2 = filterPageForUser(page, p2, new Set(["per-test-sec"]), []);
  assert.deepEqual(vP2.blocks.map((b) => b.id), ["h-pub", "b-pub"]);

  const vGm = filterPageForUser(page, gm, new Set(["per-test-sec"]), []);
  assert.equal(vGm.blocks.length, 7);
  assert.equal(vGm.layoutData.gallery.length, 2);

  const meta = extractPublicMeta(page);
  assert.equal(meta.summary, "Texto marcado público.");

  const hiddenGalPage = {
    ...page,
    layoutData: { ...page.layoutData, galleryVisibility: { mode: "gm" } },
  };
  const vHiddenGal = filterPageForUser(hiddenGalPage, p1, new Set(["per-test-sec"]), []);
  assert.equal(vHiddenGal.layoutData.galleryHidden, true);
  assert.deepEqual(vHiddenGal.layoutData.gallery, []);
});

test("guest read-only filtering and HTML summary stripping", () => {
  const guest = { id: "__guest__", role: "guest" };
  const index = [
    { id: "pg-public", dbId: "personagens", title: "Publico", visibility: { mode: "all" } },
    { id: "pg-secret", dbId: "personagens", title: "Secreto", visibility: { mode: "gm" } },
    { id: "pg-players", dbId: "personagens", title: "Jogadores", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
  ];
  const guestIndex = filterIndexForUser(index, guest);
  assert.deepEqual(guestIndex.map((p) => p.id), ["pg-public"]);
  assert.equal("visibility" in guestIndex[0], false);

  const publicPage = {
    id: "pg-public",
    dbId: "personagens",
    title: "Aldric",
    visibility: { mode: "all" },
    properties: {
      Status: "Vivo",
      SegredoGM: "Cultista",
      Facções: ["pg-public", "pg-players", "pg-secret"],
    },
    hiddenProperties: {
      SegredoGM: { mode: "gm" },
    },
    layoutData: {
      introVisibility: { mode: "all" },
      galleryVisibility: { mode: "all" },
      gallery: [
        { id: "g1", url: "/api/media/pub.png", caption: "Pub", visibility: { mode: "all" } },
        { id: "g2", url: "/api/media/sec.png", caption: "GM", visibility: { mode: "gm" } },
        { id: "g3", url: "/api/media/p1.png", caption: "P1", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
      ],
    },
    blocks: [
      { id: "b1", type: "paragraph", text: "Público", visibility: { mode: "inherit" } },
      { id: "h-gm", type: "heading", level: 1, text: "Segredo", visibility: { mode: "gm" } },
      { id: "b2", type: "paragraph", text: "Texto mestre", visibility: { mode: "inherit" } },
      { id: "h-p1", type: "heading", level: 1, text: "P1", visibility: { mode: "players", allowUsers: ["usr_p1"] } },
      { id: "b3", type: "paragraph", text: "Texto P1", visibility: { mode: "inherit" } },
    ],
  };

  assert.equal(filterPageForUser({ ...publicPage, visibility: { mode: "gm" } }, guest, new Set(["pg-public"])), null);
  assert.equal(filterPageForUser({ ...publicPage, visibility: { mode: "players", allowUsers: ["usr_p1"] } }, guest, new Set(["pg-public"])), null);

  const viewGuest = filterPageForUser(publicPage, guest, new Set(["pg-public"]), ["Facções"]);
  assert.equal("visibility" in viewGuest, false);
  assert.equal("hiddenProperties" in viewGuest, false);
  assert.equal("introVisibility" in viewGuest.layoutData, false);
  assert.equal("galleryVisibility" in viewGuest.layoutData, false);
  assert.equal("SegredoGM" in viewGuest.properties, false);
  assert.deepEqual(viewGuest.properties.Facções, ["pg-public"]);
  assert.deepEqual(viewGuest.blocks.map((b) => b.id), ["b1"]);
  assert.deepEqual(viewGuest.layoutData.gallery.map((g) => g.id), ["g1"]);

  const htmlMeta = extractPublicMeta({
    properties: {},
    blocks: [
      {
        id: "b-html",
        type: "paragraph",
        text: '<strong>Aldric</strong> <span style="background-color: rgba(235, 184, 62, 0.44);">Valen</span><br>vive em Cidade Real.',
        visibility: { mode: "all" },
      },
    ],
  });
  assert.equal(htmlMeta.summary, "Aldric Valen vive em Cidade Real.");
});

test("isSpaRoute allows dynamic wiki routes and excludes api/assets", () => {
  assert.equal(isSpaRoute("/"), true);
  assert.equal(isSpaRoute("/wiki"), true);
  assert.equal(isSpaRoute("/personagens"), true);
  assert.equal(isSpaRoute("/personagens/per-aldric-valen"), true);
  assert.equal(isSpaRoute("/jogadores"), true);
  assert.equal(isSpaRoute("/api/bootstrap"), false);
  assert.equal(isSpaRoute("/api/pages/x"), false);
  assert.equal(isSpaRoute("/styles.css"), false);
  assert.equal(isSpaRoute("/app.js"), false);
  assert.equal(isSpaRoute("/missing.png"), false);
});

test("H1 section hides all blocks and images until next H1 even if child is mode all", () => {
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };
  const page = {
    id: "per-cascade",
    dbId: "personagens",
    title: "Cascata H1",
    visibility: { mode: "all" },
    properties: {},
    blocks: [
      { id: "h-gm", type: "heading", level: 1, text: "Segredos Sombrios", visibility: { mode: "gm" } },
      { id: "b-p1", type: "paragraph", text: "Texto marcado como all dentro de H1 oculta", visibility: { mode: "all" } },
      { id: "b-img", type: "image", url: "/api/media/secret-h1.png", visibility: { mode: "all" } },
      { id: "b-h2", type: "heading", level: 2, text: "Subtitulo dentro da H1 oculta", visibility: { mode: "all" } },
      { id: "b-cal", type: "callout", text: "Nota", visibility: { mode: "all" } },
      { id: "b-lst", type: "list", items: ["Item secreto"], visibility: { mode: "all" } },
      { id: "b-div", type: "divider", visibility: { mode: "all" } },
      { id: "h-pub", type: "heading", level: 1, text: "História Aberta", visibility: { mode: "all" } },
      { id: "b-open", type: "paragraph", text: "Visível após próxima H1.", visibility: { mode: "inherit" } },
      { id: "b-img-open", type: "image", url: "/api/media/open-h1.png", visibility: { mode: "inherit" } },
    ],
  };

  for (const viewer of [player, guest]) {
    const view = filterPageForUser(page, viewer, new Set(["per-cascade"]), []);
    assert.deepEqual(
      view.blocks.map((b) => b.id),
      ["h-pub", "b-open", "b-img-open"]
    );
  }

  const meta = extractPublicMeta(page);
  assert.equal(meta.coverImage, "");
  assert.equal(meta.summary, "Visível após próxima H1.");
});

test("gmOnly fields and gmMeta are stripped for players and guests", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };

  const schema = {
    databases: [
      {
        id: "personagens",
        fields: [
          { key: "Status", type: "select", options: ["Vivo", "Morto"] },
          { key: "Importância", type: "select", options: ["Personagem Importante", "Personagem Não Importante"], gmOnly: true },
        ],
      },
    ],
  };

  assert.equal(filterSchemaForUser(schema, gm).databases[0].fields.length, 2);
  for (const viewer of [player, guest]) {
    const filtered = filterSchemaForUser(schema, viewer);
    assert.deepEqual(
      filtered.databases[0].fields.map((f) => f.key),
      ["Status"]
    );
  }

  const index = [
    {
      id: "per-1",
      dbId: "personagens",
      title: "Bram",
      visibility: { mode: "all" },
      gmMeta: { importancia: "Personagem Não Importante" },
    },
    {
      id: "rei-1",
      dbId: "reinos-cidades",
      title: "Cidade Real",
      visibility: { mode: "all" },
      cityTiers: [{ level: "4º Piso", name: "Fosso", linkedPageIds: ["per-1", "fac-secret"] }],
      publicTiers: [{ level: "4º Piso", name: "Fosso", linkedPageIds: ["per-1", "fac-secret"] }],
    },
    {
      id: "fac-pub",
      dbId: "faccoes",
      title: "Liga",
      visibility: { mode: "all" },
      cityIds: ["rei-1", "rei-secret"],
    },
    {
      id: "fac-secret",
      dbId: "faccoes",
      title: "Oculta",
      visibility: { mode: "gm" },
      cityIds: ["rei-1"],
    },
  ];
  assert.deepEqual(filterIndexForUser(index, gm)[0].gmMeta, { importancia: "Personagem Não Importante" });
  assert.equal(filterIndexForUser(index, gm)[1].cityTiers.length, 1);
  for (const viewer of [player, guest]) {
    const idx = filterIndexForUser(index, viewer);
    assert.equal("gmMeta" in idx[0], false);
    assert.equal("visibility" in idx[0], false);
    assert.equal("cityTiers" in idx[1], false);
    assert.deepEqual(idx[1].publicTiers[0].linkedPageIds, ["per-1"]);
    assert.deepEqual(idx[2].cityIds, ["rei-1"]);
  }

  const page = {
    id: "per-1",
    dbId: "personagens",
    title: "Bram",
    visibility: { mode: "all" },
    properties: {
      Status: "Vivo",
      Importância: "Personagem Não Importante",
    },
    hiddenProperties: {
      Importância: { mode: "all" },
    },
    blocks: [],
  };

  assert.equal(
    filterPageForUser(page, gm, new Set(["per-1"]), [], ["Importância"]).properties["Importância"],
    "Personagem Não Importante"
  );
  for (const viewer of [player, guest]) {
    const view = filterPageForUser(page, viewer, new Set(["per-1"]), [], ["Importância"]);
    assert.equal("Importância" in view.properties, false);
    assert.equal(view.properties.Status, "Vivo");
  }
});

test("price-table block preserves structure and respects visibility", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const player = { id: "usr_p1", role: "player" };
  const page = {
    id: "est-1",
    dbId: "estabelecimentos",
    title: "Loja Teste",
    visibility: { mode: "all" },
    properties: {},
    blocks: [
      { id: "h1", type: "heading", level: 1, text: "Preços", visibility: { mode: "all" } },
      {
        id: "pt-pub",
        type: "price-table",
        title: "Pública",
        headers: ["Item", "Preço", "Obs"],
        rows: [{ item: "Adaga", price: "2 PO", note: "Usada" }],
        visibility: { mode: "inherit" },
      },
      {
        id: "pt-gm",
        type: "price-table",
        title: "Suborno",
        headers: ["Serviço", "Preço", "Obs"],
        rows: [{ item: "Sumir corpo", price: "20 PO", note: "Só Mestre" }],
        visibility: { mode: "gm" },
      },
    ],
  };

  const pView = filterPageForUser(page, player, new Set(["est-1"]), []);
  assert.deepEqual(pView.blocks.map((b) => b.id), ["h1", "pt-pub"]);
  assert.equal(pView.blocks[1].rows[0].item, "Adaga");
  assert.equal(pView.blocks[1].headers.length, 3);

  const gView = filterPageForUser(page, gm, new Set(["est-1"]), []);
  assert.equal(gView.blocks.length, 3);
});

test("layoutData.statblock is stripped for players and guests but kept for GM", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };
  const page = {
    id: "per-kael",
    dbId: "personagens",
    title: "Kael",
    visibility: { mode: "all" },
    layoutData: {
      statblock: {
        concept: "Orc Veterano",
        xp: "125 XP",
        dv: "4+2",
        pv: "28",
        ca: "12",
        jp: "6",
        mv: "9",
        mo: "10",
        attacks: ["1 × Clava +6 (1d8+4)"],
        traits: ["Infravisão: 18 metros."],
      },
    },
    properties: {},
    blocks: [],
  };

  const gmView = filterPageForUser(page, gm, new Set(["per-kael"]), []);
  assert.equal(gmView.layoutData.statblock.dv, "4+2");

  for (const viewer of [player, guest]) {
    const view = filterPageForUser(page, viewer, new Set(["per-kael"]), []);
    assert.equal("statblock" in view.layoutData, false);
  }
});

test("relationships and inline @mentions respect page and item visibility", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };

  const page = {
    id: "per-pub",
    dbId: "personagens",
    title: "Figura Pública",
    visibility: { mode: "all" },
    layoutData: {
      relationships: [
        { id: "r1", targetId: "per-vis", targetName: "Aliado", level: "gosta", note: "Parceiro", visibility: { mode: "inherit" } },
        { id: "r2", targetId: "per-sec", targetName: "Cúmplice Secreto", level: "ama", note: "Segredo", visibility: { mode: "inherit" } },
        { id: "r3", targetId: "per-vis", targetName: "Aliado", level: "odeia", note: "Nota GM", visibility: { mode: "gm" } },
        { id: "r4", targetId: "", targetName: "Antiga Gangue", level: "odeia", note: "Inimigo público", visibility: { mode: "all" } },
        { id: "r5", targetId: "", targetName: "Contato Comum", level: "neutro", note: "Apenas negócios", visibility: { mode: "all" } },
      ],
    },
    properties: {},
    blocks: [
      {
        id: "b1",
        type: "paragraph",
        text: 'Trabalha em <span class="rt-mention" data-mention-id="est-sec">Estalagem Oculta</span> com <span class="rt-mention" data-mention-id="per-vis">Aliado</span> e @[Oculto](per-sec).',
        visibility: { mode: "inherit" },
      },
    ],
  };

  const visibleIds = new Set(["per-pub", "per-vis"]);

  const gmView = filterPageForUser(page, gm, new Set(["per-pub", "per-vis", "per-sec", "est-sec"]), []);
  assert.equal(gmView.layoutData.relationships.length, 5);
  assert.match(gmView.blocks[0].text, /data-mention-id="est-sec"/);
  assert.match(gmView.blocks[0].text, /@\[Oculto\]\(per-sec\)/);

  for (const viewer of [player, guest]) {
    const view = filterPageForUser(page, viewer, visibleIds, []);
    assert.deepEqual(
      view.layoutData.relationships.map((r) => r.id),
      ["r1", "r4", "r5"]
    );
    assert.equal(view.layoutData.relationships.find((r) => r.id === "r5")?.level, "neutro");
    assert.equal("visibility" in view.layoutData.relationships[0], false);
    assert.equal(view.blocks[0].text.includes('data-mention-id="est-sec"'), false);
    assert.equal(view.blocks[0].text.includes('data-mention-id="per-vis"'), true);
    assert.equal(view.blocks[0].text.includes("(per-sec)"), false);
    assert.equal(view.blocks[0].text.includes("Estalagem Oculta"), true);
    assert.equal(view.blocks[0].text.includes("Oculto"), true);
  }

  const meta = extractPublicMeta({
    properties: {},
    blocks: [{ id: "m1", type: "paragraph", text: "Veio de @[Cidade Real](rei-cidade-real).", visibility: { mode: "all" } }],
  });
  assert.equal(meta.summary, "Veio de Cidade Real.");
});

test("extractTargetRelMeta returns faction and reverse bond respecting visibility", () => {
  const gm = { id: "usr_gm", role: "gm" };
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };
  const schema = {
    databases: [
      {
        id: "personagens",
        fields: [
          { key: "Facções", type: "relation", targetDb: "faccoes" },
        ],
      },
    ],
  };

  const targetVisibleWithGmRev = {
    id: "per-alvo-vis",
    dbId: "personagens",
    title: "Alvo Visível",
    visibility: { mode: "all" },
    properties: {
      "Facções": ["fac-pub", "fac-sec"],
    },
    layoutData: {
      relationships: [
        { id: "rv1", targetId: "per-origem", targetName: "Origem", level: "odeia", note: "Rancor secreto", visibility: { mode: "gm" } },
      ],
    },
    blocks: [],
  };

  const targetVisibleWithPublicRev = {
    id: "per-alvo-pub",
    dbId: "personagens",
    title: "Alvo Público",
    visibility: { mode: "all" },
    properties: {
      "Facções": ["fac-pub"],
    },
    layoutData: {
      relationships: [
        { id: "rv2", targetId: "per-origem", targetName: "Origem", level: "gosta", note: "Confia", visibility: { mode: "all" } },
      ],
    },
    blocks: [],
  };

  const targetHidden = {
    id: "per-alvo-sec",
    dbId: "personagens",
    title: "Alvo Secreto",
    visibility: { mode: "gm" },
    properties: { "Facções": ["fac-sec"] },
    layoutData: {
      relationships: [
        { id: "rv3", targetId: "per-origem", targetName: "Origem", level: "ama", note: "Secreto", visibility: { mode: "inherit" } },
      ],
    },
    blocks: [],
  };

  const gmVisibleIds = new Set(["per-origem", "per-alvo-vis", "per-alvo-pub", "per-alvo-sec", "fac-pub", "fac-sec"]);
  const playerVisibleIds = new Set(["per-origem", "per-alvo-vis", "per-alvo-pub", "fac-pub"]);

  const gmMetaVis = extractTargetRelMeta(targetVisibleWithGmRev, "per-origem", gm, gmVisibleIds, schema);
  assert.deepEqual(gmMetaVis, {
    factions: ["fac-pub", "fac-sec"],
    reverse: { level: "odeia", note: "Rancor secreto" },
  });
  const gmMetaSec = extractTargetRelMeta(targetHidden, "per-origem", gm, gmVisibleIds, schema);
  assert.deepEqual(gmMetaSec, {
    factions: ["fac-sec"],
    reverse: { level: "ama", note: "Secreto" },
  });

  for (const viewer of [player, guest]) {
    assert.equal(extractTargetRelMeta(targetHidden, "per-origem", viewer, playerVisibleIds, schema), null);
    assert.deepEqual(extractTargetRelMeta(targetVisibleWithGmRev, "per-origem", viewer, playerVisibleIds, schema), {
      factions: ["fac-pub"],
      reverse: null,
    });
    assert.deepEqual(extractTargetRelMeta(targetVisibleWithPublicRev, "per-origem", viewer, playerVisibleIds, schema), {
      factions: ["fac-pub"],
      reverse: { level: "gosta", note: "Confia" },
    });
  }
});

test("gallery items and image blocks preserve clamped focus while stripping visibility", () => {
  const player = { id: "usr_p1", role: "player" };
  const guest = { id: "__guest__", role: "guest" };
  const page = {
    id: "per-teste-foco",
    dbId: "personagens",
    title: "Teste Foco",
    visibility: { mode: "all" },
    layoutData: {
      gallery: [
        { id: "gal-1", url: "/api/media/a.png", caption: "Visível", visibility: { mode: "all" }, focus: { x: 140, y: -12 } },
        { id: "gal-2", url: "/api/media/b.png", caption: "Oculta", visibility: { mode: "gm" }, focus: { x: 30, y: 40 } },
      ],
    },
    blocks: [
      { id: "blk-1", type: "image", url: "/api/media/c.png", visibility: { mode: "all" }, focus: { x: 42.6, y: 15.2 } },
    ],
  };
  const ids = new Set(["per-teste-foco"]);
  for (const viewer of [player, guest]) {
    const view = filterPageForUser(page, viewer, ids);
    assert.equal(view.layoutData.gallery.length, 1);
    assert.equal("visibility" in view.layoutData.gallery[0], false);
    assert.deepEqual(view.layoutData.gallery[0].focus, { x: 100, y: 0 });
    assert.equal("visibility" in view.blocks[0], false);
    assert.deepEqual(view.blocks[0].focus, { x: 43, y: 15 });
  }
});
