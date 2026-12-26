// Só a categoria da origem é enviada. A URL de referência e os parâmetros ficam no navegador.
function origem() {
  if (!document.referrer) return 'Direta ou desconhecida';
  const host = new URL(document.referrer).hostname;
  if (host === 'deskwise.com.br' || host === 'www.deskwise.com.br') return 'Navegação interna';
  if (/(^|\.)google\.(com\.br|com|[a-z]{2})$/.test(host)) return 'Google';
  if (/(^|\.)(bing\.com|yahoo\.com|duckduckgo\.com|ecosia\.org)$/.test(host)) return 'Outras buscas';
  if (/(^|\.)(instagram\.com|facebook\.com|linkedin\.com|t\.co|x\.com|youtube\.com|tiktok\.com)$/.test(host)) return 'Redes sociais';
  return 'Outros sites';
}

function registrar() {
  if (navigator.doNotTrack === '1' || navigator.globalPrivacyControl || document.visibilityState !== 'visible') return;
  const agente = navigator.userAgent;
  const dispositivo = /iPad|Tablet|Android(?!.*Mobile)/i.test(agente) ? 'Tablet'
    : /Mobile|iPhone|Android/i.test(agente) ? 'Celular' : 'Computador';
  const parametros = new URLSearchParams({ pagina: document.body.dataset.pagina, origem: origem(), dispositivo });
  fetch(`/api/metricas/visualizacao?${parametros}`, {
    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: true,
  }).catch(() => {});
}

if (document.prerendering) document.addEventListener('prerenderingchange', registrar, { once: true });
else registrar();
