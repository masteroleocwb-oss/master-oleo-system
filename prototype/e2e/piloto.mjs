// Teste ponta a ponta do PILOTO contra o Firebase Emulator (nada toca a base real).
// Sobe: emuladores (auth 9099, firestore 8080, storage 9199) com firebase/*.rules,
// sistema novo em modo base real (VITE_BASE=real, porta 5180) e o sistema atual (index.html da main, porta 5190).
// Confere que os dois sistemas trabalham sobre as MESMAS OS, no formato do sistema atual.
import puppeteer from 'puppeteer-core';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const P = 'masteroleo-1ed99';
const NOVO = 'http://127.0.0.1:5180/?emulador=1';
const ATUAL = 'http://127.0.0.1:5190/?emulador=1';
const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out-piloto'); mkdirSync(OUT, { recursive: true });
const FS = `http://127.0.0.1:8080/v1/projects/${P}/databases/(default)/documents`;
const DONO = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };

// ───── Firestore REST (como "dono", ignora as regras: só para preparar e conferir) ─────
const val = v => v === null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } };
const de = x => 'nullValue' in x ? null : 'booleanValue' in x ? x.booleanValue : 'integerValue' in x ? Number(x.integerValue) : 'doubleValue' in x ? x.doubleValue : 'stringValue' in x ? x.stringValue
  : 'timestampValue' in x ? x.timestampValue : 'arrayValue' in x ? (x.arrayValue.values || []).map(de) : 'mapValue' in x ? Object.fromEntries(Object.entries(x.mapValue.fields || {}).map(([k, y]) => [k, de(y)])) : undefined;
const gravarDoc = async (caminho, dados) => { const r = await fetch(`${FS}/${caminho}`, { method: 'PATCH', headers: DONO, body: JSON.stringify({ fields: Object.fromEntries(Object.entries(dados).map(([k, v]) => [k, val(v)])) }) }); if (!r.ok) throw new Error(`seed ${caminho}: ${await r.text()}`); };
const lerDoc = async caminho => { const r = await fetch(`${FS}/${caminho}`, { headers: DONO }); if (!r.ok) return null; const j = await r.json(); return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, de(v)])); };
const listar = async col => { const r = await fetch(`${FS}/${col}?pageSize=300`, { headers: DONO }); const j = await r.json(); return (j.documents || []).map(d => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, de(v)])) })); };
const criarConta = async (email, senha) => { const r = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=x', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: senha, returnSecureToken: true }) }); return (await r.json()).localId; };

const hojeBR = new Date().toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const ontem = new Date(Date.now() - 864e5);
const ontemBR = ontem.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const hojeISO = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });

async function preparar() {
  await fetch(`http://127.0.0.1:8080/emulator/v1/projects/${P}/databases/(default)/documents`, { method: 'DELETE' });
  await fetch(`http://127.0.0.1:9099/emulator/v1/projects/${P}/accounts`, { method: 'DELETE' });
  const pessoas = [
    { email: 'dir@teste.dev', nome: 'Direcao Teste', perfil: 'direcao', nomeLegado: 'Leo' },
    { email: 'vend@teste.dev', nome: 'Fausto Vendas', perfil: 'vendedor', nomeLegado: 'Faust' },
    { email: 'caio@teste.dev', nome: 'Caio Ferreira', perfil: 'mecanico' },
    { email: 'joi@teste.dev', nome: 'Joilson Souza', perfil: 'mecanico' },
    { email: 'lid@teste.dev', nome: 'Lider Teste', perfil: 'lider' },
  ];
  const ids = {};
  for (const p of pessoas) {
    ids[p.email] = await criarConta(p.email, 'tigre-azul-77');
    await gravarDoc(`usuarios/${ids[p.email]}`, { nome: p.nome, email: p.email, perfil: p.perfil, ativo: true, trocarSenha: false, ...(p.nomeLegado ? { nomeLegado: p.nomeLegado } : {}) });
  }
  await gravarDoc('sistema/inicio', { uid: ids['dir@teste.dev'], email: 'dir@teste.dev', em: new Date().toISOString() });
  await gravarDoc('config/global', { fatorAjuste: 100, rodizio: { dia: hojeISO, status: {} }, comissao: { ajustes: {} } });
  await gravarDoc('config/contadores', { numeroOrdem: 7005 });
  const base = { cliente: 'Cliente Legado', tel: '(41) 99999-1111', placa: 'ABC-1234', marca: 'VW', modelo: 'Gol', motor: '1.0', ano: '2015', cambio: 'Manual', combustivel: 'Flex', cpf: '', dataNascimento: '',
    oleoMotor: true, oleoMarca: 'Marca X', oleoQuantidade: '4', filtroOleo: true, filtroOleoTipo: 'PH1', execFreioSemQuestionar: true, execCambioSemQuestionar: true, valorInicial: '250.00' };
  // Visita de ontem, feita no sistema atual pelo Caio.
  await gravarDoc('orders/legado1', { ...base, numeroOrdem: 7004, status: 'concluido', vendedor: 'Faust', lubrificador: 'Caio', dataHora: new Date(ontem.getTime() - 3600e3).toISOString(),
    inicio: `${ontemBR}, 09:00:00`, fim: `${ontemBR}, 09:40:00`, km: '80000', upsells: {}, valorUpsell: 0, valorTotal: 250, fezUpsell: false });
  // OS aberta hoje no sistema atual, ainda aguardando.
  await gravarDoc('orders/legado2', { ...base, placa: 'XYZ9A88', cliente: 'Outro Cliente', numeroOrdem: 7005, status: 'aguardando', vendedor: 'Faust', lubrificador: '', dataHora: new Date(Date.now() - 600e3).toISOString() });
  return ids;
}

// ───── Navegador ─────
const b = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: 'new' });
const reais = [], errosJs = [];
const nova = async () => {
  const ctx = await b.createBrowserContext(); const p = await ctx.newPage();
  await p.setViewport({ width: 1280, height: 900 });
  p.on('request', r => { const u = new URL(r.url()); if (/googleapis\.com|firebaseio|firebasestorage\.app|firebaseapp\.com/.test(u.hostname)) reais.push(u.href); });
  p.on('pageerror', e => errosJs.push(e.message));
  if (process.env.DEPURAR) p.on('console', m => console.log('   [console]', m.type(), m.text().slice(0, 300)));
  p.on('dialog', d => d.accept());
  return p;
};
const esperar = ms => new Promise(r => setTimeout(r, ms));
const txt = p => p.evaluate(() => document.body.innerText);
const ate = async (p, t, ms = 20000) => { try { await p.waitForFunction(x => document.body.innerText.includes(x), { timeout: ms }, t); } catch { await p.screenshot({ path: join(OUT, 'falha.png') }).catch(() => {}); throw new Error(`Não apareceu: "${t}"\n--- tela ---\n${(await txt(p)).slice(0, 900)}`); } };
const preencher = async (p, sel, v) => { await p.waitForSelector(sel, { visible: true }); await p.evaluate((s, v) => { const e = document.querySelector(s); const pr = e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : e.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(pr, 'value').set.call(e, v); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, sel, v); };
const clicar = (p, rot, escopo = 'body') => p.evaluate((r, es) => { const e = [...document.querySelector(es).querySelectorAll('button')].find(x => x.textContent.trim().startsWith(r) && !x.disabled); if (!e) throw new Error('Botão não encontrado: ' + r); e.scrollIntoView({ block: 'center' }); e.click(); }, rot, escopo);
const tocar = async (p, sel) => { await p.waitForSelector(sel, { visible: true }); await p.$eval(sel, e => { e.scrollIntoView({ block: 'center' }); e.click(); }); await esperar(80); };
const foto = (p, n) => p.screenshot({ path: join(OUT, n + '.png') });
const ok = (c, m) => { if (!c) throw new Error('FALHOU: ' + m); console.log('  ✓ ' + m); };
const entrarNovo = async (p, email) => {
  await p.goto(NOVO + '#/login'); await p.waitForSelector('#login-email');
  await preencher(p, '#login-email', email); await preencher(p, '#login-senha', 'tigre-azul-77'); await clicar(p, 'Entrar');
  await p.waitForSelector('.topbar', { timeout: 20000 });
};

try {
  console.log('Preparando o emulador (dados fictícios no formato do sistema atual)');
  await preparar();

  console.log('1. Vendedor abre a OS no sistema novo, para um carro que já veio pelo sistema atual');
  const vend = await nova();
  await entrarNovo(vend, 'vend@teste.dev');
  await vend.goto(NOVO + '#/os/nova');
  await preencher(vend, '#busca-veic', 'ABC1234');
  await vend.waitForSelector('.li'); await tocar(vend, '.li');
  await ate(vend, 'Cliente Legado');
  ok((await txt(vend)).includes('80.000 km'), 'Veículo vem do histórico do sistema atual (km 80.000)');
  await preencher(vend, '#km-mes', '2000');
  await preencher(vend, '#cli-como', 'Google'); await preencher(vend, '#cli-cidade', 'Curitiba'); await preencher(vend, '#cli-bairro', 'Batel');
  await preencher(vend, '#valor', '300'); await preencher(vend, '#pedido-olist', '555123');
  await foto(vend, '01-nova-os');
  await preencher(vend, '[data-campo="oleoMotor-quantidade"]', '4');
  await clicar(vend, 'Salvar e colocar na fila');
  await ate(vend, 'Confirme que a venda foi incluída na planilha de vendas');
  ok(!(await listar('orders')).some(o => o.numeroOrdem === 7006), 'Sem marcar "incluída na planilha de vendas", a OS não abre');
  await tocar(vend, '[data-planilha-vendas] input');
  await clicar(vend, 'Salvar e colocar na fila');
  await ate(vend, 'OS #7006');
  const doc = (await listar('orders')).find(o => o.numeroOrdem === 7006);
  ok(!!doc, 'OS gravada em `orders` com o número seguinte (7006)');
  ok(doc.status === 'aguardando' && doc.vendedor === 'Faust' && doc.placa === 'ABC1234' && doc.oleoMotor === true && doc.valorInicial === '300.00', 'Formato do sistema atual (status, vendedor, placa, serviços, valor)');
  ok(doc.kmPorMes === 2000 && doc.pedidoOlist === '555123' && doc.cidade === 'Curitiba', 'Km por mês, pedido Olist e cadastro ficam na OS');
  ok(doc.oleoQuantidade === '4', 'Litros no cárter do motor gravados no campo do sistema atual (oleoQuantidade)');
  ok(doc.plataforma?.planilhaVendas?.por && doc.plataforma.planilhaVendas.em, 'Confirmação da planilha de vendas gravada com quem e quando');
  ok((await lerDoc('config/contadores')).numeroOrdem === 7006, 'Contador do sistema atual avançou');

  console.log('2. O sistema atual enxerga a OS aberta no novo');
  const atual = await nova();
  await atual.goto(ATUAL); await atual.waitForSelector('#login-email');
  await preencher(atual, '#login-email', 'dir@teste.dev'); await preencher(atual, '#login-senha', 'tigre-azul-77');
  await atual.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Entrar').click());
  await ate(atual, '7006');
  await foto(atual, '02-sistema-atual-fila');
  ok(true, 'OS #7006 aparece na fila do sistema atual');

  console.log('3. Mecânico assume no sistema novo, faz o checklist e finaliza com adicional');
  const mec = await nova();
  await entrarNovo(mec, 'caio@teste.dev');
  await mec.goto(NOVO + '#/operacao');
  await mec.waitForSelector('[data-os="7006"]');
  await mec.evaluate(() => [...document.querySelector('[data-os="7006"]').parentElement.querySelectorAll('button')].find(x => x.textContent.includes('Assumir')).click());
  await esperar(400);
  if (await mec.$('.sheet #motivo-assumir')) { await preencher(mec, '#motivo-assumir', 'Teste do piloto'); await clicar(mec, 'Assumir', '.sheet-foot'); }
  await ate(mec, 'O que o cliente pediu');
  ok(!!(await mec.$('[data-cliente-destaque]')), 'Ao assumir, a bancada abre na demanda com o nome do cliente em destaque');
  await tocar(mec, '[data-fazer-checklist]');
  await ate(mec, 'Checklist técnico');
  const emAndamento = (await listar('orders')).find(o => o.numeroOrdem === 7006);
  ok(emAndamento.status === 'andamento' && emAndamento.lubrificador === 'Caio' && /^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}:\d{2}$/.test(emAndamento.inicio), 'Assumir grava status, lubrificador e início como o sistema atual');
  // Ajuda: o mecânico da OS registra quem veio ajudar.
  await clicar(mec, 'Chamar ajuda');
  await ate(mec, 'Quem veio ajudar');
  await mec.evaluate(() => { const li = [...document.querySelectorAll('.sheet .li')].find(x => x.textContent.includes('Joilson')); li.querySelector('button').click(); });
  await ate(mec, 'Ajuda: Joilson');
  const comAjuda = (await listar('orders')).find(o => o.numeroOrdem === 7006);
  const aj = comAjuda.plataforma?.assistencias?.[0];
  ok(aj && !aj.fim && comAjuda.lubrificador === 'Caio', 'Ajuda registrada na OS (sem mudar o mecânico do sistema atual)');
  const ids = await mec.$$eval('[data-item]', es => es.map(e => e.getAttribute('data-item')));
  // Foto real (arquivo da câmera): comprime no aparelho, salva rápido e fica ligada ao item.
  {
    const id = ids[0];
    if (!(await mec.$(`[data-item="${id}"] .ck-body:not([hidden])`))) await tocar(mec, `[data-item="${id}"] .ck-head`);
    await tocar(mec, `[data-item="${id}"] .foto-add`);
    const arq = await mec.waitForSelector('.sheet input[type=file]');
    await arq.uploadFile(join(OUT, '01-nova-os.png'));
    await ate(mec, 'Usar esta foto');
    const t0 = Date.now();
    await clicar(mec, 'Usar esta foto', '.sheet-foot');
    if (process.env.DEPURAR) { await esperar(4000); console.log('   [sheet]', JSON.stringify(await mec.evaluate(() => (document.querySelector('.sheet')?.innerText || 'sem sheet') + ' | toasts: ' + [...document.querySelectorAll('[class*=toast]')].map(t => t.innerText).join(' / ')))); }
    await ate(mec, 'Foto salva no item');
    const ev = (await listar('evidencias')).find(e => e.itemDefId === id);
    const fotoDoc = ev && ev.url.startsWith('foto:') ? await lerDoc(`fotos/${ev.url.slice(5)}`) : null;
    ok(!!fotoDoc && fotoDoc.data.startsWith('data:image/jpeg') && fotoDoc.data.length <= 300000, `Foto salva na base, comprimida (${Math.round((fotoDoc?.data.length || 0) / 1024)} KB, ${Date.now() - t0} ms)`);
    await mec.waitForSelector(`[data-item="${id}"] img`, { timeout: 15000 });
    ok(true, 'Foto aparece no item do checklist');
  }
  for (const id of ids) {
    if (!(await mec.$(`[data-item="${id}"] .ck-body:not([hidden])`))) await tocar(mec, `[data-item="${id}"] .ck-head`);
    await tocar(mec, `[data-item="${id}"] [data-estado="ok"]`); // sem esperar salvar: toques rápidos, como na bancada
  }
  await mec.waitForFunction(() => ![...document.querySelectorAll('[data-item] .ck-head')].some(h => h.textContent.includes('A verificar')), { timeout: 30000 });
  const tc0 = await txt(mec);
  ok(!tc0.includes('Outra pessoa alterou') && !tc0.includes('Falha ao salvar'), 'Itens marcados em sequência rápida salvam sem conflito');
  const ckSalvo = (await listar('checklists')).find(c => Object.values(c.itens || {}).length && ids.every(i => c.itens[i]?.estado === 'ok'));
  ok(!!ckSalvo, 'Todos os itens gravados na base');
  await clicar(mec, 'Concluir checklist');
  await mec.waitForSelector('#km', { timeout: 20000 });
  await preencher(mec, '#km', '81000');
  await clicar(mec, 'Finalizar OS');
  await ate(mec, 'Escolha o intervalo conforme o óleo aplicado');
  await tocar(mec, '[data-intervalo="10000"]');
  await clicar(mec, 'Cliente aceitou', '[data-adicional="militec"]');
  await preencher(mec, '[aria-label="Valor de Militec/Nano no motor"]', '89');
  await clicar(mec, 'Ofereci, recusou', '[data-adicional="aditivoRadiador"]');
  await foto(mec, '03-execucao');
  await clicar(mec, 'Finalizar OS');
  await ate(mec, 'Concluída');
  const fim = (await listar('orders')).find(o => o.numeroOrdem === 7006);
  ok(fim.status === 'concluido' && fim.km === '81000' && /^\d{2}\/\d{2}\/\d{4}, /.test(fim.fim), 'Finalização grava status, km e fim no formato do sistema atual');
  ok(fim.valorUpsell === 89 && fim.valorTotal === 389 && fim.fezUpsell === true && fim.quantidadeItensUpsell === 1, 'Upsell e total corretos para comissão/faturamento do sistema atual');
  ok(fim.upsells?.militec?.aceito === 'sim' && fim.upsells?.aditivo?.aceito === 'nao', 'Ofertas aceitas e recusadas no mapa `upsells`');
  ok(!!fim.plataforma?.assistencias?.[0]?.fim, 'Ajuda encerra sozinha quando a OS é concluída');
  ok(!!fim.plataforma?.checklistId && (await listar('checklists')).some(c => c.id === fim.plataforma.checklistId && c.status === 'concluido'), 'Checklist concluído salvo e ligado à OS');
  const mp = (await listar('manutencoes')).find(m => m.osOrigemId === fim.plataforma && false) || (await listar('manutencoes')).find(m => m.servicoKey === 'oleoMotor');
  ok(mp && mp.kmPrevisto === 91000 && !!mp.dataPrevista, 'Próxima troca: 91.000 km e data prevista');
  const meses = (Date.parse(mp.dataPrevista) - Date.now()) / (30.4 * 864e5);
  ok(meses > 4.5 && meses < 5.5, `Data prevista pelos km/mês (10 mil km a 2.000/mês ≈ 5 meses; deu ${meses.toFixed(1)})`);
  const evs = await listar('eventos');
  ok(evs.length >= 4 && evs.every(e => e.por && !e.por.startsWith('u_')), 'Histórico gravado em nome de quem fez');

  console.log('4. O sistema atual vê a OS concluída e o valor');
  await atual.reload(); await ate(atual, '7006');
  ok(errosJs.length === 0, 'Sistema atual abre sem erros de JavaScript com as OS do sistema novo');

  console.log('5. Rodízio compartilhado: almoço marcado no novo vale no atual');
  await mec.goto(NOVO + '#/operacao');
  await ate(mec, 'Sair para almoço');
  await clicar(mec, 'Sair para almoço');
  await esperar(1500);
  ok((await lerDoc('config/global')).rodizio.status.Caio === 'almoco', 'config/global.rodizio.status.Caio = almoco');

  console.log('6. Link do relatório para o cliente (sem login)');
  await vend.goto(NOVO + `#/os/${fim.id}?aba=relatorio`);
  await ate(vend, 'OS #7006');
  await vend.evaluate(() => [...document.querySelectorAll('button, [role=tab]')].find(x => x.textContent.trim() === 'Relatório do cliente')?.click());
  const auto = (await listar('compartilhamentos')).filter(x => x.osId === fim.id);
  ok(auto.length === 1 && Math.round((Date.parse(auto[0].expiraEm) - Date.now()) / 864e5) === 180, 'Link do cliente criado sozinho na finalização (180 dias)');
  await ate(vend, 'Gerar novo link');
  const sh = auto[0];
  ok(!!(await lerDoc(`relatorios/${sh.token}`))?.relatorio, 'Relatório público gravado pelo token');
  const cliente = await nova();
  await cliente.goto(NOVO + `#/r/${sh.token}`);
  await ate(cliente, 'ABC-1234');
  const tc = await txt(cliente);
  ok(!tc.includes('99999-1111') && !tc.includes('300') , 'Cliente vê o relatório sem telefone nem valores');
  const relDoc = (await lerDoc(`relatorios/${sh.token}`)).relatorio;
  ok(relDoc.fotos?.length > 0 && relDoc.fotos.every(f => f.url.startsWith('data:image/jpeg')), 'Fotos vão dentro do relatório do cliente (abre sem login)');
  await foto(cliente, '06-relatorio-cliente');
  const aberturas = async () => (await listar('aberturasRelatorio')).filter(x => x.token === sh.token).length;
  await new Promise(r => setTimeout(r, 1500));
  ok(await aberturas() === 1, 'Abertura do link pelo cliente registrada (só token e hora)');
  await cliente.reload(); await ate(cliente, 'ABC-1234'); await new Promise(r => setTimeout(r, 1000));
  ok(await aberturas() === 1, 'Recarregar a página não conta de novo');
  await vend.goto(NOVO + `#/r/${sh.token}`); await ate(vend, 'ABC-1234'); await new Promise(r => setTimeout(r, 1000));
  ok(await aberturas() === 1, 'Equipe logada abrindo o link não conta como cliente');
  await vend.goto(NOVO + `#/os/${fim.id}?aba=relatorio`); await ate(vend, 'OS #7006');
  await vend.evaluate(() => [...document.querySelectorAll('button, [role=tab]')].find(x => x.textContent.trim() === 'Relatório do cliente')?.click());
  await ate(vend, '1 acesso(s)');
  ok(true, 'Vendedor vê que o cliente abriu o link');
  await cliente.goto(NOVO + '#/r/7006'); await ate(cliente, 'Este link não está disponível');
  const relAtual = await lerDoc(`relatorios/${sh.token}`);
  await gravarDoc(`relatorios/${sh.token}`, { ...relAtual, expiraEm: new Date(Date.now() - 864e5).toISOString() });
  await cliente.goto('about:blank'); await cliente.goto(NOVO + `#/r/${sh.token}`); await ate(cliente, 'Seu link expirou');
  ok((await txt(cliente)).includes('troca de óleo está pendente') && !(await txt(cliente)).includes('Itens inspecionados'), 'Link vencido chama para a troca e não mostra o relatório');
  ok(await cliente.evaluate(() => [...document.querySelectorAll('a')].some(x => x.href.startsWith('https://wa.me/5541999706481?text='))), 'Botão do WhatsApp da Master Óleo com a mensagem pronta');
  ok(true, 'Número da OS na URL não abre nada');

  console.log('6b. Direção adiciona uma pessoa pelo sistema novo');
  const dir = await nova();
  await entrarNovo(dir, 'dir@teste.dev');
  await dir.goto(NOVO + '#/admin'); await dir.waitForSelector('[role=tab]');
  await dir.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Usuários').click());
  await tocar(dir, '[data-adicionar-pessoa]');
  await preencher(dir, '#np-nome', 'Novo Lubrificador Teste'); await preencher(dir, '#np-email', 'novo.lub@teste.dev');
  await preencher(dir, '#np-legado', 'Novato');
  await clicar(dir, 'Criar acesso', '.sheet-foot');
  await dir.waitForSelector('[data-entregue-senha]', { timeout: 20000 });
  const senhaNova = await dir.$eval('[data-entregue-senha]', e => e.textContent.trim());
  const contaNova = (await listar('usuarios')).find(x => x.email === 'novo.lub@teste.dev');
  ok(contaNova?.perfil === 'mecanico' && contaNova.ativo === true && contaNova.trocarSenha === true && contaNova.nomeLegado === 'Novato', 'Conta criada com perfil mecânico, nome no sistema atual e troca de senha obrigatória');
  ok((await txt(dir)).includes('Administração') && !(await dir.$('#login-email')), 'Quem criou continua logado');
  await ate(dir, 'Novo Lubrificador Teste');
  await clicar(dir, 'Adicionar pessoa');
  await preencher(dir, '#np-nome', 'Repetido'); await preencher(dir, '#np-email', 'novo.lub@teste.dev');
  await clicar(dir, 'Criar acesso', '.sheet-foot');
  await ate(dir, 'Já existe uma conta com este e-mail');
  ok(true, 'E-mail repetido é recusado com mensagem clara');
  const novato = await nova();
  await novato.goto(NOVO + '#/login'); await novato.waitForSelector('#login-email');
  await preencher(novato, '#login-email', 'novo.lub@teste.dev'); await preencher(novato, '#login-senha', senhaNova); await clicar(novato, 'Entrar');
  await ate(novato, 'Crie a sua senha');
  ok(true, 'A pessoa entra com a senha provisória e o sistema pede a senha dela');
  await dir.goto(NOVO + '#/admin'); await dir.waitForSelector('[role=tab]');
  await dir.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim() === 'Usuários').click());
  await tocar(dir, '[data-adicionar-pessoa]');
  await preencher(dir, '#np-nome', 'Beatriz Vendas'); await preencher(dir, '#np-email', 'bia@teste.dev'); await preencher(dir, '#np-role', 'vendedor');
  await clicar(dir, 'Criar acesso', '.sheet-foot');
  await dir.waitForSelector('[data-entregue-senha]', { timeout: 20000 });
  await atual.goto('about:blank'); await atual.goto(ATUAL); await ate(atual, '7006');
  await atual.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.includes('Nova Ordem')).click());
  await atual.waitForSelector('select[name="vendedor"]');
  await atual.waitForFunction(() => [...document.querySelectorAll('select[name="vendedor"] option')].some(o => o.value === 'Beatriz'), { timeout: 15000 });
  ok(true, 'Vendedor novo aparece na lista de vendedores do sistema atual (pelo primeiro nome)');
  await dir.goto(NOVO + '#/admin'); await dir.waitForSelector('[role=tab]');
  await dir.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(x => x.textContent.trim().startsWith('Links')).click());
  const antesRel = JSON.stringify((await lerDoc(`relatorios/${sh.token}`)).relatorio.servicos);
  await tocar(dir, '[data-marcar-resolvidos]'); await esperar(2500);
  ok(JSON.stringify((await lerDoc(`relatorios/${sh.token}`)).relatorio.servicos) === antesRel, 'Atualizar relatórios já enviados roda sem mexer no resto do relatório');

  console.log('6c. Editar OS: vendedor corrige a OS aberta; direção corrige lubrificador e horário da concluída');
  const statusAntes = (await lerDoc('orders/legado2')).status;
  await vend.goto(NOVO + '#/os/legado2'); await tocar(vend, '[data-editar-os]');
  await preencher(vend, '#eo-nome', 'Outro Cliente Corrigido'); await preencher(vend, '#eo-telefone', '(41) 98888-2222');
  await preencher(vend, '#eo-placa', 'XYZ9A89'); await preencher(vend, '#eo-oleoMotor-marca', 'Shell 5W30');
  await tocar(vend, '[data-salvar-edicao]'); await ate(vend, 'atualizada');
  const ed = await lerDoc('orders/legado2');
  ok(ed.cliente === 'Outro Cliente Corrigido' && ed.tel === '(41) 98888-2222' && ed.placa === 'XYZ9A89' && ed.oleoMarca === 'Shell 5W30', 'Correção gravada na OS no formato do sistema atual (cliente, telefone, placa, marca do óleo)');
  ok(ed.status === statusAntes && ed.numeroOrdem === 7005 && ed.vendedor === 'Faust' && ed.valorInicial === '250.00', 'O resto da OS não muda');
  const l1 = await lerDoc('orders/legado1');
  ok(l1.placa === 'ABC-1234' && l1.cliente === 'Cliente Legado', 'Outras OS não mudam');
  ok((await listar('eventos')).some(e => e.tipo === 'os.editada' && /cliente.*placa/.test(e.resumo)), 'Edição fica no histórico');
  await atual.reload(); await ate(atual, 'Outro Cliente Corrigido');
  ok(true, 'Sistema atual mostra a correção');
  await vend.goto(NOVO + `#/os/${doc.id}`); await ate(vend, 'OS #7006');
  ok(!(await vend.$('[data-editar-os]')), 'Vendedor não edita OS concluída');
  await dir.goto(NOVO + `#/os/${doc.id}`); await tocar(dir, '[data-editar-os]');
  const joiId = (await listar('usuarios')).find(x => x.email === 'joi@teste.dev').id;
  await preencher(dir, '#eo-mecanicoId', joiId);
  const iniAntes = (await lerDoc(`orders/${doc.id}`)).plataforma.iniciadaEm;
  const novoIni = new Date(Date.parse(iniAntes) - 10 * 60e3);
  const campoIni = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(novoIni).replace(' ', 'T');
  await preencher(dir, '#eo-inicio', campoIni);
  await tocar(dir, '[data-salvar-edicao]'); await ate(dir, 'atualizada');
  const conc = await lerDoc(`orders/${doc.id}`);
  ok(conc.lubrificador === 'Joilson' && conc.plataforma.mecanicoId === joiId, 'Lubrificador corrigido (nome no sistema atual + conta)');
  ok(conc.inicio.includes(campoIni.slice(11) + ':00') && conc.plataforma.iniciadaEm === novoIni.toISOString().slice(0, 16) + ':00.000Z' && conc.status === 'concluido', 'Horário de início corrigido (sistema atual e sistema novo)');

  console.log('6d. Upsell: direção edita e zera; liderança vê com o fator de ajuste (config/global.fatorAjuste = 100%)');
  const vendaAntes = (await lerDoc(`orders/${doc.id}`)).valorTotal;
  await dir.goto(NOVO + `#/os/${doc.id}`); await tocar(dir, '[data-ajustar-upsell]');
  await preencher(dir, '#up-valor', '50'); await tocar(dir, '[data-salvar-upsell]'); await ate(dir, 'atualizado');
  let up = await lerDoc(`orders/${doc.id}`);
  ok(up.valorUpsell === 50 && up.fezUpsell === true && up.valorTotal === vendaAntes && up.status === 'concluido', 'Upsell editado grava valorUpsell no sistema atual; faturamento da OS não muda');
  const lid = await nova(); await entrarNovo(lid, 'lid@teste.dev');
  await lid.goto(NOVO + '#/lideranca'); await clicar(lid, 'Volumetria'); await esperar(300); await clicar(lid, 'Hoje', '[data-volumetria]'); await esperar(300);
  const tLid = await lid.$eval('[data-volumetria]', e => e.innerText);
  ok(/R\$\s100,00/.test(tLid) && !/R\$\s50,00/.test(tLid), 'Liderança vê o upsell com o fator (R$ 100,00 para R$ 50,00 real), sem aviso');
  ok(!/fator|Só você vê/i.test(tLid), 'Liderança não vê menção ao fator');
  await lid.$eval('[data-vol-tabela] tbody tr', e => e.click()); await esperar(300);
  ok(!(await lid.$('[data-zerar-upsell]')) && !(await lid.$('[data-editar-upsell]')), 'Liderança não edita nem zera upsell');
  await dir.goto(NOVO + '#/lideranca'); await clicar(dir, 'Volumetria'); await esperar(300); await clicar(dir, 'Hoje', '[data-volumetria]'); await esperar(300);
  ok(/R\$\s50,00/.test(await dir.$eval('[data-volumetria]', e => e.innerText)), 'Direção vê o upsell real (R$ 50,00)');
  ok(/Com fator \(\+100%\): R\$\s100,00/.test(await dir.$eval('[data-volumetria]', e => e.innerText)), 'Direção vê também o valor com fator (R$ 100,00)');
  await preencher(dir, '[data-vol-fator]', 'fator'); await esperar(300);
  ok(/R\$\s100,00/.test(await dir.$eval('[data-vol-tabela]', e => e.innerText)), 'Direção troca para "com fator" e vê o mesmo número da liderança');
  await preencher(dir, '[data-vol-fator]', 'real'); await esperar(300);
  await dir.$eval('[data-vol-tabela] tbody tr', e => e.click()); await tocar(dir, '[data-zerar-upsell]'); await tocar(dir, '[data-confirmar-zerar]'); await ate(dir, 'zerado');
  up = await lerDoc(`orders/${doc.id}`);
  ok(up.valorUpsell === 0 && up.fezUpsell === false && up.valorTotal === vendaAntes, 'Zerar grava fezUpsell=false e valorUpsell=0, como o sistema atual');
  ok((await listar('eventos')).some(e => e.tipo === 'os.upsell_zerado' && !/R\$/.test(e.resumo)), 'Ajuste fica no histórico (sem valores no resumo)');

  console.log('6e. Meta de itens: liderança muda a meta da loja e divide entre os mecânicos');
  const mesBR = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit' }).format(new Date());
  await lid.goto(NOVO + '#/lideranca/itens'); await lid.waitForSelector('[data-tabela-meta-loja]');
  await preencher(lid, '[data-meta-loja="aditivo"]', '12'); await esperar(200);
  await clicar(lid, 'Por mecânico', '[data-meta-itens]'); await esperar(200); await tocar(lid, '[data-dividir-igual]'); await esperar(200);
  await tocar(lid, '[data-salvar-meta-itens]'); await ate(lid, 'Salva por');
  const mi = await lerDoc(`metas/itens_${mesBR}`);
  ok(mi?.tipo === 'itens_mes' && mi.loja.aditivo === 12 && Object.values(mi.porMecanico).reduce((a, c) => a + (c.aditivo || 0), 0) === 12, 'Liderança grava a meta (coleção metas, tipo itens_mes) e a divisão fecha na meta da loja');
  await dir.goto(NOVO + '#/metas'); await esperar(500);
  ok(!(await dir.$eval('body', e => e.innerText)).includes('itens_'), 'A meta de itens não aparece misturada nas metas do Playbook');

  console.log('7. Segurança');
  const vAnt = await nova();
  await vAnt.goto(ATUAL); await vAnt.waitForSelector('#login-email');
  ok(!!(await vAnt.$('[data-sistema-desativado]')), 'Sistema antigo avisa que foi desativado, com o endereço do novo');
  await preencher(vAnt, '#login-email', 'vend@teste.dev'); await preencher(vAnt, '#login-senha', 'tigre-azul-77');
  await vAnt.evaluate(() => [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Entrar').click());
  await ate(vAnt, 'Este sistema foi desativado. Use o sistema novo');
  ok(!!(await vAnt.$('#login-email')) && !(await txt(vAnt)).includes('Nova Ordem'), 'Vendedor não entra no sistema antigo (volta para o login com o aviso)');
  let barrado = false;
  for (let i = 0; i < 20 && !barrado; i++) { barrado = (await listar('acessos')).some(a => a.resultado === 'sistema_antigo' && a.email === 'vend@teste.dev'); if (!barrado) await esperar(250); }
  ok(barrado, 'Tentativa fica no registro de acessos');
  const anon = await nova();
  await anon.goto(NOVO + '#/login'); await anon.waitForSelector('#login-email');
  const leitura = await fetch(`${FS}/orders`).then(r => r.status);
  ok(leitura === 403, 'Sem login, a base de OS não abre (403)');
  ok(reais.length === 0, `Nenhuma chamada ao Firebase real${reais.length ? ': ' + reais.slice(0, 3).join(', ') : ''}`);
  ok(errosJs.length === 0, `Sem erros de JavaScript${errosJs.length ? ': ' + errosJs.slice(0, 3).join(' | ') : ''}`);
  console.log('\nTudo certo.');
} catch (e) {
  console.error('\n' + e.message);
  process.exitCode = 1;
} finally {
  await b.close();
}
