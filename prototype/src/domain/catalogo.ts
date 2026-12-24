// Catálogos: os 16 serviços do sistema atual (chaves preservadas) e o catálogo
// inicial de itens de inspeção (Playbook — checklist fase 1 + itens pedidos pela direção).
import type { EstadoItem, EstadoRecomendado, ItemInspecaoDef, OrdemServico, RegraIntervalo, ServicoKey, SituacaoOportunidade, TipoCambioAuto } from './types';

export const SERVICOS: Record<ServicoKey, { nome: string; campos: ('marca' | 'quantidade' | 'carter' | 'codigo')[] }> = {
  oleoMotor: { nome: 'Óleo de motor', campos: ['marca', 'quantidade'] },
  completarOleo: { nome: 'Aferição / completar óleo do motor', campos: ['marca', 'quantidade'] },
  fluidoFreio: { nome: 'Fluido de freio', campos: ['marca', 'quantidade'] },
  filtroOleo: { nome: 'Filtro de óleo', campos: ['codigo'] },
  arMotor: { nome: 'Filtro de ar do motor', campos: ['codigo'] },
  arCondicionado: { nome: 'Filtro de cabine (ar-condicionado)', campos: ['codigo'] },
  filtroCombustivel: { nome: 'Filtro de combustível', campos: ['codigo'] },
  cambioManual: { nome: 'Troca de óleo do câmbio manual', campos: ['marca', 'quantidade'] },
  cambioAutomatico: { nome: 'Troca de fluido do câmbio automático', campos: ['marca', 'quantidade', 'carter', 'codigo'] },
  trocadorCalor: { nome: 'Trocador de calor', campos: [] },
  inspecaoCambio: { nome: 'Inspeção do óleo do câmbio automático', campos: [] },
  difDianteiro: { nome: 'Óleo do diferencial dianteiro', campos: ['marca', 'quantidade'] },
  difTraseiro: { nome: 'Óleo do diferencial traseiro', campos: ['marca', 'quantidade'] },
  caixaTransferencia: { nome: 'Óleo da caixa de transferência', campos: ['marca', 'quantidade'] },
  higienizacaoAC: { nome: 'Higienização do ar-condicionado', campos: [] },
  palhetas: { nome: 'Palhetas', campos: ['codigo'] },
  militec: { nome: 'Militec/Nano', campos: [] },
  aditivo: { nome: 'Aditivo', campos: ['marca'] },
  flush: { nome: 'Flush de câmbio', campos: [] },
};
export const SERVICO_KEYS = Object.keys(SERVICOS) as ServicoKey[];

/** Rótulos curtos que o mecânico entende sem treinamento. */
export const ESTADOS: Record<EstadoItem, { rotulo: string; curto: string; cliente: string; tom: 'neutro' | 'ok' | 'atencao' | 'critico' | 'info' | 'muted'; icone: string }> = {
  nao_verificado: { rotulo: 'A verificar', curto: 'A verificar', cliente: '—', tom: 'neutro', icone: '○' },
  ok: { rotulo: 'OK — em bom estado', curto: 'OK', cliente: 'Em bom estado', tom: 'ok', icone: '✓' },
  atencao: { rotulo: 'Atenção — recomendar', curto: 'Atenção', cliente: 'Recomendamos acompanhar', tom: 'atencao', icone: '!' },
  prioritario: { rotulo: 'Prioritário — agir logo', curto: 'Prioritário', cliente: 'Recomendamos ação prioritária', tom: 'critico', icone: '‼' },
  nao_aplicavel: { rotulo: 'Não se aplica', curto: 'Não se aplica', cliente: 'Não se aplica ao veículo', tom: 'muted', icone: '–' },
  pendente_avaliacao: { rotulo: 'Sem como avaliar agora', curto: 'Avaliar depois', cliente: 'Avaliação pendente', tom: 'info', icone: '?' },
};

export const ESTADOS_ORDEM: EstadoItem[] = ['ok', 'atencao', 'prioritario', 'nao_aplicavel', 'pendente_avaliacao'];

const TODOS: EstadoItem[] = ['ok', 'atencao', 'prioritario', 'nao_aplicavel', 'pendente_avaliacao'];

const item = (d: Omit<ItemInspecaoDef, 'ativo' | 'versao' | 'estadosPermitidos' | 'permiteRecomendacao'> & Partial<ItemInspecaoDef>): ItemInspecaoDef => ({
  ativo: true, versao: 1, estadosPermitidos: TODOS, permiteRecomendacao: true, ...d,
});

export const GRUPOS = ['Filtros', 'Motor', 'Câmbio', 'Freios', 'Demais itens'];

/** Catálogo inicial. Critérios de condição ainda não definidos no playbook → instruções são proposta (ver OPEN_DECISIONS). */
export const CATALOGO_INICIAL: ItemInspecaoDef[] = [
  item({ id: 'filtro_ar_motor', grupo: 'Filtros', nome: 'Filtro de ar do motor', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'arMotor', regraIntervaloId: 'r_ar_motor',
    instrucao: 'Retire a tampa da caixa do filtro e olhe o elemento contra a luz. Fotografe o lado sujo se marcar Atenção ou Prioritário.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),
  item({ id: 'filtro_combustivel', grupo: 'Filtros', nome: 'Filtro de combustível', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'filtroCombustivel',
    instrucao: 'Localize o filtro, verifique sinais de vazamento, oxidação e a data/km da última troca registrada.', fotoObrigatoriaEm: ['prioritario'] }),
  item({ id: 'filtro_cabine', grupo: 'Filtros', nome: 'Filtro de cabine (ar-condicionado)', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'arCondicionado',
    instrucao: 'Abra o porta-luvas, retire o filtro e verifique sujeira, folhas e odor.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),

  item({ id: 'oleo_motor', grupo: 'Motor', nome: 'Óleo do motor (nível e aspecto)', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'oleoMotor', regraIntervaloId: 'r_oleo_motor',
    instrucao: 'Com o motor desligado, confira nível na vareta e aspecto (cor, borra, cheiro de combustível).', fotoObrigatoriaEm: ['prioritario'] }),
  item({ id: 'arrefecimento', grupo: 'Motor', nome: 'Líquido de arrefecimento', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'aditivo',
    instrucao: 'Motor frio: confira nível no reservatório e cor do líquido.', fotoObrigatoriaEm: ['prioritario'] }),

  item({ id: 'fluido_cambio', grupo: 'Câmbio', nome: 'Fluido do câmbio (nível e aspecto)', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'cambioAutomatico', regraIntervaloId: 'r_cambio_auto',
    aplicavelA: { cambio: 'automatico' }, instrucao: 'Confira nível e cor do fluido conforme o procedimento do modelo.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),
  item({ id: 'oleo_cambio_manual', grupo: 'Câmbio', nome: 'Óleo do câmbio manual', tipo: 'visual', fonte: 'playbook_fase1', servicoRelacionado: 'cambioManual', regraIntervaloId: 'r_cambio_manual',
    aplicavelA: { cambio: 'manual' }, instrucao: 'Verifique vazamentos e, se acessível, o nível pelo bujão.', fotoObrigatoriaEm: ['prioritario'] }),
  item({ id: 'trocador_calor', grupo: 'Câmbio', nome: 'Trocador de calor do câmbio', tipo: 'visual', fonte: 'pedido_direcao',
    aplicavelA: { cambio: 'automatico' }, instrucao: 'Quando o câmbio tiver trocador: verifique vazamento e mistura óleo/água no trocador e nas mangueiras.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),
  item({ id: 'coxim_cambio', grupo: 'Câmbio', nome: 'Coxim do câmbio', tipo: 'visual', fonte: 'pedido_direcao',
    instrucao: 'Com o carro no elevador, verifique rachaduras e folga na borracha do coxim.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),

  item({ id: 'fluido_freio', grupo: 'Freios', nome: 'Fluido de freio', tipo: 'visual_e_teste', fonte: 'playbook_fase1', servicoRelacionado: 'fluidoFreio', regraIntervaloId: 'r_fluido_freio',
    instrucao: 'Confira nível e cor no reservatório. Se a OS tem "NÃO FAZER TESTE — SÓ EXECUTAR", só registre o aspecto.', fotoObrigatoriaEm: ['prioritario'] }),
  // A Master parou de fazer pastilha e disco (direção, 11/11/2026): saem dos checklists novos e das recomendações.
  // OS que já tinham o item seguem como estavam (o checklist guarda os itens do dia em que começou).
  item({ id: 'pastilhas', grupo: 'Freios', nome: 'Pastilhas de freio', tipo: 'visual', fonte: 'playbook_fase1', ativo: false,
    instrucao: 'Olhe pela roda ou pelo elevador a espessura do material de atrito.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),
  item({ id: 'discos', grupo: 'Freios', nome: 'Discos de freio', tipo: 'visual', fonte: 'playbook_fase1', ativo: false,
    instrucao: 'Verifique sulcos, rebarba na borda e manchas de superaquecimento.', fotoObrigatoriaEm: ['atencao', 'prioritario'] }),

  item({ id: 'palhetas', grupo: 'Demais itens', nome: 'Palhetas do limpador', tipo: 'visual', fonte: 'catalogo_atual', servicoRelacionado: 'palhetas',
    instrucao: 'Verifique borracha ressecada ou rasgada e se limpa sem deixar faixas.', fotoObrigatoriaEm: [] }),
  item({ id: 'diferencial', grupo: 'Demais itens', nome: 'Diferencial / caixa de transferência', tipo: 'visual', fonte: 'catalogo_atual', servicoRelacionado: 'difTraseiro',
    instrucao: 'Só em veículos com diferencial ou tração 4x4: procure vazamentos nos retentores.', fotoObrigatoriaEm: ['prioritario'] }),
];

/**
 * OS de inspeção do óleo do câmbio automático (teste cobrado, R$ 80 a R$ 150): o checklist tem só o fluido do câmbio,
 * os vazamentos e o coxim (direção, 07/12/2026). Se precisar trocar, o vendedor abre outra OS de troca (com termo):
 * a troca nunca entra como upsell na OS da inspeção.
 */
export const ITENS_INSPECAO_CAMBIO = ['fluido_cambio', 'vazamento_cambio', 'coxim_cambio'];
export const ITEM_VAZAMENTO_CAMBIO: ItemInspecaoDef = item({ id: 'vazamento_cambio', grupo: 'Câmbio', nome: 'Vazamentos do câmbio', tipo: 'visual', fonte: 'pedido_direcao',
  aplicavelA: { cambio: 'automatico' }, instrucao: 'Com o carro no elevador, procure vazamento no cárter, nos retentores, nas mangueiras e no trocador de calor do câmbio.',
  fotoObrigatoriaEm: ['atencao', 'prioritario'] });
export const ehInspecaoCambio = (os: Pick<OrdemServico, 'servicos'>) => os.servicos.some(s => s.key === 'inspecaoCambio');
/** Catálogo usado no checklist da OS: inspeção sozinha → só os 3 itens; inspeção com outros serviços → catálogo + vazamentos. */
export const catalogoDaOS = (catalogo: ItemInspecaoDef[], os: Pick<OrdemServico, 'servicos'>): ItemInspecaoDef[] => {
  if (!ehInspecaoCambio(os)) return catalogo;
  const comVazamento = catalogo.some(d => d.id === ITEM_VAZAMENTO_CAMBIO.id) ? catalogo : [...catalogo, ITEM_VAZAMENTO_CAMBIO];
  if (os.servicos.some(s => s.key !== 'inspecaoCambio')) return comVazamento;
  return ITENS_INSPECAO_CAMBIO.map(id => comVazamento.find(d => d.id === id)).filter((d): d is ItemInspecaoDef => !!d).map(d => ({ ...d, ativo: true }));
};

/** Itens que a Master não faz mais: não viram recomendação para o vendedor, o mecânico nem o cliente. */
export const ITENS_DESCONTINUADOS = ['pastilhas', 'discos'];

/**
 * Regras de intervalo de DEMONSTRAÇÃO. Os valores são fictícios e estão marcados como tal:
 * nenhum documento da Master Óleo define intervalos (ver OPEN_DECISIONS).
 */
export const REGRAS_INICIAIS: RegraIntervalo[] = [
  { id: 'r_oleo_motor', nome: 'Óleo de motor', servicoKey: 'oleoMotor', opcoesKm: [5000, 7000, 10000], meses: 6, origem: 'interna', validada: true, validadaPor: 'u_dir',
    fonte: 'Regra Master Óleo (direção, 27/10/2026): 5, 7 ou 10 mil km conforme o óleo aplicado, ou 6 meses — o que vier primeiro', ativo: true },
  { id: 'r_fluido_freio', nome: 'Fluido de freio', servicoKey: 'fluidoFreio', meses: 24, origem: 'fabricante', validada: true, validadaPor: 'u_dir',
    fonte: 'Exemplo de recomendação de fabricante (dado fictício de demonstração)', ativo: true },
  { id: 'r_ar_motor', nome: 'Filtro de ar do motor', servicoKey: 'arMotor', km: 15000, origem: 'interna', validada: true, validadaPor: 'u_dir',
    fonte: 'Regra interna FICTÍCIA de demonstração', ativo: true },
  { id: 'r_cambio_auto', nome: 'Fluido do câmbio automático', servicoKey: 'cambioAutomatico', origem: 'nao_confirmada', validada: false,
    fonte: 'Sem intervalo validado — varia por modelo; exige consulta ao manual do veículo', ativo: true, aplicavelA: { cambio: 'automatico' } },
  { id: 'r_cambio_manual', nome: 'Óleo do câmbio manual', servicoKey: 'cambioManual', origem: 'nao_confirmada', validada: false,
    fonte: 'Sem intervalo validado', ativo: true, aplicavelA: { cambio: 'manual' } },
];

export const ORIGEM_LABEL: Record<RegraIntervalo['origem'], { rotulo: string; cliente: string }> = {
  fabricante: { rotulo: 'Recomendação do fabricante', cliente: 'Recomendação do fabricante' },
  interna: { rotulo: 'Regra interna Master Óleo', cliente: 'Padrão Master Óleo' },
  profissional: { rotulo: 'Recomendação do profissional', cliente: 'Recomendação do nosso técnico' },
  estimativa: { rotulo: 'Estimativa pelo histórico', cliente: 'Estimativa pelo uso do veículo' },
  nao_confirmada: { rotulo: 'Não confirmada — acompanhar', cliente: 'Acompanhar na próxima visita' },
};

/**
 * Tudo o que o mecânico pode oferecer na bancada (registrado na OS, sem passar pelo vendedor).
 * `itemRelacionado` liga a oferta ao item do checklist que a justifica (ex.: filtro de ar em Atenção →
 * troca do filtro). Aditivo de radiador, de combustível e do câmbio são o mesmo serviço "Aditivo" do sistema atual.
 */
export const ADICIONAIS: { id: string; key: ServicoKey; rotulo: string; itemRelacionado?: string; marcaPadrao?: string }[] = [
  { id: 'arMotor', key: 'arMotor', rotulo: 'Filtro de ar do motor', itemRelacionado: 'filtro_ar_motor' },
  { id: 'arCondicionado', key: 'arCondicionado', rotulo: 'Filtro de cabine (ar-condicionado)', itemRelacionado: 'filtro_cabine' },
  { id: 'filtroCombustivel', key: 'filtroCombustivel', rotulo: 'Filtro de combustível', itemRelacionado: 'filtro_combustivel' },
  { id: 'filtroOleo', key: 'filtroOleo', rotulo: 'Filtro de óleo' },
  { id: 'oleoMotor', key: 'oleoMotor', rotulo: 'Troca de óleo do motor', itemRelacionado: 'oleo_motor' },
  { id: 'fluidoFreio', key: 'fluidoFreio', rotulo: 'Fluido de freio', itemRelacionado: 'fluido_freio' },
  { id: 'cambioAutomatico', key: 'cambioAutomatico', rotulo: 'Fluido do câmbio automático', itemRelacionado: 'fluido_cambio' },
  { id: 'cambioManual', key: 'cambioManual', rotulo: 'Óleo do câmbio manual', itemRelacionado: 'oleo_cambio_manual' },
  { id: 'difDianteiro', key: 'difDianteiro', rotulo: 'Óleo do diferencial dianteiro', itemRelacionado: 'diferencial' },
  { id: 'difTraseiro', key: 'difTraseiro', rotulo: 'Óleo do diferencial traseiro', itemRelacionado: 'diferencial' },
  { id: 'caixaTransferencia', key: 'caixaTransferencia', rotulo: 'Óleo da caixa de transferência', itemRelacionado: 'diferencial' },
  { id: 'aditivoRadiador', key: 'aditivo', rotulo: 'Aditivo de radiador', itemRelacionado: 'arrefecimento', marcaPadrao: 'Radiador' },
  { id: 'aditivoCombustivel', key: 'aditivo', rotulo: 'Aditivo de combustível', marcaPadrao: 'Combustível' },
  { id: 'militec', key: 'militec', rotulo: 'Militec/Nano no motor', itemRelacionado: 'oleo_motor' },
  { id: 'flush', key: 'flush', rotulo: 'Flush de câmbio (limpeza interna)', itemRelacionado: 'fluido_cambio' },
  { id: 'aditivoCambio', key: 'aditivo', rotulo: 'Aditivo de proteção do câmbio', marcaPadrao: 'Câmbio' },
  { id: 'higienizacaoAC', key: 'higienizacaoAC', rotulo: 'Higienização do ar-condicionado', itemRelacionado: 'filtro_cabine' },
  { id: 'palhetas', key: 'palhetas', rotulo: 'Palhetas do limpador', itemRelacionado: 'palhetas' },
];

/**
 * Serviços que resolvem um item do checklist (o item estava em Atenção/Prioritário e o serviço foi feito na OS):
 * o serviço ligado ao item e os adicionais da bancada que trocam a peça/fluido. Militec, flush, higienização
 * e aditivo do câmbio complementam, mas não trocam o item, então não contam.
 */
const NAO_RESOLVEM = ['militec', 'flush', 'higienizacaoAC', 'aditivoCambio'];
/** Serviço com variações pela marca (aditivo de radiador × combustível × câmbio): só resolve o item da variação certa. */
export const servicoResolveItem = (s: { key: ServicoKey; marca?: string }, def: Pick<ItemInspecaoDef, 'id' | 'servicoRelacionado'>) => {
  if (!servicosQueResolvem(def).includes(s.key)) return false;
  const variantes = ADICIONAIS.filter(a => a.key === s.key && a.marcaPadrao);
  if (!variantes.length) return true;
  const marca = (s.marca || '').trim().toLowerCase();
  return variantes.some(a => a.itemRelacionado === def.id && marca.startsWith(a.marcaPadrao!.toLowerCase()));
};

export const servicosQueResolvem = (def: Pick<ItemInspecaoDef, 'id' | 'servicoRelacionado'>): ServicoKey[] => [...new Set([
  ...(def.servicoRelacionado ? [def.servicoRelacionado] : []),
  ...(def.id === 'trocador_calor' ? ['trocadorCalor' as ServicoKey] : []),
  ...ADICIONAIS.filter(a => a.itemRelacionado === def.id && !NAO_RESOLVEM.includes(a.id)).map(a => a.key),
])];

/** Recomendação do checklist nas próximas manutenções: como a equipe e o cliente leem cada estado. */
export const RECOMENDACAO: Record<EstadoRecomendado, { interno: string; cliente: string; tom: 'critico' | 'atencao' | 'info' }> = {
  prioritario: { interno: 'Prioritário — mau estado', cliente: 'Recomendamos fazer o quanto antes', tom: 'critico' },
  atencao: { interno: 'Atenção — desgaste', cliente: 'Recomendamos programar', tom: 'atencao' },
  pendente_avaliacao: { interno: 'Avaliar na próxima visita', cliente: 'Avaliar na próxima visita', tom: 'info' },
};

/** O que o cliente respondeu à recomendação (vem da oportunidade ligada ao item). */
export const RESPOSTA_CLIENTE: Partial<Record<SituacaoOportunidade, string>> = {
  nova: 'Ainda não apresentada ao cliente',
  apresentada: 'Apresentada, cliente não respondeu',
  recusada: 'Cliente não quis fazer agora',
  avaliar_depois: 'Cliente vai avaliar',
  nao_oferecer: 'Não oferecida (frota)',
};

/** Como o cliente conheceu a Master Óleo (lista de partida — revisar com a direção). */
export const COMO_CONHECEU = ['Indicação de amigo ou parente', 'Google', 'Instagram', 'Facebook', 'Passou em frente', 'Já era cliente', 'Frota / empresa', 'Outro'] as const;

/** Cidades sugeridas no cadastro (Curitiba e região); o campo aceita qualquer cidade. */
export const CIDADES_SUGERIDAS = ['Curitiba', 'São José dos Pinhais', 'Pinhais', 'Colombo', 'Araucária', 'Campo Largo', 'Fazenda Rio Grande', 'Almirante Tamandaré', 'Piraquara', 'Campina Grande do Sul', 'Quatro Barras'];

/** Serviços que fazem sentido para o câmbio do veículo (manual não vê fluido de automático e vice-versa). */
/** "NÃO FAZER TESTE — SÓ EXECUTAR" só vale quando a OS tem o serviço (fluido de freio / câmbio), como no sistema atual. */
export function semTeste(os: Pick<OrdemServico, 'servicos' | 'naoFazerTesteFreio' | 'naoFazerTesteCambio'>): ('Freio' | 'Câmbio')[] {
  const tem = (...ks: ServicoKey[]) => os.servicos.some(s => ks.includes(s.key));
  const r: ('Freio' | 'Câmbio')[] = [];
  if (os.naoFazerTesteFreio && tem('fluidoFreio')) r.push('Freio');
  if (os.naoFazerTesteCambio && tem('cambioManual', 'cambioAutomatico')) r.push('Câmbio');
  return r;
}

/** Câmbio automático: km da próxima troca pelo tipo (direção, 05/11/2026), ou 3 anos — o que vier primeiro. */
export const TIPOS_CAMBIO_AUTO: Record<TipoCambioAuto, { rotulo: string; km: number }> = {
  cvt: { rotulo: 'CVT', km: 40000 },
  automatico: { rotulo: 'Automático convencional', km: 50000 },
  dct: { rotulo: 'DCT (dupla embreagem)', km: 50000 },
  powershift: { rotulo: 'Powershift', km: 50000 },
  dualogic: { rotulo: 'Dualogic', km: 50000 },
};

/** Câmbio automático: fluido, inspeção e flush. Câmbio manual: óleo do manual. Câmbio não informado: mostra tudo. */
export const servicoAplicavel = (k: ServicoKey, cambio?: 'manual' | 'automatico') =>
  !cambio || !((k === 'cambioManual' && cambio === 'automatico') || ((k === 'cambioAutomatico' || k === 'inspecaoCambio' || k === 'flush') && cambio === 'manual'));

export const MOTIVO_PAUSA: Record<'peca' | 'aprovacao_cliente' | 'outro', string> = {
  peca: 'Aguardando peça',
  aprovacao_cliente: 'Aguardando aprovação do cliente',
  outro: 'Outro motivo',
};

/**
 * Plano fixo de manutenção que vai no relatório do cliente (direção, 23/12/2026).
 * Conta a partir da última vez que o serviço foi feito aqui; o que vier primeiro, km ou tempo.
 * Óleo do motor usa o intervalo escolhido na OS (5, 7 ou 10 mil km) e 6 meses.
 * `soComHistorico`: só aparece se o carro já fez o serviço com a gente (nem todo carro tem diferencial).
 */
export interface ItemPlano { id: string; nome: string; servicos: ServicoKey[]; km?: number; meses?: number; marca?: RegExp; cambio?: 'manual' | 'automatico'; soComHistorico?: boolean; oleo?: boolean; /** Item do checklist que inspeciona isto. */ item?: string }
export const PLANO_MANUTENCAO: ItemPlano[] = [
  { id: 'oleo', item: 'oleo_motor', nome: 'Óleo do motor e filtro de óleo', servicos: ['oleoMotor'], meses: 6, oleo: true },
  { id: 'arMotor', item: 'filtro_ar_motor', nome: 'Filtro de ar do motor', servicos: ['arMotor'], km: 20000 },
  { id: 'arCondicionado', item: 'filtro_cabine', nome: 'Filtro do ar-condicionado', servicos: ['arCondicionado'], km: 20000 },
  { id: 'filtroCombustivel', item: 'filtro_combustivel', nome: 'Filtro de combustível', servicos: ['filtroCombustivel'], km: 20000 },
  { id: 'fluidoFreio', item: 'fluido_freio', nome: 'Fluido de freio', servicos: ['fluidoFreio'], km: 40000, meses: 24 },
  { id: 'aditivoRadiador', item: 'arrefecimento', nome: 'Aditivo do radiador', servicos: ['aditivo'], marca: /radiador|arrefec/i, km: 40000, meses: 24 },
  { id: 'cambioManual', item: 'oleo_cambio_manual', nome: 'Óleo do câmbio manual', servicos: ['cambioManual'], km: 80000, cambio: 'manual' },
  { id: 'cambioAutomatico', item: 'fluido_cambio', nome: 'Fluido do câmbio automático', servicos: ['cambioAutomatico'], km: 40000, cambio: 'automatico' },
  { id: 'diferenciais', item: 'diferencial', nome: 'Óleo dos diferenciais e da caixa de transferência', servicos: ['difDianteiro', 'difTraseiro', 'caixaTransferencia'], km: 40000, soComHistorico: true },
  { id: 'palhetas', item: 'palhetas', nome: 'Palhetas do limpador', servicos: ['palhetas'], meses: 12 },
  { id: 'higienizacaoAC', nome: 'Higienização do ar-condicionado', servicos: ['higienizacaoAC'], meses: 12 },
];
