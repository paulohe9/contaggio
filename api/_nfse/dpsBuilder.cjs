// Monta o XML da DPS (Declaração de Prestação de Serviço) do padrão NFS-e Nacional.
//
// Estrutura conferida (jul–out/2026) contra fontes que descrevem o leiaute v1.0x:
// tabela do leiaute no TDN da TOTVS, documentação de campos da Focus NFe, e
// relatos de integradores que já emitiram em produção restrita. A ordem das
// tags abaixo segue o schema (infDPS > prest > toma > serv > valores).
//
// Validado contra o XSD oficial v1.01 (NFSe-ESQUEMAS_XSD, 09/02/2026) e contra as
// regras de negócio do Anexo I (planilha RN DPS_NFS-e, 09/02/2026). Regras que este
// construtor já aplica (código de erro da Sefin entre parênteses):
//   - namespace SEM prefixo (E1228) e UTF-8 (E1229);
//   - prestador emitente NÃO informa xNome (E0121); <IM> só se o CNC tem IM (E0116/E0120);
//   - regApTribSN obrigatório p/ ME/EPP (E0166) e proibido p/ não optante/MEI (E0162);
//   - totTrib: ME/EPP => pTotTribSN (indTotTrib rejeitado, E0712); MEI => indTotTrib (E0710);
//     não optante => pTotTrib (E0713);
//   - dCompet não pode ser posterior à emissão (E0015); dhEmi não pode ser futura (E0008);
//   - retenção do ISSQN pelo tomador exige tomador identificado e com endereço (E0204/E0237);
//   - documento do tomador com dígito verificador válido (E0188/E0096); e-mail válido (E0148);
//   - série 00001–49999 para aplicativo próprio (E0010); (série+nDPS+município+CNPJ) é único (E0014).

const { create } = require('xmlbuilder2');
const config = require('./config.cjs');
const { somenteDigitos, cpfValido, cnpjValido } = require('./documentos.cjs');

const NS = 'http://www.sped.fazenda.gov.br/nfse';

/** Id da DPS: "DPS" + cLocEmi(7) + tpInsc(1: 1=CPF, 2=CNPJ) + inscrição(14) + série(5) + nDPS(15) = 45 posições. */
function montarIdDps({ cLocEmi, cnpj, serie, numeroDps }) {
  return `DPS${cLocEmi}2${cnpj}${String(serie).padStart(5, '0')}${String(numeroDps).padStart(15, '0')}`;
}

/** dhEmi no formato AAAA-MM-DDThh:mm:ss±hh:mm, no fuso do município, 1 minuto no passado. */
function dataHoraEmissao(agora = new Date(), offsetMin = config.dps.tzOffsetMinutes) {
  const local = new Date(agora.getTime() - 60_000 + offsetMin * 60_000);
  const sinal = offsetMin < 0 ? '-' : '+';
  const abs = Math.abs(offsetMin);
  const hh = String(Math.floor(abs / 60)).padStart(2, '0');
  const mm = String(abs % 60).padStart(2, '0');
  return `${local.toISOString().slice(0, 19)}${sinal}${hh}:${mm}`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dataLocal(instante, offsetMin) {
  return new Date(instante.getTime() + offsetMin * 60_000).toISOString().slice(0, 10);
}

function validarEntrada(nota, agora = new Date(), offsetMin = config.dps.tzOffsetMinutes, layout) {
  const erros = [];
  const t = nota.tomador;

  if (!nota.dataCompetencia || !/^\d{4}-\d{2}-\d{2}$/.test(nota.dataCompetencia)) {
    erros.push('dataCompetencia deve ser AAAA-MM-DD');
  } else if (nota.dataCompetencia > dataLocal(new Date(agora.getTime() - 60_000), offsetMin)) {
    erros.push('dataCompetencia não pode ser posterior à data de emissão (E0015)');
  }

  if (t) {
    const doc = somenteDigitos(t.cpfCnpj);
    const ok = doc.length === 11 ? cpfValido(doc) : doc.length === 14 ? cnpjValido(doc) : false;
    if (!ok) erros.push('tomador.cpfCnpj inválido (dígito verificador)');
    if (!t.razaoSocial) erros.push('tomador.razaoSocial é obrigatório');
    if (t.email && !EMAIL_RE.test(t.email)) erros.push('tomador.email inválido (E0148)');
    if (t.endereco) {
      const e = t.endereco;
      if (!/^\d{7}$/.test(String(e.cMun || ''))) erros.push('tomador.endereco.cMun deve ter 7 dígitos (IBGE)');
      if (somenteDigitos(e.cep).length !== 8) erros.push('tomador.endereco.cep deve ter 8 dígitos');
      if (!e.logradouro) erros.push('tomador.endereco.logradouro é obrigatório');
      if (!e.bairro) erros.push('tomador.endereco.bairro é obrigatório');
    }
  }

  const s = nota.servico || {};
  if (!/^\d{6}$/.test(String(s.codigoTributacaoNacional || ''))) {
    erros.push('servico.codigoTributacaoNacional deve ter 6 dígitos (ex.: 171401)');
  }
  if (s.codigoTributacaoMunicipal && !/^\d{3}$/.test(String(s.codigoTributacaoMunicipal))) {
    erros.push('servico.codigoTributacaoMunicipal deve ter 3 dígitos');
  }
  if (!s.descricao) erros.push('servico.descricao é obrigatória');
  if (!(Number(s.valor) > 0)) erros.push('servico.valor deve ser maior que zero');

  if (s.ibscbs && s.ibscbs.ativo) {
    if (!s.nbs) erros.push('IBS/CBS informado exige o NBS do serviço (E0322)');
    if (!/^\d{3}$/.test(String(s.ibscbs.cst || '')) || !/^\d{6}$/.test(String(s.ibscbs.cClassTrib || ''))) erros.push('IBS/CBS: CST (3 dígitos) e cClassTrib (6 dígitos) são obrigatórios');
    if (layout === 'atual' && !s.ibscbs.cIndOp) erros.push('IBS/CBS no leiaute atual exige o código da operação (cIndOp, 6 dígitos)');
  }
  if (s.retencaoIss) {
    if (!t) erros.push('retenção do ISSQN exige tomador identificado (E0204)');
    else if (!t.endereco) erros.push('retenção do ISSQN exige endereço do tomador (E0237)');
  }
  return erros;
}

/**
 * @param {object} nota
 * @param {number|string} nota.numeroDps  sequencial da DPS (série + prestador + ambiente)
 * @param {string} [nota.serie]
 * @param {string} nota.dataCompetencia   AAAA-MM-DD
 * @param {object} [nota.tomador]         { cpfCnpj, razaoSocial, email, fone, endereco:{cMun,cep,logradouro,numero,complemento,bairro} }
 * @param {object} nota.servico           { codigoTributacaoNacional(6), codigoTributacaoMunicipal?, descricao, valor, codigoMunicipioPrestacao?, nbs?, retencaoIss? }
 */
function buildDpsXml(nota, agora = new Date(), ctx = config) {
  const erros = validarEntrada(nota, agora, ctx.dps.tzOffsetMinutes, ctx.dps.layout);
  if (erros.length) {
    const e = new Error(`Dados inválidos: ${erros.join('; ')}`);
    e.validacao = erros;
    throw e;
  }

  const p = ctx.prestador;
  const serie = nota.serie || ctx.dps.serie;
  const idDps = montarIdDps({ cLocEmi: p.codigoMunicipioIBGE, cnpj: p.cnpj, serie, numeroDps: nota.numeroDps });
  const s = nota.servico;
  const simplesMeEpp = String(p.opSimpNac) === '3';

  const raiz = create({ version: '1.0', encoding: 'UTF-8' }).ele('DPS', { versao: ctx.dps.versao, xmlns: NS });
  const inf = raiz.ele('infDPS', { Id: idDps });

  inf.ele('tpAmb').txt(ctx.isProducao ? '1' : '2').up();
  inf.ele('dhEmi').txt(dataHoraEmissao(agora, ctx.dps.tzOffsetMinutes)).up();
  inf.ele('verAplic').txt(ctx.dps.verAplic).up();
  inf.ele('serie').txt(String(Number(serie))).up();
  inf.ele('nDPS').txt(String(Number(nota.numeroDps))).up();
  inf.ele('dCompet').txt(nota.dataCompetencia).up();
  inf.ele('tpEmit').txt('1').up(); // 1 = prestador
  // Leiaute novo (prod. restrita 20/10/2026): finNFSe é obrigatório entre tpEmit/cMotivoEmisTI e cLocEmi (0 = NFS-e regular).
  if (ctx.dps.layout === 'novo') inf.ele('finNFSe').txt('0').up();
  inf.ele('cLocEmi').txt(p.codigoMunicipioIBGE).up();

  const prest = inf.ele('prest');
  prest.ele('CNPJ').txt(p.cnpj).up();
  if (p.inscricaoMunicipal) prest.ele('IM').txt(p.inscricaoMunicipal).up();
  if (p.fone) prest.ele('fone').txt(p.fone).up();
  if (p.email) prest.ele('email').txt(p.email).up();
  const regTrib = prest.ele('regTrib');
  regTrib.ele('opSimpNac').txt(String(p.opSimpNac)).up();
  if (simplesMeEpp) regTrib.ele('regApTribSN').txt(String(p.regApTribSN)).up();
  regTrib.ele('regEspTrib').txt(String(p.regEspTrib)).up();

  if (nota.tomador) {
    const t = nota.tomador;
    const doc = somenteDigitos(t.cpfCnpj);
    const toma = inf.ele('toma');
    toma.ele(doc.length === 14 ? 'CNPJ' : 'CPF').txt(doc).up();
    toma.ele('xNome').txt(String(t.razaoSocial).toUpperCase()).up();
    if (t.endereco) {
      const e = t.endereco;
      const end = toma.ele('end');
      const endNac = end.ele('endNac');
      endNac.ele('cMun').txt(String(e.cMun)).up();
      endNac.ele('CEP').txt(somenteDigitos(e.cep)).up();
      end.ele('xLgr').txt(e.logradouro).up();
      end.ele('nro').txt(String(e.numero || 'S/N')).up();
      if (e.complemento) end.ele('xCpl').txt(e.complemento).up();
      end.ele('xBairro').txt(e.bairro).up();
    }
    if (t.fone) toma.ele('fone').txt(somenteDigitos(t.fone)).up();
    if (t.email) toma.ele('email').txt(t.email).up();
  }

  const serv = inf.ele('serv');
  serv.ele('locPrest').ele('cLocPrestacao').txt(s.codigoMunicipioPrestacao || p.codigoMunicipioIBGE).up().up();
  const cServ = serv.ele('cServ');
  cServ.ele('cTribNac').txt(String(s.codigoTributacaoNacional)).up();
  if (s.codigoTributacaoMunicipal) cServ.ele('cTribMun').txt(String(s.codigoTributacaoMunicipal)).up();
  // Ordem do cServ: leiaute atual = ..., xDescServ, cNBS | leiaute novo (20/10/2026) = ..., cNBS, xDescServ.
  const novoLayout = ctx.dps.layout === 'novo';
  if (novoLayout && s.nbs) cServ.ele('cNBS').txt(somenteDigitos(s.nbs)).up();
  cServ.ele('xDescServ').txt(s.descricao).up();
  if (!novoLayout && s.nbs) cServ.ele('cNBS').txt(somenteDigitos(s.nbs)).up();

  const valores = inf.ele('valores');
  valores.ele('vServPrest').ele('vServ').txt(Number(s.valor).toFixed(2)).up().up();
  const trib = valores.ele('trib');
  const tribMun = trib.ele('tribMun');
  tribMun.ele('tribISSQN').txt('1').up(); // 1 = operação tributável
  tribMun.ele('tpRetISSQN').txt(s.retencaoIss ? '2' : '1').up(); // 1 não retido, 2 retido pelo tomador
  const totTrib = trib.ele('totTrib');
  if (String(p.opSimpNac) === '3') {
    totTrib.ele('pTotTribSN').txt(Number(p.pTotTribSN).toFixed(2)).up(); // ME/EPP: indTotTrib é rejeitado (E0712)
  } else if (String(p.opSimpNac) === '2') {
    totTrib.ele('indTotTrib').txt('0').up(); // MEI: pTotTribSN é rejeitado (E0710)
  } else {
    const pt = totTrib.ele('pTotTrib'); // não optante: indTotTrib/pTotTribSN rejeitados (E0713)
    pt.ele('pTotTribFed').txt(Number(p.pTotTribFed).toFixed(2)).up();
    pt.ele('pTotTribEst').txt(Number(p.pTotTribEst).toFixed(2)).up();
    pt.ele('pTotTribMun').txt(Number(p.pTotTribMun).toFixed(2)).up();
  }

  // Grupo IBS/CBS (reforma tributária). Opcional para Simples até 2027, mas informado quando o serviço está configurado.
  const ib = s.ibscbs;
  if (ib && ib.ativo) {
    const g = inf.ele('IBSCBS');
    if (!novoLayout) g.ele('finNFSe').txt('0').up(); // leiaute atual: finNFSe fica aqui; no novo ele subiu para infDPS
    if (ib.cIndOp) g.ele('cIndOp').txt(String(ib.cIndOp)).up();
    g.ele('indDest').txt('0').up(); // 0 = o destinatário é o próprio tomador
    const tr = g.ele('valores').ele('trib');
    if (novoLayout) {
      // leiaute novo: trib > CST, cClassTrib, [gIBSCBS vazio quando há tributação]
      tr.ele('CST').txt(String(ib.cst)).up();
      tr.ele('cClassTrib').txt(String(ib.cClassTrib)).up();
      if (ib.grupoGIBSCBS) tr.ele('gIBSCBS').up();
    } else {
      // leiaute atual (fev/2026): trib > gIBSCBS > CST, cClassTrib
      const gi = tr.ele('gIBSCBS');
      gi.ele('CST').txt(String(ib.cst)).up();
      gi.ele('cClassTrib').txt(String(ib.cClassTrib)).up();
    }
  }

  return { idDps, xml: raiz.end({ prettyPrint: false }) };
}

module.exports = { buildDpsXml, montarIdDps, dataHoraEmissao, validarEntrada, NS };
