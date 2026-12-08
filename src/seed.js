const V_ALL = { mode: "all", allowUsers: [] };
const V_INHERIT = { mode: "inherit", allowUsers: [] };

const b = (id, type, data, visibility = V_INHERIT) => ({ id, type, ...data, visibility });

export const SEED_SCHEMA = {
  title: "Grimório de Campanha",
  subtitle: "Old Dragon 2 — Wiki Online",
  sections: [
    { id: "seres-vivos", name: "Seres Vivos", icon: "🧙" },
    { id: "atlas-geografico", name: "Atlas Geográfico", icon: "🗺️" },
    { id: "informacoes-mundo", name: "Informações do Mundo", icon: "📜" },
    { id: "origem", name: "Origem", icon: "🏕️" },
  ],
  databases: [
    {
      id: "personagens",
      sectionId: "seres-vivos",
      name: "Personagens",
      icon: "👤",
      description: "NPCs, heróis e figuras marcantes.",
      fields: [
        { key: "Título", type: "text" },
        { key: "Tipo", type: "text" },
        { key: "Status", type: "select", options: ["Vivo", "Morto", "Desaparecido", "Desconhecido"] },
        { key: "Importância", type: "select", options: ["Personagem Importante", "Personagem Não Importante"], gmOnly: true },
        { key: "Tendência", type: "select", options: ["Bom Leal", "Bom Neutro", "Bom Caótico", "Neutro", "Mau Leal", "Mau Neutro", "Mau Caótico", "Desconhecida"] },
        { key: "Raças", type: "relation", targetDb: "racas" },
        { key: "Família", type: "relation", targetDb: "familias" },
        { key: "Origem", type: "relation", targetDb: "reinos-cidades" },
        { key: "Estabelecimentos", type: "relation", targetDb: "estabelecimentos" },
        { key: "Comunidade", type: "relation", targetDb: "comunidades" },
        { key: "Facções", type: "relation", targetDb: "faccoes" },
        { key: "Religião", type: "relation", targetDb: "divindades" },
        { key: "Idade", type: "number" },
        { key: "Altura (cm)", type: "number" },
        { key: "Peso (kg)", type: "number" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição Geral" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-c1", "callout", { icon: "💡", text: "" }),
        b("tpl-h2", "heading", { level: 1, text: "Visão do Povo" }),
        b("tpl-p2", "paragraph", { text: "" }),
        b("tpl-h3", "heading", { level: 1, text: "Grandes Feitos" }),
        b("tpl-p3", "paragraph", { text: "" }),
        b("tpl-h4", "heading", { level: 1, text: "História" }),
        b("tpl-p4", "paragraph", { text: "" }),
      ],
    },
    {
      id: "racas",
      sectionId: "seres-vivos",
      name: "Raças",
      icon: "🧬",
      description: "Povos e linhagens do mundo.",
      fields: [
        { key: "Personagens", type: "relation", targetDb: "personagens" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Características Raciais" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "familias",
      sectionId: "seres-vivos",
      name: "Famílias",
      icon: "🏰",
      description: "Casas nobres, clãs e linhagens.",
      fields: [
        { key: "Tipo", type: "multiselect", options: ["Nobre", "Importante", "Famoso", "Irrelevante", "Divindade"] },
        { key: "Localidade", type: "relation", targetDb: "reinos-cidades" },
        { key: "Líder", type: "relation", targetDb: "personagens" },
        { key: "Membros", type: "relation", targetDb: "personagens" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Linhagem & Brasão" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "classes",
      sectionId: "seres-vivos",
      name: "Classes",
      icon: "⚔️",
      description: "Arquétipos e especializações de classe.",
      fields: [
        { key: "Texto", type: "text" },
        { key: "Descrição", type: "text" },
        { key: "Domínios", type: "multiselect", options: ["Arcano", "Códice", "Esplendor", "Graça", "Lâmina", "Meia-Noite", "Osso", "Sabedoria", "Valor"] },
        { key: "Personagens", type: "relation", targetDb: "personagens" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Habilidades & Papel" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "criaturas",
      sectionId: "seres-vivos",
      name: "Criaturas",
      icon: "🐉",
      description: "Bestiário, monstros e fauna.",
      fields: [
        { key: "Nome Popular", type: "text" },
        { key: "Tipo", type: "text" },
        { key: "Raridade", type: "select", options: ["Comum", "Incomum", "Rara", "Lendária"] },
        { key: "Temperamento", type: "select", options: ["Pacífico", "Defensivo", "Agressivo", "Hostil"] },
        { key: "Alimentação", type: "text" },
        { key: "Habitat", type: "text" },
        { key: "Altura (m)", type: "number" },
        { key: "Comprimento (m)", type: "number" },
        { key: "Peso (kg)", type: "number" },
        { key: "Estimativa de Vida (anos)", type: "number" },
        { key: "Origem", type: "text" },
        { key: "Continentes Encontrados", type: "relation", targetDb: "continentes" },
        { key: "Recursos fornecidos", type: "relation", targetDb: "recursos" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 2, text: "Descrição" }),
        b("tpl-h2", "heading", { level: 3, text: "Habitat & Alimentação" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-h3", "heading", { level: 3, text: "Comportamento" }),
        b("tpl-p2", "paragraph", { text: "" }),
        b("tpl-h4", "heading", { level: 3, text: "Recursos" }),
        b("tpl-p3", "paragraph", { text: "" }),
      ],
    },
    {
      id: "faccoes",
      sectionId: "seres-vivos",
      name: "Facções",
      icon: "🏴",
      description: "Guildas, gangues, ordens e organizações.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Status", type: "select", options: ["Ativa", "Inativa", "Dissolvida", "Secreta"] },
        { key: "Descrição", type: "text" },
        { key: "Visão", type: "text" },
        { key: "Objetivo", type: "text" },
        { key: "Grau de Conhecimento", type: "text" },
        { key: "Popularidade", type: "text" },
        { key: "Líder", type: "relation", targetDb: "personagens" },
        { key: "Membros", type: "relation", targetDb: "personagens" },
        { key: "Reinos & Cidades", type: "relation", targetDb: "reinos-cidades" },
        { key: "Locais & Regiões", type: "relation", targetDb: "locais-regioes" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição Geral" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-c1", "callout", { icon: "💡", text: "" }),
        b("tpl-h2", "heading", { level: 1, text: "Visão, Foco & Objetivo" }),
        b("tpl-l1", "list", {
          items: [
            "<strong>Visão:</strong> ",
            "<strong>Foco:</strong> ",
            "<strong>Objetivo Final:</strong> ",
            "<strong>Métodos:</strong> ",
          ],
        }),
        b("tpl-h3", "heading", { level: 1, text: "Dogmas da Facção" }),
        b("tpl-l2", "list", { items: [""] }),
        b("tpl-h4", "heading", { level: 1, text: "Surgimento" }),
        b("tpl-p3", "paragraph", { text: "" }),
      ],
    },
    {
      id: "continentes",
      sectionId: "atlas-geografico",
      name: "Continentes",
      icon: "🌍",
      description: "Grandes massas continentais.",
      fields: [
        { key: "Reinos & Cidades", type: "relation", targetDb: "reinos-cidades" },
        { key: "Locais & Regiões", type: "relation", targetDb: "locais-regioes" },
        { key: "Criaturas Locais", type: "relation", targetDb: "criaturas" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição Geral" }),
        b("tpl-c1", "callout", { icon: "💡", text: "" }),
        b("tpl-h2", "heading", { level: 2, text: "Geografia & Clima" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-h3", "heading", { level: 1, text: "História" }),
        b("tpl-p2", "paragraph", { text: "" }),
      ],
    },
    {
      id: "reinos-cidades",
      sectionId: "atlas-geografico",
      name: "Reinos & Cidades",
      icon: "🏙️",
      description: "Metrópoles, reinos, vilas e províncias.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "População (estimativa)", type: "number" },
        { key: "Continentes", type: "relation", targetDb: "continentes" },
        { key: "Responsável(is)", type: "relation", targetDb: "personagens" },
        { key: "Famílias Nobres", type: "relation", targetDb: "familias" },
        { key: "Facções", type: "relation", targetDb: "faccoes" },
        { key: "Moradores", type: "relation", targetDb: "personagens" },
        { key: "Estabelecimentos", type: "relation", targetDb: "estabelecimentos" },
        { key: "Locais & Regiões", type: "relation", targetDb: "locais-regioes" },
        { key: "Religiões Predominantes", type: "relation", targetDb: "divindades" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição Geral" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-h2", "heading", { level: 1, text: "Ocorrências Históricas" }),
        b("tpl-p2", "paragraph", { text: "" }),
        b("tpl-h3", "heading", { level: 1, text: "População" }),
        b("tpl-p3", "paragraph", { text: "" }),
      ],
    },
    {
      id: "estabelecimentos",
      sectionId: "atlas-geografico",
      name: "Estabelecimentos",
      icon: "🍺",
      description: "Tavernas, lojas, guildas locais e oficinas.",
      fields: [
        { key: "Categoria", type: "text" },
        { key: "Piso / Setor", type: "text" },
        { key: "Controlado por", type: "relation", targetDb: "faccoes" },
        { key: "Fluxo de Clientes", type: "text" },
        { key: "Reinos & Cidades", type: "relation", targetDb: "reinos-cidades" },
        { key: "Funcionários", type: "relation", targetDb: "personagens" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição Geral" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-c1", "callout", { icon: "💡", text: "" }),
        b("tpl-h2", "heading", { level: 1, text: "Tabela de Preços & Serviços" }),
        b("tpl-pt1", "price-table", {
          title: "Serviços & Preços",
          headers: ["Item / Serviço", "Preço", "Observação"],
          rows: [{ item: "", price: "", note: "" }],
        }),
        b("tpl-h3", "heading", { level: 1, text: "Atmosfera e Clientela" }),
        b("tpl-l2", "list", { items: [""] }),
        b("tpl-h4", "heading", { level: 1, text: "Funcionários" }),
        b("tpl-p2", "paragraph", { text: "" }),
      ],
    },
    {
      id: "locais-regioes",
      sectionId: "atlas-geografico",
      name: "Locais & Regiões",
      icon: "⛰️",
      description: "Florestas, masmorras, ermos e fronteiras.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Província", type: "relation", targetDb: "reinos-cidades" },
        { key: "Controlado por", type: "relation", targetDb: "faccoes" },
        { key: "Continentes", type: "relation", targetDb: "continentes" },
        { key: "Recursos Disponíveis", type: "relation", targetDb: "recursos" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Visão Geral" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-h2", "heading", { level: 1, text: "Perigos & Segredos" }),
        b("tpl-p2", "paragraph", { text: "" }),
        b("tpl-h3", "heading", { level: 2, text: "Pontos de Interesse" }),
        b("tpl-p3", "paragraph", { text: "" }),
      ],
    },
    {
      id: "conhecimentos-mundanos",
      sectionId: "informacoes-mundo",
      name: "Conhecimentos Mundanos",
      icon: "📚",
      description: "Tradições, rumores, história e saber popular.",
      fields: [
        { key: "Descrição", type: "text" },
        { key: "Grau de Conhecimento", type: "text" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Resumo" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "recursos",
      sectionId: "informacoes-mundo",
      name: "Recursos",
      icon: "⛏️",
      description: "Matérias-primas naturais e extrativas.",
      fields: [
        { key: "Tipo do Recurso", type: "text" },
        { key: "Usabilidade", type: "text" },
        { key: "Descrição", type: "text" },
        { key: "Grid", type: "text" },
        { key: "Criatura produtora", type: "relation", targetDb: "criaturas" },
        { key: "Local encontrado", type: "relation", targetDb: "locais-regioes" },
        { key: "Material para", type: "relation", targetDb: "materiais-refinados" },
      ],
      templateBlocks: [
        b("tpl-c1", "callout", { icon: "⛏️", text: "Informações de coleta e propriedades." }),
      ],
    },
    {
      id: "materiais-refinados",
      sectionId: "informacoes-mundo",
      name: "Materiais Refinados",
      icon: "⚒️",
      description: "Ligas, extratos e componentes trabalhados.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Descrição", type: "text" },
        { key: "Material necessário", type: "relation", targetDb: "recursos" },
        { key: "Item necessário", type: "text" },
        { key: "Usado em", type: "relation", targetDb: "equipamentos-consumiveis" },
      ],
      templateBlocks: [
        b("tpl-c1", "callout", { icon: "⚒️", text: "Guia de refinaria e receitas." }),
      ],
    },
    {
      id: "equipamentos-consumiveis",
      sectionId: "informacoes-mundo",
      name: "Equipamentos & Consumíveis",
      icon: "🎒",
      description: "Armas, poções, relíquias e itens.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Descrição", type: "text" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Propriedades do Item" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "divindades",
      sectionId: "informacoes-mundo",
      name: "Divindades",
      icon: "☀️",
      description: "Panteão, cultos e religiões.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Alinhamento", type: "text" },
        { key: "Relevância", type: "text" },
        { key: "N° de Seguidores", type: "text" },
        { key: "Predominante em:", type: "relation", targetDb: "reinos-cidades" },
        { key: "Seguidores Relevantes", type: "relation", targetDb: "personagens" },
        { key: "Arquivos e mídia", type: "image" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Definição da Religião" }),
        b("tpl-p1", "paragraph", { text: "" }),
        b("tpl-c1", "callout", { icon: "💡", text: "" }),
        b("tpl-h2", "heading", { level: 3, text: "Dogmas" }),
        b("tpl-l1", "list", { items: [""] }),
        b("tpl-h3", "heading", { level: 3, text: "Grandes Feitos" }),
        b("tpl-l2", "list", { items: [""] }),
        b("tpl-h4", "heading", { level: 1, text: "Visão sobre os seguidores" }),
        b("tpl-p2", "paragraph", { text: "" }),
      ],
    },
    {
      id: "infeccoes-enfermidades",
      sectionId: "informacoes-mundo",
      name: "Infecções & Enfermidades",
      icon: "☣️",
      description: "Doenças, pragas, toxinas e maldições.",
      fields: [
        { key: "Tipo", type: "text" },
        { key: "Perigo", type: "text" },
        { key: "Sintomas", type: "text" },
        { key: "Transmissão", type: "text" },
        { key: "Medicamentos", type: "text" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Curso da Enfermidade" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
    {
      id: "comunidades",
      sectionId: "origem",
      name: "Comunidades",
      icon: "🏘️",
      description: "Origens culturais dos personagens.",
      fields: [
        { key: "Personagens", type: "relation", targetDb: "personagens" },
      ],
      templateBlocks: [
        b("tpl-h1", "heading", { level: 1, text: "Cultura & Costumes" }),
        b("tpl-p1", "paragraph", { text: "" }),
      ],
    },
  ],
};

function makePage(id, dbId, title, icon, properties = {}, blocks = []) {
  return {
    id,
    dbId,
    title,
    icon,
    visibility: V_ALL,
    properties,
    hiddenProperties: {},
    blocks,
    updatedAt: "2026-11-29T00:00:00.000Z",
  };
}

const RACAS = [
  "Humano", "Elfo", "Anão", "Halfling", "Gnomo", "Meio-Elfo",
  "Meio-Orc", "Goblin", "Hobgoblin", "Orc", "Drow", "Infernis", "Outros",
];

const FAMILIAS = [
  { id: "fam-casa-exemplo", name: "Casa Exemplo", tipo: ["Nobre", "Importante"], membros: ["per-personagem-exemplo"] },
  { id: "fam-povo-comum", name: "Povo Comum", tipo: [] },
];

const CLASSES = [
  ["Trovador", "Bardo", "Usa música para fortalecer seus aliados.", ["Códice", "Graça"]],
  ["Letrista", "Bardo", "Usa jogo de palavras inteligentes para cativar multidões.", ["Códice", "Graça"]],
  ["Guardião dos Elementos", "Druida", "Incorpora os elementos da natureza.", ["Arcano", "Sabedoria"]],
  ["Guardião da Renovação", "Druida", "Usa magias poderosas para curar seu grupo.", ["Arcano", "Sabedoria"]],
  ["Robusto", "Guardião", "Receba golpes pesados e continue lutando.", ["Lâmina", "Valor"]],
  ["Vingador", "Guardião", "Derrube os inimigos que prejudicam a você ou seus aliados.", ["Lâmina", "Valor"]],
  ["Pacto Animal", "Patrulheiro", "Luta lado-a-lado com um aliado animal.", ["Osso", "Sabedoria"]],
  ["Localizador de Presas", "Patrulheiro", "Cace sua presa e ataque com força mortal.", ["Osso", "Sabedoria"]],
  ["Caminhante Noturno", "Ladino", "Manipula as sombras para se movimentas pelo ambiente.", ["Graça", "Meia-Noite"]],
  ["Síndico", "Ladino", "Tenha uma rede de contatos em todo lugar.", ["Graça", "Meia-Noite"]],
  ["Sentinela Alada", "Serafim", "Pode voar e desferir golpes esmagadores do céu.", ["Esplendor", "Valor"]],
  ["Portador Divino", "Serafim", "Domina o campo de batalha com uma arma lendária.", ["Esplendor", "Valor"]],
  ["Origem Elemental", "Feiticeiro", "Canaliza o poder bruto dos elementos.", ["Arcano", "Meia-Noite"]],
  ["Origem Primordial", "Feiticeiro", "Amplia a versatilidade de seus feitiços.", ["Arcano", "Meia-Noite"]],
  ["Chamado do Corajoso", "Guerreiro", "Usa o poder de seus inimigos como combustível de seu próprio poder.", ["Lâmina", "Osso"]],
  ["Chamado do Matador", "Guerreiro", "Derruba seus adversários com força imensa.", ["Lâmina", "Osso"]],
  ["Escola do Conhecimento", "Mago", "Tenha uma compreensão do mundo ao seu redor.", ["Códice", "Esplendor"]],
  ["Escola da Guerra", "Mago", "Utiliza a magia de maneira ofensiva para a batalha.", ["Códice", "Esplendor"]],
];

const COMUNIDADES = ["Ridgeborne", "Loreborne", "Highborne", "Slyborne", "Wildborne", "Seaborne"];

function slugId(prefix, str) {
  return (
    prefix +
    "-" +
    str
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
  );
}

export const SEED_PAGES = [
  makePage(
    "per-personagem-exemplo",
    "personagens",
    "Aldric de Valen",
    "👤",
    {
      Título: "Capitão da Vigília",
      Tipo: "NPC de Exemplo (Guerreiro Nv. 3)",
      Status: "Vivo",
      Importância: "Personagem Importante",
      Tendência: "Neutro",
      Raças: ["rac-humano"],
      Família: ["fam-casa-exemplo"],
      Origem: ["rei-cidade-exemplo"],
      Facções: ["fac-faccao-exemplo"],
      Idade: 36,
      "Altura (cm)": 180,
      "Peso (kg)": 82,
    },
    [
      b("b1", "heading", { level: 1, text: "Definição Geral" }),
      b("b2", "paragraph", { text: "Personagem inicial de exemplo para demonstrar o dossiê da wiki." }),
      b("b3", "callout", { icon: "💡", text: "Edite ou remova esta página no painel do Mestre para começar sua campanha." }),
      b("b4", "heading", { level: 1, text: "Visão do Povo" }),
      b("b5", "paragraph", { text: "" }),
      b("b6", "heading", { level: 1, text: "Grandes Feitos" }),
      b("b7", "paragraph", { text: "" }),
      b("b8", "heading", { level: 1, text: "História" }),
      b("b9", "paragraph", { text: "" }),
    ]
  ),
  {
    ...makePage(
      "rei-cidade-exemplo",
      "reinos-cidades",
      "Cidade Exemplo",
      "🏙️",
      {
        Tipo: "Cidade-Estado",
        "População (estimativa)": 12000,
        Facções: ["fac-faccao-exemplo"],
        Moradores: ["per-personagem-exemplo"],
        Estabelecimentos: ["est-taverna-exemplo"],
      },
      [
        b("b1", "heading", { level: 1, text: "Definição Geral" }),
        b("b2", "paragraph", { text: "Assentamento inicial de exemplo estruturado em pisos/setores para demonstrar o modelo de cidade." }),
        b("b3", "heading", { level: 1, text: "Ocorrências Históricas" }),
        b("b4", "paragraph", { text: "" }),
        b("b5", "heading", { level: 1, text: "População" }),
        b("b6", "paragraph", { text: "" }),
      ]
    ),
    layout: "city-citadel",
    layoutData: {
      epigraph: "Modelo de cidade estruturada por pisos ou distritos.",
      tiers: [
        {
          id: "t-1",
          level: "1º Piso",
          name: "Cidadela Alta",
          summary: "Conselho, templos e guildas oficiais.",
          linkedPageIds: [],
          visibility: V_ALL,
        },
        {
          id: "t-2",
          level: "2º Piso",
          name: "Bairros Baixos",
          summary: "Comércio, estalagens e guildas locais.",
          linkedPageIds: ["fac-faccao-exemplo", "est-taverna-exemplo", "per-personagem-exemplo"],
          visibility: V_ALL,
        },
      ],
    },
  },
  makePage(
    "fac-faccao-exemplo",
    "faccoes",
    "Guilda dos Mercadores",
    "🏴",
    {
      Tipo: "Guilda Comercial",
      Status: "Ativa",
      Descrição: "Facção de exemplo vinculada a um piso da cidade.",
      Líder: ["per-personagem-exemplo"],
      Membros: ["per-personagem-exemplo"],
      "Reinos & Cidades": ["rei-cidade-exemplo"],
    },
    [
      b("b1", "heading", { level: 1, text: "Definição Geral" }),
      b("b2", "paragraph", { text: "Facção inicial de exemplo para testar o agrupamento por cidade e piso." }),
      b("b3", "callout", { icon: "💡", text: "" }),
      b("b4", "heading", { level: 1, text: "Surgimento" }),
      b("b5", "paragraph", { text: "" }),
    ]
  ),
  makePage(
    "est-taverna-exemplo",
    "estabelecimentos",
    "Taverna do Machado Velho",
    "🍺",
    {
      Categoria: "Taverna",
      "Piso / Setor": "2º Piso — Bairros Baixos",
      "Reinos & Cidades": ["rei-cidade-exemplo"],
    },
    [
      b("b1", "heading", { level: 1, text: "Definição Geral" }),
      b("b2", "paragraph", { text: "Estalagem inicial de exemplo com tabela de preços." }),
      b("b3", "heading", { level: 1, text: "Tabela de Preços & Serviços" }),
      b("b4", "price-table", {
        title: "Serviços & Preços",
        headers: ["Item / Serviço", "Preço", "Observação"],
        rows: [
          { item: "Caneca de Cerveja", price: "2 PC", note: "Simples, servida em caneca de estanho." },
          { item: "Quarto Comum (noite)", price: "5 PP", note: "Inclui sopa quente pela manhã." },
        ],
      }),
    ]
  ),
  ...RACAS.map((r) => {
    const props = {};
    if (r === "Humano") props.Personagens = ["per-personagem-exemplo"];
    return makePage(slugId("rac", r), "racas", r, "🧬", props, []);
  }),
  ...FAMILIAS.map((f) =>
    makePage(
      f.id,
      "familias",
      f.name,
      "🏰",
      {
        Tipo: f.tipo,
        ...(f.membros ? { Membros: f.membros } : {}),
      },
      []
    )
  ),
  ...CLASSES.map(([name, base, desc, doms]) =>
    makePage(
      slugId("cls", name),
      "classes",
      name,
      "⚔️",
      {
        Texto: base,
        Descrição: desc,
        Domínios: doms,
      },
      []
    )
  ),
  ...COMUNIDADES.map((c) => makePage(slugId("com", c), "comunidades", c, "🏘️", {}, [])),
];
