const PAGINAS = new Set([
  '/', '/como-funciona', '/contato', '/exclusao-de-dados', '/planos',
  '/privacidade', '/recursos', '/seguranca', '/sobre', '/termos',
]);
const ORIGENS = new Set(['Google', 'Outras buscas', 'Redes sociais', 'Outros sites', 'Direta ou desconhecida', 'Navegação interna']);
const DISPOSITIVOS = new Set(['Celular', 'Computador', 'Tablet']);
const fuso = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

function registrar(db, pagina, origem, dispositivo, contato = false) {
  return db.prepare(`
    insert into metricas (dia, pagina, origem, dispositivo, visualizacoes, contatos)
    values (?, ?, ?, ?, ?, ?)
    on conflict (dia, pagina, origem, dispositivo) do update set
      visualizacoes = visualizacoes + excluded.visualizacoes,
      contatos = contatos + excluded.contatos
  `).bind(fuso.format(new Date()), pagina, origem, dispositivo, contato ? 0 : 1, contato ? 1 : 0).run();
}

export function registrarContato(env, ctx) {
  if (env.METRICAS) ctx.waitUntil(registrar(env.METRICAS, '/contato', '', '', true).catch(() => console.warn('Falha ao contar contato')));
}

export async function visualizacao(request, env, ctx) {
  if (request.method !== 'POST') return new Response(null, { status: 405 });
  if (request.headers.get('Origin') !== new URL(request.url).origin || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
    return new Response(null, { status: 403 });
  }
  if (!env.METRICAS || request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1') {
    return new Response(null, { status: 204 });
  }
  const url = new URL(request.url);
  const pagina = url.searchParams.get('pagina');
  const origem = url.searchParams.get('origem');
  const dispositivo = url.searchParams.get('dispositivo');
  if (!PAGINAS.has(pagina) || !ORIGENS.has(origem) || !DISPOSITIVOS.has(dispositivo)) {
    return new Response(null, { status: 400 });
  }
  if (!/bot|crawl|spider|headless|preview/i.test(request.headers.get('User-Agent') ?? '')) {
    ctx.waitUntil(registrar(env.METRICAS, pagina, origem, dispositivo).catch(() => console.warn('Falha ao contar visualização')));
  }
  return new Response(null, { status: 204 });
}

export async function relatorio(request, env) {
  const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
  if (request.method !== 'GET') return new Response(null, { status: 405, headers });
  if (!env.METRICAS_SITE_TOKEN || request.headers.get('Authorization') !== `Bearer ${env.METRICAS_SITE_TOKEN}`) {
    return new Response(null, { status: 401, headers });
  }
  const dias = Number(new URL(request.url).searchParams.get('dias'));
  if (![7, 30, 90].includes(dias)) return new Response(null, { status: 400, headers });
  const ate = fuso.format(new Date());
  const de = new Date(Date.parse(ate) - (dias - 1) * 86400000).toISOString().slice(0, 10);
  const consulta = (campo) => env.METRICAS.prepare(`
    select ${campo} as nome, sum(visualizacoes) as total, sum(contatos) as contatos
    from metricas where dia between ? and ?
    group by ${campo} order by total desc, nome
  `).bind(de, ate);
  const [diario, paginas, origens, dispositivos] = await env.METRICAS.batch(
    ['dia', 'pagina', 'origem', 'dispositivo'].map(consulta)
  );
  const porDia = new Map(diario.results.map((linha) => [linha.nome, linha]));
  const volume = Array.from({ length: dias }, (_, i) => {
    const data = new Date(Date.parse(de) + i * 86400000).toISOString().slice(0, 10);
    const linha = porDia.get(data);
    return { data, visualizacoes: linha?.total ?? 0, contatos: linha?.contatos ?? 0 };
  });
  const resumo = (resultado) => resultado.results.filter(linha => linha.total > 0)
    .map(({ nome, total }) => ({ nome, total }));
  return Response.json({
    de, ate, volume,
    visualizacoes: volume.reduce((soma, dia) => soma + dia.visualizacoes, 0),
    contatos: volume.reduce((soma, dia) => soma + dia.contatos, 0),
    paginas: resumo(paginas), origens: resumo(origens), dispositivos: resumo(dispositivos),
  }, { headers });
}
