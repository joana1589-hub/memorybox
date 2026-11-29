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
