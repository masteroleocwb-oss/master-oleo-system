import { useEffect, useRef, useState } from 'react';
import { obterRelatorioPublico, obterRelatorioPublicoReal, type ItemPlanoRelatorio, type ResultadoPublico } from '../data/api';
import { MODO_REAL } from '../data/modo';
import { ESTADOS, ORIGEM_LABEL, RECOMENDACAO } from '../domain/catalogo';
import type { EstadoItem } from '../domain/types';
import { fmtData, fmtDataHora, fmtKm } from '../domain/util';
import { Badge, Btn } from '../ui/components';
import { ImgAmpliavel } from '../ui/Ampliar';
import { linkWhatsappMaster } from '../domain/contato';

const ORDEM: EstadoItem[] = ['prioritario', 'atencao', 'pendente_avaliacao', 'ok', 'nao_aplicavel'];

/** Página pública do cliente. Só usa a projeção do relatório: nenhum outro dado chega aqui. */
export function RelatorioPublico({ token }: { token: string }) {
  const [r, setR] = useState<ResultadoPublico | null>(null);
  const carregado = useRef<string | null>(null);
  useEffect(() => {
    // Conta um acesso por abertura (o modo estrito do React roda o efeito duas vezes em desenvolvimento).
    if (carregado.current === token) return;
    carregado.current = token;
    if (MODO_REAL) void obterRelatorioPublicoReal(token).then(setR);
    else setR(obterRelatorioPublico(token));
    document.title = 'Relatório do seu veículo · Master Óleo';
  }, [token]);
  if (!r) return null;

  if (r.estado === 'expirado') {
    // Link vencido (180 dias): chama o cliente para a próxima troca, sem mostrar o relatório.
    const wpp = linkWhatsappMaster(`Olá, Master Óleo! O link do relatório do meu carro${r.placa ? ` (placa ${r.placa})` : ''} expirou e quero agendar a troca de óleo.`);
    return (
      <div className="rel">
        <div className="rel-head"><img src="./brand/logo-master-oleo.png" alt="Master Óleo" /></div>
        <div className="card" style={{ marginTop: 24, textAlign: 'center', padding: 32 }} data-estado-link="expirado">
          <h1 style={{ marginBottom: 8 }}>Seu link expirou</h1>
          <p style={{ marginBottom: 16 }}>Seu link expirou porque a <b>troca de óleo está pendente</b>. Entre em contato com urgência com a Master Óleo para agendar.</p>
          {wpp
            ? <a className="btn" href={wpp} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', background: '#25D366', color: '#fff', borderColor: '#25D366' }}>Falar com a Master Óleo no WhatsApp</a>
            : <p className="muted">Fale com a equipe da Master Óleo.</p>}
        </div>
      </div>
    );
  }

  if (r.estado !== 'ok') {
    // Mesma mensagem para link inválido ou revogado: não revela se o link existiu.
    return (
      <div className="rel">
        <div className="rel-head"><img src="./brand/logo-master-oleo.png" alt="Master Óleo" /></div>
        <div className="card" style={{ marginTop: 24, textAlign: 'center', padding: 32 }} data-estado-link="indisponivel">
          <h1 style={{ marginBottom: 8 }}>Este link não está disponível</h1>
          <p className="muted">O link pode ter expirado ou sido substituído. Fale com a equipe da Master Óleo para receber um novo relatório.</p>
        </div>
      </div>
    );
  }

  const rel = r.relatorio;
  // Sem checklist: relatório do atendimento (serviço feito + plano de manutenção), sem a parte de inspeção.
  const soServico = rel.checklistStatus === 'sem_checklist' && !rel.retorno;
  // Item apontado na inspeção e resolvido nesta mesma visita: aparece como feito, não como recomendação.
  const resolvidos = rel.itens.filter(i => i.feitoNestaVisita).sort((a, b) => ORDEM.indexOf(a.estado) - ORDEM.indexOf(b.estado));
  const recomendacoes = rel.itens.filter(i => (i.estado === 'prioritario' || i.estado === 'atencao') && !i.feitoNestaVisita).sort((a, b) => ORDEM.indexOf(a.estado) - ORDEM.indexOf(b.estado));
  const resolvidosPor = (servico: string) => resolvidos.filter(i => i.feitoNestaVisita!.split(', ').includes(servico)).map(i => i.nome);
  const pendentes = rel.itens.filter(i => i.estado === 'pendente_avaliacao');
  const ok = rel.itens.filter(i => i.estado === 'ok');
  const fotosDe = (nome: string) => rel.fotos.filter(f => f.item === nome);

  return (
    <div style={{ background: 'var(--bg)', minHeight: '100vh' }}>
      <div className="rel-head">
        <img src="./brand/logo-master-oleo.png" alt="Master Óleo" />
        {/* Em visualizador embutido (link beta) a impressão é bloqueada: o botão só aparece na página própria. */}
        {window.self === window.top && <Btn variante="sec" tamanho="sm" className="no-print" onClick={() => window.print()}>Salvar / imprimir</Btn>}
      </div>
      <div className="rel" data-estado-link="ok">
        <div style={{ margin: '20px 0 16px' }}>
          <p className="muted small">{rel.retorno ? 'Atendimento de retorno' : soServico ? 'Relatório do atendimento' : 'Relatório da revisão'} · OS {rel.numero}</p>
          <h1>Olá{rel.clientePrimeiroNome ? `, ${rel.clientePrimeiroNome}` : ''}! {soServico ? `Veja o que fizemos no seu ${rel.veiculo.modelo}.` : `Veja como está o seu ${rel.veiculo.modelo}.`}</h1>
          <div className="row" style={{ marginTop: 10 }}>
            <span className="plate">{rel.veiculo.placa}</span>
            <span className="small">{rel.veiculo.marca} {rel.veiculo.modelo} {rel.veiculo.ano} · {rel.veiculo.motor}</span>
          </div>
          <p className="small muted" style={{ marginTop: 6 }}>{fmtData(rel.data)} · {fmtKm(rel.km)} · Técnico responsável: {rel.tecnico}</p>
          {rel.atualizadoEm && <div className="alert-box info" style={{ marginTop: 10 }}><span className="ic">i</span><div>Este relatório foi atualizado em {fmtDataHora(rel.atualizadoEm)} após uma revisão da nossa equipe.</div></div>}
          {rel.checklistStatus === 'excecao_autorizada' && <div className="alert-box warn" style={{ marginTop: 10 }}><span className="ic">!</span><div>Nem todos os itens puderam ser inspecionados nesta visita. Os itens não avaliados não aparecem como “em bom estado”.</div></div>}
        </div>

        {rel.retorno && (
          <section className="card" style={{ marginBottom: 12 }} data-secao="retorno">
            <h2 style={{ marginBottom: 6 }}>Seu retorno</h2>
            <p><b>O que você nos relatou:</b> {rel.retorno.problema}</p>
            {rel.retorno.solucao && <p style={{ marginTop: 6 }}><b>O que fizemos:</b> {rel.retorno.solucao}</p>}
            {rel.retorno.aviso && <p style={{ marginTop: 6 }}><b>Nossa orientação:</b> {rel.retorno.aviso}</p>}
            <div className="ba-grid" style={{ marginTop: 10 }}>
              {(['antes', 'depois'] as const).map(et => rel.retorno![et].length > 0 && (
                <div key={et}>
                  <div className="small strong">{et === 'antes' ? 'Antes' : 'Depois'}</div>
                  <div className="gallery">{rel.retorno![et].map((f, k) => <figure key={k}><ImgAmpliavel src={f.url} alt={f.legenda || et} /><figcaption>{[f.legenda, f.demo && 'imagem demonstrativa'].filter(Boolean).join(' · ')}</figcaption></figure>)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        {!rel.retorno && !soServico && <div className={`grid ${resolvidos.length ? 'k4' : 'k3'}`} style={{ marginBottom: 16 }}>
          <div className="kpi"><div className="lbl">Itens inspecionados</div><div className="val">{rel.itens.length}</div></div>
          {resolvidos.length > 0 && <div className="kpi" data-kpi-resolvidos><div className="lbl">Resolvidos nesta visita</div><div className="val" style={{ color: 'var(--ok)' }}>{resolvidos.length}</div></div>}
          <div className="kpi"><div className="lbl">Com recomendação</div><div className="val" style={{ color: recomendacoes.length ? 'var(--warn)' : undefined }}>{recomendacoes.length}</div></div>
          <div className="kpi"><div className="lbl">Em bom estado</div><div className="val" style={{ color: 'var(--ok)' }}>{ok.length}</div></div>
        </div>}

        {rel.observacao && !rel.retorno && <section className="card" style={{ marginBottom: 12 }}><h2 style={{ marginBottom: 6 }}>Recado da equipe</h2><p>{rel.observacao}</p></section>}

        {resolvidos.length > 0 && (
          <section className="card" style={{ marginBottom: 12, borderColor: 'var(--ok)' }} data-secao="resolvidos">
            <h2 style={{ marginBottom: 2 }}>Resolvido nesta visita</h2>
            <p className="small muted" style={{ marginBottom: 6 }}>A inspeção encontrou estes itens precisando de cuidado e o serviço já foi feito hoje.</p>
            {resolvidos.map(i => (
              <div key={i.nome} className="rel-item" data-resolvido={i.nome}>
                <span style={{ color: 'var(--ok)', fontWeight: 800 }} aria-hidden>✓</span>
                <div className="grow">
                  <div className="row between"><b>{i.nome}</b><Badge tom="ok" icone="✓">Feito nesta visita</Badge></div>
                  <p className="small" style={{ marginTop: 4 }}>
                    Na inspeção: <b>{i.estado === 'prioritario' ? 'precisava de ação prioritária' : 'precisava de atenção'}</b>{i.recomendacao && i.recomendacao.trim().toLowerCase() !== i.nome.toLowerCase() ? ` (${i.recomendacao})` : ''}.
                    {' '}Feito: <b>{i.feitoNestaVisita}</b>.
                  </p>
                  {fotosDe(i.nome).length > 0 && (
                    <div className="gallery" style={{ marginTop: 8 }}>
                      {fotosDe(i.nome).map((f, k) => <figure key={k}><ImgAmpliavel src={f.url} alt={f.legenda || i.nome} /><figcaption>{['Antes do serviço', f.legenda, f.demo && 'imagem demonstrativa'].filter(Boolean).join(' · ')}</figcaption></figure>)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        {recomendacoes.length > 0 && (
          <section className="card" style={{ marginBottom: 12 }}>
            <h2 style={{ marginBottom: 6 }}>Nossas recomendações</h2>
            {recomendacoes.map(i => (
              <div key={i.nome} className="rel-item">
                <div className="grow">
                  <div className="row between"><b>{i.nome}</b><Badge tom={i.estado === 'prioritario' ? 'critico' : 'atencao'} icone={ESTADOS[i.estado].icone}>{ESTADOS[i.estado].cliente}</Badge></div>
                  {i.recomendacao && <p className="small" style={{ marginTop: 4 }}>{i.recomendacao}</p>}
                  {fotosDe(i.nome).length > 0 && (
                    <div className="gallery" style={{ marginTop: 8 }}>
                      {fotosDe(i.nome).map((f, k) => <figure key={k}><ImgAmpliavel src={f.url} alt={f.legenda || i.nome} /><figcaption>{[f.legenda, f.demo && 'imagem demonstrativa'].filter(Boolean).join(' · ')}</figcaption></figure>)}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        {pendentes.length > 0 && (
          <section className="card" style={{ marginBottom: 12 }}>
            <h2 style={{ marginBottom: 6 }}>Para avaliar na próxima visita</h2>
            {pendentes.map(i => <div key={i.nome} className="rel-item"><span aria-hidden>?</span><div>{i.nome}</div></div>)}
          </section>
        )}

        {rel.servicos.length > 0 && !rel.retorno && <section className="card" style={{ marginBottom: 12 }} data-secao="servicos">
          <h2 style={{ marginBottom: 6 }}>{soServico ? 'O que fizemos hoje' : 'Serviços realizados'}</h2>
          {rel.servicos.map(s => <div key={s.nome} className="rel-item"><span style={{ color: 'var(--ok)', fontWeight: 800 }} aria-hidden>✓</span><div><b>{s.nome}</b>{s.detalhe && <div className="small muted">{s.detalhe}</div>}
            {resolvidosPor(s.nome).length > 0 && <div className="small" style={{ color: 'var(--ok)' }}>Resolveu o que a inspeção apontou: {resolvidosPor(s.nome).join(', ')}</div>}</div></div>)}
        </section>}

        {ok.length > 0 && (
          <section className="card" style={{ marginBottom: 12 }}>
            <h2 style={{ marginBottom: 6 }}>Itens em bom estado</h2>
            <div className="row" style={{ gap: 6 }}>{ok.map(i => <Badge key={i.nome} tom="ok" icone="✓">{i.nome}</Badge>)}</div>
          </section>
        )}

        {rel.proximas.length > 0 && !soServico && (
          <section className="card" style={{ marginBottom: 12 }}>
            <h2 style={{ marginBottom: 6 }}>Próximas manutenções</h2>
            {rel.proximas.map((p, k) => (
              <div key={`${p.descricao}-${k}`} className="rel-item" data-proxima={p.estadoItem || 'intervalo'}>
                <div className="grow">
                  <div className="row between" style={{ alignItems: 'flex-start' }}>
                    <b>{p.descricao}</b>
                    {p.estadoItem && <Badge tom={RECOMENDACAO[p.estadoItem].tom}>{RECOMENDACAO[p.estadoItem].cliente}</Badge>}
                  </div>
                  {p.estadoItem
                    ? <div className="small">{p.clienteAdiou ? `Apresentado${p.desde ? ` em ${fmtData(p.desde)}` : ' nesta visita'}; você preferiu deixar para depois. Continua recomendado.` : p.desde ? `Recomendado em ${fmtData(p.desde)} e ainda não realizado.` : 'Recomendado nesta visita.'}</div>
                    : <div className="small">{p.kmPrevisto || p.dataPrevista ? `Previsto: ${[p.kmPrevisto ? fmtKm(p.kmPrevisto) : null, p.dataPrevista ? fmtData(p.dataPrevista) : null].filter(Boolean).join(' ou ')}, o que vier primeiro` : 'Acompanhar na próxima visita'}</div>}
                  <div className="tiny muted">{ORIGEM_LABEL[p.origem].cliente}</div>
                </div>
              </div>
            ))}
            <p className="tiny muted" style={{ marginTop: 8 }}>Os prazos são orientativos. Siga também o manual do seu veículo.</p>
          </section>
        )}

        {rel.plano && rel.plano.length > 0 && <PlanoManutencao plano={rel.plano} titulo={soServico ? 'Próximas manutenções' : 'Plano de manutenção'} />}

        <p className="tiny muted" style={{ textAlign: 'center', marginTop: 20 }}>Master Óleo · Relatório gerado pela equipe técnica. Este link é pessoal; não compartilhe se não quiser que outras pessoas vejam as informações do seu veículo.</p>
      </div>
    </div>
  );
}

const intervalo = (p: ItemPlanoRelatorio) => [p.km ? fmtKm(p.km) : p.id === 'oleo' ? 'km conforme o óleo aplicado' : null, p.meses ? (p.meses % 12 === 0 ? `${p.meses / 12} ${p.meses === 12 ? 'ano' : 'anos'}` : `${p.meses} meses`) : null].filter(Boolean).join(' ou ');

function PlanoManutencao({ plano, titulo }: { plano: ItemPlanoRelatorio[]; titulo: string }) {
  return (
    <section className="card" style={{ marginBottom: 12 }} data-secao="plano">
      <h2 style={{ marginBottom: 2 }}>{titulo}</h2>
      <p className="small muted" style={{ marginBottom: 6 }}>O que vier primeiro: km ou data.</p>
      {plano.map(p => (
        <div key={p.id} className="rel-item" data-plano={p.id} data-situacao={p.situacao}>
          <div className="grow">
            <div className="row between" style={{ alignItems: 'flex-start' }}>
              <b>{p.nome}</b>
              {p.situacao === 'vencido' && <Badge tom="critico">Vencido</Badge>}
              {p.situacao === 'sem_registro' && <Badge tom="atencao">Sem registro: verificar</Badge>}
              {p.situacao === 'hoje' && <Badge tom="ok" icone="✓">Feito hoje</Badge>}
              {p.situacao === 'verificado' && <Badge tom="ok">Verificado hoje: bom estado</Badge>}
              {p.situacao === 'atencao' && <Badge tom="atencao">Atenção: veja a recomendação</Badge>}
            </div>
            {(p.situacao === 'hoje' || p.situacao === 'em_dia') && (p.kmPrevisto || p.dataPrevista) && (
              <div className="small">Próxima: <b>{[p.kmPrevisto ? fmtKm(p.kmPrevisto) : null, p.dataPrevista ? fmtData(p.dataPrevista) : null].filter(Boolean).join(' ou ')}</b></div>
            )}
            {p.situacao === 'vencido' && <div className="small">Último registro aqui: {[p.ultimaKm ? fmtKm(p.ultimaKm) : null, p.ultimaData ? fmtData(p.ultimaData) : null].filter(Boolean).join(' · ')}</div>}
            {intervalo(p) && <div className="tiny muted">A cada {intervalo(p)}</div>}
          </div>
        </div>
      ))}
      <p className="tiny muted" style={{ marginTop: 8 }}>Prazos de referência da Master Óleo. Siga também o manual do seu veículo.</p>
    </section>
  );
}
