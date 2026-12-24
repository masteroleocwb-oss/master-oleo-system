import { beforeEach, describe, expect, it } from 'vitest';
import { ErroPermissao } from '../domain/permissions';
import type { Usuario } from '../domain/types';
import { documentoValido, fixarAgora, fmtDocumento, minutosTrabalhados } from '../domain/util';
import { htmlTermoCambio, validadeGarantia } from '../screens/TermoCambio';
import { sugestoesOcultar } from '../domain/checklist';
import {
  abrirOS, acaoOcorrencia, adicionarEvidencia, adicionarFotoRetorno, auditarChecklist, buscarVeiculosEClientes, concluirChecklist, corrigirPlaca, ErroValidacao,
  filaRodizio, finalizarOS, finalizarRetorno, garantirChecklist, gerarLink, iniciarOS, obterRelatorioPublico, ocultarItemPara, pausarOS, previsaoFila, projetarRelatorio, proximoDaFila,
  recomendacoesAbertas, definirPedidoOlist, editarOS, devolverOS, registrarItemChecklist, retomarOS, revogarLink, salvarRetorno, setStatusRodizio, valoresOS, ajustarUpsell, fatorUpsellPara, upsellDosItens,
  tratarOportunidade, validarNovaOS, salvarMetaItens, pendenciasFinalizacao, filaAguardando, marcarCambioAgendado,
} from './api';
import { indicadoresMecanico, volumetria } from './metricas';
import { gerarSeed } from './seed';
import { dataPrevistaPor } from '../domain/manutencao';
import { _definirDB, ErroSalvamento, getDB, setControle } from './store';

const U = (id: string): Usuario => getDB().usuarios.find(u => u.id === id)!;

beforeEach(() => {
  fixarAgora(new Date('2026-10-26T18:00:00Z')); // segunda-feira, 15h em Brasília
  _definirDB(gerarSeed());
  setControle({ latenciaMs: 0, falharProximo: false, offline: false });
});

const novaOS = (por = 'u_ven') => abrirOS(U(por), { veiculoId: 'v5', vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'oleoMotor', quantidade: '4', origem: 'balcao', executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100200' });

describe('abertura de OS', () => {
  it('numera dentro da transação: aberturas simultâneas nunca repetem número', async () => {
    const r = await Promise.all([novaOS(), novaOS(), novaOS('u_lid')]);
    const nums = r.map(o => o.numero);
    expect(new Set(nums).size).toBe(3);
    const todos = getDB().os.map(o => o.numero);
    expect(new Set(todos).size).toBe(todos.length);
  });

  it('mecânico não abre OS (permissão na camada de dados, não só no botão)', async () => {
    await expect(novaOS('u_m1')).rejects.toBeInstanceOf(ErroPermissao);
  });

  it('falha de salvamento não deixa nada pela metade', async () => {
    const antes = getDB().os.length;
    setControle({ falharProximo: true });
    await expect(novaOS()).rejects.toBeInstanceOf(ErroSalvamento);
    expect(getDB().os.length).toBe(antes);
    await novaOS();
    expect(getDB().os.length).toBe(antes + 1);
  });
});

describe('rodízio', () => {
  it('fila prevista: cada OS aguardando tem posição e mecânico previsto; fora da vez só com motivo', async () => {
    const d = getDB();
    const prev = previsaoFila(d);
    const aguardando = d.os.filter(o => o.status === 'aguardando').sort((a, b) => a.abertaEm.localeCompare(b.abertaEm));
    expect(aguardando.map(o => prev.get(o.id)?.posicao)).toEqual(aguardando.map((_, i) => i + 1));
    const ret = aguardando.find(o => o.retornoDeOsId)!;
    expect(prev.get(ret.id)?.mecanicoId).toBe(d.os.find(o => o.id === ret.retornoDeOsId)!.mecanicoId);
    const os = aguardando.find(o => !o.retornoDeOsId)!;
    const previsto = prev.get(os.id)!.mecanicoId!;
    const outro = filaRodizio(d).find(f => !f.ocupado && f.status === 'disponivel' && f.mecanico.id !== previsto)!.mecanico;
    // O previsto pode estar indisponível: outro mecânico assume, mas precisa dizer por quê.
    await expect(iniciarOS(outro, os.id, outro.id)).rejects.toThrow(/motivo/);
    await iniciarOS(outro, os.id, outro.id, 'O previsto está no elevador com outro carro');
    const depois = getDB().os.find(o => o.id === os.id)!;
    expect(depois.mecanicoId).toBe(outro.id);
    expect(depois.foraDaOrdem).toEqual({ previsto, motivo: 'O previsto está no elevador com outro carro' });
  });

  it('almoço tira da fila sem perder a posição; quem está em almoço não assume', async () => {
    const d = getDB();
    const os = d.os.find(o => o.status === 'aguardando' && !o.retornoDeOsId)!;
    const prox = proximoDaFila(d)!;
    await setStatusRodizio(prox, prox.id, 'almoco');
    expect(proximoDaFila(getDB())?.id).not.toBe(prox.id);
    await expect(iniciarOS(prox, os.id, prox.id, 'teste')).rejects.toThrow(/almoço/);
    await setStatusRodizio(prox, prox.id, 'disponivel');
    expect(proximoDaFila(getDB())?.id).toBe(prox.id);
  });

  it('mecânico não marca ausência de outro; liderança designa fora da ordem só com motivo', async () => {
    await expect(setStatusRodizio(U('u_m1'), 'u_m2', 'almoco')).rejects.toBeInstanceOf(ErroPermissao);
    const d = getDB();
    const os = d.os.find(o => o.status === 'aguardando' && !o.retornoDeOsId)!;
    const previsto = previsaoFila(d).get(os.id)!.mecanicoId;
    const livre = d.usuarios.find(u => u.role === 'mecanico' && u.ativo && u.id !== previsto && !d.os.some(o => o.mecanicoId === u.id && o.status === 'andamento') && d.rodizio.status[u.id] !== 'almoco')!;
    await expect(iniciarOS(U('u_lid'), os.id, livre.id)).rejects.toThrow(/motivo/);
    await iniciarOS(U('u_lid'), os.id, livre.id, 'Especialista em câmbio');
    expect(getDB().eventos.at(-1)?.motivo).toBe('Especialista em câmbio');
  });

  it('retorno: sem checklist completo; exige fotos, diagnóstico, solução e aviso; cliente não vê o diagnóstico', async () => {
    const d = getDB();
    const ret = d.os.find(o => o.retornoDeOsId && o.status === 'aguardando')!;
    const dono = d.os.find(o => o.id === ret.retornoDeOsId)!.mecanicoId!;
    if (getDB().os.some(o => o.status === 'andamento' && o.mecanicoId === dono)) {
      await pausarOS(U(dono), getDB().os.find(o => o.status === 'andamento' && o.mecanicoId === dono)!.id, 'peca');
    }
    await iniciarOS(U(dono), ret.id, dono);
    expect(getDB().os.find(o => o.id === ret.id)?.checklistId).toBeUndefined();
    const km = (getDB().veiculos.find(v => v.id === ret.veiculoId)!.kmAtual || 0) + 100;
    await expect(finalizarRetorno(U(dono), ret.id, km)).rejects.toThrow(/Foto do problema.*diagnóstico.*solução.*avisado/);
    await adicionarFotoRetorno(U(dono), ret.id, 'antes', { url: 'data:,a', demo: true });
    await salvarRetorno(U(dono), ret.id, { diagnostico: 'Anel do bujão mal assentado', relacaoServicoAnterior: 'sim', solucao: 'Troca do anel e reaperto', semFotoDepois: 'Sem vazamento visível', avisoCliente: 'Observar a garagem por 3 dias' });
    await finalizarRetorno(U(dono), ret.id, km);
    const fim = getDB().os.find(o => o.id === ret.id)!;
    expect(fim.status).toBe('concluido');
    const rel = projetarRelatorio(getDB(), fim);
    expect(rel.retorno?.solucao).toBe('Troca do anel e reaperto');
    expect(JSON.stringify(rel)).not.toContain('Anel do bujão');
    // Retorno não entra na base de carros nem no checklist % do mecânico.
    const ind = indicadoresMecanico(getDB(), dono);
    expect(getDB().os.filter(o => o.mecanicoId === dono && o.status === 'concluido' && !o.retornoDeOsId && o.concluidaEm?.startsWith('2026-10')).length).toBe(ind.carros);
  });

  it('retorno vai para o mecânico do serviço original', async () => {
    const d = getDB();
    const ret = d.os.find(o => o.retornoDeOsId && o.status === 'aguardando')!;
    const dono = d.os.find(o => o.id === ret.retornoDeOsId)!.mecanicoId!;
    const outro = proximoDaFila(d)!.id === dono ? 'u_m4' : proximoDaFila(d)!.id;
    await expect(iniciarOS(U(outro), ret.id, outro)).rejects.toThrow(/Retorno/);
    await iniciarOS(U(dono), ret.id, dono);
    expect(getDB().os.find(o => o.id === ret.id)?.mecanicoId).toBe(dono);
  });
});

describe('checklist e finalização', () => {
  const emAndamento = () => getDB().os.find(o => o.status === 'andamento' && o.mecanicoId === 'u_m1')!;

  it('só o executor registra; foto obrigatória é exigida no servidor', async () => {
    const os = emAndamento();
    await expect(registrarItemChecklist(U('u_m3'), os.checklistId!, 'palhetas', 'ok', {})).rejects.toBeInstanceOf(ErroPermissao);
    await expect(registrarItemChecklist(U('u_m1'), os.checklistId!, 'coxim_cambio', 'prioritario', {})).rejects.toThrow(/Foto obrigatória/);
    await adicionarEvidencia(U('u_m1'), os.checklistId!, 'coxim_cambio', { url: 'data:,', demo: true });
    await registrarItemChecklist(U('u_m1'), os.checklistId!, 'coxim_cambio', 'prioritario', { recomendacao: 'Trocar coxim' });
    const op = getDB().oportunidades.find(o => o.osId === os.id && o.itemDefId === 'coxim_cambio');
    expect(op?.situacao).toBe('nova');
  });

  it('não conclui com pendência e não finaliza sem checklist e KM', async () => {
    const os = emAndamento();
    await expect(concluirChecklist(U('u_m1'), os.checklistId!)).rejects.toThrow(/pendência/);
    await expect(finalizarOS(U('u_m1'), os.id, { km: null, servicos: [{ key: 'oleoMotor', executado: true }], proximas: [] })).rejects.toThrow(/quilometragem/);
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    for (const d of c.defs) if (c.itens[d.id].estado === 'nao_verificado') await registrarItemChecklist(U('u_m1'), c.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m1'), c.id);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    await expect(finalizarOS(U('u_m1'), os.id, { km: (v.kmAtual || 0) - 10, servicos: [{ key: 'oleoMotor', executado: true }], proximas: [] })).rejects.toThrow(/KM menor/);
    const todos = os.servicos.map(s => ({ key: s.key, executado: true }));
    await expect(finalizarOS(U('u_m1'), os.id, { km: (v.kmAtual || 0) + 500, servicos: todos, proximas: [] })).rejects.toThrow(/intervalo do óleo/);
    await finalizarOS(U('u_m1'), os.id, { km: (v.kmAtual || 0) + 500, servicos: todos.map(s => s.key === 'oleoMotor' ? { ...s, intervaloKm: 7000 } : s), proximas: [] });
    const fim = getDB().os.find(o => o.id === os.id)!;
    expect(fim.status).toBe('concluido');
    expect(fim.servicos.find(s => s.key === 'oleoMotor')?.intervaloKm).toBe(7000);
  });

  it('mecânico registra na bancada o aceite do item do checklist: vira adicional, recomendação aceita e não volta como pendência', async () => {
    const os = emAndamento();
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    expect(c.defs.some(d => d.id === 'filtro_ar_motor')).toBe(true);
    await adicionarEvidencia(U('u_m1'), c.id, 'filtro_ar_motor', { url: 'data:,', demo: true });
    await registrarItemChecklist(U('u_m1'), c.id, 'filtro_ar_motor', 'atencao', { recomendacao: 'Trocar o filtro de ar' });
    for (const d of c.defs) if (getDB().checklists.find(x => x.id === c.id)!.itens[d.id].estado === 'nao_verificado') await registrarItemChecklist(U('u_m1'), c.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m1'), c.id);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    const servicos = os.servicos.map(s => ({ key: s.key, executado: true, intervaloKm: s.key === 'oleoMotor' ? 10000 : undefined }));
    await finalizarOS(U('u_m1'), os.id, {
      km: (v.kmAtual || 0) + 400, servicos, adicionais: [{ key: 'arMotor', codigo: 'CA123', valor: 85 }],
      proximas: [{ itemDefId: 'filtro_ar_motor', estadoItem: 'atencao', origem: 'profissional', fonte: 'teste', descricao: 'Trocar o filtro de ar' }],
    });
    const fim = getDB().os.find(o => o.id === os.id)!;
    expect(fim.servicos.find(s => s.key === 'arMotor')).toMatchObject({ origem: 'adicional', executado: true, valor: 85, codigo: 'CA123' });
    const op = getDB().oportunidades.find(o => o.osId === os.id && o.itemDefId === 'filtro_ar_motor')!;
    expect(op.situacao).toBe('aceita');
    expect(getDB().manutencoes.some(m => m.osOrigemId === os.id && m.itemDefId === 'filtro_ar_motor')).toBe(false);
    // Relatório do cliente: o item apontado e trocado aparece como feito nesta visita, não como recomendação.
    const rel = projetarRelatorio(getDB(), fim);
    expect(rel.itens.find(i => i.nome === 'Filtro de ar do motor')).toMatchObject({ estado: 'atencao', feitoNestaVisita: 'Filtro de ar do motor' });
    expect(rel.itens.filter(i => i.estado === 'ok').every(i => !i.feitoNestaVisita)).toBe(true);
  });

  it('KM menor que o registrado (registro antigo errado) fecha só com foto do painel, que fica interna', async () => {
    const os = emAndamento();
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    for (const d of c.defs) if (c.itens[d.id].estado === 'nao_verificado') await registrarItemChecklist(U('u_m1'), c.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m1'), c.id);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    const kmAntigo = v.kmAtual!;
    const base = { km: kmAntigo - 8000, servicos: os.servicos.map(s => ({ key: s.key, executado: true, intervaloKm: s.key === 'oleoMotor' ? 10000 : undefined })), proximas: [] };
    await expect(finalizarOS(U('u_m1'), os.id, base)).rejects.toThrow(/foto do painel/);
    await finalizarOS(U('u_m1'), os.id, { ...base, fotoKm: { url: 'data:image/jpeg;base64,AAAA', demo: false } });
    expect(getDB().veiculos.find(x => x.id === v.id)!.kmAtual).toBe(kmAntigo - 8000);
    const foto = getDB().evidencias.find(e => e.osId === os.id && e.itemDefId === 'km_painel')!;
    expect(foto.visivelCliente).toBe(false);
    expect(getDB().eventos.some(e => e.tipo === 'veiculo.km_corrigido' && e.antes === kmAntigo)).toBe(true);
  });

  it('OS iniciada no sistema atual (sem checklist) ganha checklist quando o mecânico abre', async () => {
    const os = emAndamento();
    const d = getDB();
    d.os.find(o => o.id === os.id)!.checklistId = undefined;
    await expect(garantirChecklist(U('u_m2'), os.id)).rejects.toBeInstanceOf(ErroPermissao);
    const id = await garantirChecklist(U('u_m1'), os.id);
    expect(getDB().os.find(o => o.id === os.id)!.checklistId).toBe(id);
    expect(getDB().checklists.some(c => c.id === id && c.osId === os.id)).toBe(true);
    expect(await garantirChecklist(U('u_m1'), os.id)).toBe(id); // não duplica
  });

  it('adicionais vendidos na bancada viram serviço "adicional", contam no upsell e respeitam o câmbio', async () => {
    const os = emAndamento();
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    for (const d of c.defs) if (c.itens[d.id].estado === 'nao_verificado') await registrarItemChecklist(U('u_m1'), c.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m1'), c.id);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    const servicos = os.servicos.map(s => ({ key: s.key, executado: true, intervaloKm: s.key === 'oleoMotor' ? 10000 : undefined }));
    const base = { km: (v.kmAtual || 0) + 400, servicos, proximas: [] };
    if (v.cambio === 'manual') await expect(finalizarOS(U('u_m1'), os.id, { ...base, adicionais: [{ key: 'cambioAutomatico' }] })).rejects.toThrow(/câmbio/);
    await finalizarOS(U('u_m1'), os.id, { ...base, adicionais: [{ key: 'militec', valor: 90 }], recusados: ['aditivo'] });
    const fim = getDB().os.find(o => o.id === os.id)!;
    const mil = fim.servicos.find(s => s.key === 'militec')!;
    expect(mil.origem).toBe('adicional');
    expect(mil.adicionadoPor).toBe('u_m1');
    expect(valoresOS(fim).upsell).toBeGreaterThanOrEqual(90);
    expect(fim.ofertas?.map(o => `${o.key}:${o.resultado}`)).toEqual(['militec:aceito', 'aditivo:recusado']);
  });

  it('pausa libera o mecânico para outra OS; nada é registrado na OS pausada; tempo pausado não conta', async () => {
    const os = emAndamento();
    await expect(pausarOS(U('u_m1'), os.id, 'outro', '')).rejects.toThrow(/motivo/);
    await expect(pausarOS(U('u_m3'), os.id, 'peca')).rejects.toBeInstanceOf(ErroPermissao);
    await pausarOS(U('u_m1'), os.id, 'peca', 'Filtro de combustível');
    expect(getDB().os.find(o => o.id === os.id)?.status).toBe('pausada');
    expect(filaRodizio(getDB()).find(f => f.mecanico.id === 'u_m1')?.ocupado).toBe(false);
    await expect(registrarItemChecklist(U('u_m1'), os.checklistId!, 'palhetas', 'ok', {})).rejects.toThrow(/pausada/);
    // Assume outro carro enquanto espera a peça; só retoma depois de terminar ou pausar o outro.
    const outra = getDB().os.find(o => o.status === 'aguardando' && !o.retornoDeOsId)!;
    await iniciarOS(U('u_m1'), outra.id, 'u_m1', 'Aguardando peça na outra OS');
    await expect(retomarOS(U('u_m1'), os.id)).rejects.toThrow(/outra OS em andamento/);
    await pausarOS(U('u_m1'), outra.id, 'aprovacao_cliente');
    await retomarOS(U('u_m1'), os.id);
    expect(getDB().os.find(o => o.id === os.id)?.status).toBe('andamento');
    expect(minutosTrabalhados({ iniciadaEm: '2026-10-26T12:00:00Z', concluidaEm: '2026-10-26T14:00:00Z', pausas: [{ inicio: '2026-10-26T12:30:00Z', fim: '2026-10-26T13:30:00Z' }] })).toBe(60);
  });

  it('auditoria não altera a inspeção; ninguém audita a própria', async () => {
    const os = getDB().os.find(o => o.status === 'concluido' && o.checklistId && o.mecanicoId === 'u_m2')!;
    const antes = JSON.stringify(getDB().checklists.find(c => c.id === os.checklistId)!.itens);
    await auditarChecklist(U('u_lid'), os.checklistId!, 'correcao_solicitada', [{ itemDefId: 'palhetas', descricao: 'rever' }], 'Foto ruim');
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    expect(JSON.stringify(c.itens)).toBe(antes);
    expect(c.correcaoSolicitada?.itens).toEqual(['palhetas']);
    await expect(auditarChecklist(U('u_m1'), os.checklistId!, 'aprovado', [], '')).rejects.toBeInstanceOf(ErroPermissao);
  });
});

describe('relatório público', () => {
  it('projeção não expõe telefone, valores, notas internas ou dados de gestão', () => {
    const r = obterRelatorioPublico('Dm0Ativo7xQ2pL9vR4tY1w');
    expect(r.estado).toBe('ok');
    const txt = JSON.stringify(r);
    const d = getDB();
    const os = d.os.find(o => o.id === d.compartilhamentos.find(s => s.id === 'sh_ativo')!.osId)!;
    const cli = d.clientes.find(c => c.id === os.clienteId)!;
    expect(txt).not.toContain(cli.telefone!);
    expect(txt).not.toContain(cli.nome.split(' ')[1]);
    expect(txt).not.toMatch(/valor|valorInicial|obsInterna|mecanicoId|clienteId|telefone|meta|score|ocorr/i);
    if (r.estado === 'ok') expect(Object.keys(r.relatorio).sort()).toEqual(['atualizadoEm', 'checklistStatus', 'clientePrimeiroNome', 'data', 'fotos', 'itens', 'km', 'numero', 'observacao', 'plano', 'proximas', 'servicos', 'tecnico', 'veiculo']);
  });

  it('revogado, expirado e inexistente não mostram nada; número da OS não é token', () => {
    expect(obterRelatorioPublico('Dm0Revog3kP8sN2bV6cX0z').estado).toBe('revogado');
    expect(obterRelatorioPublico('Dm0Expir5mQ1wE7rT3yU9i').estado).toBe('expirado');
    expect(obterRelatorioPublico('7001').estado).toBe('indisponivel');
    expect(obterRelatorioPublico('').estado).toBe('indisponivel');
  });

  it('conta acessos e respeita permissão de gerar e revogar', async () => {
    const antes = getDB().compartilhamentos.find(s => s.id === 'sh_ativo')!.acessos;
    obterRelatorioPublico('Dm0Ativo7xQ2pL9vR4tY1w');
    expect(getDB().compartilhamentos.find(s => s.id === 'sh_ativo')!.acessos).toBe(antes + 1);
    await expect(revogarLink(U('u_ven'), 'sh_ativo', '')).rejects.toBeInstanceOf(ErroPermissao);
    await revogarLink(U('u_lid'), 'sh_ativo', 'teste');
    expect(obterRelatorioPublico('Dm0Ativo7xQ2pL9vR4tY1w').estado).toBe('revogado');
    const aguardando = getDB().os.find(o => o.status === 'aguardando')!;
    await expect(gerarLink(U('u_ven'), aguardando.id, 30)).rejects.toBeInstanceOf(ErroValidacao);
    await expect(gerarLink(U('u_m1'), getDB().compartilhamentos[0].osId, 30)).rejects.toBeInstanceOf(ErroPermissao);
  });
});

describe('abertura: telefone obrigatório', () => {
  it('veículo novo sem telefone não abre; cliente antigo sem telefone precisa informar', async () => {
    const novo = { placa: 'QAT2B34', marca: 'Fiat', modelo: 'Argo', ano: 2021, motor: '1.3', cambio: 'manual' as const, combustivel: 'Flex' as const };
    const base = { vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100201' };
    const cad = { comoConheceu: 'Google', cidade: 'Curitiba', bairro: 'Portão' };
    await expect(abrirOS(U('u_ven'), { ...base, novoVeiculo: novo, novoCliente: { nome: 'Cliente Teste', telefone: '', ...cad } })).rejects.toThrow(/telefone/);
    await abrirOS(U('u_ven'), { ...base, novoVeiculo: novo, novoCliente: { nome: 'Cliente Teste', telefone: '(41) 98888-7777', ...cad } });
    const v = getDB().veiculos.find(x => x.id === 'v5')!;
    getDB().clientes.find(c => c.id === v.clienteId)!.telefone = undefined;
    await expect(abrirOS(U('u_ven'), { ...base, veiculoId: 'v5' })).rejects.toThrow(/telefone/);
    await abrirOS(U('u_ven'), { ...base, veiculoId: 'v5', completarCliente: { telefone: '(41) 97777-6666' } });
    expect(getDB().clientes.find(c => c.id === v.clienteId)!.telefone).toBe('(41) 97777-6666');
  });

  it('retorno exige o problema relatado e não exige serviço nem valor', async () => {
    const orig = getDB().os.find(o => o.status === 'concluido' && o.veiculoId === 'v5')
      || getDB().os.find(o => o.status === 'concluido' && o.checklistId)!;
    const base = { veiculoId: orig.veiculoId, vendedorId: 'u_ven', kmPorMes: 1200, servicos: [], valorInicial: 0, retornoDeOsId: orig.id };
    getDB().clientes.find(c => c.id === orig.clienteId)!.telefone ||= '(41) 90000-0000';
    await expect(abrirOS(U('u_ven'), base)).rejects.toThrow(/problema/);
    const os = await abrirOS(U('u_ven'), { ...base, problemaRelatado: 'Luz do óleo acendeu' });
    expect(os.retorno?.problemaRelatado).toBe('Luz do óleo acendeu');
  });

  it('retorno não pede litros do óleo nem pedido do Olist, e não leva serviços de balcão', async () => {
    const orig = getDB().os.find(o => o.status === 'concluido' && o.checklistId)!;
    getDB().clientes.find(c => c.id === orig.clienteId)!.telefone ||= '(41) 90000-0000';
    const os = await abrirOS(U('u_ven'), { veiculoId: orig.veiculoId, vendedorId: 'u_ven', kmPorMes: 1200, valorInicial: 0, retornoDeOsId: orig.id, problemaRelatado: 'Vazamento',
      servicos: [{ key: 'oleoMotor', origem: 'balcao', executado: false }] });
    expect(os.servicos).toEqual([]);
    expect(os.pedidoOlist).toBeUndefined();
  });
});

describe('histórico e gestão', () => {
  it('item que quase nunca se aplica a um modelo é sugerido e, com decisão da direção, some só para esse modelo', async () => {
    const d = getDB();
    const sug = sugestoesOcultar(d.checklists, d.veiculos, d.catalogo);
    expect(sug.length).toBeGreaterThan(0);
    const g = sug[0];
    expect(g.pct).toBeGreaterThanOrEqual(80);
    await expect(ocultarItemPara(U('u_lid'), g.defId, g, 'x')).rejects.toBeInstanceOf(ErroPermissao);
    await ocultarItemPara(U('u_dir'), g.defId, { marca: g.marca, modelo: g.modelo, motor: g.motor }, 'Sugestão do sistema');
    const v = getDB().veiculos.find(x => x.marca === g.marca && x.modelo === g.modelo && x.motor === g.motor)!;
    const os = await abrirOS(U('u_ven'), { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'oleoMotor', quantidade: '4', origem: 'balcao', executado: false }], valorInicial: 200, planilhaVendas: true, pedidoOlist: '100202' });
    await iniciarOS(U('u_lid'), os.id, previsaoFila(getDB()).get(os.id)?.mecanicoId || 'u_m4', 'teste');
    const c = getDB().checklists.find(x => x.osId === os.id)!;
    expect(c.defs.some(x => x.id === g.defId)).toBe(false);
    expect(sugestoesOcultar(getDB().checklists, getDB().veiculos, getDB().catalogo).some(x => x.defId === g.defId && x.modelo === g.modelo && x.motor === g.motor)).toBe(false);
  });

  it('troca de placa mantém o histórico e a busca encontra pela placa antiga', async () => {
    const v = getDB().veiculos.find(x => x.placa === 'DEM1A23')!;
    const visitas = getDB().os.filter(o => o.veiculoId === v.id).length;
    await expect(corrigirPlaca(U('u_lid'), v.id, 'DEM9Z99', 'x')).rejects.toBeInstanceOf(ErroPermissao);
    await corrigirPlaca(U('u_dir'), v.id, 'DEM9Z99', 'Conversão Mercosul');
    expect(getDB().os.filter(o => o.veiculoId === v.id).length).toBe(visitas);
    expect(buscarVeiculosEClientes(U('u_ven'), 'DEM1A23')[0]?.veiculo.id).toBe(v.id);
  });

  it('ocorrência segue o fluxo com decisão humana e manifestação do profissional', async () => {
    await expect(acaoOcorrencia(U('u_lid'), 'oc2', 'aprovar', 'ok')).rejects.toThrow(/direção/);
    await acaoOcorrencia(U('u_m4'), 'oc2', 'contestar', 'A ferramenta era da bancada vizinha.');
    await expect(acaoOcorrencia(U('u_dir'), 'oc2', 'aplicar', '')).rejects.toThrow();
    await acaoOcorrencia(U('u_dir'), 'oc2', 'rejeitar', 'Manifestação procede.');
    const o = getDB().ocorrencias.find(x => x.id === 'oc2')!;
    expect(o.status).toBe('rejeitada');
    expect(o.historico.map(h => h.status)).toEqual(['registrada', 'em_revisao', 'contestada', 'rejeitada']);
  });

  it('exceção autorizada não conta como checklist completo', () => {
    const d = getDB();
    for (const id of ['u_m1', 'u_m2', 'u_m3', 'u_m4', 'u_m5']) {
      const ind = indicadoresMecanico(d, id);
      const conc = d.os.filter(o => o.mecanicoId === id && o.status === 'concluido' && o.concluidaEm?.startsWith('2026-10'));
      const comp = conc.filter(o => d.checklists.find(c => c.id === o.checklistId)?.status === 'concluido').length;
      expect(ind.checklistCompletos).toBe(comp);
      expect(ind.checklistCompletos + ind.excecoes).toBeLessThanOrEqual(ind.carros);
    }
  });
});

describe('base de demonstração', () => {
  // O link beta quebrou em 02/11: no começo do mês não havia histórico para montar o retorno de exemplo.
  it('é gerada em qualquer dia, inclusive no dia 1º, em domingos e na virada do ano', () => {
    for (const d of ['2026-11-01T13:00:00Z', '2026-11-02T13:00:00Z', '2026-12-01T22:00:00Z', '2027-01-01T11:00:00Z', '2027-01-04T13:00:00Z', '2027-03-01T13:00:00Z', '2026-10-31T23:30:00Z']) {
      fixarAgora(new Date(d));
      const db = gerarSeed();
      expect(db.os.some(o => o.retornoDeOsId && o.status === 'aguardando'), d).toBe(true);
      expect(db.os.filter(o => o.status === 'concluido').length, d).toBeGreaterThan(20);
    }
  });
});

describe('km rodados por mês', () => {
  it('é obrigatório na abertura, fica no veículo e antecipa a data da próxima troca', async () => {
    const sem = { veiculoId: 'v5', vendedorId: 'u_ven', servicos: [{ key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100300' };
    await expect(abrirOS(U('u_ven'), sem)).rejects.toThrow(/km/);
    await expect(abrirOS(U('u_ven'), { ...sem, kmPorMes: 90000 })).rejects.toThrow(/fora do normal/);
    await abrirOS(U('u_ven'), { ...sem, kmPorMes: 2500 });
    expect(getDB().veiculos.find(v => v.id === 'v5')?.kmPorMes).toBe(2500);
    // 10 mil km a 2.500 km/mês ≈ 4 meses: vem antes dos 6 meses da regra.
    const d = dataPrevistaPor('2026-01-01T12:00:00.000Z', 6, 10000, 2500)!;
    expect(d.slice(0, 7)).toBe('2026-05');
    expect(dataPrevistaPor('2026-01-01T12:00:00.000Z', 6, 10000, 500)!.slice(0, 7)).toBe('2026-07');
  });

  it('carro de loja abre sem km por mês: fica zerado e a próxima troca vai pela data', async () => {
    const sem = { veiculoId: 'v5', vendedorId: 'u_ven', servicos: [{ key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100301' };
    const os = await abrirOS(U('u_ven'), { ...sem, carroDeLoja: true });
    expect(getDB().os.find(o => o.id === os.id)?.carroDeLoja).toBe(true);
    expect(getDB().veiculos.find(v => v.id === 'v5')?.kmPorMes).toBeUndefined();
  });
});

describe('carro de loja e liderança que atende', () => {
  const loja = { veiculoId: 'v5', vendedorId: 'u_ven', servicos: [{ key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100301', carroDeLoja: true };

  it('carro de loja finaliza sem checklist e fica fora da base do checklist %', async () => {
    const os = await abrirOS(U('u_ven'), loja);
    const livre = filaRodizio(getDB()).find(f => !f.ocupado && f.status === 'disponivel')!.mecanico.id;
    await iniciarOS(U(livre), os.id, livre, 'teste');
    const v = getDB().veiculos.find(x => x.id === 'v5')!;
    const antes = indicadoresMecanico(getDB(), livre);
    await finalizarOS(U(livre), os.id, { km: (v.kmAtual || 0) + 500, servicos: [{ key: 'oleoMotor', executado: true, intervaloKm: 7000 }], proximas: [] });
    expect(getDB().os.find(o => o.id === os.id)!.status).toBe('concluido');
    const depois = indicadoresMecanico(getDB(), livre);
    expect(depois.carros).toBe(antes.carros + 1);
    expect(depois.baseChecklist).toBe(antes.baseChecklist);
  });

  it('mecânico que assumiu a OS errada devolve para a fila e assume a certa', async () => {
    const errada = await novaOS();
    const certa = await novaOS();
    const livre = filaRodizio(getDB()).find(f => !f.ocupado && f.status === 'disponivel')!.mecanico.id;
    const ck = await iniciarOS(U(livre), errada.id, livre, 'teste');
    await registrarItemChecklist(U(livre), ck, 'palhetas', 'ok', {});
    await expect(devolverOS(U(livre), errada.id, '')).rejects.toThrow(/por que/);
    await expect(devolverOS(U('u_ven'), errada.id, 'x')).rejects.toBeInstanceOf(ErroPermissao);
    await devolverOS(U(livre), errada.id, 'Assumi a OS errada');
    const e = getDB().os.find(o => o.id === errada.id)!;
    expect([e.status, e.mecanicoId, e.iniciadaEm, e.checklistId]).toEqual(['aguardando', undefined, undefined, undefined]);
    expect(getDB().checklists.some(c => c.id === ck)).toBe(true); // fica no histórico
    await iniciarOS(U(livre), certa.id, livre, 'teste');
    expect(getDB().os.find(o => o.id === certa.id)!.mecanicoId).toBe(livre);
    expect(getDB().eventos.some(ev => ev.tipo === 'os.devolvida' && ev.entidadeId === errada.id)).toBe(true);
  });

  it('item do checklist de serviço que o cliente já contratou na OS não vira recomendação', async () => {
    const os = await novaOS(); // já vem com troca de óleo
    const livre = filaRodizio(getDB()).find(f => !f.ocupado && f.status === 'disponivel')!.mecanico.id;
    const ck = await iniciarOS(U(livre), os.id, livre, 'teste');
    await adicionarEvidencia(U(livre), ck, 'oleo_motor', { url: 'data:,', demo: true });
    await registrarItemChecklist(U(livre), ck, 'oleo_motor', 'prioritario', { recomendacao: 'Óleo muito escuro' });
    expect(getDB().oportunidades.some(o => o.osId === os.id && o.itemDefId === 'oleo_motor')).toBe(false);
    expect(getDB().checklists.find(c => c.id === ck)!.itens.oleo_motor.estado).toBe('prioritario');
  });

  it('líder marcado para atender entra no rodízio, assume para si e sai da fila quando não está atendendo', async () => {
    const seed = gerarSeed();
    seed.usuarios.find(x => x.id === 'u_lid')!.atendeComoMecanico = true;
    _definirDB(seed);
    // Começa o dia fora da fila; entra quando toca em "Estou atendendo".
    expect(filaRodizio(getDB()).find(f => f.mecanico.id === 'u_lid')?.status).toBe('ausente');
    expect(proximoDaFila(getDB())?.id).not.toBe('u_lid');
    const os = await novaOS();
    await expect(iniciarOS(U('u_lid'), os.id, 'u_lid', 'teste')).rejects.toThrow(/Marque que voltou/);
    await setStatusRodizio(U('u_lid'), 'u_lid', 'disponivel');
    await iniciarOS(U('u_lid'), os.id, 'u_lid', 'teste');
    const c = getDB().os.find(o => o.id === os.id)!;
    await registrarItemChecklist(U('u_lid'), c.checklistId!, 'palhetas', 'ok', {});
    // Sem a marcação, a liderança continua só designando.
    _definirDB(gerarSeed());
    expect(filaRodizio(getDB()).some(f => f.mecanico.id === 'u_lid')).toBe(false);
  });
});

describe('cadastro do cliente e pedido do Olist na abertura', () => {
  const base = { vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false }], valorInicial: 300, planilhaVendas: true, pedidoOlist: '100201' };
  const novo = { placa: 'QAT3C45', marca: 'Fiat', modelo: 'Argo', ano: 2021, motor: '1.3', cambio: 'manual' as const, combustivel: 'Flex' as const };

  it('cliente novo exige como conheceu, cidade e bairro; "Outro" exige descrição', async () => {
    const cli = { nome: 'Cliente Novo', telefone: '(41) 98888-1111' };
    await expect(abrirOS(U('u_ven'), { ...base, novoVeiculo: novo, novoCliente: { ...cli, comoConheceu: '', cidade: '', bairro: '' } }))
      .rejects.toThrow(/conheceu.*cidade.*bairro/);
    await expect(abrirOS(U('u_ven'), { ...base, novoVeiculo: novo, novoCliente: { ...cli, comoConheceu: 'Outro', cidade: 'Curitiba', bairro: 'Batel' } })).rejects.toThrow(/Outro/);
    const os = await abrirOS(U('u_ven'), { ...base, novoVeiculo: novo, planilhaVendas: true, pedidoOlist: ' 104523 ', novoCliente: { ...cli, comoConheceu: 'Outro', comoConheceuDetalhe: 'Evento da rua', cidade: 'Curitiba', bairro: 'Batel' } });
    const c = getDB().clientes.find(x => x.id === os.clienteId)!;
    expect([c.comoConheceu, c.comoConheceuDetalhe, c.cidade, c.bairro]).toEqual(['Outro', 'Evento da rua', 'Curitiba', 'Batel']);
    expect(getDB().os.find(o => o.id === os.id)!.pedidoOlist).toBe('104523');
    expect(buscarVeiculosEClientes(U('u_ven'), '104523')[0]?.motivo).toMatch(/pedido Olist 104523/);
  });

  it('cliente antigo sem os dados completa na abertura, e o cadastro fica gravado', async () => {
    const v = getDB().veiculos.find(x => x.clienteId === 'c_legado')!;
    await expect(abrirOS(U('u_ven'), { ...base, veiculoId: v.id })).rejects.toThrow(/conheceu/);
    await abrirOS(U('u_ven'), { ...base, veiculoId: v.id, completarCliente: { comoConheceu: 'Google', cidade: 'Pinhais', bairro: 'Centro' } });
    expect(getDB().clientes.find(c => c.id === 'c_legado')).toMatchObject({ comoConheceu: 'Google', cidade: 'Pinhais', bairro: 'Centro' });
    await abrirOS(U('u_ven'), { ...base, veiculoId: v.id }); // segunda visita: nada a pedir
    expect(getDB().eventos.some(e => e.tipo === 'cliente.atualizado' && e.entidadeId === 'c_legado')).toBe(true);
  });

  it('pedido do Olist é obrigatório na abertura (exceto retorno em garantia)', async () => {
    const { pedidoOlist: _p, ...sem } = base;
    await expect(abrirOS(U('u_ven'), { ...sem, veiculoId: 'v5' })).rejects.toThrow(/pedido do Olist/);
    await expect(abrirOS(U('u_ven'), { ...sem, veiculoId: 'v5', planilhaVendas: true, pedidoOlist: '   ' })).rejects.toThrow(/pedido do Olist/);
    const os = await abrirOS(U('u_ven'), { ...sem, veiculoId: 'v5', planilhaVendas: true, pedidoOlist: '104777' });
    await expect(definirPedidoOlist(U('u_ven'), os.id, '')).rejects.toThrow(/obrigatório/);
    const orig = getDB().os.find(o => o.status === 'concluido' && o.checklistId && getDB().clientes.find(c => c.id === o.clienteId)?.cidade)!;
    const ret = await abrirOS(U('u_ven'), { veiculoId: orig.veiculoId, vendedorId: 'u_ven', kmPorMes: 1200, servicos: [], valorInicial: 0, retornoDeOsId: orig.id, problemaRelatado: 'Barulho' });
    expect(ret.pedidoOlist).toBeUndefined();
  });

  it('pedido do Olist pode ser corrigido depois, só por quem abre OS', async () => {
    const os = getDB().os.find(o => o.status === 'aguardando')!;
    await expect(definirPedidoOlist(U('u_m1'), os.id, '555')).rejects.toBeInstanceOf(ErroPermissao);
    await expect(definirPedidoOlist(U('u_ven'), os.id, 'pedido 1')).rejects.toThrow(/inválido/);
    await definirPedidoOlist(U('u_ven'), os.id, '555');
    expect(getDB().os.find(o => o.id === os.id)!.pedidoOlist).toBe('555');
  });
});

describe('recomendações não feitas continuam nas próximas manutenções', () => {
  it('item em mau estado recusado pelo cliente fica recomendado (relatório e próxima visita) até ser resolvido', async () => {
    const os = getDB().os.find(o => o.status === 'andamento' && o.mecanicoId === 'u_m1')!;
    const c = getDB().checklists.find(x => x.id === os.checklistId)!;
    await adicionarEvidencia(U('u_m1'), c.id, 'coxim_cambio', { url: 'data:,', demo: true });
    await registrarItemChecklist(U('u_m1'), c.id, 'coxim_cambio', 'prioritario', { recomendacao: 'Trocar coxim do câmbio' });
    for (const d of c.defs) if (getDB().checklists.find(x => x.id === c.id)!.itens[d.id].estado === 'nao_verificado') await registrarItemChecklist(U('u_m1'), c.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m1'), c.id);
    getDB().oportunidades.find(o => o.osId === os.id && o.itemDefId === 'coxim_cambio')!.situacao = 'recusada';
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    // A tela não mandou a recomendação: o servidor registra mesmo assim.
    await finalizarOS(U('u_m1'), os.id, { km: (v.kmAtual || 0) + 300, servicos: os.servicos.map(s => ({ key: s.key, executado: true, intervaloKm: s.key === 'oleoMotor' ? 10000 : undefined })), proximas: [] });
    const rec = recomendacoesAbertas(getDB(), v.id).find(r => r.m.itemDefId === 'coxim_cambio')!;
    expect(rec).toMatchObject({ estado: 'prioritario', situacao: 'recusada' });
    expect(rec.m.descricao).toBe('Trocar coxim do câmbio');
    const rel = projetarRelatorio(getDB(), getDB().os.find(o => o.id === os.id)!);
    expect(rel.proximas.find(p => p.descricao === 'Trocar coxim do câmbio')).toMatchObject({ estadoItem: 'prioritario', clienteAdiou: true });
    expect(rel.proximas[0].estadoItem).toBe('prioritario'); // prioritários primeiro

    // Próxima visita: o item volta OK (cliente trocou em outro lugar ou aqui) → a recomendação é resolvida.
    const os2 = await abrirOS(U('u_ven'), { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'oleoMotor', quantidade: '4', origem: 'balcao', executado: false }], valorInicial: 250, planilhaVendas: true, pedidoOlist: '100203' });
    await iniciarOS(U('u_lid'), os2.id, 'u_m2', 'teste');
    const c2 = getDB().checklists.find(x => x.osId === os2.id)!;
    for (const d of c2.defs) await registrarItemChecklist(U('u_m2'), c2.id, d.id, 'ok', {});
    await concluirChecklist(U('u_m2'), c2.id);
    await finalizarOS(U('u_m2'), os2.id, { km: (v.kmAtual || 0) + 300, servicos: [{ key: 'oleoMotor', executado: true, intervaloKm: 5000 }], proximas: [] });
    expect(recomendacoesAbertas(getDB(), v.id).some(r => r.m.itemDefId === 'coxim_cambio')).toBe(false);
  });
});

describe('pastilha e disco saíram (direção, 11/11/2026)', () => {
  it('checklist novo não tem pastilha nem disco; recomendação antiga de pastilha não aparece mais', async () => {
    const os = getDB().os.find(o => o.status === 'aguardando')!;
    await iniciarOS(U('u_lid'), os.id, 'u_m2', 'teste');
    const c = getDB().checklists.find(x => x.osId === os.id)!;
    expect(c.defs.some(d => d.id === 'pastilhas' || d.id === 'discos')).toBe(false);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    getDB().manutencoes.push({ id: 'mp_pastilha_antiga', veiculoId: v.id, osOrigemId: 'x', descricao: 'Trocar pastilhas', itemDefId: 'pastilhas', origem: 'profissional', fonte: 'teste', registradoPor: 'u_m1', registradoEm: '2026-10-01T12:00:00Z', estadoItem: 'prioritario' });
    expect(recomendacoesAbertas(getDB(), v.id).some(r => r.m.itemDefId === 'pastilhas')).toBe(false);
  });

});

describe('editar OS', () => {
  it('vendedor corrige a OS aberta: cliente, placa (a OS vai para o carro certo), serviço e valor; fica no histórico', async () => {
    const os = await novaOS();
    const outra = getDB().os.find(o => o.veiculoId === 'v5' && o.id !== os.id);
    await editarOS(U('u_ven'), os.id, {
      cliente: { nome: 'Nome Corrigido', telefone: '(41) 98888-7777' },
      veiculo: { placa: 'QQQ1A11', marca: 'VW', modelo: 'Gol', motor: '1.0', ano: '2015', cambio: 'manual' },
      valorInicial: '320,50', servicos: { oleoMotor: { marca: 'Mobil 5W30', quantidade: '4' } },
    });
    const d = getDB();
    const e = d.os.find(o => o.id === os.id)!;
    expect(d.veiculos.find(v => v.id === e.veiculoId)!.placa).toBe('QQQ1A11');
    expect(e.valorInicial).toBe(320.5);
    expect(e.servicos[0]).toMatchObject({ marca: 'Mobil 5W30', quantidade: '4' });
    expect(d.clientes.find(c => c.id === e.clienteId)!.nome).toBe('Nome Corrigido');
    if (outra) expect(d.os.find(o => o.id === outra.id)!.veiculoId).toBe('v5');
    expect(d.eventos.at(-1)).toMatchObject({ tipo: 'os.editada' });
    expect(d.eventos.at(-1)!.resumo).toMatch(/placa.*valor inicial/);
  });

  it('nada alterado não grava; mecânico não edita; vendedor não edita OS concluída nem corrige lubrificador', async () => {
    const os = await novaOS();
    await expect(editarOS(U('u_ven'), os.id, { obsInterna: '' })).rejects.toBeInstanceOf(ErroValidacao);
    await expect(editarOS(U('u_m1'), os.id, { obsInterna: 'x' })).rejects.toBeInstanceOf(ErroPermissao);
    const conc = getDB().os.find(o => o.status === 'concluido')!;
    await expect(editarOS(U('u_ven'), conc.id, { obsInterna: 'x' })).rejects.toBeInstanceOf(ErroValidacao);
    await expect(editarOS(U('u_ven'), os.id, { mecanicoId: 'u_m2' })).rejects.toBeInstanceOf(ErroValidacao);
  });

  it('liderança corrige lubrificador e horários da OS concluída, com conferência das datas', async () => {
    const conc = getDB().os.find(o => o.status === 'concluido' && o.iniciadaEm && o.mecanicoId !== 'u_m2')!;
    const ini = new Date(Date.parse(conc.iniciadaEm!) + 5 * 60e3).toISOString();
    await expect(editarOS(U('u_lid'), conc.id, { iniciadaEm: conc.concluidaEm, concluidaEm: conc.iniciadaEm })).rejects.toThrow(/depois do início/);
    await editarOS(U('u_lid'), conc.id, { mecanicoId: 'u_m2', iniciadaEm: ini });
    const e = getDB().os.find(o => o.id === conc.id)!;
    expect(e.mecanicoId).toBe('u_m2');
    expect(e.iniciadaEm).toBe(ini);
  });
});

describe('óleo de motor na abertura', () => {
  it('litros no cárter são obrigatórios e conferidos', async () => {
    const base = { veiculoId: 'v5', vendedorId: 'u_ven', kmPorMes: 1200, valorInicial: 300, planilhaVendas: true, pedidoOlist: '100200' };
    await expect(abrirOS(U('u_ven'), { ...base, servicos: [{ key: 'oleoMotor', origem: 'balcao', executado: false }] })).rejects.toThrow(/cárter/);
    await expect(abrirOS(U('u_ven'), { ...base, servicos: [{ key: 'oleoMotor', quantidade: '40', origem: 'balcao', executado: false }] })).rejects.toThrow(/fora do normal/);
    const os = await abrirOS(U('u_ven'), { ...base, servicos: [{ key: 'oleoMotor', quantidade: '3,5', origem: 'balcao', executado: false }] });
    expect(os.servicos[0].quantidade).toBe('3,5');
  });
});

describe('Volumetria', () => {
  it('soma por lubrificador, usa o total gravado quando existe e só conta OS concluídas no período', () => {
    const d = getDB();
    const conc = d.os.filter(o => o.status === 'concluido' && o.concluidaEm);
    expect(conc.length).toBeGreaterThan(2);
    const dia = conc[0].concluidaEm!.slice(0, 10);
    const de = '2000-01-01', ate = '2100-01-01';
    const v = volumetria(d, de, ate);
    expect(v.totais.ordens).toBe(conc.length);
    expect(v.linhas.reduce((s, l) => s + l.ordens, 0)).toBe(conc.length);
    expect(v.totais.comUpsell).toBe(v.linhas.reduce((s, l) => s + l.osComUpsell.length, 0));
    // Total gravado pelo sistema atual tem prioridade sobre o recalculado.
    const alvo = conc[0];
    const comGravado = { ...d, os: d.os.map(o => o.id === alvo.id ? { ...o, totaisRegistrados: { total: 1000, upsell: 250, fezUpsell: true } } : o) };
    const sem = volumetria({ ...d, os: d.os.filter(o => o.id !== alvo.id) }, de, ate);
    const com = volumetria(comGravado, de, ate);
    expect(com.totais.faturamento - sem.totais.faturamento).toBeCloseTo(1000);
    expect(com.totais.valorUpsell - sem.totais.valorUpsell).toBeCloseTo(250);
    expect(com.totais.comUpsell - sem.totais.comUpsell).toBe(1);
    // Filtro de lubrificador e período.
    const mec = alvo.mecanicoId!;
    expect(volumetria(d, de, ate, mec).linhas.every(l => l.mecanicoId === mec)).toBe(true);
    expect(volumetria(d, '2000-01-01', '2000-01-02').totais.ordens).toBe(0);
    expect(volumetria(d, de, ate).totais.ordens).toBeGreaterThanOrEqual(volumetria(d, dia, dia).totais.ordens);
  });
});

describe('Editar/zerar upsell e fator de ajuste', () => {
  const concluidaComUpsell = () => getDB().os.find(o => o.status === 'concluido' && valoresOS(o).upsell > 0)!;

  it('só a direção edita; a liderança não', async () => {
    const os = concluidaComUpsell();
    await expect(ajustarUpsell(U('u_lid'), os.id, '10')).rejects.toBeInstanceOf(ErroPermissao);
    await expect(ajustarUpsell(U('u_ven'), os.id, '10')).rejects.toBeInstanceOf(ErroPermissao);
  });

  it('editar muda o upsell da Volumetria; zerar tira a OS das com upsell; o faturamento não muda', async () => {
    const dir = getDB().usuarios.find(u => u.role === 'direcao' && u.ativo)!;
    const os = concluidaComUpsell();
    const antes = valoresOS(os);
    const itens = upsellDosItens(os);
    await ajustarUpsell(dir, os.id, '12,50', 'teste');
    let o = getDB().os.find(x => x.id === os.id)!;
    expect(valoresOS(o)).toMatchObject({ upsell: 12.5, fezUpsell: true, total: antes.total });
    expect(upsellDosItens(o)).toBe(itens);
    await ajustarUpsell(dir, os.id, 0);
    o = getDB().os.find(x => x.id === os.id)!;
    expect(valoresOS(o)).toMatchObject({ upsell: 0, fezUpsell: false, total: antes.total });
    const ev = getDB().eventos.filter(e => e.entidadeId === os.id && e.tipo.startsWith('os.upsell_'));
    expect(ev.map(e => e.tipo)).toEqual(['os.upsell_editado', 'os.upsell_zerado']);
    expect(ev.every(e => !/R\$|\d+,\d{2}/.test(e.resumo))).toBe(true); // resumo sem valores (aparece para quem abre a OS)
  });

  it('valida valor e só aceita OS concluída', async () => {
    const dir = getDB().usuarios.find(u => u.role === 'direcao' && u.ativo)!;
    const os = concluidaComUpsell();
    await expect(ajustarUpsell(dir, os.id, '-5')).rejects.toThrow();
    await expect(ajustarUpsell(dir, os.id, '')).rejects.toThrow(/Informe/);
    await expect(ajustarUpsell(dir, os.id, '999999')).rejects.toThrow(/inválido/);
    const aberta = getDB().os.find(o => o.status !== 'concluido')!;
    await expect(ajustarUpsell(dir, aberta.id, '10')).rejects.toThrow(/concluída/);
  });

  it('fator: direção vê o real; liderança vê com o fator', () => {
    const d = getDB();
    const dir = d.usuarios.find(u => u.role === 'direcao' && u.ativo)!;
    expect(fatorUpsellPara(dir, { ...d, fatorUpsell: -13 })).toBe(1);
    expect(fatorUpsellPara(U('u_lid'), { ...d, fatorUpsell: -13 })).toBeCloseTo(0.87);
    expect(fatorUpsellPara(U('u_lid'), { ...d, fatorUpsell: 0 })).toBe(1);
  });
});

describe('Câmbio automático: CPF/CNPJ e termo de garantia; planilha de vendas', () => {
  const novo = { placa: 'RAT4D56', marca: 'Toyota', modelo: 'Corolla', ano: 2019, motor: '2.0', cambio: 'automatico' as const, combustivel: 'Flex' as const };
  const cli = { nome: 'Ana <Teste>', telefone: '(41) 98888-2222', comoConheceu: 'Google', cidade: 'Curitiba', bairro: 'Batel' };
  const servicos = [
    { key: 'oleoMotor' as const, quantidade: '4', origem: 'balcao' as const, executado: false },
    { key: 'cambioAutomatico' as const, marca: 'ATF', quantidade: '8', carter: '4', origem: 'balcao' as const, executado: false },
  ];
  const base = { vendedorId: 'u_ven', kmPorMes: 1200, servicos, valorInicial: 1500, pedidoOlist: '100300', novoVeiculo: novo };

  it('valida CPF e CNPJ pelos dígitos verificadores', () => {
    expect(documentoValido('529.982.247-25')).toBe(true);
    expect(documentoValido('11.222.333/0001-81')).toBe(true);
    expect(documentoValido('529.982.247-26')).toBe(false);
    expect(documentoValido('111.111.111-11')).toBe(false);
    expect(documentoValido('123')).toBe(false);
    expect(fmtDocumento('52998224725')).toBe('529.982.247-25');
    expect(fmtDocumento('11222333000181')).toBe('11.222.333/0001-81');
  });

  it('sem CPF/CNPJ válido não abre; sem confirmar a planilha não abre; com tudo, grava CPF e a confirmação', async () => {
    await expect(abrirOS(U('u_ven'), { ...base, planilhaVendas: true, novoCliente: cli })).rejects.toThrow(/CPF ou CNPJ/);
    await expect(abrirOS(U('u_ven'), { ...base, planilhaVendas: true, novoCliente: { ...cli, documento: '529.982.247-26' } })).rejects.toThrow(/CPF ou CNPJ/);
    await expect(abrirOS(U('u_ven'), { ...base, novoCliente: { ...cli, documento: '529.982.247-25' } })).rejects.toThrow(/planilha de vendas/);
    const os = await abrirOS(U('u_ven'), { ...base, planilhaVendas: true, novoCliente: { ...cli, documento: '529.982.247-25' } });
    const o = getDB().os.find(x => x.id === os.id)!;
    expect(o.planilhaVendas?.por).toBe('u_ven');
    expect(getDB().clientes.find(c => c.id === o.clienteId)!.documento).toBe('52998224725');
  });

  it('sem câmbio automático não pede CPF', async () => {
    const os = await abrirOS(U('u_ven'), { ...base, servicos: [servicos[0]], novoVeiculo: { ...novo, placa: 'RAT4D57' }, planilhaVendas: true, novoCliente: cli });
    expect(os.id).toBeTruthy();
  });

  it('termo sai com os dados do cliente, validade de 90 dias, 2 vias e texto protegido', async () => {
    const os = await abrirOS(U('u_ven'), { ...base, novoVeiculo: { ...novo, placa: 'RAT4D58' }, planilhaVendas: true, novoCliente: { ...cli, documento: '52998224725' } });
    const d = getDB();
    const o = d.os.find(x => x.id === os.id)!;
    const html = htmlTermoCambio({ os: o, veiculo: d.veiculos.find(v => v.id === o.veiculoId), cliente: d.clientes.find(c => c.id === o.clienteId), operador: U('u_ven'), logoUrl: 'logo.png' });
    expect(html).toContain('Ana &lt;Teste&gt;');
    expect(html).not.toContain('Ana <Teste>');
    expect(html).toContain('529.982.247-25');
    expect(html).toContain('RAT-4D58');
    expect(html).toContain('Toyota Corolla 2019');
    expect(html).toContain(`<td>${o.numero}</td>`);
    expect(html).toContain('1ª VIA — CLIENTE');
    expect(html).toContain('2ª VIA — MASTER ÓLEO');
    expect(Date.parse(validadeGarantia(o)) - Date.parse(o.abertaEm)).toBe(90 * 864e5);
  });
});

describe('inspeção do óleo do câmbio automático', () => {
  const auto = () => getDB().veiculos.find(v => v.cambio === 'automatico')!;
  const manual = () => getDB().veiculos.find(v => v.cambio === 'manual')!;
  const abrirInspecao = (veiculoId: string) => abrirOS(U('u_ven'), { veiculoId, vendedorId: 'u_ven', kmPorMes: 1200, servicos: [{ key: 'inspecaoCambio', origem: 'balcao', executado: false }], valorInicial: 120, planilhaVendas: true, pedidoOlist: '300400' });
  const assumir = async (osId: string) => {
    const d = getDB();
    const livre = d.usuarios.find(u => u.role === 'mecanico' && u.ativo && !d.os.some(o => o.mecanicoId === u.id && o.status === 'andamento') && d.rodizio.status[u.id] !== 'almoco')!;
    await setStatusRodizio(U('u_lid'), livre.id, 'disponivel');
    await iniciarOS(U('u_lid'), osId, livre.id, 'Inspeção do câmbio');
    return livre;
  };

  it('não pede CPF nem termo; só câmbio automático; não junta com a troca', async () => {
    const os = await abrirInspecao(auto().id);
    expect(os.servicos.map(s => s.key)).toEqual(['inspecaoCambio']);
    await expect(abrirInspecao(manual().id)).rejects.toThrow(/só para câmbio automático/);
    const erros = validarNovaOS({ veiculoId: auto().id, vendedorId: 'u_ven', kmPorMes: 1000, planilhaVendas: true, valorInicial: 100,
      servicos: [{ key: 'inspecaoCambio', origem: 'balcao', executado: false }, { key: 'cambioAutomatico', quantidade: '8', carter: '4', marca: 'ATF', origem: 'balcao', executado: false }] });
    expect(erros.join(' ')).toMatch(/escolha só um/);
  });

  it('checklist só com fluido do câmbio, vazamentos e coxim; a troca não vira upsell nesta OS e a OS da troca fecha a recomendação', async () => {
    const os = await abrirInspecao(auto().id);
    const mec = await assumir(os.id);
    const c = getDB().checklists.find(x => x.osId === os.id)!;
    expect(c.defs.map(d => d.id)).toEqual(['fluido_cambio', 'vazamento_cambio', 'coxim_cambio']);
    await adicionarEvidencia(U(mec.id), c.id, 'fluido_cambio', { url: 'data:,', demo: true });
    await registrarItemChecklist(U(mec.id), c.id, 'fluido_cambio', 'prioritario', { recomendacao: 'Fluido escuro: trocar agora' });
    await registrarItemChecklist(U(mec.id), c.id, 'vazamento_cambio', 'ok', {});
    await registrarItemChecklist(U(mec.id), c.id, 'coxim_cambio', 'ok', {});
    await concluirChecklist(U(mec.id), c.id);
    const op = getDB().oportunidades.find(o => o.osId === os.id && o.itemDefId === 'fluido_cambio')!;
    expect(op.servicoKey).toBe('cambioAutomatico');
    await expect(tratarOportunidade(U('u_ven'), op.id, 'aceita', { valor: 900 })).rejects.toThrow(/inspeção/);
    const v = getDB().veiculos.find(x => x.id === os.veiculoId)!;
    const base = { km: (v.kmAtual || 0) + 100, servicos: [{ key: 'inspecaoCambio' as const, executado: true }], proximas: [] };
    await expect(finalizarOS(U(mec.id), os.id, { ...base, adicionais: [{ key: 'cambioAutomatico', valor: 900 }] })).rejects.toThrow(/inspeção/);
    await finalizarOS(U(mec.id), os.id, base);
    const fim = getDB().os.find(o => o.id === os.id)!;
    expect(valoresOS(fim)).toMatchObject({ total: 120, upsell: 0, fezUpsell: false });
    const troca = await abrirOS(U('u_ven'), { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1200, planilhaVendas: true, valorInicial: 1300, inspecaoOsId: os.id, pedidoOlist: '300401',
      completarCliente: { documento: '52998224725' },
      servicos: [{ key: 'cambioAutomatico', quantidade: '8', carter: '4', marca: 'ATF', origem: 'balcao', executado: false }] });
    expect(troca.servicos[0].origem).toBe('balcao');
    const depois = getDB().oportunidades.find(o => o.id === op.id)!;
    expect(depois.situacao).toBe('aceita');
    expect(depois.historico.at(-1)?.obs).toBe(`Troca aberta na OS #${troca.numero}`);
  });
});

describe('meta de itens (painel do sistema atual)', () => {
  it('divide a meta da loja entre os mecânicos sem sobrar nem faltar', async () => {
    const { distribuir, somaContagem } = await import('../domain/metaItens');
    const r = distribuir({ aditivo: 70, arMotor: 80, cambioAutomatico: 3 }, { a: 96, b: 96, c: 80, d: 62 });
    expect(['a', 'b', 'c', 'd'].reduce((s, id) => s + (r[id].aditivo || 0), 0)).toBe(70);
    expect(['a', 'b', 'c', 'd'].reduce((s, id) => s + (r[id].cambioAutomatico || 0), 0)).toBe(3);
    expect(somaContagem(r.a)).toBeGreaterThan(somaContagem(r.d));
  });

  it('conta só o vendido além do balcão; liderança salva e mecânico não', async () => {
    const { realizadoItens, metasDoMes } = await import('../domain/metaItens');
    const mes = '2026-10';
    const r = realizadoItens(getDB(), mes);
    const doMes = getDB().os.filter(o => o.status === 'concluido' && o.concluidaEm?.startsWith(mes) && !o.retornoDeOsId);
    const esperado = doMes.flatMap(o => o.servicos).filter(s => s.key === 'arMotor' && s.origem !== 'balcao' && s.executado).length;
    expect(r.loja.arMotor || 0).toBe(esperado);
    expect(metasDoMes(getDB(), mes).origem).toBe('padrao');
    await expect(salvarMetaItens(U('u_m1'), mes, { aditivo: 10 }, {})).rejects.toBeInstanceOf(ErroPermissao);
    await expect(salvarMetaItens(U('u_lid'), '2026-09', { aditivo: 10 }, {})).rejects.toThrow(/fechado/);
    await expect(salvarMetaItens(U('u_lid'), mes, { aditivo: -1 }, {})).rejects.toThrow(/inválida/);
    await salvarMetaItens(U('u_lid'), mes, { aditivo: 10, arMotor: 0 }, { u_m1: { aditivo: 6 }, u_m2: { aditivo: 4 } });
    const m = metasDoMes(getDB(), mes);
    expect(m.origem).toBe('salva');
    expect(m.loja).toEqual({ aditivo: 10 });
    expect(m.porMecanico.u_m1).toEqual({ aditivo: 6 });
    expect(metasDoMes(getDB(), '2026-11')).toMatchObject({ origem: 'anterior', deMes: mes });
  });
});

describe('aferição / completar óleo do motor', () => {
  it('abre a OS, não junta com a troca de óleo e pede os litros completados ao finalizar', async () => {
    const v = getDB().veiculos[0];
    const base = { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1000, planilhaVendas: true, valorInicial: 60, pedidoOlist: '300500' };
    const erros = validarNovaOS({ ...base, servicos: [{ key: 'completarOleo', origem: 'balcao', executado: false }, { key: 'oleoMotor', marca: '5W30', quantidade: '4', origem: 'balcao', executado: false }] });
    expect(erros.join(' ')).toMatch(/escolha só um/);
    const os = await abrirOS(U('u_ven'), { ...base, servicos: [{ key: 'completarOleo', marca: '5W30', origem: 'balcao', executado: false }] });
    expect(os.servicos.map(s => s.key)).toEqual(['completarOleo']);
    const f = (q?: string) => ({ km: (v.kmAtual || 0) + 10, servicos: [{ key: 'completarOleo' as const, executado: true, quantidadeExecutada: q }], proximas: [] });
    expect(pendenciasFinalizacao(getDB(), os, f()).join(' ')).toMatch(/litros de óleo foram completados/);
    expect(pendenciasFinalizacao(getDB(), os, f('0')).join(' ')).not.toMatch(/completados/);
    expect(pendenciasFinalizacao(getDB(), os, f('0,5')).join(' ')).not.toMatch(/completados/);
  });
});

describe('câmbio agendado passa na frente na fila', () => {
  it('OS de câmbio agendado que chegou depois fica em primeiro e vai para o mecânico da vez', async () => {
    const vs = getDB().veiculos.filter(v => !getDB().os.some(o => o.veiculoId === v.id && (o.status === 'aguardando' || o.status === 'andamento')));
    const base = { vendedorId: 'u_ven', kmPorMes: 1000, planilhaVendas: true, valorInicial: 200, pedidoOlist: '300600' };
    const comum = await abrirOS(U('u_ven'), { ...base, veiculoId: vs[0].id, servicos: [{ key: 'oleoMotor', marca: '5W30', quantidade: '4', origem: 'balcao', executado: false }] });
    const ag = await abrirOS(U('u_ven'), { ...base, veiculoId: vs[1].id, cambioAgendado: true, servicos: [{ key: 'cambioManual', marca: '75W90', quantidade: '2', origem: 'balcao', executado: false }] });
    const semCambio = await abrirOS(U('u_ven'), { ...base, veiculoId: vs[2].id, cambioAgendado: true, servicos: [{ key: 'filtroOleo', origem: 'balcao', executado: false }] });
    expect(ag.cambioAgendado).toBe(true);
    expect(semCambio.cambioAgendado).toBeUndefined();
    const fila = filaAguardando(getDB()).map(o => o.id);
    expect(fila.indexOf(ag.id)).toBeLessThan(fila.indexOf(comum.id));
    expect(fila.indexOf(comum.id)).toBeLessThan(fila.indexOf(semCambio.id));
    const prev = previsaoFila(getDB());
    const primeiroSemRetorno = filaAguardando(getDB()).find(o => !o.retornoDeOsId)!;
    expect(primeiroSemRetorno.id).toBe(ag.id);
    expect(prev.get(ag.id)?.mecanicoId).toBe(proximoDaFila(getDB())?.id);
    await expect(marcarCambioAgendado(U('u_m1'), ag.id, false)).rejects.toBeInstanceOf(ErroPermissao);
    await expect(marcarCambioAgendado(U('u_lid'), comum.id, true)).rejects.toThrow(/troca de câmbio/);
    await marcarCambioAgendado(U('u_lid'), ag.id, false);
    const f2 = filaAguardando(getDB()).map(o => o.id);
    expect(f2.indexOf(ag.id)).toBeGreaterThan(f2.indexOf(comum.id));
  });
});

describe('checklist opcional, demanda e direção sem justificativa', () => {
  const livreParaAssumir = async () => {
    const d = getDB();
    const m = d.usuarios.find(u => u.role === 'mecanico' && u.ativo && !d.os.some(o => o.mecanicoId === u.id && o.status === 'andamento'))!;
    await setStatusRodizio(U('u_lid'), m.id, 'disponivel');
    return m;
  };
  it('finaliza sem checklist (fica no histórico) e o relatório vira o do serviço feito, com o plano fixo', async () => {
    const v = getDB().veiculos.find(x => !getDB().os.some(o => o.veiculoId === x.id && (o.status === 'aguardando' || o.status === 'andamento')))!;
    const os = await abrirOS(U('u_ven'), { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1000, planilhaVendas: true, valorInicial: 300, pedidoOlist: '300700', recado: 'Cliente vai esperar na loja',
      servicos: [{ key: 'oleoMotor', marca: '5W30', quantidade: '4', origem: 'balcao', executado: false }, { key: 'arMotor', codigo: 'ARL1', origem: 'balcao', executado: false }] });
    expect(os.obsInterna).toBe('Cliente vai esperar na loja');
    const m = await livreParaAssumir();
    await iniciarOS(U('u_lid'), os.id, m.id, 'teste');
    const km = (getDB().veiculos.find(x => x.id === v.id)!.kmAtual || 0) + 300;
    await finalizarOS(U(m.id), os.id, { km, servicos: [{ key: 'oleoMotor', executado: true, intervaloKm: 10000 }, { key: 'arMotor', executado: true }], proximas: [] });
    expect(getDB().eventos.some(e => e.tipo === 'os.sem_checklist' && e.entidadeId === os.id)).toBe(true);
    const fim = getDB().os.find(o => o.id === os.id)!;
    const { planoManutencao } = await import('./api');
    const plano = planoManutencao(getDB(), fim, getDB().veiculos.find(x => x.id === v.id)!);
    expect(plano.find(p => p.id === 'oleo')).toMatchObject({ situacao: 'hoje', kmPrevisto: km + 10000 });
    expect(plano.find(p => p.id === 'arMotor')).toMatchObject({ situacao: 'hoje', kmPrevisto: km + 20000 });
    expect(plano.find(p => p.id === 'fluidoFreio')?.km).toBe(40000);
    if (v.cambio === 'manual') expect(plano.find(p => p.id === 'cambioManual')?.km).toBe(80000);
    expect(plano.some(p => p.id === (v.cambio === 'manual' ? 'cambioAutomatico' : 'cambioManual'))).toBe(false);
  });
  it('direção designa fora da vez sem motivo; liderança ainda precisa justificar', async () => {
    const v = getDB().veiculos.find(x => !getDB().os.some(o => o.veiculoId === x.id && (o.status === 'aguardando' || o.status === 'andamento')))!;
    const os = await abrirOS(U('u_ven'), { veiculoId: v.id, vendedorId: 'u_ven', kmPorMes: 1000, planilhaVendas: true, valorInicial: 100, pedidoOlist: '300701', servicos: [{ key: 'filtroOleo', origem: 'balcao', executado: false }] });
    const d = getDB();
    const previsto = previsaoFila(d).get(os.id)?.mecanicoId;
    const outro = d.usuarios.find(u => u.role === 'mecanico' && u.ativo && u.id !== previsto && !d.os.some(o => o.mecanicoId === u.id && o.status === 'andamento'))!;
    await setStatusRodizio(U('u_lid'), outro.id, 'disponivel');
    await expect(iniciarOS(U('u_lid'), os.id, outro.id, '')).rejects.toThrow(/motivo/);
    const dir = { ...U('u_dir'), atendeComoMecanico: true };
    await iniciarOS(dir, os.id, outro.id, '');
    expect(getDB().os.find(o => o.id === os.id)!.foraDaOrdem?.motivo).toBe('Designado pela direção fora da vez');
  });
});

describe('plano de manutenção com o checklist de hoje', () => {
  it('bom estado tira o "sem registro"; atenção vira destaque; feito hoje continua', async () => {
    const { planoManutencao } = await import('./api');
    const os = { id: 'x', veiculoId: 'vx', status: 'concluido', km: 50000, concluidaEm: '2026-12-20T12:00:00.000Z', abertaEm: '2026-12-20T11:00:00.000Z',
      servicos: [{ key: 'oleoMotor', executado: true, intervaloKm: 10000, origem: 'balcao' }] } as never;
    const plano = planoManutencao({ os: [os] }, os, { id: 'vx', cambio: 'manual' }, { filtro_ar_motor: 'ok', fluido_freio: 'atencao', oleo_motor: 'ok' });
    expect(plano.find(p => p.id === 'oleo')?.situacao).toBe('hoje');
    expect(plano.find(p => p.id === 'arMotor')?.situacao).toBe('verificado');
    expect(plano.find(p => p.id === 'fluidoFreio')?.situacao).toBe('atencao');
    expect(plano.find(p => p.id === 'palhetas')?.situacao).toBe('sem_registro');
  });
});
