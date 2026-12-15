// Meta de itens (o painel "Meta Upsell" do sistema atual): quantas unidades de cada item vender no mês,
// para a loja e dividida entre os mecânicos pela liderança.
// Conta como no sistema atual: só upsell (item vendido no box ou pelo checklist e executado); balcão não entra.
import { SERVICO_KEYS } from './catalogo';
import type { DB, MetaItensMes, OrdemServico, ServicoKey } from './types';
import { diaKey } from './util';

/** Itens da meta: os serviços do sistema atual. Trocador de calor e inspeção do câmbio são serviços de balcão. */
export const ITENS_META: ServicoKey[] = SERVICO_KEYS.filter(k => k !== 'trocadorCalor' && k !== 'inspecaoCambio' && k !== 'completarOleo');

/** Metas por item que o sistema atual usava (config/global.metasUpsell) quando o mês ainda não tem metas salvas. */
export const METAS_PADRAO_SISTEMA_ATUAL: Partial<Record<ServicoKey, number>> = {
  cambioAutomatico: 10, aditivo: 70, fluidoFreio: 49, cambioManual: 15, flush: 40, oleoMotor: 20, arMotor: 80, militec: 20, caixaTransferencia: 9,
  filtroCombustivel: 80, arCondicionado: 80, difDianteiro: 8, difTraseiro: 5, palhetas: 20, filtroOleo: 17, higienizacaoAC: 2,
};

export type Contagem = Partial<Record<ServicoKey, number>>;
export const idMetaItens = (mes: string) => `itens_${mes}`;

const doMes = (o: OrdemServico, mes: string) => o.status === 'concluido' && !!o.concluidaEm && diaKey(o.concluidaEm).slice(0, 7) === mes;
/** Item vendido além do balcão e executado (o "aceito = sim" que não era serviço do balcão, no sistema atual). */
export const itensVendidos = (o: OrdemServico) => o.servicos.filter(s => s.origem !== 'balcao' && s.executado && ITENS_META.includes(s.key));

export interface RealizadoItens {
  mes: string;
  carros: number;
  carrosPorMecanico: Record<string, number>;
  /** Unidades vendidas por item (loja). */
  loja: Contagem;
  porMecanico: Record<string, Contagem>;
  /** Soma dos valores e quantas vendas tinham valor, por item (para o ticket). */
  valor: Partial<Record<ServicoKey, { soma: number; n: number }>>;
  /** OS do mês (para o detalhe de quem recebeu e quem não recebeu cada item). */
  os: OrdemServico[];
}

export function realizadoItens(d: Pick<DB, 'os'>, mes: string): RealizadoItens {
  const os = d.os.filter(o => doMes(o, mes) && !o.retornoDeOsId);
  const r: RealizadoItens = { mes, carros: os.length, carrosPorMecanico: {}, loja: {}, porMecanico: {}, valor: {}, os };
  for (const o of os) {
    const m = o.mecanicoId || '';
    r.carrosPorMecanico[m] = (r.carrosPorMecanico[m] || 0) + 1;
    for (const s of itensVendidos(o)) {
      r.loja[s.key] = (r.loja[s.key] || 0) + 1;
      const pm = (r.porMecanico[m] ??= {});
      pm[s.key] = (pm[s.key] || 0) + 1;
      if (s.valor) { const v = (r.valor[s.key] ??= { soma: 0, n: 0 }); v.soma += s.valor; v.n++; }
    }
  }
  return r;
}

export const somaContagem = (c: Contagem) => ITENS_META.reduce((a, k) => a + (c[k] || 0), 0);

/** Metas do mês: as salvas; senão as do último mês salvo antes dele; senão as do sistema atual. */
export function metasDoMes(d: Pick<DB, 'metasItens' | 'metasUpsellPadrao'>, mes: string): { loja: Contagem; porMecanico: Record<string, Contagem>; origem: 'salva' | 'anterior' | 'padrao'; deMes?: string; doc?: MetaItensMes } {
  const lista = d.metasItens || [];
  const doc = lista.find(m => m.mes === mes);
  if (doc) return { loja: doc.loja, porMecanico: doc.porMecanico || {}, origem: 'salva', doc };
  const ant = lista.filter(m => m.mes < mes).sort((a, b) => b.mes.localeCompare(a.mes))[0];
  if (ant) return { loja: ant.loja, porMecanico: ant.porMecanico || {}, origem: 'anterior', deMes: ant.mes };
  return { loja: { ...METAS_PADRAO_SISTEMA_ATUAL, ...(d.metasUpsellPadrao || {}) }, porMecanico: {}, origem: 'padrao' };
}

/**
 * Divide a meta da loja entre os mecânicos, proporcional ao peso de cada um (ex.: carros atendidos no mês passado).
 * Usa o maior resto: a soma das partes é exatamente a meta da loja em cada item.
 */
export function distribuir(loja: Contagem, pesos: Record<string, number>): Record<string, Contagem> {
  const ids = Object.keys(pesos).filter(id => pesos[id] > 0);
  const total = ids.reduce((a, id) => a + pesos[id], 0);
  const r: Record<string, Contagem> = Object.fromEntries(Object.keys(pesos).map(id => [id, {}]));
  if (!total) return r;
  for (const k of ITENS_META) {
    const meta = loja[k] || 0;
    if (!meta) continue;
    const partes = ids.map(id => ({ id, exata: (meta * pesos[id]) / total }));
    partes.forEach(p => { r[p.id][k] = Math.floor(p.exata); });
    let falta = meta - partes.reduce((a, p) => a + Math.floor(p.exata), 0);
    for (const p of [...partes].sort((a, b) => (b.exata % 1) - (a.exata % 1) || pesos[b.id] - pesos[a.id])) {
      if (falta <= 0) break;
      r[p.id][k] = (r[p.id][k] || 0) + 1;
      falta--;
    }
  }
  return r;
}

/** Projeção "no ritmo atual" do mês em andamento: realizado ÷ dias passados × dias do mês (como no sistema atual). */
export function fatorProjecao(mes: string, hoje: string) {
  if (hoje.slice(0, 7) !== mes) return 1;
  const [a, m] = mes.split('-').map(Number);
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const dia = Number(hoje.slice(8, 10));
  return dia > 0 ? dias / dia : 1;
}
