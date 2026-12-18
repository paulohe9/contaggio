// DANFSe (Documento Auxiliar da NFS-e) gerado LOCALMENTE a partir do XML autorizado.
// A API oficial de geração do DANFSe foi descontinuada em 01/07/2026 (NT 008/2026): cada emissor gera o seu.
// O layout segue os blocos do DANFSe do Emissor Nacional (cabeçalho com chave e QR Code, emitente, tomador,
// serviço, tributação municipal, valores, totais aproximados, IBS/CBS e informações complementares).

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
    },
    toma: toma && { doc: val(toma, 'CNPJ') || val(toma, 'CPF'), nome: val(toma, 'xNome'), fone: val(toma, 'fone'), email: val(toma, 'email'), im: val(toma, 'IM'), end: no(toma, 'end') },
    interm: interm && { doc: val(interm, 'CNPJ') || val(interm, 'CPF'), nome: val(interm, 'xNome') },
    ibs: ib && {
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

// ---------- desenho ----------
const COR = { borda: '#9aa0a6', fundo: '#e9ecef', texto: '#111', rotulo: '#333' };
const M = 28; // margem
const LARG = 595.28 - 2 * M;

async function gerarDanfsePdf(xml, opcoes = {}) {
  const n = lerNfse(xml);
  const cancelada = opcoes.cancelada === true || n.cStat === '101';
  const pdf = new PDFDocument({ size: 'A4', margin: M, info: { Title: `DANFSe ${n.nNFSe}`, Author: n.emit?.nome || 'NFS-e', Subject: `NFS-e ${n.chave}` } });
  const partes = [];
  pdf.on('data', (c) => partes.push(c));
  const pronto = new Promise((ok) => pdf.on('end', () => ok(Buffer.concat(partes))));

  const qr = await QRCode.toBuffer((n.homolog ? CONSULTA.homologacao : CONSULTA.producao) + n.chave, { margin: 0, width: 300, errorCorrectionLevel: 'M' });
  const fim = () => 842 - M - 24;

  function marcaDagua() {
    const textos = [];
    if (n.homolog) textos.push('NFS-e SEM VALIDADE JURÍDICA');
    if (cancelada) textos.push('CANCELADA');
    textos.forEach((t, i) => {
      pdf.save();
      pdf.fillColor('#c00', 0.16).font('Helvetica-Bold').fontSize(t.length > 12 ? 42 : 90);
      pdf.rotate(-35, { origin: [297, 420 + i * 90] });
      pdf.text(t, 20, 400 + i * 90, { width: 560, align: 'center', lineBreak: false });
      pdf.restore();
    });
  }
  pdf.on('pageAdded', marcaDagua);
  marcaDagua();

  let y = M;
  const nova = () => { pdf.addPage(); y = M; };
  const garantir = (h) => { if (y + h > fim()) nova(); };

  function cabecalho() {
    pdf.rect(M, y, LARG, 78).strokeColor(COR.borda).lineWidth(0.7).stroke();
    pdf.fillColor(COR.texto).font('Helvetica-Bold').fontSize(15).text('DANFSe v1.0', M + 10, y + 10, { lineBreak: false });
    pdf.font('Helvetica').fontSize(9).text('Documento Auxiliar da NFS-e', M + 10, y + 29, { lineBreak: false });
    pdf.font('Helvetica-Bold').fontSize(11).text('NFS-e — Nota Fiscal de Serviço eletrônica', M + 10, y + 46, { lineBreak: false });
    pdf.font('Helvetica').fontSize(8.5).text(`Município de ${ou(n.xLocEmi)}${n.emit?.uf ? ' — ' + n.emit.uf : ''}`, M + 10, y + 61, { lineBreak: false });
    pdf.image(qr, M + LARG - 70, y + 6, { width: 64, height: 64 });
    pdf.font('Helvetica').fontSize(6).fillColor(COR.rotulo).text('Consulta pública pelo QR Code ou pela chave de acesso', M + LARG - 190, y + 36, { width: 112, align: 'right' });
    y += 78;
    // chave
    pdf.rect(M, y, LARG, 30).strokeColor(COR.borda).stroke();
    pdf.fillColor(COR.rotulo).font('Helvetica-Bold').fontSize(7).text('CHAVE DE ACESSO DA NFS-e', M + 6, y + 4, { lineBreak: false });
    pdf.fillColor(COR.texto).font('Helvetica').fontSize(10).text(n.chave, M + 6, y + 14, { lineBreak: false });
    y += 30;
  }

  function secao(titulo) {
    garantir(40);
    pdf.rect(M, y, LARG, 14).fillAndStroke(COR.fundo, COR.borda);
    pdf.fillColor(COR.texto).font('Helvetica-Bold').fontSize(8).text(titulo, M + 6, y + 3.5, { lineBreak: false });
    y += 14;
  }

  /** Linha de células. cada célula: [rótulo, valor, fração da largura] */
  function linha(celulas) {
    const soma = celulas.reduce((s, c) => s + (c[2] || 1), 0);
    let x = M;
    const larguras = celulas.map((c) => (LARG * (c[2] || 1)) / soma);
    pdf.font('Helvetica').fontSize(8.5);
    const alturas = celulas.map((c, i) => 12 + pdf.heightOfString(String(c[1]), { width: larguras[i] - 10 }) + 4);
    const h = Math.max(23, ...alturas);
    garantir(h);
    celulas.forEach((c, i) => {
      pdf.rect(x, y, larguras[i], h).strokeColor(COR.borda).lineWidth(0.7).stroke();
      pdf.fillColor(COR.rotulo).font('Helvetica-Bold').fontSize(6.8).text(String(c[0]).toUpperCase(), x + 5, y + 4, { width: larguras[i] - 10, lineBreak: false });
      pdf.fillColor(COR.texto).font('Helvetica').fontSize(8.5).text(String(c[1]), x + 5, y + 14, { width: larguras[i] - 10 });
      x += larguras[i];
    });
    y += h;
  }

  cabecalho();
  const d = n.dps || {};
  linha([['Número da NFS-e', ou(n.nNFSe)], ['Competência da NFS-e', dataBr(d.dCompet)], ['Data e hora da emissão da NFS-e', dataHora(n.dhProc)]]);
  linha([['Número da DPS', ou(d.nDPS)], ['Série da DPS', ou(d.serie)], ['Data e hora da emissão da DPS', dataHora(d.dhEmi)]]);
  linha([['Emitente da NFS-e', 'Prestador'], ['Situação da NFS-e', cancelada ? 'NFS-e Cancelada' : 'NFS-e Gerada'], ['Finalidade', FINALIDADE[d.finNFSe] || 'NFS-e regular']]);

  secao('EMITENTE DA NFS-e — PRESTADOR DO SERVIÇO');
  const e = n.emit || {};
  linha([['Nome / Nome empresarial', ou(e.nome), 2], ['CNPJ / CPF', doc(e.doc)], ['Inscrição municipal', ou(e.im)]]);
  linha([['Endereço', ou(e.end), 2], ['Município', `${ou(n.xLocEmi)}${e.uf ? ' - ' + e.uf : ''}`], ['CEP', cep(e.cep)]]);
  linha([['Telefone', fone(e.fone)], ['E-mail', ou(e.email), 2]]);
  linha([['Simples Nacional na data de competência', OP_SIMPLES[d.opSimpNac] || '-', 2], ['Regime de apuração tributária pelo SN', REG_AP[d.regApTribSN] || '-', 2]]);

  secao('TOMADOR DO SERVIÇO');
  if (n.toma) {
    const t = n.toma;
    linha([['Nome / Nome empresarial', ou(t.nome), 2], ['CNPJ / CPF', doc(t.doc)], ['Inscrição municipal', ou(t.im)]]);
    linha([['Endereço', enderecoDe(t.end), 2], ['Telefone', fone(t.fone)], ['E-mail', ou(t.email), 1.4]]);
  } else linha([['Tomador', 'Tomador do serviço não identificado na NFS-e']]);

  if (n.interm) { secao('INTERMEDIÁRIO DO SERVIÇO'); linha([['Nome', ou(n.interm.nome), 2], ['CNPJ / CPF', doc(n.interm.doc)]]); }
  else linha([['Intermediário do serviço', 'Não identificado na NFS-e']]);

  secao('SERVIÇO PRESTADO');
  linha([['Código de tributação nacional', `${ou(d.cTribNac && d.cTribNac.replace(/(\d{2})(\d{2})(\d{2})/, '$1.$2.$3'))}${n.xTribNac ? ' - ' + n.xTribNac : ''}`, 2], ['Código de tributação municipal', ou(d.cTribMun)]]);
  linha([['Local da prestação', ou(n.xLocPrestacao)], ['Município de incidência', ou(n.xLocIncid)], ['NBS', `${ou(d.cNBS)}${n.xNBS ? ' - ' + n.xNBS : ''}`, 2]]);
  linha([['Descrição do serviço', ou(d.xDescServ)]]);

  secao('TRIBUTAÇÃO MUNICIPAL');
  linha([['Tributação do ISSQN', TRIB_ISS[d.tribISSQN] || '-'], ['Município de incidência do ISSQN', ou(n.xLocIncid)], ['Regime especial de tributação', REG_ESP[d.regEspTrib] || 'Nenhum']]);
  linha([['Retenção do ISSQN', RET_ISS[d.tpRet] || '-'], ['Alíquota aplicada', n.pAliqAplic ? pct(n.pAliqAplic) : (d.opSimpNac === '3' ? 'Simples Nacional' : '-')], ['Valor do ISSQN', n.vISSQN ? brl(n.vISSQN) : '-']]);

  secao('VALOR TOTAL DA NFS-e');
  linha([['Valor do serviço', brl(d.vServ)], ['Desconto incondicionado', d.vDescIncond ? brl(d.vDescIncond) : '-'], ['Desconto condicionado', d.vDescCond ? brl(d.vDescCond) : '-'], ['ISSQN retido', d.tpRet === '2' && n.vISSQN ? brl(n.vISSQN) : '-']]);
  linha([['Valor líquido da NFS-e', brl(n.vLiq || d.vServ)], ['Totais aproximados dos tributos (Simples Nacional)', d.pTotTribSN ? `${pct(d.pTotTribSN)} (federais, estaduais e municipais)` : 'Não informado', 2]]);

  if (n.ibs) {
    const b = n.ibs;
    secao('IBS / CBS — REFORMA TRIBUTÁRIA');
    linha([['CST', `${ou(b.cst)}${CST_TXT[b.cst] ? ' - ' + CST_TXT[b.cst] : ''}`], ['Classificação tributária', ou(b.cClass)], ['Base de cálculo IBS/CBS', brl(b.vBC)]]);
    linha([['IBS estadual — alíquota / redução / efetiva', `${pct(b.pIBSUF)} / ${pct(b.pRedUF)} / ${pct(b.pEfetUF)}`], ['IBS municipal — alíquota / redução / efetiva', `${pct(b.pIBSMun)} / ${pct(b.pRedMun)} / ${pct(b.pEfetMun)}`], ['CBS — alíquota / redução / efetiva', `${pct(b.pCBS)} / ${pct(b.pRedCBS)} / ${pct(b.pEfetCBS)}`]]);
    linha([['Valor do IBS estadual', brl(b.vIBSUF)], ['Valor do IBS municipal', brl(b.vIBSMun)], ['Total do IBS', brl(b.vIBS)], ['Valor da CBS', brl(b.vCBS)]]);
  }

  secao('INFORMAÇÕES COMPLEMENTARES');
  linha([['Informações', d.infoCompl || '-']]);

  // rodapé em todas as páginas
  pdf.font('Helvetica').fontSize(6.5).fillColor(COR.rotulo).text(`NFS-e ${n.chave} — gerada por emissor próprio a partir do XML autorizado pela Sefin Nacional${n.homolog ? ' (AMBIENTE DE TESTE)' : ''}.`, M, Math.min(y + 8, 842 - M - 10), { width: LARG, lineBreak: false });
  pdf.end();
  return pronto;
}

module.exports = { gerarDanfsePdf, lerNfse };
