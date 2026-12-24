// Abre e fecha os <details> da FAQ animando a altura (o nativo troca de uma vez so).
// Sem JS continua funcionando pelo comportamento nativo. Com "reduzir movimento" so ha um fade curto, sem deslocamento.
const reduzir = window.matchMedia('(prefers-reduced-motion: reduce)');
const DURACAO = 320;
const CURVA = 'cubic-bezier(0.22, 0.61, 0.36, 1)';

function animar(d, abrindo) {
  const resumo = d.querySelector('summary');
  const conteudo = [...d.children].filter((el) => el !== resumo);
  d.__anim?.cancel();
  conteudo.forEach((el) => el.__anim?.cancel());

  if (reduzir.matches) {
    d.open = abrindo;
    if (abrindo) conteudo.forEach((el) => { el.__anim = el.animate({ opacity: [0, 1] }, { duration: 150 }); });
    return;
  }

  const inicio = d.offsetHeight;
  d.open = true; // precisa estar aberto para medir a altura final
  const fim = abrindo ? d.offsetHeight : resumo.offsetHeight;
  d.style.overflow = 'hidden';

  d.__anim = d.animate({ height: [`${inicio}px`, `${fim}px`] }, { duration: DURACAO, easing: CURVA });
  conteudo.forEach((el) => {
    el.__anim = el.animate({ opacity: abrindo ? [0, 1] : [1, 0] }, { duration: DURACAO, easing: 'ease' });
  });
  d.__anim.onfinish = () => {
    d.open = abrindo;
    d.style.overflow = '';
    d.__anim = null;
  };
  d.__anim.oncancel = () => { d.style.overflow = ''; };
}

document.querySelectorAll('.faq details').forEach((d) => {
  d.querySelector('summary')?.addEventListener('click', (e) => {
    e.preventDefault();
    const abrindo = !d.open || (d.__anim && d.dataset.fechando === 'true');
    d.dataset.fechando = abrindo ? 'false' : 'true';
    animar(d, abrindo);
  });
});
