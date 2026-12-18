// Cliente da Sefin Nacional (API REST da NFS-e Nacional) com mTLS.
//
// Endpoints (manual de contribuintes — Emissor Público, v1.2):
//   POST /nfse                          emissão síncrona a partir da DPS
//   GET  /nfse/{chaveAcesso}            consulta da NFS-e
//   GET  /dps/{id}   |  HEAD /dps/{id}  chave da NFS-e a partir do Id da DPS / existência
//   POST /nfse/{chaveAcesso}/eventos    registro de evento (ex.: cancelamento)
//   GET  /parametros_municipais/{cMun}/{cServ}   alíquotas/regimes antes de montar a DPS
//
// Formato de envio confirmado por integradores em produção restrita:
//   corpo JSON { "dpsXmlGZipB64": "<DPS assinada, gzip, base64>" }
//   resposta: chaveAcesso, nfseXmlGZipB64 (gzip+base64) e, em erro, erros[{Codigo,Descricao,Complemento}]
//
// NÃO confirmado em documentação oficial acessível: o nome do campo do corpo do
// evento (usamos pedidoRegistroEventoXmlGZipB64) — por isso o cancelamento está
// marcado como rascunho no README.

const axios = require('axios');
const zlib = require('zlib');
const config = require('./config.cjs');
const storage = require('./storage.cjs');
const { criarHttpsAgent, chaveDeCache } = require('./certificado.cjs');

const clientes = new Map(); // um cliente (e um certificado) por prestador/ambiente

function client(ctx = config) {
  const ehHttps = ctx.sefin.baseUrl.startsWith('https://');
  const k = `${ctx.sefin.baseUrl}|${ehHttps ? chaveDeCache(ctx) : ''}`;
  let c = clientes.get(k);
  if (!c) {
    c = axios.create({
      baseURL: ctx.sefin.baseUrl,
      httpsAgent: ehHttps ? criarHttpsAgent(ctx) : undefined,
      // Sem proxy: HTTPS_PROXY do sistema quebra o mTLS (HPE_INVALID_CONSTANT).
      proxy: false,
      timeout: 45_000,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      validateStatus: () => true, // tratamos o status manualmente
    });
    // Registro (sem corpo/segredos) de cada chamada, com tempo — diagnóstico de respostas que não chegam.
    c.interceptors.request.use((cfg) => {
      cfg.meta = { t: Date.now() };
      cfg.signal = AbortSignal.timeout(50_000); // limite duro: nunca esperar para sempre
      storage.log(`Sefin → ${String(cfg.method).toUpperCase()} ${cfg.baseURL}${cfg.url}`);
      return cfg;
    });
    c.interceptors.response.use(
      (r) => { storage.log(`Sefin ← ${r.status} em ${Date.now() - r.config.meta.t} ms (${r.config.method} ${r.config.url.slice(0, 60)})`); return r; },
      (e) => { storage.log(`Sefin ✖ ${e.code || ''} ${e.message} em ${e.config?.meta ? Date.now() - e.config.meta.t : '?'} ms (${e.config?.method} ${(e.config?.url || '').slice(0, 60)})`); return Promise.reject(e); },
    );
    clientes.set(k, c);
  }
  return c;
}

const gzipB64 = (texto) => zlib.gzipSync(Buffer.from(texto, 'utf-8')).toString('base64');
const gunzipB64 = (b64) => zlib.gunzipSync(Buffer.from(b64, 'base64')).toString('utf-8');

const pick = (obj, ...nomes) => {
  for (const n of nomes) if (obj && obj[n] !== undefined) return obj[n];
  return undefined;
};

/** Normaliza erros da Sefin (PascalCase ou camelCase). */
function lerErros(dados) {
  const lista = pick(dados, 'erros', 'Erros');
  if (!Array.isArray(lista)) return [];
  return lista.map((e) => ({
    codigo: pick(e, 'Codigo', 'codigo'),
    descricao: pick(e, 'Descricao', 'descricao'),
    complemento: pick(e, 'Complemento', 'complemento'),
  }));
}

/** A chave de acesso (50 dígitos) vem no corpo ou dentro de infNFSe/@Id ("NFS" + 50 dígitos). */
function extrairChave(dados, nfseXml) {
  const direta = pick(dados, 'chaveAcesso', 'ChaveAcesso');
  if (direta) return String(direta);
  const m = nfseXml && nfseXml.match(/<infNFSe[^>]*\sId="(?:NFS)?(\d{50})"/);
  return m ? m[1] : undefined;
}

function interpretarNfse(resp) {
  const dados = typeof resp.data === 'object' && resp.data !== null ? resp.data : { bruto: resp.data };
  const b64 = pick(dados, 'nfseXmlGZipB64', 'NfseXmlGZipB64');
  let nfseXml;
  if (b64) {
    try {
      nfseXml = gunzipB64(b64);
    } catch (_) {
      nfseXml = undefined;
    }
  }
  const erros = lerErros(dados);
  const autorizada = resp.status >= 200 && resp.status < 300 && Boolean(nfseXml);
  return {
    ok: autorizada,
    status: resp.status,
    chaveAcesso: autorizada ? extrairChave(dados, nfseXml) : undefined,
    nfseXml,
    erros,
    // 2xx sem XML válido NÃO prova rejeição: concilie (HEAD /dps/{id}) antes de reenviar.
    ambiguo: resp.status >= 200 && resp.status < 300 && !nfseXml,
    bruto: dados,
  };
}

async function enviarDps(dpsXmlAssinado, ctx) {
  const resp = await client(ctx).post('/nfse', { dpsXmlGZipB64: gzipB64(dpsXmlAssinado) });
  return interpretarNfse(resp);
}

async function consultarNfse(chaveAcesso, ctx) {
  const resp = await client(ctx).get(`/nfse/${chaveAcesso}`);
  return interpretarNfse(resp);
}

/** Recupera a chave a partir do Id da DPS (só para ator da nota — certificado do prestador). */
async function consultarDps(idDps, ctx) {
  const resp = await client(ctx).get(`/dps/${idDps}`);
  const dados = typeof resp.data === 'object' && resp.data !== null ? resp.data : { bruto: resp.data };
  return {
    ok: resp.status === 200,
    status: resp.status,
    chaveAcesso: pick(dados, 'chaveAcesso', 'ChaveAcesso'),
    erros: lerErros(dados),
    bruto: dados,
  };
}

/** HEAD /dps/{id}: 200 = a NFS-e dessa DPS foi gerada; 404 = não gerada. */
async function dpsFoiGerada(idDps, ctx) {
  const resp = await client(ctx).head(`/dps/${idDps}`);
  if (resp.status === 200) return true;
  if (resp.status === 404) return false;
  throw new Error(`HEAD /dps/${idDps} retornou ${resp.status}`);
}

async function parametrosMunicipais(codigoMunicipio, codigoServico, ctx) {
  const resp = await client(ctx).get(`/parametros_municipais/${codigoMunicipio}/${codigoServico}`);
  return { ok: resp.status === 200, status: resp.status, dados: resp.data };
}

/** O IIS/ASP.NET devolve uma página HTML quando a ROTA não existe (≠ resposta JSON da API). */
const ehHtml = (d) => typeof d === 'string' && /<!DOCTYPE|<html/i.test(d);

/**
 * Convênio do município. No manual v1.2 a rota é GET /parametros_municipais/{cMun}/convenio, mas
 * o host não está documentado (a Sefin devolve 404 em HTML nessa base). Tentamos os endereços
 * prováveis (ADN de parametrização e a própria Sefin) e devolvemos o que cada um respondeu.
 */
async function convenioMunicipio(codigoMunicipio, ctx) {
  const base = ctx.sefin.baseUrl;
  const adn = base.includes('producaorestrita')
    ? 'https://adn.producaorestrita.nfse.gov.br'
    : (base.includes('sefin.nfse.gov.br') ? 'https://adn.nfse.gov.br' : null);
  const urls = [];
  if (adn) {
    urls.push(`${adn}/parametrizacao/${codigoMunicipio}/convenio`);
    urls.push(`${adn}/contribuintes/parametros_municipais/${codigoMunicipio}/convenio`);
  }
  urls.push(`${base}/parametros_municipais/${codigoMunicipio}/convenio`);
  const tentativas = [];
  for (const url of urls) {
    try {
      const resp = await client({ ...ctx, sefin: { baseUrl: url.startsWith(base) ? base : new URL(url).origin } }).get(url);
      const html = ehHtml(resp.data);
      tentativas.push({ url, status: resp.status, rotaInexistente: resp.status === 404 && html, dados: html ? undefined : resp.data });
      if (resp.status === 200 || (resp.status !== 404 && !html)) break;
    } catch (err) {
      tentativas.push({ url, erro: err.message });
    }
  }
  const boa = tentativas.find((t) => t.status === 200) || tentativas.find((t) => t.status && !t.rotaInexistente);
  return { ok: boa?.status === 200, status: boa?.status ?? 404, achouRota: !!boa, dados: boa?.dados, tentativas };
}

/**
 * Distribuição de DF-e do ADN (relatório do portal): GET {adn}/DFe/{nsu}?lote=true com mTLS.
 * Devolve os documentos em que o CNPJ do certificado é prestador, tomador ou intermediário.
 * Campos da resposta (PascalCase, conforme integradores): StatusProcessamento, LoteDFe[{NSU, ChaveAcesso,
 * TipoDocumento, TipoEvento, ArquivoXml (gzip+base64), DataHoraGeracao}], Erros.
 */
async function distribuicaoDfe(nsu, ctx, { lote = true } = {}) {
  const base = ctx.adn.baseUrl;
  // Por procuração o certificado é do procurador: a inscrição consultada vai em cnpjConsulta (manual do ADN; erros E2243–E2245).
  const params = [lote ? 'lote=true' : '', ctx.procuracao ? `cnpjConsulta=${ctx.prestador.cnpj}` : ''].filter(Boolean);
  const consulta = params.length ? `?${params.join('&')}` : '';
  const resp = await client({ ...ctx, sefin: { baseUrl: base } }).get(`/DFe/${nsu}${consulta}`);
  const dados = typeof resp.data === 'object' && resp.data !== null ? resp.data : { bruto: String(resp.data).slice(0, 300) };
  const lista = pick(dados, 'LoteDFe', 'loteDFe', 'loteDfe') || [];
  const docs = (Array.isArray(lista) ? lista : []).map((d) => {
    const b64 = pick(d, 'ArquivoXml', 'arquivoXml');
    let xml;
    try { xml = b64 ? gunzipB64(b64) : undefined; } catch (_) { xml = undefined; }
    return {
      nsu: Number(pick(d, 'NSU', 'nsu')),
      chave: String(pick(d, 'ChaveAcesso', 'chaveAcesso') || ''),
      tipoDocumento: String(pick(d, 'TipoDocumento', 'tipoDocumento') || ''),
      tipoEvento: pick(d, 'TipoEvento', 'tipoEvento') || null,
      geradoEm: pick(d, 'DataHoraGeracao', 'dataHoraGeracao') || null,
      xml,
    };
  });
  return { ok: resp.status === 200, status: resp.status, statusProcessamento: String(pick(dados, 'StatusProcessamento', 'statusProcessamento') || ''), docs, erros: lerErros(dados), bruto: docs.length ? undefined : dados };
}

/** Registra um evento (ex.: cancelamento). `xmlEventoAssinado` é o pedRegEvento já assinado. */
async function registrarEvento(chaveAcesso, xmlEventoAssinado, ctx) {
  const resp = await client(ctx).post(`/nfse/${chaveAcesso}/eventos`, {
    pedidoRegistroEventoXmlGZipB64: gzipB64(xmlEventoAssinado),
  });
  const dados = typeof resp.data === 'object' && resp.data !== null ? resp.data : { bruto: resp.data };
  return { ok: resp.status >= 200 && resp.status < 300, status: resp.status, erros: lerErros(dados), bruto: dados };
}

function reiniciarCliente() {
  clientes.clear();
}

module.exports = {
  enviarDps,
  consultarNfse,
  consultarDps,
  dpsFoiGerada,
  parametrosMunicipais,
  convenioMunicipio,
  distribuicaoDfe,
  registrarEvento,
  gzipB64,
  gunzipB64,
  reiniciarCliente,
};
