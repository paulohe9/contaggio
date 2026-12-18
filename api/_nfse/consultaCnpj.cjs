// Consulta pública de CNPJ (dados cadastrais da Receita) para preencher o tomador sozinho.
// Fontes, em ordem: BrasilAPI → ReceitaWS → CNPJ.ws (pública). Todas são gratuitas e sem chave.
// CPF não tem consulta pública (dado protegido): para pessoa física o endereço é digitado/CEP.
// O município vem com o código IBGE; se a fonte não trouxer, resolvemos pelo CEP (ViaCEP) ou pelo nome (IBGE).

const axios = require('axios');
const { cnpjValido } = require('./documentos.cjs');

const URLS = {
  brasilapi: process.env.CNPJ_API_URL || 'https://brasilapi.com.br/api/cnpj/v1',
  receitaws: process.env.RECEITAWS_URL || 'https://receitaws.com.br/v1/cnpj',
  cnpjws: process.env.CNPJWS_URL || 'https://publica.cnpj.ws/cnpj',
  viacep: process.env.VIACEP_URL || 'https://viacep.com.br/ws',
  ibge: process.env.IBGE_URL || 'https://servicos.ibge.gov.br/api/v1/localidades',
};

const http = axios.create({ timeout: 9000, proxy: false, validateStatus: () => true, headers: { Accept: 'application/json', 'User-Agent': 'nfse-emissor' } });
const dig = (s) => String(s ?? '').replace(/\D/g, '');
const txt = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();

/** Telefone da Receita vem como DDD+número (sem formatação). Só aceita 10/11 dígitos. */
const foneOk = (v) => { const d = dig(v); return d.length === 10 || d.length === 11 ? d : ''; };

function daBrasilApi(d) {
  const tel = foneOk(d.ddd_telefone_1);
  return {
    nome: txt(d.razao_social), fantasia: txt(d.nome_fantasia), situacao: txt(d.descricao_situacao_cadastral),
    email: txt(d.email).toLowerCase(), fone: tel,
    endereco: {
      cep: dig(d.cep).padStart(8, '0').slice(0, 8), logradouro: txt([d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(' ').replace(/^(\S+) \1 /i, '$1 ')),
      numero: txt(d.numero), complemento: txt(d.complemento), bairro: txt(d.bairro),
      cMun: dig(d.codigo_municipio_ibge), municipio: txt(d.municipio), uf: txt(d.uf),
    },
  };
}
function daReceitaWs(d) {
  return {
    nome: txt(d.nome), fantasia: txt(d.fantasia), situacao: txt(d.situacao), email: txt(d.email).toLowerCase(), fone: foneOk(String(d.telefone || '').split('/')[0]),
    endereco: { cep: dig(d.cep), logradouro: txt(d.logradouro), numero: txt(d.numero), complemento: txt(d.complemento), bairro: txt(d.bairro), cMun: '', municipio: txt(d.municipio), uf: txt(d.uf) },
  };
}
function daCnpjWs(d) {
  const e = d.estabelecimento || {};
  return {
    nome: txt(d.razao_social), fantasia: txt(e.nome_fantasia), situacao: txt(e.situacao_cadastral), email: txt(e.email).toLowerCase(), fone: foneOk(`${e.ddd1 || ''}${e.telefone1 || ''}`),
    endereco: {
      cep: dig(e.cep), logradouro: txt([e.tipo_logradouro, e.logradouro].filter(Boolean).join(' ')), numero: txt(e.numero), complemento: txt(e.complemento), bairro: txt(e.bairro),
      cMun: dig(e.cidade?.ibge_id), municipio: txt(e.cidade?.nome), uf: txt(e.estado?.sigla),
    },
  };
}

const FONTES = [
  ['BrasilAPI', (c) => `${URLS.brasilapi}/${c}`, daBrasilApi, (d) => Boolean(d.razao_social)],
  ['ReceitaWS', (c) => `${URLS.receitaws}/${c}`, daReceitaWs, (d) => d.status !== 'ERROR' && Boolean(d.nome)],
  ['CNPJ.ws', (c) => `${URLS.cnpjws}/${c}`, daCnpjWs, (d) => Boolean(d.razao_social)],
];

/** Completa o código IBGE do município quando a fonte não trouxe. */
async function completarMunicipio(end) {
  if (end.cMun.length === 7) return end;
  try {
    if (end.cep.length === 8) {
      const r = await http.get(`${URLS.viacep}/${end.cep}/json/`);
      if (r.status === 200 && r.data?.ibge) return { ...end, cMun: String(r.data.ibge), municipio: end.municipio || r.data.localidade, uf: end.uf || r.data.uf };
    }
  } catch (_) { /* tenta o IBGE */ }
  try {
    if (end.uf && end.municipio) {
      const r = await http.get(`${URLS.ibge}/estados/${end.uf}/municipios`);
      const achado = Array.isArray(r.data) && r.data.find((m) => semAcento(m.nome) === semAcento(end.municipio));
      if (achado) return { ...end, cMun: String(achado.id) };
    }
  } catch (_) { /* segue sem o código: o painel pede para preencher */ }
  return end;
}

const cache = new Map(); // cnpj → { em, dados } (10 min): as fontes gratuitas limitam a ~3 consultas/min
const VALIDADE_MS = 10 * 60 * 1000;

async function consultarCnpj(cnpjBruto) {
  const cnpj = dig(cnpjBruto);
  if (!cnpjValido(cnpj)) throw Object.assign(new Error('CNPJ inválido (confira os dígitos).'), { status: 400 });
  const guardado = cache.get(cnpj);
  if (guardado && Date.now() - guardado.em < VALIDADE_MS) return guardado.dados;

  let naoEncontrado = false; const falhas = [];
  for (const [fonte, url, mapa, valido] of FONTES) {
    try {
      const r = await http.get(url(cnpj));
      if (r.status === 404) { naoEncontrado = true; continue; }
      if (r.status !== 200 || typeof r.data !== 'object' || !valido(r.data)) { falhas.push(`${fonte}: ${r.status}`); continue; }
      const d = mapa(r.data);
      d.endereco = await completarMunicipio(d.endereco);
      const dados = { cnpj, ...d, fonte };
      cache.set(cnpj, { em: Date.now(), dados });
      return dados;
    } catch (err) { falhas.push(`${fonte}: ${err.code || err.message}`); }
  }
  if (naoEncontrado && falhas.length === 0) throw Object.assign(new Error('CNPJ não encontrado na Receita.'), { status: 404 });
  throw Object.assign(new Error('Não consegui consultar a Receita agora (serviço fora do ar ou limite de consultas). Preencha à mão ou tente de novo em 1 minuto.'), { status: 502, detalhes: falhas });
}

module.exports = { consultarCnpj };
