// Meta de itens (o painel "Meta Upsell" do sistema atual), na Liderança: meta da loja por item, realizado em tempo
// real, projeção do mês e a divisão da meta entre os mecânicos. O mecânico vê a parte dele em "Meu mês".
import { useMemo, useState } from 'react';
import { fatorUpsellPara, nomeDe, salvarMetaItens } from '../data/api';
import { SERVICOS } from '../domain/catalogo';
import { distribuir, fatorProjecao, ITENS_META, itensVendidos, metasDoMes, realizadoItens, somaContagem, type Contagem } from '../domain/metaItens';
import { pode } from '../domain/permissions';
import type { ServicoKey, Usuario } from '../domain/types';
import { fmtBRL, fmtData, fmtMes, hojeKey, primeiroNome } from '../domain/util';
import { Alerta, Badge, Btn, Card, Empty, Field, Kpi, Placa, Progress, Segmented, Sheet, useAcao, useDB } from '../ui/components';

const mesesAoRedor = (hoje: string) => {
  const [a, m] = hoje.split('-').map(Number);
  return [1, 0, -1, -2, -3, -4, -5].map(d => { const x = new Date(Date.UTC(a, m - 1 + d, 1)); return x.toISOString().slice(0, 7); });
};
const mesAnterior = (mes: string) => { const [a, m] = mes.split('-').map(Number); return new Date(Date.UTC(a, m - 2, 1)).toISOString().slice(0, 7); };
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);
const tomMeta = (real: number, meta: number) => (!meta ? undefined : real >= meta ? 'ok' : undefined);
const num = (s: string) => { const n = Number(s.replace(/\D/g, '')); return s.trim() === '' ? 0 : Math.min(999, n); };

export function MetaItensPainel({ u }: { u: Usuario }) {
  const db = useDB();
  const hoje = hojeKey();
  const mesAtual = hoje.slice(0, 7);
  const [mes, setMes] = useState(mesAtual);
  const [vista, setVista] = useState<'loja' | 'mecanicos'>('loja');
  const [rasc, setRasc] = useState<{ mes: string; loja: Contagem; porMecanico: Record<string, Contagem> } | null>(null);
  const [item, setItem] = useState<ServicoKey | null>(null);
  const [mecAberto, setMecAberto] = useState<string | null>(null);
  const acao = useAcao();

  const real = useMemo(() => realizadoItens(db, mes), [db, mes]);
  const salvas = metasDoMes(db, mes);
  const editando = rasc?.mes === mes ? rasc : null;
  const metas = editando || salvas;
  const fechado = mes < mesAtual;
  const podeEditar = pode(u, 'metas.propor') && !fechado;
  const fProj = fatorProjecao(mes, hoje);
  const projetar = (n: number) => Math.round(n * fProj);
  // Ticket: a direção vê o valor real; a liderança, com o fator de ajuste (como no resto do upsell).
  const fator = fatorUpsellPara(u, db);
  const ticket = (k: ServicoKey) => { const v = real.valor[k]; return v?.n ? (v.soma / v.n) * fator : null; };

  const mecanicos = useMemo(() => {
    const ativos = db.usuarios.filter(x => x.ativo && (x.role === 'mecanico' || x.atendeComoMecanico)).map(x => x.id);
    return [...new Set([...ativos, ...Object.keys(real.carrosPorMecanico).filter(Boolean), ...Object.keys(metas.porMecanico)])]
      .sort((a, b) => (real.carrosPorMecanico[b] || 0) - (real.carrosPorMecanico[a] || 0) || nomeDe(db, a).localeCompare(nomeDe(db, b)));
  }, [db, real, metas.porMecanico]);

  const editar = (p: Partial<{ loja: Contagem; porMecanico: Record<string, Contagem> }>) =>
    setRasc({ mes, loja: { ...metas.loja }, porMecanico: { ...metas.porMecanico }, ...p });
  const setLoja = (k: ServicoKey, v: number) => editar({ loja: { ...metas.loja, [k]: v } });
  const setMec = (id: string, k: ServicoKey, v: number) => editar({ porMecanico: { ...metas.porMecanico, [id]: { ...(metas.porMecanico[id] || {}), [k]: v } } });

  const base = useMemo(() => realizadoItens(db, mesAnterior(mes)), [db, mes]);
  // Quem entra na divisão: começa com as contas ativas que atendem carros, menos a direção; a liderança marca e desmarca.
  const padraoParticipa = (id: string) => { const x = db.usuarios.find(y => y.id === id); return !!x?.ativo && x.role !== 'direcao'; };
  const [fora, setFora] = useState<Record<string, boolean>>({});
  const participa = (id: string) => (id in fora ? !fora[id] : padraoParticipa(id));
  const participantes = mecanicos.filter(participa);
  // Quem não atendeu no mês passado (ex.: entrou agora) recebe o peso da média, para não ficar com zero.
  const mediaBase = (() => { const v = participantes.map(id => base.carrosPorMecanico[id] || 0).filter(n => n > 0); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 1; })();
  const dividirPorCarros = () => editar({ porMecanico: distribuir(metas.loja, Object.fromEntries(participantes.map(id => [id, base.carrosPorMecanico[id] || mediaBase]))) });
  const dividirIgual = () => editar({ porMecanico: distribuir(metas.loja, Object.fromEntries(participantes.map(id => [id, 1]))) });
  const salvar = async () => {
    if (await acao.executar(() => salvarMetaItens(u, mes, metas.loja, metas.porMecanico).then(() => true), `Meta de itens de ${fmtMes(mes)} salva.`)) setRasc(null);
  };

  const metaTotal = somaContagem(metas.loja);
  const realTotal = somaContagem(real.loja);
  const dividido = (k: ServicoKey) => mecanicos.reduce((a, id) => a + (metas.porMecanico[id]?.[k] || 0), 0);
  const temDivisao = Object.keys(metas.porMecanico).length > 0;
  const linhas = ITENS_META.map(k => ({ k, meta: metas.loja[k] || 0, real: real.loja[k] || 0 }))
    .sort((a, b) => b.meta - a.meta || b.real - a.real);

  return (
    <div className="stack" data-meta-itens>
      <Card titulo="Meta de itens" acao={<Segmented rotulo="Visão" valor={vista} onChange={setVista} opcoes={[{ v: 'loja', r: 'Loja' }, { v: 'mecanicos', r: 'Por mecânico' }]} />}>
        <div className="grid k3">
          <Field rotulo="Mês" htmlFor="mi-mes">
            <select id="mi-mes" className="input" value={mes} onChange={e => { setMes(e.target.value); setMecAberto(null); }}>
              {mesesAoRedor(hoje).map(m => <option key={m} value={m}>{fmtMes(m)}{m === mesAtual ? ' (atual)' : ''}</option>)}
            </select>
          </Field>
        </div>
        <p className="tiny muted" style={{ marginTop: 6 }}>
          Conta como no sistema atual: só o que foi vendido além do balcão (no box ou pelo checklist) e executado, nas OS concluídas no mês.
          {mes === mesAtual ? ' Projeção no ritmo atual = realizado ÷ dias passados × dias do mês.' : fechado ? ' Mês fechado: as metas não mudam mais.' : ''}
        </p>
        {salvas.origem !== 'salva' && !editando && (
          <div style={{ marginTop: 8 }}><Alerta tipo="info">{salvas.origem === 'anterior' ? `Este mês ainda não tem meta salva: mostrando as metas de ${fmtMes(salvas.deMes!)}.` : 'Ainda não há meta salva no sistema novo: mostrando as metas que estavam no sistema atual.'}{podeEditar ? ' Ajuste e salve para valer neste mês.' : ''}</Alerta></div>
        )}
        {salvas.doc && !editando && <p className="tiny muted" style={{ marginTop: 6 }}>Salva por {primeiroNome(nomeDe(db, salvas.doc.atualizadoPor))} em {fmtData(salvas.doc.atualizadoEm)}.</p>}
      </Card>

      <div className="grid k4">
        <Kpi rotulo="Carros atendidos" valor={real.carros} dica={mes === mesAtual ? `Projeção: ~${projetar(real.carros)} no mês` : undefined} />
        <Kpi rotulo="Itens vendidos" valor={`${realTotal} / ${metaTotal}`} dica={`${Math.round(pct(realTotal, metaTotal))}% da meta da loja`} />
        <Kpi rotulo="Projeção do mês" valor={mes === mesAtual ? projetar(realTotal) : '—'} dica={mes === mesAtual ? (projetar(realTotal) >= metaTotal ? 'No ritmo para bater' : `Faltam ${Math.max(0, metaTotal - projetar(realTotal))} no ritmo atual`) : fechado ? 'Mês fechado' : 'Mês ainda não começou'} />
        <Kpi rotulo="Itens por carro" valor={real.carros ? (realTotal / real.carros).toFixed(2).replace('.', ',') : '—'} />
      </div>

      {editando && (
        <Alerta tipo="warn">
          Metas alteradas e ainda não salvas.
          <div className="row" style={{ marginTop: 8, gap: 8 }}>
            <Btn carregando={acao.ocupado} onClick={salvar} data-salvar-meta-itens>Salvar metas de {fmtMes(mes)}</Btn>
            <Btn variante="sec" onClick={() => setRasc(null)}>Descartar</Btn>
          </div>
          {acao.erro && <div style={{ marginTop: 8 }}><Alerta tipo="crit">{acao.erro}</Alerta></div>}
        </Alerta>
      )}

      {vista === 'loja' ? (
        <Card titulo={`Loja · ${fmtMes(mes)}`}>
          <div className="tbl-wrap">
            <table className="tbl" data-tabela-meta-loja>
              <thead><tr><th>Item</th><th className="num">Ticket</th><th className="num">Realizado</th>{mes === mesAtual && <th className="num">Projeção</th>}<th className="num">Meta</th><th className="num">% carros</th>{temDivisao && <th className="num">Dividido</th>}</tr></thead>
              <tbody>
                {linhas.map(l => {
                  const t = ticket(l.k);
                  const dv = dividido(l.k);
                  return (
                    <tr key={l.k} style={{ cursor: 'pointer' }} onClick={() => setItem(l.k)} data-item-meta={l.k}>
                      <td style={{ minWidth: 130 }}><b>{SERVICOS[l.k].nome}</b><span className="tiny muted">&nbsp;›</span></td>
                      <td className="num" style={{ whiteSpace: 'nowrap' }}>{t == null ? '—' : fmtBRL(t)}</td>
                      <td className="num" style={{ minWidth: 90 }}>
                        <b style={{ color: l.meta && l.real >= l.meta ? 'var(--ok)' : undefined }}>{l.real}</b><span className="muted"> / {l.meta}</span>
                        {l.meta > 0 && <Progress valor={pct(l.real, l.meta)} tom={tomMeta(l.real, l.meta)} rotulo={`${SERVICOS[l.k].nome}: realizado da meta`} />}
                      </td>
                      {mes === mesAtual && <td className="num"><span style={{ color: !l.meta ? undefined : projetar(l.real) >= l.meta ? 'var(--ok)' : 'var(--crit)', fontWeight: 600 }}>{projetar(l.real)}{l.meta && projetar(l.real) >= l.meta ? ' ✓' : ''}</span></td>}
                      <td className="num" onClick={e => podeEditar && e.stopPropagation()}>
                        {podeEditar
                          ? <input className="input" inputMode="numeric" aria-label={`Meta de ${SERVICOS[l.k].nome}`} style={{ width: 64, textAlign: 'right', padding: '4px 6px' }} value={String(l.meta)} onChange={e => setLoja(l.k, num(e.target.value))} data-meta-loja={l.k} />
                          : <b>{l.meta}</b>}
                      </td>
                      <td className="num">{real.carros ? `${Math.round(pct(l.real, real.carros))}%` : '—'}</td>
                      {temDivisao && <td className="num" style={{ color: dv !== l.meta ? 'var(--crit)' : undefined }} title={dv !== l.meta ? 'A soma dos mecânicos não bate com a meta da loja' : undefined}>{dv}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="tiny muted" style={{ marginTop: 8 }}>Toque num item para ver quem recebeu e quem não recebeu no mês.{temDivisao ? ' "Dividido" é a soma das metas dos mecânicos (em vermelho quando não bate com a da loja).' : ''}</p>
        </Card>
      ) : (
        <Card titulo={`Por mecânico · ${fmtMes(mes)}`}>
          {podeEditar && (
            <div className="row" style={{ gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
              <Btn variante="sec" tamanho="sm" onClick={dividirPorCarros} data-dividir-carros>Dividir pelos carros de {fmtMes(mesAnterior(mes))}</Btn>
              <Btn variante="sec" tamanho="sm" onClick={dividirIgual} data-dividir-igual>Dividir igual</Btn>
            </div>
          )}
          {podeEditar && <p className="tiny muted" style={{ marginBottom: 8 }}>Marque quem entra na divisão. Ela parte da meta da loja e fica exatamente na soma dela; quem não atendeu no mês passado entra com a média. Depois ajuste cada mecânico (toque no nome) e salve.</p>}
          <div className="tbl-wrap">
            <table className="tbl" data-tabela-meta-mecanicos>
              <thead><tr>{podeEditar && <th>Divide</th>}<th>Mecânico</th><th className="num">Carros</th><th className="num">Itens</th><th className="num">Meta</th><th className="num">%</th>{mes === mesAtual && <th className="num">Projeção</th>}<th className="num">Por carro</th></tr></thead>
              <tbody>
                {mecanicos.map(id => {
                  const r = somaContagem(real.porMecanico[id] || {});
                  const m = somaContagem(metas.porMecanico[id] || {});
                  const c = real.carrosPorMecanico[id] || 0;
                  return (
                    <tr key={id} style={{ cursor: 'pointer' }} onClick={() => setMecAberto(id)} data-mec-meta={id}>
                      {podeEditar && <td onClick={e => e.stopPropagation()}><input type="checkbox" aria-label={`${nomeDe(db, id)} entra na divisão`} checked={participa(id)} onChange={e => setFora({ ...fora, [id]: !e.target.checked })} data-participa={id} /></td>}
                      <td><b>{nomeDe(db, id)}</b>{!db.usuarios.find(x => x.id === id)?.ativo && <span className="tiny muted"> · conta inativa</span>}<span className="tiny muted">&nbsp;›</span></td>
                      <td className="num">{c}</td>
                      <td className="num"><b>{r}</b></td>
                      <td className="num">{m || '—'}</td>
                      <td className="num" style={{ minWidth: 70 }}>{m ? <>{Math.round(pct(r, m))}%<Progress valor={pct(r, m)} tom={tomMeta(r, m)} /></> : '—'}</td>
                      {mes === mesAtual && <td className="num">{projetar(r)}</td>}
                      <td className="num">{c ? (r / c).toFixed(2).replace('.', ',') : '—'}</td>
                    </tr>
                  );
                })}
                {real.carrosPorMecanico[''] ? <tr>{podeEditar && <td />}<td className="muted">Sem lubrificador</td><td className="num">{real.carrosPorMecanico['']}</td><td className="num">{somaContagem(real.porMecanico[''] || {})}</td><td colSpan={mes === mesAtual ? 4 : 3} /></tr> : null}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {mecAberto && (
        <Sheet titulo={nomeDe(db, mecAberto)} sub={`Meta de itens · ${fmtMes(mes)} · ${real.carrosPorMecanico[mecAberto] || 0} carros`} onClose={() => setMecAberto(null)}
          rodape={editando ? <Btn block carregando={acao.ocupado} onClick={salvar}>Salvar metas de {fmtMes(mes)}</Btn> : undefined}>
          <div className="tbl-wrap">
            <table className="tbl" data-meta-do-mecanico>
              <thead><tr><th>Item</th><th className="num">Realizado</th><th className="num">Meta</th><th className="num">Loja</th></tr></thead>
              <tbody>
                {ITENS_META.filter(k => (metas.loja[k] || 0) > 0 || (metas.porMecanico[mecAberto]?.[k] || 0) > 0 || (real.porMecanico[mecAberto]?.[k] || 0) > 0).map(k => {
                  const r = real.porMecanico[mecAberto]?.[k] || 0;
                  const m = metas.porMecanico[mecAberto]?.[k] || 0;
                  return (
                    <tr key={k}>
                      <td>{SERVICOS[k].nome}</td>
                      <td className="num"><b style={{ color: m && r >= m ? 'var(--ok)' : undefined }}>{r}</b></td>
                      <td className="num">{podeEditar
                        ? <input className="input" inputMode="numeric" aria-label={`Meta de ${SERVICOS[k].nome} para ${nomeDe(db, mecAberto)}`} style={{ width: 60, textAlign: 'right', padding: '4px 6px' }} value={String(m)} onChange={e => setMec(mecAberto, k, num(e.target.value))} data-meta-mec={k} />
                        : <b>{m || '—'}</b>}</td>
                      <td className="num muted">{dividido(k)} / {metas.loja[k] || 0}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="tiny muted" style={{ marginTop: 8 }}>"Loja" = soma das metas dos mecânicos / meta da loja no item.</p>
        </Sheet>
      )}

      {item && (() => {
        const receberam = real.os.filter(o => itensVendidos(o).some(s => s.key === item)).sort((a, b) => b.numero - a.numero);
        const naoReceberam = real.os.filter(o => !o.servicos.some(s => s.key === item && s.executado)).sort((a, b) => b.numero - a.numero);
        const linha = (o: typeof real.os[number]) => {
          const v = db.veiculos.find(x => x.id === o.veiculoId);
          return (
            <a key={o.id} className="li" href={`#/os/${o.id}`} onClick={() => setItem(null)} style={{ color: 'inherit', textDecoration: 'none' }}>
              {v && <Placa placa={v.placa} />}
              <div className="grow"><div className="ttl">OS #{o.numero}</div><div className="meta">{o.mecanicoId ? nomeDe(db, o.mecanicoId) : 'Sem lubrificador'} · {fmtData(o.concluidaEm)}</div></div>
            </a>
          );
        };
        return (
          <Sheet titulo={SERVICOS[item].nome} sub={`${fmtMes(mes)} · ${receberam.length} receberam · ${naoReceberam.length} não receberam (de ${real.carros} carros)`} onClose={() => setItem(null)}>
            <div className="section-title">Receberam ({receberam.length})</div>
            {receberam.length ? <div className="list">{receberam.map(linha)}</div> : <Empty titulo="Nenhum ainda neste mês." />}
            <div className="section-title">Não receberam: oportunidade ({naoReceberam.length})</div>
            {naoReceberam.length ? <div className="list">{naoReceberam.slice(0, 60).map(linha)}</div> : <Empty titulo="Todos receberam." />}
            {naoReceberam.length > 60 && <p className="tiny muted">Mostrando as 60 mais recentes.</p>}
          </Sheet>
        );
      })()}
    </div>
  );
}

/** "Meu mês" do mecânico: a parte da meta de itens que a liderança dividiu para ele. */
export function MinhaMetaItens({ u }: { u: Usuario }) {
  const db = useDB();
  const hoje = hojeKey();
  const mes = hoje.slice(0, 7);
  const metas = metasDoMes(db, mes);
  const minha = metas.origem === 'salva' ? metas.porMecanico[u.id] : undefined;
  const real = useMemo(() => realizadoItens(db, mes), [db, mes]);
  if (!minha || !somaContagem(minha)) return null;
  const meus = real.porMecanico[u.id] || {};
  const total = somaContagem(minha);
  const feito = ITENS_META.reduce((a, k) => a + Math.min(meus[k] || 0, minha[k] || 0), 0) + ITENS_META.filter(k => !minha[k]).reduce((a, k) => a + (meus[k] || 0), 0);
  const vendidos = somaContagem(meus);
  const fProj = fatorProjecao(mes, hoje);
  return (
    <Card titulo="Minha meta de itens" acao={<Badge tom="navy">{fmtMes(mes)}</Badge>}>
      <div className="row between" style={{ marginBottom: 6 }}>
        <span><b style={{ fontSize: 28, color: 'var(--navy)' }}>{vendidos}</b> <span className="muted">de {total} itens</span></span>
        <span className="strong">{Math.round(pct(vendidos, total))}%</span>
      </div>
      <Progress valor={pct(vendidos, total)} grande tom={vendidos >= total ? 'ok' : undefined} rotulo="Meta de itens do mês" />
      <p className="small" style={{ marginTop: 6 }}>No ritmo atual, você fecha o mês com <b>{Math.round(vendidos * fProj)}</b> itens.</p>
      <div className="tbl-wrap" style={{ marginTop: 8 }}>
        <table className="tbl" data-minha-meta-itens>
          <thead><tr><th>Item</th><th className="num">Feito</th><th className="num">Meta</th></tr></thead>
          <tbody>
            {ITENS_META.filter(k => (minha[k] || 0) > 0 || (meus[k] || 0) > 0).sort((a, b) => (minha[b] || 0) - (minha[a] || 0)).map(k => (
              <tr key={k}><td>{SERVICOS[k].nome}</td><td className="num"><b style={{ color: minha[k] && (meus[k] || 0) >= minha[k]! ? 'var(--ok)' : undefined }}>{meus[k] || 0}</b></td><td className="num">{minha[k] || '—'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tiny muted" style={{ marginTop: 6 }}>Conta o que foi vendido no box ou pelo checklist e executado (balcão não entra). {feito >= total ? 'Meta batida!' : ''}</p>
    </Card>
  );
}
