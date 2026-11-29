/**
 * MemoryBox → Google Calendar
 *
 * Copia os serviços da Agenda da app para um calendário "MemoryBox" na conta Google
 * e mantém-no atualizado (a cada 5 minutos, e logo que a app guarda um serviço). Só de leitura: o que se mudar no
 * calendário NÃO volta para a app e é substituído na atualização seguinte.
 *
 * Primeira vez: escolhe a função "instalar" e carrega em Executar.
 */

const PROJECT_ID = 'memorybox-7c993';
const API_KEY = 'AIzaSyDKHvW6L-Pp-fUE9c6YwazAe1p_B6WD7gE';   // chave pública da app (a mesma do index.html)
const NOME_CALENDARIO = 'MemoryBox';
const MINUTOS = 5;
const INCLUIR_ORCAMENTOS = true;   // orçamentos com data aparecem como "❓ Orçamento"
const DURACAO_PADRAO = 4;          // horas, quando o serviço tem hora mas não tem duração

// ═════════════════════════ INSTALAR ═════════════════════════

function instalar() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizar').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('sincronizar').timeBased().everyMinutes(MINUTOS).create();
  const r = sincronizar();
  Logger.log('Pronto! Calendário "%s" criado/atualizado: %s eventos. Atualiza sozinho a cada %s min.', NOME_CALENDARIO, r.total, MINUTOS);
}

function parar() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'sincronizar').forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Atualização automática parada.');
}

// Chamado pela app ("Sincronizar agora" e depois de guardar um serviço).
// Implementado como Aplicação Web: executa como a dona, acesso "Qualquer pessoa".
// Só faz a sincronização — não recebe nem devolve dados.
function doGet() {
  let total = 0;
  try { total = sincronizar().total; } catch (e) { return ContentService.createTextOutput('erro'); }
  return ContentService.createTextOutput('ok ' + total);
}

// ═════════════════════════ SINCRONIZAR ═════════════════════════

function sincronizar() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return { total: 0 };
  try {
    const cal = calendario_();
    const servicos = listar_('memorybox/v1/servicos').filter(s => s.data && /^\d{4}-\d{2}-\d{2}$/.test(s.data));
    const querer = {};
    servicos.forEach(s => {
      const estado = s.estado || 'confirmado';
      if (estado === 'cancelado' || s.tipo === 'venda') return;   // vendas de impressões não vão para o calendário
      if (estado === 'orcamento' && (!INCLUIR_ORCAMENTOS || s.orcFase === 'recusado')) return;
      querer[s.id] = s;
    });

    // eventos já criados por este script (marcados com mbId)
    const ini = new Date(2020, 0, 1), fim = new Date(2040, 0, 1);
    const existentes = {};
    cal.getEvents(ini, fim).forEach(ev => {
      const id = ev.getTag('mbId');
      if (!id) return;
      if (existentes[id]) { ev.deleteEvent(); return; }   // duplicado
      existentes[id] = ev;
    });

    let criados = 0, mudados = 0, apagados = 0;
    Object.keys(existentes).forEach(id => {
      if (!querer[id]) { existentes[id].deleteEvent(); apagados++; }
    });
    Object.keys(querer).forEach(id => {
      const s = querer[id], h = assinatura_(s), ev = existentes[id];
      if (ev && ev.getTag('mbHash') === h) return;
      if (ev) { ev.deleteEvent(); mudados++; } else criados++;
      criar_(cal, s, h);
    });
    if (criados || mudados || apagados) Logger.log('Criados %s · alterados %s · apagados %s', criados, mudados, apagados);
    return { total: Object.keys(querer).length };
  } finally {
    lock.releaseLock();
  }
}

function calendario_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('CAL_ID');
  let cal = id && CalendarApp.getCalendarById(id);
  if (!cal) cal = CalendarApp.getCalendarsByName(NOME_CALENDARIO)[0];
  if (!cal) cal = CalendarApp.createCalendar(NOME_CALENDARIO, { color: CalendarApp.Color.PINK, timeZone: 'Europe/Lisbon' });
  props.setProperty('CAL_ID', cal.getId());
  return cal;
}

function assinatura_(s) {
  const campos = [s.data, s.hora, s.duracao, s.evento, s.localidade, s.telefone, s.fotos, s.recebido, s.obs, s.estado, s.orcFase];
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(campos)));
}

function criar_(cal, s, h) {
  const orc = (s.estado || 'confirmado') === 'orcamento';
  const titulo = (orc ? '❓ Orçamento: ' : '📸 ') + (s.evento || 'Evento');
  const eur = v => (Number(v) || 0).toFixed(2).replace('.', ',') + ' €';
  const desc = [
    s.telefone && 'Tel: ' + s.telefone,
    Number(s.fotos) && Number(s.fotos) + ' fotos',
    Number(s.recebido) && 'Valor: ' + eur(s.recebido),
    s.obs,
    '— Criado pela app MemoryBox. Para alterar, muda na app.'
  ].filter(Boolean).join('\n');
  const opc = { description: desc, location: s.localidade || '' };
  const [a, m, d] = s.data.split('-').map(Number);
  let ev;
  if (s.hora && /^\d{1,2}:\d{2}$/.test(s.hora)) {
    const [hh, mm] = s.hora.split(':').map(Number);
    const inicio = new Date(a, m - 1, d, hh, mm);
    const dur = Number(String(s.duracao || '').replace(',', '.')) || DURACAO_PADRAO;
    ev = cal.createEvent(titulo, inicio, new Date(inicio.getTime() + dur * 3600000), opc);
  } else {
    ev = cal.createAllDayEvent(titulo, new Date(a, m - 1, d), opc);
  }
  ev.setTag('mbId', s.id);
  ev.setTag('mbHash', h);
}

// ═════════════════════════ LER DO FIREBASE ═════════════════════════

const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

// Autorização: primeiro como dona do projeto (Google Cloud); se não der, entra no
// Firebase com a conta Google (e aí aplicam-se as regras do Firestore).
function cabecalhos_() {
  const modo = CacheService.getScriptCache().get('AUTH_MODE');
  if (modo === 'firebase') return { Authorization: 'Bearer ' + tokenFirebase_() };
  return { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Goog-User-Project': PROJECT_ID };
}

function tokenFirebase_() {
  const cache = CacheService.getScriptCache();
  const t = cache.get('FB_ID_TOKEN');
  if (t) return t;
  const r = UrlFetchApp.fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=' + API_KEY, {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    payload: JSON.stringify({
      postBody: 'access_token=' + ScriptApp.getOAuthToken() + '&providerId=google.com',
      requestUri: 'http://localhost', returnSecureToken: true, returnIdpCredential: false
    })
  });
  if (r.getResponseCode() !== 200) throw new Error('Não foi possível entrar no Firebase: ' + r.getContentText().slice(0, 300));
  const id = JSON.parse(r.getContentText()).idToken;
  cache.put('FB_ID_TOKEN', id, 50 * 60);
  return id;
}

function pedir_(url) {
  let r = UrlFetchApp.fetch(url, { headers: cabecalhos_(), muteHttpExceptions: true });
  const code = r.getResponseCode();
  if ((code === 401 || code === 403) && CacheService.getScriptCache().get('AUTH_MODE') !== 'firebase') {
    CacheService.getScriptCache().put('AUTH_MODE', 'firebase', 6 * 3600);
    r = UrlFetchApp.fetch(url, { headers: cabecalhos_(), muteHttpExceptions: true });
  }
  if (r.getResponseCode() !== 200) throw new Error('Erro a ler o Firebase (' + r.getResponseCode() + '): ' + r.getContentText().slice(0, 300));
  return JSON.parse(r.getContentText());
}

function listar_(caminho) {
  const out = [];
  let token = '';
  do {
    const j = pedir_(`${BASE}/${caminho}?pageSize=300${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
    (j.documents || []).forEach(d => out.push(valorObj_(d.fields || {})));
    token = j.nextPageToken || '';
  } while (token);
  return out;
}

function valor_(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return valorObj_(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(valor_);
  return null;
}
function valorObj_(f) { const o = {}; Object.keys(f).forEach(k => o[k] = valor_(f[k])); return o; }

// ═════════════════════════ GOOGLE SHEETS (cópia automática) ═════════════════════════
// Copia tudo para uma folha de cálculo (só leitura: mudar a folha não muda a app).
// Primeira vez: escolher "instalarSheets" e Executar. Depois atualiza-se sozinha a cada hora.
const EMAIL_PARTILHA = '';   // emails (separados por vírgulas) com quem partilhar a folha (só na cópia instalada no Apps Script, não no GitHub)

function instalarSheets() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'exportarSheets').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('exportarSheets').timeBased().everyHours(1).create();
  const url = exportarSheets();
  Logger.log('Pronto! Folha: ' + url + ' — atualiza-se sozinha a cada hora.');
}

function folha_() {
  const props = PropertiesService.getScriptProperties();
  let id = props.getProperty('SHEET_ID'), ss = null;
  if (id) { try { ss = SpreadsheetApp.openById(id); } catch (e) { ss = null; } }
  if (!ss) {
    ss = SpreadsheetApp.create('MemoryBox — dados (atualiza sozinha)');
    props.setProperty('SHEET_ID', ss.getId());
  }
  // partilha com quem estiver na lista (só acrescenta quem ainda não tem acesso)
  const ja = ss.getEditors().map(u => u.getEmail().toLowerCase());
  EMAIL_PARTILHA.split(',').map(e => e.trim()).filter(e => e && !ja.includes(e.toLowerCase())).forEach(e => { try { ss.addEditor(e); } catch (err) { Logger.log('Não consegui partilhar com ' + e + ': ' + err); } });
  return ss;
}

function escrever_(ss, nome, cab, linhas, larg) {
  let sh = ss.getSheetByName(nome) || ss.insertSheet(nome);
  sh.clear();
  const dados = [cab, ...linhas];
  sh.getRange(1, 1, dados.length, cab.length).setValues(dados.map(l => cab.map((_, i) => l[i] == null ? '' : l[i])));
  sh.getRange(1, 1, 1, cab.length).setFontWeight('bold').setBackground('#2b1d33').setFontColor('#ffffff');
  sh.setFrozenRows(1);
  (larg || []).forEach((w, i) => w && sh.setColumnWidth(i + 1, w));
  return sh;
}

function exportarSheets() {
  const n = v => Number(v) || 0, r2 = v => Math.round(v * 100) / 100;
  const doc = pedir_(BASE + '/memorybox/v1'), cfg = valorObj_(doc.fields || {}).config || {};
  const P = cfg.pessoas || ['Joana', 'Eliana'];
  const servicos = listar_('memorybox/v1/servicos').sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')));
  const compras = listar_('memorybox/v1/compras').sort((a, b) => String(a.data || '').localeCompare(String(b.data || '')));
  const hoje = Utilities.formatDate(new Date(), 'Europe/Lisbon', 'yyyy-MM-dd');
  const dataPT = d => d ? String(d).split('-').reverse().join('/') : '';
  const ESTADO = s => { const e = s.estado || 'confirmado'; if (e === 'orcamento') return s.orcFase === 'pedido' ? 'Pedido de orçamento' : 'Orçamento enviado'; if (e === 'cancelado') return s.orcFase === 'recusado' ? 'Recusado' : 'Cancelado'; return s.tipo === 'venda' ? 'Venda de impressões' : 'Confirmado'; };
  const conta = s => (s.estado || 'confirmado') === 'confirmado';
  const pagoDe = s => (s.pagamentos || []).length ? s.pagamentos.reduce((a, x) => a + n(x.valor), 0) : n(s.pago);
  const ss = folha_();

  // Serviços
  escrever_(ss, 'Serviços', ['Data', 'Hora', 'Estado', 'Evento', 'Cliente', 'Telefone', 'Local', 'Tamanho', 'Nº fotos', 'Valor (€)', 'Já recebido (€)', 'Falta receber (€)', 'Deslocação (€)', 'Km (ida)', 'Opção escolhida', 'Observação'],
    servicos.map(s => [dataPT(s.data), s.hora || '', ESTADO(s), s.evento || '', s.cliente || '', s.telefone || '', s.localidade || '', s.tamanho || '', n(s.fotos), r2(n(s.recebido)),
      conta(s) ? r2(pagoDe(s)) : 0, conta(s) ? r2(Math.max(0, n(s.recebido) - pagoDe(s))) : 0, r2(n(s.custoDesloc)), n(s.km), s.opcaoNome || '', s.obs || '']),
    [90, 55, 140, 200, 140, 110, 110, 70, 70, 80, 100, 100, 95, 70, 160, 220]);

  // Pagamentos (com a divisão)
  const pags = [];
  servicos.filter(conta).forEach(s => {
    if ((s.pagamentos || []).length) s.pagamentos.forEach(x => pags.push([dataPT(x.data || s.data), s.evento || '', r2(n(x.valor)), r2(n(x.p1)), r2(n(x.p2)), r2(n(x.inv)), r2(n(x.fundo))]));
    else if (n(s.pago)) { const ab = Math.min(n(s.abater), n(s.pago)), meio = r2((n(s.pago) - ab) / 2); pags.push([dataPT(s.data), s.evento || '', r2(n(s.pago)), meio, meio, r2(ab), '']); }
  });
  escrever_(ss, 'Pagamentos', ['Data', 'Serviço', 'Valor (€)', P[0] + ' (€)', P[1] + ' (€)', 'Investimento (€)', 'Fundo de maneio (€)'], pags, [90, 220, 90, 90, 90, 110, 130]);

  // Compras e rolos
  const compRows = compras.map(c => c.tipo === 'Fotos gastas'
    ? [dataPT(c.data), 'Fotos gastas', c.descricao || '', c.tamanho || '', '', '', -n(c.fotos), 0, 0, 0, c.obs || '']
    : [dataPT(c.data), c.tipo || '', c.descricao || '', c.tipo === 'Rolo' ? (c.tamanho || '') : '', c.tipo === 'Rolo' ? n(c.quantidade) : '', c.tipo === 'Rolo' ? n(c.fotosRolo) : '',
       c.tipo === 'Rolo' ? n(c.quantidade) * n(c.fotosRolo) : '', r2(n(c.total)), r2(n(c.p1)), r2(n(c.p2)), c.obs || '']);
  (cfg.rolos || []).filter(r => n(r.iniciais)).forEach(r => compRows.unshift(['(já tinham)', 'Rolo', r.nome || '', r.tamanho || '', n(r.iniciais), n(r.fotos), n(r.iniciais) * n(r.fotos), r2(n(r.preco)), '', '', 'Rolos de antes da app']));
  escrever_(ss, 'Compras e rolos', ['Data', 'Tipo', 'Descrição', 'Tamanho', 'Nº rolos', 'Fotos/rolo', 'Fotos', 'Total (€)', P[0] + ' (€)', P[1] + ' (€)', 'Observação'], compRows, [90, 100, 200, 70, 70, 75, 70, 80, 80, 80, 200]);

  // Resumo
  const conf = servicos.filter(conta), recebido = conf.reduce((a, s) => a + pagoDe(s), 0), porReceber = conf.reduce((a, s) => a + Math.max(0, n(s.recebido) - pagoDe(s)), 0);
  const investimento = (cfg.investimento || []).reduce((a, i) => a + n(i.valor), 0), totCompras = compras.reduce((a, c) => a + n(c.total), 0);
  const desl = conf.filter(s => s.data && s.data <= hoje).reduce((a, s) => a + n(s.custoDesloc), 0);
  const soma = k => pags.reduce((a, l) => a + (Number(l[k]) || 0), 0);
  const res = [
    ['Atualizado em', Utilities.formatDate(new Date(), 'Europe/Lisbon', 'dd/MM/yyyy HH:mm')],
    ['', ''],
    ['Já recebido (€)', r2(recebido)], ['Ainda por receber (€)', r2(porReceber)],
    ['Investimento inicial (€)', r2(investimento)], ['Compras (€)', r2(totCompras)], ['Deslocações já feitas (€)', r2(desl)],
    ['Lucro = recebido − gastos (€)', r2(recebido - investimento - totCompras - desl)],
    ['', ''],
    ['Para o investimento (€)', r2(soma(5))], ['Fundo de maneio (€)', r2(soma(6))], [P[0] + ' (€)', r2(soma(3))], [P[1] + ' (€)', r2(soma(4))],
    ['', ''],
    ['Serviços confirmados', conf.filter(s => s.tipo !== 'venda').length], ['Vendas de impressões', conf.filter(s => s.tipo === 'venda').length],
    ['Orçamentos em aberto', servicos.filter(s => s.estado === 'orcamento').length],
    ['', ''], ['Esta folha é só uma cópia: as alterações fazem-se na app.', '']];
  const sh = escrever_(ss, 'Resumo', ['MemoryBox', ''], res, [240, 140]);
  ss.setActiveSheet(sh); ss.moveActiveSheet(1);
  const f1 = ss.getSheetByName('Folha1') || ss.getSheetByName('Sheet1'); if (f1 && ss.getSheets().length > 1) ss.deleteSheet(f1);
  return ss.getUrl();
}
