// Emissor (prestador) no Contaggio: normalização, mapeamento linha<->objeto e contexto de emissão.
// Adaptado do emissor local (prestadores.js) — aqui os dados vêm da tabela nfse_emissores.
const config = require('./config.cjs');
const { carregarDePfxBuffer } = require('./certificado.cjs');
const { somenteDigitos } = require('./documentos.cjs');

const num = (v) => (v === '' || v === null || v === undefined ? '' : String(v).replace(',', '.'));

function sugestaoIbscbs(cTribNac) {
  if (String(cTribNac || '').startsWith('04')) return { cst: '200', cClassTrib: '200029', cIndOp: '030101' };
  return { cst: '000', cClassTrib: '000001', cIndOp: '' };
}
const CST_SEM_GRUPO = new Set(['400', '410', '620', '800', '810', '820']);

function normalizarIbscbs(i, cTribNac, nbs) {
  const sug = sugestaoIbscbs(cTribNac);
  const x = i && typeof i === 'object' ? i : {};
  const cst = somenteDigitos(x.cst) || sug.cst;
  return {
    ativo: x.ativo === undefined ? Boolean(nbs) : x.ativo !== false,
    cst,
    cClassTrib: somenteDigitos(x.cClassTrib) || sug.cClassTrib,
    cIndOp: x.cIndOp === undefined ? sug.cIndOp : somenteDigitos(x.cIndOp),
    grupoGIBSCBS: x.grupoGIBSCBS === undefined ? !CST_SEM_GRUPO.has(cst) : x.grupoGIBSCBS === true,
  };
}

/** Normaliza o que veio do formulário. */
function normalizar(entrada, existente) {
  const e = entrada || {};
  const r = e.regime || {};
  return {
    cnpj: somenteDigitos(e.cnpj),
    nome: String(e.nome || '').trim().toUpperCase(),
    ambiente: e.ambiente === 'producao' ? 'producao' : 'homologacao',
    municipio: { uf: String(e.municipio?.uf || '').toUpperCase(), nome: String(e.municipio?.nome || '').trim(), ibge: somenteDigitos(e.municipio?.ibge) },
    inscricaoMunicipal: String(e.inscricaoMunicipal || '').trim(),
    email: String(e.email || '').trim(),
    fone: somenteDigitos(e.fone),
    regime: {
      opSimpNac: String(r.opSimpNac || '3'),
      regApTribSN: String(r.regApTribSN || '1'),
      regEspTrib: String(r.regEspTrib || '0'),
      pTotTribSN: num(r.pTotTribSN),
      pTotTribFed: num(r.pTotTribFed),
      pTotTribEst: num(r.pTotTribEst),
      pTotTribMun: num(r.pTotTribMun),
    },
    certificadoModo: e.certificadoModo === 'procuracao' ? 'procuracao' : 'proprio',
    serie: String(e.serie || existente?.serie || '900').replace(/\D/g, '') || '900',
    assinaturaPerfil: e.assinaturaPerfil === 'sha1' ? 'sha1' : 'sha256',
    layoutDps: ['novo', 'atual'].includes(e.layoutDps) ? e.layoutDps : 'auto',
    tzOffsetMinutes: Number(e.tzOffsetMinutes ?? existente?.tzOffsetMinutes ?? -180),
    servicos: (Array.isArray(e.servicos) ? e.servicos : existente?.servicos || []).map((s, i) => ({
      id: s.id || `s${Date.now().toString(36)}${i}`,
      apelido: String(s.apelido || s.descricao || 'Serviço').slice(0, 60),
      codigoTributacaoNacional: somenteDigitos(s.codigoTributacaoNacional),
      codigoTributacaoMunicipal: somenteDigitos(s.codigoTributacaoMunicipal),
      descricao: String(s.descricao || '').trim(),
      nbs: somenteDigitos(s.nbs),
      retencaoIss: s.retencaoIss === true,
      ibscbs: normalizarIbscbs(s.ibscbs, somenteDigitos(s.codigoTributacaoNacional), somenteDigitos(s.nbs)),
    })),
    servicoPadraoId: String(e.servicoPadraoId || existente?.servicoPadraoId || ''),
  };
}

/** Linha do banco -> objeto do emissor. */
function deLinha(r) {
  return {
    id: r.id, clientId: r.client_id, cnpj: r.cnpj, nome: r.nome, ambiente: r.ambiente,
    municipio: r.municipio || {}, inscricaoMunicipal: r.inscricao_municipal || '', email: r.email || '', fone: r.fone || '',
    regime: r.regime || {}, certificadoModo: r.certificado_modo, serie: r.serie, assinaturaPerfil: r.assinatura_perfil,
    layoutDps: r.layout_dps, tzOffsetMinutes: r.tz_offset_minutes, servicos: r.servicos || [], servicoPadraoId: r.servico_padrao_id || '',
    ativo: r.ativo, clientePodeEmitir: r.cliente_pode_emitir, producaoLiberada: r.producao_liberada,
    temCertificado: r.tem_certificado, certValidoAte: r.cert_valido_ate, certTitular: r.cert_titular,
  };
}

/** Objeto normalizado -> colunas do banco. */
function paraLinha(p) {
  return {
    cnpj: p.cnpj, nome: p.nome, ambiente: p.ambiente, municipio: p.municipio, inscricao_municipal: p.inscricaoMunicipal || null,
    email: p.email || null, fone: p.fone || null, regime: p.regime, certificado_modo: p.certificadoModo, serie: p.serie,
    assinatura_perfil: p.assinaturaPerfil, layout_dps: p.layoutDps, tz_offset_minutes: p.tzOffsetMinutes,
    servicos: p.servicos, servico_padrao_id: p.servicoPadraoId || null,
  };
}

/** Layout: homologação usa "novo"; produção usa "atual" (auto-detecção por E1235 é feita no handler). */
function layoutDaDps(p) {
  if (p.layoutDps === 'novo' || p.layoutDps === 'atual') return p.layoutDps;
  return p.ambiente === 'homologacao' ? 'novo' : 'atual';
}

/** Contexto de emissão. `seg` = { pfxBuffer, senha } do certificado que assina/conecta. */
function paraContexto(p, seg) {
  const baseUrl = config.SEFIN_URLS[p.ambiente];
  return {
    id: p.id,
    ambiente: p.ambiente,
    isProducao: p.ambiente === 'producao',
    procuracao: p.certificadoModo === 'procuracao',
    certificado: { pfxBuffer: seg?.pfxBuffer, senha: seg?.senha || '', procuracao: p.certificadoModo === 'procuracao' },
    prestador: {
      cnpj: p.cnpj,
      inscricaoMunicipal: p.inscricaoMunicipal,
      codigoMunicipioIBGE: p.municipio.ibge,
      email: p.email,
      fone: p.fone,
      ...p.regime,
    },
    dps: { versao: '1.01', serie: p.serie, verAplic: 'contaggio-nfse-1.0', tzOffsetMinutes: p.tzOffsetMinutes, layout: layoutDaDps(p) },
    assinatura: { perfil: p.assinaturaPerfil },
    sefin: { baseUrl },
    adn: { baseUrl: config.ADN_URLS[p.ambiente] },
  };
}

/** Lê o .pfx (base64) e devolve o que dá para preencher sozinho. */
function inspecionarPfx(pfxBase64, senha) {
  let buf;
  try {
    buf = Buffer.from(String(pfxBase64 || ''), 'base64');
    if (!buf.length) throw new Error('vazio');
  } catch (_) {
    throw Object.assign(new Error('Arquivo de certificado vazio ou ilegível.'), { status: 400 });
  }
  let c;
  try {
    c = carregarDePfxBuffer(buf, senha, '');
  } catch (err) {
    const msg = /mac|password|decrypt|PKCS#12/i.test(err.message) ? 'Senha do certificado incorreta (ou arquivo corrompido).' : err.message;
    throw Object.assign(new Error(msg), { status: 400 });
  }
  const nomeAttr = c.subject.split(', ').find((a) => a.startsWith('CN='));
  let nome = nomeAttr ? nomeAttr.slice(3) : '';
  nome = nome.replace(/:\d{14}$/, '');
  return { buf, cnpj: c.cnpjCertificado, nome, titular: c.subject, validoAte: c.validoAte, avisos: c.avisos };
}

function resolverNota(prestador, tomador, ajuste = {}) {
  const servicos = prestador.servicos || [];
  const porId = (id) => servicos.find((s) => s.id === id);
  const per = tomador.personalizado ? tomador.personalizacao : {};
  const base = porId(ajuste.servicoId) || porId(per.servicoId) || porId(prestador.servicoPadraoId) || servicos[0];
  if (!base && !per.codigoTributacaoNacional) {
    throw Object.assign(new Error('O cliente não tem serviço cadastrado. Cadastre em Clientes > Serviços.'), { status: 400 });
  }
  const sv = base || {};
  const usarProprio = !ajuste.servicoId; // escolher serviço na nota ignora ajustes do tomador para código/NBS
  const servico = {
    codigoTributacaoNacional: (usarProprio && per.codigoTributacaoNacional) || sv.codigoTributacaoNacional,
    codigoTributacaoMunicipal: (usarProprio && per.codigoTributacaoMunicipal) || sv.codigoTributacaoMunicipal || undefined,
    nbs: (usarProprio && per.nbs) || sv.nbs || undefined,
    descricao: String(ajuste.descricao || '').trim() || (tomador.personalizado && per.descricao) || sv.descricao || '',
    valor: ajuste.valor,
    ibscbs: sv.ibscbs,
    retencaoIss: tomador.personalizado && per.retencaoIss !== null && per.retencaoIss !== undefined ? per.retencaoIss : Boolean(sv.retencaoIss),
  };
  const t = {
    cpfCnpj: tomador.cpfCnpj,
    razaoSocial: tomador.nome,
    email: tomador.email || undefined,
    fone: tomador.fone || undefined,
  };
  if (tomador.endereco) t.endereco = { cep: tomador.endereco.cep, logradouro: tomador.endereco.logradouro, numero: tomador.endereco.numero, complemento: tomador.endereco.complemento || undefined, bairro: tomador.endereco.bairro, cMun: tomador.endereco.cMun };
  return { tomador: t, servico };
}


module.exports = { sugestaoIbscbs, normalizarIbscbs, normalizar, deLinha, paraLinha, layoutDaDps, paraContexto, inspecionarPfx, resolverNota };
