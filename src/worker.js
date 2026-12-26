// Worker do site DeskWise: atende POST /api/contato e entrega o resto aos assets estaticos.
// Secrets (nunca no repo): RESEND_API_KEY, CONTATO_DESTINO. Var opcional: CONTATO_REMETENTE.

import { registrarContato, relatorio, visualizacao } from './metricas.js';

const LIMITES = { nome: 100, empresa: 120, email: 160, equipe: 40, mensagem: 2000 };
const EQUIPES = ['1 a 3 pessoas', '4 a 10 pessoas', '11 a 30 pessoas', 'Mais de 30 pessoas']; // mesmas opcoes do <select> em contato.astro
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const json = (corpo, status = 200) =>
  new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

async function lerCorpo(request) {
  const tipo = request.headers.get('Content-Type') || '';
  if (tipo.includes('application/json')) return await request.json();
  if (tipo.includes('form')) return Object.fromEntries(await request.formData());
  return null;
}

// Limite simples por IP: ate MAX_ENVIOS POSTs por janela. Em memoria do isolate (best effort: cada
// isolate/datacenter conta separado e o contador zera quando o isolate reinicia). Nao ha binding de
// rate limit nem KV configurado no wrangler.jsonc; para limite global, adicionar um binding
// "ratelimits" ou regra de rate limiting no WAF da Cloudflare e/ou Turnstile.
const JANELA_MS = 10 * 60 * 1000;
const MAX_ENVIOS = 5;
const acessos = new Map();
function limitaTaxa(ip) {
  const agora = Date.now();
  if (acessos.size > 5000) for (const [k, t] of acessos) if (agora - t.inicio > JANELA_MS) acessos.delete(k);
  const t = acessos.get(ip);
  if (!t || agora - t.inicio > JANELA_MS) { acessos.set(ip, { inicio: agora, n: 1 }); return false; }
  t.n += 1;
  return t.n > MAX_ENVIOS;
}

async function contato(request, env, ctx) {
  if (request.method !== 'POST') return json({ mensagem: 'Método não permitido.' }, 405);

  // Origin ausente e aceito (clientes sem navegador); 'null' ou invalido => 403 em vez de 500.
  const origem = request.headers.get('Origin');
  if (origem) {
    let hostOrigem = null;
    try { hostOrigem = new URL(origem).host; } catch { /* Origin invalido */ }
    if (hostOrigem !== new URL(request.url).host) return json({ mensagem: 'Origem não permitida.' }, 403);
  }

  // Limite por IP (ver limitaTaxa). O honeypot abaixo continua valendo.
  if (limitaTaxa(request.headers.get('CF-Connecting-IP') || 'desconhecido')) {
    return new Response(JSON.stringify({ mensagem: 'Muitas tentativas. Aguarde alguns minutos e tente de novo.' }), {
      status: 429,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': String(Math.ceil(JANELA_MS / 1000)) },
    });
  }

  let dados;
  try { dados = await lerCorpo(request); } catch { dados = null; }
  if (!dados || typeof dados !== 'object') return json({ mensagem: 'Requisição inválida.' }, 400);

  // honeypot: finge sucesso para nao dar pista a robos
  if (String(dados.site || '').trim() !== '') return json({ ok: true });

  const v = {};
  for (const [campo, max] of Object.entries(LIMITES)) {
    v[campo] = String(dados[campo] ?? '').trim();
    if (!v[campo]) return json({ mensagem: 'Preencha todos os campos.' }, 400);
    if (v[campo].length > max) return json({ mensagem: 'Algum campo ultrapassou o tamanho permitido.' }, 400);
  }
  if (!EMAIL_RE.test(v.email)) return json({ mensagem: 'Informe um e-mail válido.' }, 400);
  if (!EQUIPES.includes(v.equipe)) return json({ mensagem: 'Selecione o tamanho da equipe.' }, 400);
  if (/[\r\n]/.test(v.nome + v.email + v.empresa)) return json({ mensagem: 'Dados inválidos.' }, 400);

  if (!env.RESEND_API_KEY || !env.CONTATO_DESTINO) {
    return json({ mensagem: 'O envio pelo formulário está indisponível no momento.' }, 503);
  }

  const html = `<h2>Novo contato pelo site</h2>
<p><b>Nome:</b> ${esc(v.nome)}<br><b>Empresa:</b> ${esc(v.empresa)}<br><b>E-mail:</b> ${esc(v.email)}<br><b>Equipe:</b> ${esc(v.equipe)}</p>
<p style="white-space:pre-wrap">${esc(v.mensagem)}</p>`;

  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.CONTATO_REMETENTE || 'DeskWise Site <site@deskwise.com.br>',
      to: [env.CONTATO_DESTINO],
      reply_to: v.email,
      subject: `Contato pelo site: ${v.empresa}`,
      html,
    }),
  });
  if (!r.ok) return json({ mensagem: 'Não foi possível enviar sua mensagem agora.' }, 502);
  registrarContato(env, ctx);
  return json({ ok: true });
}

// Mantida em sync com APP_URL de src/site.js (o Worker nao importa o codigo do Astro).
const APP_ORIGIN = 'https://app.deskwise.com.br';

// Tabela publica de precos: vem do app, com cache curto na borda. Falhou ou demorou: 503, e a pagina usa os valores do build.
async function planos() {
  try {
    const r = await fetch(`${APP_ORIGIN}/api/publico/planos`, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(3000), cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 300, '300-599': 0 } },
    });
    const lista = r.ok ? await r.json() : null;
    if (!Array.isArray(lista)) return json({ mensagem: 'Planos indisponíveis agora.' }, 503);
    return new Response(JSON.stringify(lista), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=300' } });
  } catch {
    return json({ mensagem: 'Planos indisponíveis agora.' }, 503);
  }
}

// Proxy transparente para a aplicacao: mesmo metodo, headers, body, path e query; sem seguir redirect.
function proxyParaApp(request) {
  const url = new URL(request.url);
  const destino = new Request(APP_ORIGIN + url.pathname + url.search, request);
  return fetch(destino, { redirect: 'manual' });
}

// A SPA responde com o mesmo HTML (200) para qualquer caminho. Reconhecer as rotas
// legadas pelo primeiro segmento preserva os links com identificadores e subpáginas.
const PROXY_SEM_ALTERACOES = new Set(['ajuda', 'status', 'api', 'assets', 'embed.js', 'sw.js']);
const PAGINAS_APP = new Set([
  'login', 'esqueci-senha', 'redefinir-senha', 'ativar-conta', 'trocar-senha',
  'portal', 'pesquisa', 'widget', 'widget.html', 'offline.html', 'dev',
  'painel', 'chamados', 'chat', 'usuarios', 'urgencias', 'sla', 'clientes', 'categorias',
  'setores', 'calendario-sla', 'respostas-prontas', 'regras-automacao', 'base-conhecimento',
  'gestao-empresas', 'planos', 'receita', 'metricas', 'assinatura', 'campos-personalizados', 'avisos-widget',
  'horario-atendimento', 'aparencia-chat', 'pesquisa-satisfacao', 'login-unico', 'incidentes',
  'pagina-status', 'gerencial', 'saude-contas',
]);

async function paginaNaoEncontrada(request, env) {
  const pagina = await env.ASSETS.fetch(new Request(new URL('/404', request.url), { method: request.method }));
  const headers = new Headers(pagina.headers);
  headers.set('X-Robots-Tag', 'noindex');
  return new Response(pagina.body, { status: 404, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    // www -> apex (308 preserva metodo e corpo).
    if (url.hostname === 'www.deskwise.com.br') {
      url.hostname = 'deskwise.com.br';
      return Response.redirect(url.toString(), 308);
    }

    if (pathname === '/api/contato') return contato(request, env, ctx);
    if (pathname === '/api/metricas/visualizacao') return visualizacao(request, env, ctx);
    if (pathname === '/api/metricas/relatorio') return relatorio(request, env);
    if (pathname === '/api/planos' && request.method === 'GET') return planos();

    // Paginas do site: assets estaticos. Tudo que nao existir la (embed.js, /api/*, /portal/*...) vai para o app.
    const leitura = request.method === 'GET' || request.method === 'HEAD';
    if (leitura) {
      if (pathname === '/404') return paginaNaoEncontrada(request, env);
      const r = await env.ASSETS.fetch(request);
      if (r.status !== 404) {
        // A normalização de .html e da barra final é permanente para páginas do site.
        if (r.status === 307 && r.headers.has('Location')) {
          return new Response(r.body, { status: 308, headers: r.headers });
        }
        // Evita a injeção automática de scripts externos pela Cloudflare nas páginas do site.
        if (r.headers.get('Content-Type')?.includes('text/html')) {
          const headers = new Headers(r.headers);
          headers.set('Cache-Control', 'public, max-age=0, must-revalidate, no-transform');
          headers.set('Vary', 'Accept-Encoding');
          const aceitaGzip = request.headers.get('Accept-Encoding')?.split(',').some((v) => v.trim() === 'gzip');
          if (aceitaGzip && r.status === 200 && r.body && !headers.has('Content-Encoding')) {
            headers.set('Content-Encoding', 'gzip');
            headers.delete('Content-Length');
            return new Response(r.body.pipeThrough(new CompressionStream('gzip')), { headers, encodeBody: 'manual' });
          }
          return new Response(r.body, { status: r.status, headers });
        }
        return r;
      }
    }
    const resp = await proxyParaApp(request);
    if (!leitura || !resp.headers.get('Content-Type')?.includes('text/html')) return resp;

    const segmento = pathname.split('/')[1].toLowerCase();
    if (PROXY_SEM_ALTERACOES.has(segmento)) return resp;
    if (!PAGINAS_APP.has(segmento) && (resp.status === 200 || resp.status === 404)) {
      return paginaNaoEncontrada(request, env);
    }
    const headers = new Headers(resp.headers);
    headers.set('X-Robots-Tag', 'noindex');
    return new Response(resp.body, { status: resp.status, headers });
  },
};
