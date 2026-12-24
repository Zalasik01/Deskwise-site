# DeskWise: site institucional

Site estático (Astro) servido pela Cloudflare Workers com assets. Um Worker pequeno (`src/worker.js`) atende só `POST /api/contato`.

## Rodar

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # gera ./dist
npm run preview    # build + wrangler dev (testa o Worker localmente)
```

Para testar o formulário localmente, crie `.dev.vars` (ignorado pelo git):

```
RESEND_API_KEY=...
CONTATO_DESTINO=voce@exemplo.com.br
```

Sem essas variáveis o endpoint responde 503 e o front oferece `mailto:contato@deskwise.com.br`.

## Deploy

```bash
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put CONTATO_DESTINO
npm run deploy
```

`CONTATO_REMETENTE` (var em `wrangler.jsonc`) precisa ser um remetente de domínio verificado no Resend.

## Domínios

Nada de domínio está configurado no repositório. Depois do primeiro deploy:

1. **Apex**: no painel do Worker `deskwise-site`, em Settings > Domains & Routes, adicione o Custom Domain `deskwise.com.br` (a zona precisa estar na Cloudflare).
2. **www para apex**: adicione o Custom Domain `www.deskwise.com.br` (ou um registro DNS proxied) e crie em Rules > Redirect Rules: se o host for `www.deskwise.com.br`, redirecionar (301, preservando caminho e query) para `https://deskwise.com.br${uri}`.
3. **Aplicação**: `app.deskwise.com.br` é outro projeto (frontend do app). A API é `api.deskwise.com.br`. Os botões Entrar e Acessar o app apontam para `https://app.deskwise.com.br` (ver `src/site.js`).

## Proxy para o app (compatibilidade com links antigos)

Hoje `deskwise.com.br` serve a aplicação, e e-mails já enviados e o `embed.js` do widget em sites de clientes apontam para ele. Por isso o Worker roda primeiro em todas as rotas (`run_worker_first: true`):

1. `POST /api/contato` é do site (formulário).
2. Se o caminho existir nos assets do site (páginas, `/_astro/*`, `/img/*`), é servido por eles.
3. Qualquer outro caminho (`/embed.js`, `/widget.html`, `/portal/*`, `/status/*`, `/artigo/*`, `/pesquisa/*`, `/api/*`, `/assets/*`, `/login`, `/sw.js`...) recebe proxy transparente para `https://app.deskwise.com.br`, com mesmo método, headers, body, path e query, sem seguir redirect e sem 301.

O Astro gera seus arquivos em `/_astro`, sem colidir com `/assets` do app. Consequência: o `404.html` do site não aparece em produção, pois caminhos desconhecidos vão para o app. Antes de ligar o apex, confira se `public/` do site não tem arquivo com o mesmo caminho de algo do app (hoje coincidem `/logo.png`, `/favicon.ico`, `/favicon-32.png`, `/apple-touch-icon.png` e `/icons/*`, copiados do app; `/site.webmanifest` é do site, o app usa `/manifest.webmanifest`).

## Estrutura

- `src/pages`: home, recursos, como-funciona, seguranca, sobre, contato, privacidade, termos, 404
- `src/components`: mini-interfaces em HTML/CSS (HeroScene, QueueMock, TicketTimeline, HealthCard, StatusMock, SlaRing)
- `src/styles/global.css`: tokens e estilos globais (sem Tailwind)
- `public/img`: fotos em WebP (Unsplash)

Privacidade e termos são minutas e precisam de revisão jurídica.
