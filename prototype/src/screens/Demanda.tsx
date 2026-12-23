// Primeira tela da bancada: a demanda do carro (o que o cliente pediu), com o nome do cliente em destaque.
// Daqui o mecânico vai para o checklist (recomendado) ou pula direto para a execução.
import { ir } from '../app/nav';
import { garantirChecklist, nomeDe } from '../data/api';
import { SERVICOS } from '../domain/catalogo';
import { pode } from '../domain/permissions';
import type { Usuario } from '../domain/types';
import { fmtData, fmtHora, fmtKm, primeiroNome } from '../domain/util';
import { Alerta, Badge, Btn, Card, Empty, Placa, useAcao, useDB } from '../ui/components';
import { Cronometro, OleoCarter } from './common';

export function Demanda({ u, osId }: { u: Usuario; osId: string }) {
  const db = useDB();
  const acao = useAcao();
  const os = db.os.find(o => o.id === osId);
  if (!os) return <Empty titulo="OS não encontrada." />;
  const v = db.veiculos.find(x => x.id === os.veiculoId)!;
  const cli = db.clientes.find(x => x.id === os.clienteId);
  const c = db.checklists.find(x => x.id === os.checklistId);
  const ckOk = !!c && (c.status === 'concluido' || c.status === 'excecao_autorizada');
  const verificados = c ? Object.values(c.itens).filter(i => i.estado !== 'nao_verificado').length : 0;
  const anterior = db.os.filter(o => o.veiculoId === v.id && o.id !== os.id && o.status === 'concluido' && o.concluidaEm)
    .sort((a, b) => b.concluidaEm!.localeCompare(a.concluidaEm!))[0];
  const pedidos = os.servicos.filter(s => s.origem === 'balcao');
  const minha = os.status === 'andamento' && os.mecanicoId === u.id;
  const semAlerta = pode(u, 'os.sem_justificativa');

  const abrirChecklist = async () => {
    if (!c && (await acao.executar(() => garantirChecklist(u, os.id))) === undefined) return;
    ir(`/os/${os.id}/checklist`);
  };

  return (
    <div className="stack" data-demanda style={{ maxWidth: 640 }}>
      <div>
        <p className="small muted">OS #{os.numero}{os.iniciadaEm ? ` · assumida às ${fmtHora(os.iniciadaEm)}` : ''} · vendedor {primeiroNome(nomeDe(db, os.vendedorId))}</p>
        <h1 style={{ fontSize: 30, lineHeight: 1.15, margin: '2px 0 6px' }} data-cliente-destaque>{cli?.nome || 'Cliente sem nome'}</h1>
        <div className="row"><Placa placa={v.placa} grande /><b>{v.marca} {v.modelo}</b><span className="muted">{[v.ano, v.motor].filter(Boolean).join(' · ')}</span>{minha && <Cronometro os={os} grande />}</div>
        <div className="row" style={{ marginTop: 8, gap: 6 }}>
          {os.cambioAgendado && <Badge tom="navy" icone="⏱">Câmbio agendado</Badge>}
          {os.naoFazerTesteCambio && <Badge tom="critico">Câmbio: não fazer teste, só executar</Badge>}
          {os.naoFazerTesteFreio && <Badge tom="critico">Freio: não fazer teste, só executar</Badge>}
          {os.naoOferecer && <Badge tom="muted">Frota · não oferecer</Badge>}
          {os.carroDeLoja && <Badge tom="info">Carro de loja</Badge>}
        </div>
      </div>

      {os.retornoDeOsId && os.retorno && <Alerta tipo="warn"><b>Retorno.</b> Problema relatado: {os.retorno.problemaRelatado}</Alerta>}

      <Card titulo="O que o cliente pediu">
        <OleoCarter os={os} grande />
        <div className="list" style={{ marginTop: 8 }} data-demanda-servicos>
          {pedidos.length === 0 && <p className="small muted">Nenhum serviço lançado na abertura.</p>}
          {pedidos.map((s, i) => (
            <div key={`${s.key}-${i}`} className="li">
              <div className="grow"><div className="ttl">{SERVICOS[s.key].nome}</div></div>
              <span className="small strong" style={{ textAlign: 'right' }}>{[s.marca, s.quantidade && `${s.quantidade.replace('.', ',')} L`, s.carter && `${s.carter.replace('.', ',')} L no câmbio`, s.codigo].filter(Boolean).join(' · ')}</span>
            </div>
          ))}
        </div>
      </Card>

      {os.obsInterna && (
        <Card titulo="Recado do vendedor"><div data-recado><Alerta tipo="warn">{os.obsInterna}</Alerta></div></Card>
      )}

      <p className="small muted">Km anterior: {fmtKm(v.kmAtual)}{anterior ? ` · última visita ${fmtData(anterior.concluidaEm)}` : ' · primeira visita registrada'}</p>

      {minha && !os.retornoDeOsId && (
        <div className="stack" style={{ gap: 8 }}>
          {ckOk ? (
            <Btn block onClick={() => ir(`/os/${os.id}/execucao`)} data-ir-execucao>Executar e finalizar</Btn>
          ) : (
            <>
              <Btn block carregando={acao.ocupado} onClick={abrirChecklist} data-fazer-checklist>{verificados ? `Continuar checklist (${verificados} itens feitos)` : 'Fazer checklist (recomendado)'}</Btn>
              <Btn block variante="sec" onClick={() => ir(`/os/${os.id}/execucao`)} data-pular-checklist>Pular checklist e executar</Btn>
              {!semAlerta && <p className="tiny muted" style={{ textAlign: 'center' }}>Sem checklist, a OS conta como "sem checklist" no seu indicador.</p>}
            </>
          )}
          {acao.erro && <Alerta tipo="crit">{acao.erro}</Alerta>}
        </div>
      )}
      {minha && os.retornoDeOsId && <Btn block onClick={() => ir(`/os/${os.id}/retorno`)}>Abrir atendimento do retorno</Btn>}
      {!minha && <Btn variante="sec" onClick={() => ir(`/os/${os.id}`)}>Ver detalhes da OS</Btn>}
    </div>
  );
}
