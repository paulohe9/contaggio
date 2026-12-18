// DANFSe v2.0 (Documento Auxiliar da NFS-e) gerado LOCALMENTE a partir do XML autorizado, no leiaute nacional da NT SE/CGNFS-e 008/2026.
// A API oficial de geração do DANFSe foi suspensa em 03/08/2026: cada emissor passa a gerar o seu, a partir do XML.
// Só é impresso o que consta do XML da NFS-e (NT 008, item 2.1).

const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { DOMParser } = require('@xmldom/xmldom');

const CONSULTA = {
  producao: 'https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=',
  homologacao: 'https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=1&chave=',
};

// ---------- leitura do XML ----------
const filhos = (n) => Array.from(n.childNodes || []).filter((c) => c.nodeType === 1);
function no(base, caminho) {
  let atual = base;
  for (const nome of caminho.split('/')) {
    if (!atual) return null;
    atual = filhos(atual).find((c) => (c.localName || c.nodeName) === nome) || null;
  }
  return atual;
}
const val = (base, caminho) => { const n = no(base, caminho); return n ? String(n.textContent).trim() : ''; };

// ---------- formatação ----------
const dig = (s) => String(s || '').replace(/\D/g, '');
const brl = (v) => (v === '' || v === undefined ? '-' : `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const pct = (v) => (v === '' || v === undefined ? '-' : `${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
function doc(d) {
  const x = dig(d);
  if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (x.length === 11) return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return d || '-';
}
function fone(f) {
  const x = dig(f);
  if (!x || /^0+$/.test(x)) return '-';
  if (x.length === 11) return x.replace(/(\d{2})(\d{5})(\d{4})/, '($1) $2-$3');
  if (x.length === 10) return x.replace(/(\d{2})(\d{4})(\d{4})/, '($1) $2-$3');
  return f;
}
const cep = (c) => (dig(c).length === 8 ? dig(c).replace(/(\d{5})(\d{3})/, '$1-$2') : c || '-');
function dataHora(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}):(\d{2}))?/);
  if (!m) return '-';
  return m[4] ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6]}` : `${m[3]}/${m[2]}/${m[1]}`;
}
const dataBr = (iso) => dataHora(iso).slice(0, 10);
const ou = (s) => (s === undefined || s === null || s === '' ? '-' : s);

const OP_SIMPLES = { 1: 'Não optante', 2: 'Optante - Microempreendedor Individual (MEI)', 3: 'Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)' };
const REG_AP = { 1: 'Regime de apuração dos tributos federais e municipal pelo Simples Nacional', 2: 'Regime de apuração dos tributos federais pelo SN e ISSQN pela NFS-e conforme legislação municipal', 3: 'Regime de apuração dos tributos federais e municipal pela NFS-e conforme legislações federal e municipal' };
const REG_ESP = { 0: 'Nenhum', 1: 'Ato Cooperado (Cooperativa)', 2: 'Estimativa', 3: 'Microempresa Municipal', 4: 'Notário ou Registrador', 5: 'Profissional Autônomo', 6: 'Sociedade de Profissionais' };
const TRIB_ISS = { 1: 'Operação tributável', 2: 'Imunidade', 3: 'Exportação de serviço', 4: 'Não incidência' };
const RET_ISS = { 1: 'Não retido', 2: 'Retido pelo tomador', 3: 'Retido pelo intermediário' };
const FINALIDADE = { 0: 'NFS-e regular', 1: 'NFS-e de crédito', 2: 'NFS-e de débito' };
const CST_TXT = { '000': 'Tributação integral', '200': 'Alíquota reduzida', '410': 'Imunidade e não incidência' };

function enderecoDe(e) {
  if (!e) return '-';
  const nac = no(e, 'endNac');
  const partes = [val(e, 'xLgr'), val(e, 'nro'), val(e, 'xCpl'), val(e, 'xBairro')].filter(Boolean);
  const cepTxt = nac ? cep(val(nac, 'CEP')) : '';
  return `${partes.join(', ')}${cepTxt && cepTxt !== '-' ? ' — CEP ' + cepTxt : ''}` || '-';
}

/** Extrai do XML da NFS-e tudo o que o DANFSe mostra. */
function lerNfse(xml) {
  const d = new DOMParser().parseFromString(xml, 'text/xml');
  const raiz = d.documentElement;
  const inf = no(raiz, 'infNFSe');
  if (!inf) throw new Error('XML não é uma NFS-e autorizada (infNFSe ausente).');
  const dps = no(inf, 'DPS/infDPS');
  const emit = no(inf, 'emit');
  const toma = dps && no(dps, 'toma');
  const interm = dps && no(dps, 'interm');
  const ib = no(inf, 'IBSCBS');
  const ibD = dps && no(dps, 'IBSCBS');
  const chave = String(inf.getAttribute('Id') || '').replace(/^NFS/, '');
  return {
    chave,
    homolog: val(dps, 'tpAmb') === '2',
    cStat: val(inf, 'cStat'),
    nNFSe: val(inf, 'nNFSe'),
    dhProc: val(inf, 'dhProc'),
    xLocEmi: val(inf, 'xLocEmi'),
    xLocPrestacao: val(inf, 'xLocPrestacao'),
    xLocIncid: val(inf, 'xLocIncid'),
    xTribNac: val(inf, 'xTribNac'),
    cLocIncid: val(inf, 'cLocIncid'),
    ambGer: val(inf, 'ambGer'),
    xNBS: val(inf, 'xNBS'),
    vLiq: val(inf, 'valores/vLiq'),
    vBC: val(inf, 'valores/vBC'),
    pAliqAplic: val(inf, 'valores/pAliqAplic'),
    vISSQN: val(inf, 'valores/vISSQN'),
    emit: emit && {
      doc: val(emit, 'CNPJ') || val(emit, 'CPF'), im: val(emit, 'IM'), nome: val(emit, 'xNome'), fone: val(emit, 'fone'), email: val(emit, 'email'),
      end: (() => { const e = no(emit, 'enderNac'); return e ? `${[val(e, 'xLgr'), val(e, 'nro'), val(e, 'xCpl'), val(e, 'xBairro')].filter(Boolean).join(', ')}` : ''; })(),
      mun: val(emit, 'enderNac/cMun'), uf: val(emit, 'enderNac/UF'), cep: val(emit, 'enderNac/CEP'),
    },
    dps: dps && {
      serie: val(dps, 'serie'), nDPS: val(dps, 'nDPS'), dCompet: val(dps, 'dCompet'), dhEmi: val(dps, 'dhEmi'),
      finNFSe: val(dps, 'finNFSe') || val(dps, 'IBSCBS/finNFSe') || '0',
      opSimpNac: val(dps, 'prest/regTrib/opSimpNac'), regApTribSN: val(dps, 'prest/regTrib/regApTribSN'), regEspTrib: val(dps, 'prest/regTrib/regEspTrib'),
      cTribNac: val(dps, 'serv/cServ/cTribNac'), cTribMun: val(dps, 'serv/cServ/cTribMun'), cNBS: val(dps, 'serv/cServ/cNBS'), xDescServ: val(dps, 'serv/cServ/xDescServ'),
      vServ: val(dps, 'valores/vServPrest/vServ'), vDescIncond: val(dps, 'valores/vDescCondIncond/vDescIncond'), vDescCond: val(dps, 'valores/vDescCondIncond/vDescCond'),
      tribISSQN: val(dps, 'valores/trib/tribMun/tribISSQN'), tpRet: val(dps, 'valores/trib/tribMun/tpRetISSQN'), pAliq: val(dps, 'valores/trib/tribMun/pAliq'),
      pTotTribSN: val(dps, 'valores/trib/totTrib/pTotTribSN'),
      infoCompl: val(dps, 'infoCompl/xInfComp'),
      tpEmit: val(dps, 'tpEmit'), cLocEmi: val(dps, 'cLocEmi'), cLocPrestacao: val(dps, 'serv/locPrest/cLocPrestacao'),
      tpImunidade: val(dps, 'valores/trib/tribMun/tpImunidade'), tpSusp: val(dps, 'valores/trib/tribMun/exigSusp/tpSusp'), nProcSusp: val(dps, 'valores/trib/tribMun/exigSusp/nProcesso'),
      tpBM: val(dps, 'valores/trib/tribMun/BM/tpBM'),
      vRetIRRF: val(dps, 'valores/trib/tribFed/vRetIRRF'), vRetCP: val(dps, 'valores/trib/tribFed/vRetCP'), vRetCSLL: val(dps, 'valores/trib/tribFed/vRetCSLL'),
      vPis: val(dps, 'valores/trib/tribFed/piscofins/vPis'), vCofins: val(dps, 'valores/trib/tribFed/piscofins/vCofins'), tpRetPisCofins: val(dps, 'valores/trib/tribFed/piscofins/tpRetPisCofins'),
      vTotTribFed: val(dps, 'valores/trib/totTrib/vTotTrib/vTotTribFed'), vTotTribEst: val(dps, 'valores/trib/totTrib/vTotTrib/vTotTribEst'), vTotTribMun: val(dps, 'valores/trib/totTrib/vTotTrib/vTotTribMun'),
      pTotTribFed: val(dps, 'valores/trib/totTrib/pTotTrib/pTotTribFed'), pTotTribEst: val(dps, 'valores/trib/totTrib/pTotTrib/pTotTribEst'), pTotTribMun: val(dps, 'valores/trib/totTrib/pTotTrib/pTotTribMun'),
      xPed: val(dps, 'infoCompl/gItemPed/xPed') || val(dps, 'infoCompl/xPed'),
    },
    toma: toma && { doc: val(toma, 'CNPJ') || val(toma, 'CPF'), nome: val(toma, 'xNome'), fone: val(toma, 'fone'), email: val(toma, 'email'), im: val(toma, 'IM'), end: no(toma, 'end') },
    interm: interm && { doc: val(interm, 'CNPJ') || val(interm, 'CPF'), nome: val(interm, 'xNome') },
    nDFSe: val(inf, 'nDFSe'),
    ibs: ib && {
      cIndOp: ibD ? val(ibD, 'cIndOp') : '', cLocIncid: val(ib, 'cLocalidadeIncid'), xLocIncid: val(ib, 'xLocalidadeIncid'),
      cst: ibD ? val(ibD, 'valores/trib/gIBSCBS/CST') || val(ibD, 'valores/trib/CST') : '',
      cClass: ibD ? val(ibD, 'valores/trib/gIBSCBS/cClassTrib') || val(ibD, 'valores/trib/cClassTrib') : '',
      vBC: val(ib, 'valores/vBC'),
      pIBSUF: val(ib, 'valores/uf/pIBSUF'), pRedUF: val(ib, 'valores/uf/pRedAliqUF'), pEfetUF: val(ib, 'valores/uf/pAliqEfetUF'),
      pIBSMun: val(ib, 'valores/mun/pIBSMun'), pRedMun: val(ib, 'valores/mun/pRedAliqMun'), pEfetMun: val(ib, 'valores/mun/pAliqEfetMun'),
      pCBS: val(ib, 'valores/fed/pCBS'), pRedCBS: val(ib, 'valores/fed/pRedAliqCBS'), pEfetCBS: val(ib, 'valores/fed/pAliqEfetCBS'),
      vIBSUF: val(ib, 'totCIBS/gIBS/gIBSUFTot/vIBSUF'), vIBSMun: val(ib, 'totCIBS/gIBS/gIBSMunTot/vIBSMun'), vIBS: val(ib, 'totCIBS/gIBS/vIBSTot'),
      vCBS: val(ib, 'totCIBS/gCBS/vCBS'), vTotNF: val(ib, 'totCIBS/vTotNF'),
    },
  };
}

// ---------- desenho: DANFSe v2.0 (NT SE/CGNFS-e 008/2026, Anexo I) ----------
// A4 retrato, página única, margens de ~0,2 cm, borda de 1 pt e divisórias de 0,5 pt, títulos de bloco em 7 pt (negrito, caixa alta),
// rótulos em 6 pt (negrito) e conteúdo em 7 pt. Helvetica faz o papel de Arial/Sans Serif (métricas equivalentes).
const PAG_L = 595.28, PAG_A = 841.89, MG = 5.67;
const LARG = PAG_L - 2 * MG;
const CINZA = '#f2f2f2';
const NF = (b) => (b ? 'Helvetica-Bold' : 'Helvetica');

const MUN_CONHECIDOS = {};
const UF_IBGE = { 11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN', 25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC', 43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF' };
const ufDe = (cod) => UF_IBGE[String(cod || '').slice(0, 2)] || '';
function nomeMunicipio(n, cod) {
  if (!cod) return '';
  if (cod === n.cLocIncid && n.xLocIncid) return n.xLocIncid;
  if (cod === (n.dps || {}).cLocEmi && n.xLocEmi) return n.xLocEmi;
  if (cod === (n.dps || {}).cLocPrestacao && n.xLocPrestacao) return n.xLocPrestacao;
  return MUN_CONHECIDOS[cod] || '';
}

function enderecoToma(n) {
  const e = n.toma && n.toma.end;
  if (!e) return { texto: '-', cep: '-', cMun: '' };
  const nac = no(e, 'endNac');
  const partes = [val(e, 'xLgr'), val(e, 'nro'), val(e, 'xCpl'), val(e, 'xBairro')].filter(Boolean);
  return { texto: partes.join(', ') || '-', cep: nac ? cep(val(nac, 'CEP')) : '-', cMun: nac ? val(nac, 'cMun') : '' };
}

async function gerarDanfsePdf(xml, opcoes = {}) {
  const n = lerNfse(xml);
  const d = n.dps || {};
  const cancelada = opcoes.cancelada === true || n.cStat === '101';
  const substituida = opcoes.substituida === true;
  const pdf = new PDFDocument({ size: 'A4', margin: 0, info: { Title: `DANFSe ${n.nNFSe}`, Author: (n.emit && n.emit.nome) || 'NFS-e', Subject: `NFS-e ${n.chave}`, Producer: 'DANFSe v2.0 (NT SE/CGNFS-e 008/2026)' } });
  const partes = [];
  pdf.on('data', (c) => partes.push(c));
  const pronto = new Promise((ok) => pdf.on('end', () => ok(Buffer.concat(partes))));
  const qr = await QRCode.toBuffer((n.homolog ? CONSULTA.homologacao : CONSULTA.producao) + n.chave, { margin: 0, width: 300, errorCorrectionLevel: 'M' });

  const X0 = MG, X1 = PAG_L - MG;
  let y = MG;
  const FINO = 0.5;
  const alturaLinha = (celulas, larguras) => {
    let h = 17;
    celulas.forEach((c, i) => {
      pdf.font(NF(false)).fontSize(7);
      const t = String(c[1] === undefined || c[1] === null || c[1] === '' ? '-' : c[1]);
      h = Math.max(h, 9.5 + pdf.heightOfString(t, { width: larguras[i] - 6, lineGap: 0 }) + 2.5);
    });
    return h;
  };

  // título de bloco (cinza claro)
  function titulo(txt) {
    pdf.rect(X0, y, LARG, 11).fillAndStroke(CINZA, '#000');
    pdf.lineWidth(FINO);
    pdf.fillColor('#000').font(NF(true)).fontSize(7).text(txt.toUpperCase(), X0 + 3, y + 2.2, { lineBreak: false });
    y += 11;
  }
  // linha de campos: cada célula [rótulo, conteúdo, peso]; largura proporcional ao peso
  function linha(celulas, opc = {}) {
    const larguraTotal = opc.largura || LARG;
    const soma = celulas.reduce((s, c) => s + (c[2] || 1), 0);
    const larguras = celulas.map((c) => (larguraTotal * (c[2] || 1)) / soma);
    const h = alturaLinha(celulas, larguras);
    let x = X0;
    celulas.forEach((c, i) => {
      pdf.lineWidth(FINO).rect(x, y, larguras[i], h).strokeColor('#000').stroke();
      pdf.fillColor('#000').font(NF(true)).fontSize(6).text(String(c[0]), x + 3, y + 2, { width: larguras[i] - 6, lineBreak: false });
      pdf.font(NF(false)).fontSize(7).text(String(c[1] === undefined || c[1] === null || c[1] === '' ? '-' : c[1]), x + 3, y + 9.5, { width: larguras[i] - 6, lineGap: 0 });
      x += larguras[i];
    });
    y += h;
    return h;
  }
  function aviso(txt) {
    pdf.lineWidth(FINO).rect(X0, y, LARG, 12).strokeColor('#000').stroke();
    pdf.fillColor('#000').font(NF(true)).fontSize(7).text(txt, X0, y + 3, { width: LARG, align: 'center', lineBreak: false });
    y += 12;
  }

  // ----- cabeçalho -----
  pdf.rect(X0, y, LARG, 38).fillAndStroke(CINZA, '#000');
  pdf.fillColor('#000').font(NF(true)).fontSize(17).text('NFS-e', X0 + 8, y + 7, { lineBreak: false });
  pdf.font(NF(false)).fontSize(6).text('Nota Fiscal de Serviço eletrônica', X0 + 8, y + 27, { lineBreak: false });
  pdf.font(NF(true)).fontSize(9).text('DANFSe v2.0', X0, y + 6, { width: LARG, align: 'center', lineBreak: false });
  pdf.text('Documento Auxiliar da NFS-e', X0, y + 17, { width: LARG, align: 'center', lineBreak: false });
  if (n.homolog) pdf.fillColor('#ff0000').font(NF(true)).fontSize(9).text('NFS-e SEM VALIDADE JURÍDICA', X0, y + 27.5, { width: LARG, align: 'center', lineBreak: false });
  pdf.fillColor('#000').font(NF(true)).fontSize(8).text(`Município de ${ou(n.xLocEmi)}${n.emit && n.emit.uf ? ' - ' + n.emit.uf : ''}`, X0, y + 8, { width: LARG - 8, align: 'right', lineBreak: false });
  pdf.font(NF(false)).fontSize(6).text(`Ambiente Gerador: ${n.ambGer === '1' ? 'Prefeitura' : 'Sefin Nacional'}  |  Tipo de Ambiente: ${n.homolog ? 'Homologação' : 'Produção'}`, X0, y + 20, { width: LARG - 8, align: 'right', lineBreak: false });
  y += 38;

  // ----- dados da NFS-e (esquerda) + QR Code (direita) -----
  const larguraEsq = LARG - 92;
  const y0 = y;
  linha([['Chave de Acesso', n.chave]], { largura: larguraEsq });
  linha([['Número da NFS-e', ou(n.nNFSe)], ['Competência da NFS-e', dataBr(d.dCompet)], ['Data e Hora da Emissão da NFS-e', dataHora(n.dhProc)]], { largura: larguraEsq });
  linha([['Número da DPS', ou(d.nDPS)], ['Série da DPS', ou(d.serie)], ['Data e Hora da Emissão da DPS', dataHora(d.dhEmi)]], { largura: larguraEsq });
  linha([['Emitente da NFS-e', { 1: 'Prestador', 2: 'Tomador', 3: 'Intermediário' }[d.tpEmit] || '-'], ['Situação da NFS-e', cancelada ? 'NFS-e Cancelada' : n.cStat === '100' ? 'NFS-e Gerada' : ou(n.cStat)], ['Finalidade da NFS-e', FINALIDADE[d.finNFSe] || '-']], { largura: larguraEsq });
  const altDados = y - y0;
  pdf.lineWidth(FINO).rect(X0 + larguraEsq, y0, 92, altDados).strokeColor('#000').stroke();
  const qrLado = Math.min(46, altDados - 26);
  pdf.image(qr, X0 + larguraEsq + (92 - qrLado) / 2, y0 + 4, { width: qrLado, height: qrLado });
  pdf.fillColor('#000').font(NF(false)).fontSize(5.2).text('A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e', X0 + larguraEsq + 3, y0 + 6 + qrLado, { width: 86, align: 'center', lineGap: 0 });

  // ----- prestador -----
  const e = n.emit || {};
  titulo('Prestador / Fornecedor');
  linha([['CNPJ / CPF / NIF', doc(e.doc)], ['Inscrição Municipal', ou(e.im)], ['Telefone', fone(e.fone)]]);
  linha([['Nome / Nome Empresarial', ou(e.nome), 2], ['E-mail', ou(e.email)]]);
  linha([['Endereço', ou(e.end), 2], ['Município / UF', `${ou(n.xLocEmi)}${e.uf ? ' / ' + e.uf : ''}`]]);
  linha([['Código IBGE / CEP', `${ou(e.mun)} / ${cep(e.cep)}`], ['Simples Nacional na Data de Competência', OP_SIMPLES[d.opSimpNac] || '-', 2]]);
  linha([['Regime de Apuração Tributária pelo Simples Nacional', REG_AP[d.regApTribSN] || '-']]);

  // ----- tomador -----
  titulo('Tomador / Adquirente');
  if (n.toma && (n.toma.doc || n.toma.nome)) {
    const t = n.toma, et = enderecoToma(n);
    const munT = nomeMunicipio(n, et.cMun);
    linha([['CNPJ / CPF / NIF', doc(t.doc)], ['Inscrição Municipal', ou(t.im)], ['Telefone', fone(t.fone)]]);
    linha([['Nome / Nome Empresarial', ou(t.nome), 2], ['E-mail', ou(t.email)]]);
    linha([['Endereço', et.texto, 2], ['Município / UF', `${munT || '-'}${ufDe(et.cMun) ? ' / ' + ufDe(et.cMun) : ''}`]]);
    linha([['Código IBGE / CEP', `${ou(et.cMun)} / ${et.cep}`]]);
  } else aviso('TOMADOR DO SERVIÇO NÃO IDENTIFICADO NA NFS-e');

  titulo('Destinatário da Operação');
  aviso('O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE');
  titulo('Intermediário da Operação');
  if (n.interm && (n.interm.doc || n.interm.nome)) linha([['CNPJ / CPF / NIF', doc(n.interm.doc)], ['Nome / Nome Empresarial', ou(n.interm.nome), 2]]);
  else aviso('INTERMEDIÁRIO DO SERVIÇO NÃO IDENTIFICADO NA NFS-e');

  // ----- serviço -----
  titulo('Serviço Prestado');
  linha([['Código de Tributação Nacional', ou(d.cTribNac)], ['Código de Tributação Municipal', ou(d.cTribMun)], ['Código da NBS', ou(d.cNBS)], ['Local da Prestação', `${ou(n.xLocPrestacao)}${e.uf ? ' - ' + e.uf : ''}`]]);
  linha([['Descrição do Código de Tributação Nacional', ou(n.xTribNac)]]);
  linha([['Descrição do Serviço', ou(d.xDescServ)]]);

  // ----- tributação municipal -----
  titulo('Tributação Municipal (ISSQN)');
  linha([['Tipo de Tributação do ISSQN', TRIB_ISS[d.tribISSQN] || '-'], ['Município de Incidência do ISSQN', `${ou(n.xLocIncid)}${(ufDe(n.cLocIncid) || e.uf) ? ' - ' + (ufDe(n.cLocIncid) || e.uf) : ''}`], ['Regime Especial de Tributação', REG_ESP[d.regEspTrib] || 'Nenhum'], ['Retenção do ISSQN', RET_ISS[d.tpRet] || '-']]);
  linha([['Tipo de Imunidade', ou(d.tpImunidade)], ['Suspensão da Exigibilidade', ou(d.tpSusp)], ['Nº Processo Suspensão', ou(d.nProcSusp)], ['Benefício Municipal', ou(d.tpBM)]]);
  linha([['Total Deduções/Reduções', '-'], ['Desconto Incondicionado', d.vDescIncond ? brl(d.vDescIncond) : '-'], ['BC ISSQN', n.vBC ? brl(n.vBC) : '-'], ['Alíquota Aplicada', n.pAliqAplic ? pct(n.pAliqAplic) : (d.opSimpNac === '3' || d.opSimpNac === '2' ? 'Simples Nacional' : '-')], ['ISSQN Apurado', n.vISSQN ? brl(n.vISSQN) : '-']]);

  // ----- tributação federal -----
  titulo('Tributação Federal (exceto CBS)');
  const retCS = Number(d.vRetCSLL || 0) + (d.tpRetPisCofins === '1' ? Number(d.vPis || 0) + Number(d.vCofins || 0) : 0);
  linha([['IRRF', d.vRetIRRF ? brl(d.vRetIRRF) : '-'], ['Contribuição Previdenciária - Retida', d.vRetCP ? brl(d.vRetCP) : '-'], ['Contribuições Sociais - Retidas', retCS ? brl(retCS) : '-'], ['PIS - Débito Apuração Própria', d.vPis ? brl(d.vPis) : '-'], ['COFINS - Débito Apuração Própria', d.vCofins ? brl(d.vCofins) : '-']]);

  // ----- IBS / CBS -----
  if (n.ibs) {
    const b = n.ibs;
    titulo('Tributação IBS / CBS');
    linha([['CST / cClassTrib', `${ou(b.cst)} / ${ou(b.cClass)}`], ['Indicador de Operação / Código IBGE / Município / UF de Incidência', `${ou(b.cIndOp)} / ${ou(b.cLocIncid)} / ${ou(b.xLocIncid || n.xLocIncid)} / ${ufDe(b.cLocIncid || n.cLocIncid) || e.uf || '-'}`, 2], ['Base de Cálculo Após Exclusões e Reduções', b.vBC ? brl(b.vBC) : '-']]);
    linha([['Red. Alíquota IBS', b.pRedUF || b.pRedMun ? pct(b.pRedUF || b.pRedMun) : '-'], ['Red. Alíquota CBS', b.pRedCBS ? pct(b.pRedCBS) : '-'], ['Alíquota IBS UF', b.pIBSUF ? pct(b.pIBSUF) : '-'], ['Alíquota IBS Mun', b.pIBSMun ? pct(b.pIBSMun) : '-']]);
    linha([['Alíq. Efetiva Municipal - IBS', b.pEfetMun ? pct(b.pEfetMun) : '-'], ['Valor Apurado Municipal - IBS', b.vIBSMun ? brl(b.vIBSMun) : '-'], ['Alíq. Efetiva Estadual - IBS', b.pEfetUF ? pct(b.pEfetUF) : '-'], ['Valor Apurado Estadual - IBS', b.vIBSUF ? brl(b.vIBSUF) : '-']]);
    linha([['Valor Total Apurado - IBS', b.vIBS ? brl(b.vIBS) : '-'], ['Alíquota - CBS', b.pCBS ? pct(b.pCBS) : '-'], ['Alíquota Efetiva - CBS', b.pEfetCBS ? pct(b.pEfetCBS) : '-'], ['Valor Total Apurado - CBS', b.vCBS ? brl(b.vCBS) : '-']]);
  }

  // ----- valor total -----
  titulo('Valor Total da NFS-e');
  const issRet = d.tpRet === '2' && n.vISSQN ? Number(n.vISSQN) : 0;
  const totRet = issRet + Number(d.vRetIRRF || 0) + Number(d.vRetCP || 0) + retCS;
  const totIbsCbs = n.ibs ? Number(n.ibs.vIBS || 0) + Number(n.ibs.vCBS || 0) : 0;
  linha([['Valor da Operação / Serviço', brl(d.vServ)], ['Desconto Incondicionado', d.vDescIncond ? brl(d.vDescIncond) : '-'], ['Desconto Condicionado', d.vDescCond ? brl(d.vDescCond) : '-'], ['Total das Retenções (ISSQN / Federais)', totRet ? brl(totRet) : '-']]);
  linha([['Valor Líquido da NFS-e', brl(n.vLiq || d.vServ)], ['Total do IBS/CBS', n.ibs ? brl(totIbsCbs) : '-'], ['Valor Líquido da NFS-e + IBS/CBS', n.ibs && n.ibs.vTotNF ? brl(n.ibs.vTotNF) : brl(n.vLiq || d.vServ), 1.4]]);

  // ----- informações complementares -----
  titulo('Informações Complementares');
  const tot = [];
  if (d.pTotTribSN) tot.push(`Totais aproximados dos tributos (Simples Nacional): ${pct(d.pTotTribSN)}`);
  else if (d.vTotTribFed || d.vTotTribEst || d.vTotTribMun) tot.push(`Totais aproximados dos tributos: Federais ${brl(d.vTotTribFed || 0)} | Estaduais ${brl(d.vTotTribEst || 0)} | Municipais ${brl(d.vTotTribMun || 0)}`);
  else if (d.pTotTribFed || d.pTotTribEst || d.pTotTribMun) tot.push(`Totais aproximados dos tributos: Federais ${pct(d.pTotTribFed || 0)} | Estaduais ${pct(d.pTotTribEst || 0)} | Municipais ${pct(d.pTotTribMun || 0)}`);
  const info = [d.infoCompl, d.xPed ? `Pedido: ${d.xPed}` : '', ...tot].filter(Boolean).join(' | ');
  const textoInfo = info || '-';
  pdf.font(NF(false)).fontSize(7);
  const altInfo = Math.max(48, 6 + pdf.heightOfString(textoInfo, { width: LARG - 8 }));
  pdf.lineWidth(FINO).rect(X0, y, LARG, altInfo).strokeColor('#000').stroke();
  pdf.fillColor('#000').text(textoInfo, X0 + 4, y + 4, { width: LARG - 8 });
  y += altInfo;

  // borda externa de 1 pt
  pdf.lineWidth(1).rect(X0 - 0.5, MG - 0.5, LARG + 1, y - MG + 1).strokeColor('#000').stroke();

  // marca d'água
  if (cancelada || substituida) {
    pdf.save();
    pdf.fillColor('#a6a6a6', 0.55).font(NF(true)).fontSize(substituida ? 70 : 84);
    pdf.rotate(-40, { origin: [PAG_L / 2, PAG_A / 2] });
    pdf.text(cancelada ? 'CANCELADA' : 'SUBSTITUÍDA', 0, PAG_A / 2 - 40, { width: PAG_L, align: 'center', lineBreak: false });
    pdf.restore();
  }
  pdf.end();
  return pronto;
}

module.exports = { gerarDanfsePdf, lerNfse };
