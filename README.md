# Wiki RPG — Mestre Narrarista

Sistema de wiki/grimório de campanha para **Old Dragon 2** (e RPGs de mesa em geral), desenvolvido para rodar em **Cloudflare Workers + R2** sem banco de dados externo.

## Recursos

- **Controle de visibilidade por perfil:** páginas, propriedades, blocos H1/parágrafos, imagens da galeria, relacionamentos e pisos de cidade podem ser configurados como **Público (`all`)**, **Só Mestre (`gm`)** ou **Jogadores específicos (`players`)**, com filtragem no servidor e pré-visualização como jogador.
- **Modelos de página especializados:**
  - **Dossiê de Personagem:** retrato com ajuste de ponto focal, statblock de Old Dragon 2 (`DV`, `PV`, `CA`, `JP`, `MV`, `MO`, ataques e traços — oculto para jogadores) e mapa de relacionamentos.
  - **Cidade / Cidadela:** organização por pisos/setores vinculando facções, estabelecimentos, locais e moradores.
  - **Estabelecimentos:** bloco de tabela de preços e serviços.
- **Navegação de Facções por Cidade e Piso:** exibe primeiro as cidades da campanha e agrupa suas facções por piso automaticamente.
- **Botão `← Voltar` inteligente e trilha clicável:** restaura estado de cidade, filtros, página e posição exata do scroll.
- **Modo Livro / Ficha & Temas:** leitura em livro de duas páginas ou folha contínua, nos temas *Pergaminho* e *Couro Escuro*.
- **Armazenamento de mídia no R2:** upload direto de portraits, capas e artes da tela inicial.

## Como replicar para a sua campanha

### Pré-requisitos
- Conta na [Cloudflare](https://dash.cloudflare.com/) com **Workers** e **R2** habilitados
- Node.js 18+ e Wrangler CLI (`npm install -D wrangler` ou `npx wrangler`)

### 1. Clonar e configurar o Wrangler
```bash
git clone <URL_DO_REPOSITORIO>
cd od2-wiki-online
cp wrangler.example.jsonc wrangler.jsonc
```

### 2. Criar o bucket R2 e ajustar o `wrangler.jsonc`
```bash
npx wrangler r2 bucket create minha-wiki-r2
```
Edite `wrangler.jsonc` colocando o `name` do seu Worker e o `bucket_name` que você criou.

### 3. Configurar o segredo de sessão (`SESSION_SECRET`)
Gere uma chave aleatória longa (mínimo 32 caracteres) e cadastre como secret no Worker:
```bash
npx wrangler secret put SESSION_SECRET
```
*(Para desenvolvimento local com `npm run dev`, crie um `.dev.vars` com `SESSION_SECRET="sua-chave-secreta-aqui"`.)*

### 4. Testar e publicar
```bash
npm test
npx wrangler deploy
```

### 5. Primeiro acesso
Ao abrir a URL publicada pela primeira vez, o sistema cria automaticamente a estrutura inicial no R2 a partir de `src/seed.js` e exibe a tela de criação da conta do **Mestre da Mesa**. A partir daí, você pode editar o título da campanha, cadastrar jogadores, trocar artes da Home e criar suas próprias páginas pela interface web.
