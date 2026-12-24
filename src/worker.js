// Worker do site DeskWise: atende POST /api/contato e entrega o resto aos assets estaticos.
// Secrets (nunca no repo): RESEND_API_KEY, CONTATO_DESTINO. Var opcional: CONTATO_REMETENTE.

const LIMITES = { nome: 100, empresa: 120, email: 160, equipe: 40, mensagem: 2000 };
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

async function contato(request, env) {
  if (request.method !== 'POST') return json({ mensagem: 'Método não permitido.' }, 405);

  const origem = request.headers.get('Origin');
  if (origem && new URL(origem).host !== new URL(request.url).host) return json({ mensagem: 'Origem não permitida.' }, 403);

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
  return json({ ok: true });
}

const APP_ORIGIN = 'https://app.deskwise.com.br';

// Proxy transparente para a aplicacao: mesmo metodo, headers, body, path e query; sem seguir redirect.
function proxyParaApp(request) {
  const url = new URL(request.url);
  const destino = new Request(APP_ORIGIN + url.pathname + url.search, request);
  return fetch(destino, { redirect: 'manual' });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;

    // www -> apex (308 preserva metodo e corpo).
    if (url.hostname === 'www.deskwise.com.br') {
      url.hostname = 'deskwise.com.br';
      return Response.redirect(url.toString(), 308);
    }

    if (pathname === '/api/contato') return contato(request, env);

    // Paginas do site: assets estaticos. Tudo que nao existir la (embed.js, /api/*, /portal/*...) vai para o app.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const r = await env.ASSETS.fetch(request);
      if (r.status !== 404) return r;
    }
    return proxyParaApp(request);
  },
};
