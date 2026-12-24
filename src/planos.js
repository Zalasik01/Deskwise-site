// Tabela de planos usada no build (e quando a API nao responde). A pagina /planos troca pelos valores de /api/planos,
// cadastrados no app em Gestão DeskWise > Planos. Ao mudar precos la, atualize aqui tambem.
export const PLANOS = [
  { id: 1, nome: 'Essencial', descricao: 'Para o time que está organizando o suporte.', valorBase: 300, usuariosInclusos: 3, valorUsuarioAdicional: 49, maximoUsuarios: 10, destaque: false },
  { id: 2, nome: 'Profissional', descricao: 'Para operações com mais de um setor atendendo.', valorBase: 690, usuariosInclusos: 10, valorUsuarioAdicional: 45, maximoUsuarios: 40, destaque: true },
  { id: 3, nome: 'Escala', descricao: 'Para equipes grandes, sem limite de usuários.', valorBase: 1990, usuariosInclusos: 40, valorUsuarioAdicional: 39, maximoUsuarios: null, destaque: false },
];

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const reais = (v) => moeda.format(v);

// Mesma conta do app: base + usuarios acima dos inclusos. null = o plano nao comporta a quantidade.
export function mensalidade(plano, usuarios) {
  if (plano.maximoUsuarios != null && usuarios > plano.maximoUsuarios) return null;
  return plano.valorBase + Math.max(0, usuarios - plano.usuariosInclusos) * plano.valorUsuarioAdicional;
}

export function maisBarato(planos, usuarios) {
  return planos
    .map((plano) => ({ plano, valor: mensalidade(plano, usuarios) }))
    .filter((x) => x.valor != null)
    .sort((a, b) => a.valor - b.valor)[0] ?? null;
}
