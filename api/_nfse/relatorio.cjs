// Relatório estratégico de faturamento por NFS-e (por cliente, por ano) + PDF.
// Funções puras: recebem as notas e devolvem números/gráficos. O handler cuida do banco.

const PDFDocument = require('pdfkit');

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const MESES_LONGO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const dig = (s) => String(s || '').replace(/\D/g, '');
const normDesc = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const chaveDesc = (s) => normDesc(s).toUpperCase();
const bonito = (s) => {
  const t = normDesc(s);
  if (!t) return 'Sem descrição';
  return t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase() : t;
};
const brl = (v) => 'R$ ' + Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct1 = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
const dataBR = (iso) => String(iso || '').slice(0, 10).split('-').reverse().join('/');

function fmtCNPJ(d) {
  const x = dig(d);
  if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5');
  if (x.length === 11) return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');
  return d || '';
}

const LIMITES = {
  '2': { nome: 'limite anual do MEI', valor: 81000 },
  '3': { nome: 'limite anual do Simples Nacional', valor: 4800000 },
};
const REGIMES = { '1': 'Não optante pelo Simples', '2': 'MEI', '3': 'Simples Nacional (ME/EPP)' };

const codigoDe = (n) => {
  const s = n.servico || {};
  return dig(s.codigoTributacaoNacional || s.codTribNac || '');
};
const descDe = (n) => normDesc((n.servico && n.servico.descricao) || n.descricao);

function chaveServico(d, agrupar) {
  if (agrupar === 'descricao') return chaveDesc(d.desc) || 'SEM DESCRICAO';
  return d.cod || chaveDesc(d.desc) || 'SEM CODIGO';
}
const chaveTomador = (d) => d.doc || ('N:' + String(d.nome || '').toUpperCase());

/**
 * @param {object[]} notas autorizadas, produção, do ano (valor, competencia, descricao, tomador_doc, tomador_nome, servico, numero_nfse)
 * @param {object} op { ano, mesDe, mesAte, servico, tomador, agrupar, hoje:'YYYY-MM-DD', totalAnoAnterior:{mes:valor}, regimeOp, cliente:{nome,cnpj} }
 */
function agregar(notas, op) {
  const ano = Number(op.ano);
  const mesDe = Math.min(12, Math.max(1, Number(op.mesDe) || 1));
  const mesAte = Math.min(12, Math.max(mesDe, Number(op.mesAte) || 12));
  const agrupar = op.agrupar === 'descricao' ? 'descricao' : 'codigo';
  const hoje = op.hoje || new Date().toISOString().slice(0, 10);
  const anoAtual = Number(hoje.slice(0, 4));
  const mesAtual = Number(hoje.slice(5, 7));

  const dados = (notas || [])
    .filter((n) => n.competencia)
    .map((n) => ({
      valor: Number(n.valor) || 0,
      mes: Number(String(n.competencia).slice(5, 7)),
      doc: dig(n.tomador_doc),
      nome: String(n.tomador_nome || '').trim() || 'Não informado',
      cod: codigoDe(n),
      desc: descDe(n),
    }));

  // ---- rótulos dos serviços (descrição mais frequente de cada grupo)
  const gruposServ = new Map();
  for (const d of dados) {
    const k = chaveServico(d, agrupar);
    const g = gruposServ.get(k) || { key: k, cod: d.cod, valor: 0, notas: 0, descs: new Map() };
    g.valor += d.valor; g.notas += 1;
    g.descs.set(d.desc, (g.descs.get(d.desc) || 0) + 1);
    gruposServ.set(k, g);
  }
  const rotuloServ = (g) => {
    const desc = [...g.descs.entries()].sort((a, b) => b[1] - a[1])[0];
    const txt = bonito(desc ? desc[0] : '');
    return agrupar === 'codigo' && g.cod ? `${g.cod} — ${txt}` : txt;
  };
  const opcoesServico = [...gruposServ.values()].sort((a, b) => b.valor - a.valor).map((g) => ({ key: g.key, label: rotuloServ(g), valor: round2(g.valor), notas: g.notas }));

  const gruposTom = new Map();
  for (const d of dados) {
    const k = chaveTomador(d);
    const g = gruposTom.get(k) || { key: k, doc: d.doc, nome: d.nome, valor: 0, notas: 0 };
    g.valor += d.valor; g.notas += 1;
    gruposTom.set(k, g);
  }
  const opcoesTomador = [...gruposTom.values()].sort((a, b) => b.valor - a.valor).map((g) => ({ key: g.key, label: g.nome, valor: round2(g.valor), notas: g.notas }));

  // ---- limite do regime: sempre o ano inteiro, sem filtros
  const limDef = LIMITES[String(op.regimeOp)] || null;
  const acumuladoAno = dados.reduce((s, d) => s + d.valor, 0);
  const limite = limDef ? {
    nome: limDef.nome, valor: limDef.valor, acumulado: round2(acumuladoAno),
    percentual: (acumuladoAno / limDef.valor) * 100, restante: Math.max(0, limDef.valor - acumuladoAno),
  } : null;

  // ---- aplica os filtros
  const f = dados.filter((d) => d.mes >= mesDe && d.mes <= mesAte
    && (!op.servico || chaveServico(d, agrupar) === op.servico)
    && (!op.tomador || chaveTomador(d) === op.tomador));

  const total = f.reduce((s, d) => s + d.valor, 0);
  const qtd = f.length;

  const porMes = MESES.map((nome, i) => ({ mes: i + 1, nome, valor: 0, notas: 0 }));
  for (const d of f) { porMes[d.mes - 1].valor += d.valor; porMes[d.mes - 1].notas += 1; }
  let acum = 0;
  const meses = porMes.filter((m) => m.mes >= mesDe && m.mes <= mesAte).map((m, i, arr) => {
    acum += m.valor;
    const ant = i > 0 ? arr[i - 1] : null;
    const variacao = ant && ant.valor > 0 ? ((m.valor - ant.valor) / ant.valor) * 100 : null;
    return { mes: m.mes, nome: m.nome, valor: round2(m.valor), notas: m.notas, acumulado: round2(acum), variacao };
  });

  // ---- serviços e tomadores no período
  const mapServ = new Map();
  for (const d of f) {
    const k = chaveServico(d, agrupar);
    const g = mapServ.get(k) || { key: k, valor: 0, notas: 0 };
    g.valor += d.valor; g.notas += 1; mapServ.set(k, g);
  }
  const porServico = [...mapServ.values()].sort((a, b) => b.valor - a.valor).map((g) => ({
    key: g.key, label: rotuloServ(gruposServ.get(g.key)), valor: round2(g.valor), notas: g.notas, percentual: total ? (g.valor / total) * 100 : 0,
  }));

  const mapTom = new Map();
  for (const d of f) {
    const k = chaveTomador(d);
    const g = mapTom.get(k) || { key: k, nome: d.nome, valor: 0, notas: 0, meses: new Set() };
    g.valor += d.valor; g.notas += 1; g.meses.add(d.mes); mapTom.set(k, g);
  }
  const porTomador = [...mapTom.values()].sort((a, b) => b.valor - a.valor).map((g) => ({
    key: g.key, nome: g.nome, valor: round2(g.valor), notas: g.notas, meses: g.meses.size, percentual: total ? (g.valor / total) * 100 : 0,
  }));

  // ---- indicadores
  const comValor = meses.filter((m) => m.valor > 0);
  const melhor = comValor.length ? comValor.reduce((a, b) => (b.valor > a.valor ? b : a)) : null;
  const primeiroAtivo = comValor.length ? comValor[0].mes : mesDe;
  const ultimoMes = ano === anoAtual ? Math.min(mesAte, mesAtual) : mesAte;
  const mesesAtivos = Math.max(1, ultimoMes - primeiroAtivo + 1);
  const mediaMensal = total / mesesAtivos;
  const semFiltro = !op.servico && !op.tomador;
  let projecao = null;
  if (semFiltro && ano === anoAtual && mesAte === 12 && ultimoMes < 12 && total > 0) projecao = total + mediaMensal * (12 - ultimoMes);

  let anterior = null;
  if (op.totalAnoAnterior && semFiltro) {
    let soma = 0;
    for (let m = mesDe; m <= mesAte; m++) soma += Number(op.totalAnoAnterior[m]) || 0;
    if (soma > 0) anterior = { valor: round2(soma), variacao: ((total - soma) / soma) * 100 };
  }

  const recorrentes = porTomador.filter((t) => t.meses >= 2);
  const recorrentesValor = recorrentes.reduce((s, t) => s + t.valor, 0);
  const top3 = porTomador.slice(0, 3).reduce((s, t) => s + t.percentual, 0);

  // ---- destaques em texto
  const destaques = [];
  if (qtd) {
    destaques.push(`No período, foram ${qtd} nota${qtd > 1 ? 's' : ''} autorizada${qtd > 1 ? 's' : ''}, somando ${brl(total)}, com ticket médio de ${brl(total / qtd)}.`);
    if (melhor && comValor.length > 1) destaques.push(`O melhor mês foi ${MESES_LONGO[melhor.mes - 1]}, com ${brl(melhor.valor)} (${pct1((melhor.valor / total) * 100)} do total).`);
    const ult = comValor.length >= 2 ? comValor[comValor.length - 1] : null;
    if (ult && ult.variacao !== null && Math.abs(ult.variacao) >= 1) {
      destaques.push(`Em ${MESES_LONGO[ult.mes - 1]}, o faturamento ${ult.variacao >= 0 ? 'subiu' : 'caiu'} ${pct1(Math.abs(ult.variacao))} em relação ao mês anterior.`);
    }
    if (porServico.length) {
      const s = porServico[0];
      destaques.push(porServico.length === 1
        ? `Todo o faturamento vem de um único tipo de serviço: ${s.label}.`
        : `O serviço com maior peso é "${s.label}", com ${pct1(s.percentual)} do faturamento.`);
    }
    if (porTomador.length > 1) {
      const t = porTomador[0];
      if (t.percentual >= 40) destaques.push(`Atenção à concentração: ${t.nome} responde por ${pct1(t.percentual)} do faturamento. Depender de poucos tomadores aumenta o risco se algum deles parar de contratar.`);
      else destaques.push(`Os 3 maiores tomadores representam ${pct1(top3)} do faturamento, o que indica uma carteira ${top3 < 50 ? 'bem distribuída' : 'moderadamente concentrada'}.`);
    }
    if (recorrentes.length) destaques.push(`${recorrentes.length} tomador${recorrentes.length > 1 ? 'es' : ''} ${recorrentes.length > 1 ? 'compraram' : 'comprou'} em 2 meses ou mais (receita recorrente), representando ${pct1((recorrentesValor / total) * 100)} do faturamento.`);
    if (projecao) destaques.push(`Mantida a média mensal de ${brl(mediaMensal)}, a projeção até dezembro é de ${brl(projecao)}.`);
    if (anterior) destaques.push(`Em relação ao mesmo período de ${ano - 1} (${brl(anterior.valor)}), houve ${anterior.variacao >= 0 ? 'crescimento' : 'queda'} de ${pct1(Math.abs(anterior.variacao))}.`);
  } else {
    destaques.push('Não há notas autorizadas neste filtro.');
  }
  if (limite) {
    const p = limite.percentual;
    let t = `No ano de ${ano}, as notas somam ${brl(limite.acumulado)}, ou ${pct1(p)} do ${limite.nome} (${brl(limite.valor)}); restam ${brl(limite.restante)}.`;
    if (p >= 90) t += ' O limite está muito próximo: vale acompanhar de perto com o contador.';
    else if (p >= 70) t += ' Já passou de 70% do limite: é hora de planejar.';
    destaques.push(t);
  }

  return {
    cliente: op.cliente || null,
    regime: REGIMES[String(op.regimeOp)] || null,
    ano, mesDe, mesAte, agrupar, hoje,
    filtros: { servico: op.servico || '', tomador: op.tomador || '' },
    opcoes: { servicos: opcoesServico, tomadores: opcoesTomador },
    kpis: {
      total: round2(total), notas: qtd, ticketMedio: qtd ? round2(total / qtd) : 0, tomadores: porTomador.length,
      melhorMes: melhor ? { mes: melhor.mes, nome: melhor.nome, valor: melhor.valor } : null,
      mediaMensal: round2(mediaMensal), mesesAtivos, projecao: projecao ? round2(projecao) : null, anterior,
      concentracaoTop3: top3, recorrentes: recorrentes.length,
    },
    meses, porServico, porTomador, limite, destaques,
  };
}

const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;

// ====================================================================== PDF
const COR = { escuro: '#0a0b0d', ouro: '#C9960A', barra: '#A87400', barra2: '#E3C77A', txt: '#1e293b', sub: '#64748b', linha: '#e2e8f0', fundo: '#f8fafc', verde: '#15803d', ambar: '#b45309', verm: '#b91c1c' };
const W = 595.28, H = 841.89, M = 36, LARG = W - M * 2;
const limpa = (s) => String(s == null ? '' : s).replace(/[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018-\u201D\u2022\u2026]/g, '');

function ajusta(doc, texto, larg, fonte, tam) {
  doc.font(fonte).fontSize(tam);
  let t = limpa(texto);
  if (doc.widthOfString(t) <= larg) return t;
  while (t.length > 1 && doc.widthOfString(t + '…') > larg) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}
function txt(doc, texto, x, y, o = {}) {
  const { fonte = 'Helvetica', tam = 9, cor = COR.txt, larg, align = 'left' } = o;
  doc.font(fonte).fontSize(tam).fillColor(cor);
  const t = larg ? ajusta(doc, texto, larg, fonte, tam) : limpa(texto);
  doc.text(t, x, y, { lineBreak: false, width: larg, align });
}
function paragrafo(doc, texto, x, y, larg, o = {}) {
  const { fonte = 'Helvetica', tam = 9, cor = COR.txt } = o;
  doc.font(fonte).fontSize(tam).fillColor(cor);
  const h = doc.heightOfString(limpa(texto), { width: larg });
  doc.text(limpa(texto), x, y, { width: larg });
  return h;
}
const compacto = (v) => {
  const n = Number(v) || 0;
  if (n >= 1e6) return (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi';
  if (n >= 1e4) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil';
  if (n >= 1e3) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
};
function escalaNice(max) {
  if (max <= 0) return { topo: 1, passo: 0.25 };
  const exp = Math.pow(10, Math.floor(Math.log10(max)));
  const f = max / exp;
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  const topo = n * exp;
  return { topo, passo: topo / 4 };
}

function cabecalhoPagina(doc, rel, primeira) {
  doc.rect(0, 0, W, primeira ? 70 : 38).fill(COR.escuro);
  doc.roundedRect(M, primeira ? 18 : 8, 30, 30, 8).fill(COR.ouro);
  doc.save().lineWidth(2.4).lineCap('round').strokeColor(COR.escuro);
  const oy = primeira ? 18 : 8;
  doc.moveTo(M + 8, oy + 22).bezierCurveTo(M + 12, oy + 17, M + 17, oy + 13, M + 23, oy + 8).stroke();
  doc.moveTo(M + 23, oy + 8).lineTo(M + 23, oy + 15).moveTo(M + 23, oy + 8).lineTo(M + 16, oy + 8).stroke();
  doc.restore();
  txt(doc, 'AGGIO', M + 40, oy + 2, { fonte: 'Helvetica-Bold', tam: 16, cor: COR.ouro });
  txt(doc, 'CONTÁBIL', M + 41, oy + 20, { fonte: 'Helvetica', tam: 7, cor: '#8b8f98' });
  if (primeira) {
    txt(doc, 'Relatório de Faturamento', W - M - 260, 22, { fonte: 'Helvetica-Bold', tam: 14, cor: '#ffffff', larg: 260, align: 'right' });
    txt(doc, 'Notas fiscais de serviço (NFS-e)', W - M - 260, 42, { tam: 9, cor: '#a8adb8', larg: 260, align: 'right' });
  } else {
    txt(doc, `${rel.cliente ? rel.cliente.nome : ''} · ${rel.ano}`, W - M - 330, 14, { tam: 9, cor: '#a8adb8', larg: 330, align: 'right' });
  }
}

function titulo(doc, t, y, sub) {
  doc.rect(M, y + 1, 3, 12).fill(COR.ouro);
  txt(doc, t, M + 9, y, { fonte: 'Helvetica-Bold', tam: 11, cor: COR.txt });
  if (sub) txt(doc, sub, M + 9, y + 14, { tam: 8, cor: COR.sub, larg: LARG - 9 });
  return y + (sub ? 30 : 22);
}

function kpi(doc, x, y, w, h, rotulo, valor, nota, corValor) {
  doc.roundedRect(x, y, w, h, 8).fillAndStroke(COR.fundo, COR.linha);
  txt(doc, rotulo, x + 10, y + 9, { tam: 7.5, cor: COR.sub, larg: w - 20 });
  txt(doc, valor, x + 10, y + 22, { fonte: 'Helvetica-Bold', tam: w > 150 ? 15 : 13, cor: corValor || COR.txt, larg: w - 20 });
  if (nota) txt(doc, nota, x + 10, y + h - 15, { tam: 7.5, cor: COR.sub, larg: w - 20 });
}

function graficoMensal(doc, rel, y) {
  const x0 = M + 34, larg = LARG - 34, alt = 150;
  const meses = rel.meses;
  const max = Math.max(...meses.map((m) => m.valor), 0);
  const esc = escalaNice(max);
  // grade
  for (let i = 0; i <= 4; i++) {
    const gy = y + alt - (alt * i) / 4;
    doc.moveTo(x0, gy).lineTo(x0 + larg, gy).lineWidth(i === 0 ? 0.8 : 0.4).strokeColor(i === 0 ? '#94a3b8' : COR.linha).stroke();
    txt(doc, compacto(esc.passo * i), M, gy - 4, { tam: 7, cor: COR.sub, larg: 30, align: 'right' });
  }
  const n = meses.length;
  const slot = larg / n;
  const bw = Math.min(34, slot * 0.62);
  meses.forEach((m, i) => {
    const cx = x0 + slot * i + slot / 2;
    const bh = esc.topo ? (m.valor / esc.topo) * alt : 0;
    if (m.valor > 0) {
      const r = Math.min(4, bh / 2);
      doc.roundedRect(cx - bw / 2, y + alt - bh, bw, bh, r).fill(COR.barra);
      doc.rect(cx - bw / 2, y + alt - Math.min(bh, r + 1), bw, Math.min(bh, r + 1)).fill(COR.barra); // base reta
      txt(doc, compacto(m.valor), cx - 25, y + alt - bh - 11, { tam: 7.5, fonte: 'Helvetica-Bold', cor: COR.txt, larg: 50, align: 'center' });
    }
    txt(doc, m.nome, cx - 20, y + alt + 6, { tam: 8, cor: COR.sub, larg: 40, align: 'center' });
    if (m.notas) txt(doc, `${m.notas} nota${m.notas > 1 ? 's' : ''}`, cx - 25, y + alt + 16, { tam: 6.5, cor: '#94a3b8', larg: 50, align: 'center' });
  });
  return y + alt + 30;
}

function listaBarras(doc, itens, y, o = {}) {
  const { max = 7, rotuloLarg = 215, cor = COR.barra } = o;
  let lista = itens.slice(0, max);
  if (itens.length > max) {
    const resto = itens.slice(max);
    lista = lista.concat([{ label: `Outros (${resto.length})`, nome: `Outros (${resto.length})`, valor: resto.reduce((s, i) => s + i.valor, 0), percentual: resto.reduce((s, i) => s + i.percentual, 0), notas: resto.reduce((s, i) => s + i.notas, 0), outros: true }]);
  }
  const maxV = Math.max(...lista.map((i) => i.valor), 1);
  const barX = M + rotuloLarg + 8, barW = LARG - rotuloLarg - 8 - 118;
  lista.forEach((it, i) => {
    const ry = y + i * 20;
    txt(doc, it.label || it.nome, M, ry + 2, { tam: 8.5, larg: rotuloLarg });
    doc.roundedRect(barX, ry, barW, 13, 3).fill('#f1f5f9');
    const w = Math.max(2, (it.valor / maxV) * barW);
    doc.roundedRect(barX, ry, w, 13, 3).fill(it.outros ? '#cbd5e1' : cor);
    txt(doc, brl(it.valor), barX + barW + 8, ry + 2, { tam: 8.5, fonte: 'Helvetica-Bold', larg: 70 });
    txt(doc, pct1(it.percentual), barX + barW + 80, ry + 2, { tam: 8, cor: COR.sub, larg: 34, align: 'right' });
  });
  return y + lista.length * 20 + 6;
}

function gerarPdf(rel) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 0, bufferPages: true, info: { Title: `Relatório de Faturamento NFS-e ${rel.ano}`, Author: 'Aggio Contábil' } });
    const partes = [];
    doc.on('data', (c) => partes.push(c));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);

    const k = rel.kpis;
    const periodo = rel.mesDe === 1 && rel.mesAte === 12 ? `Ano de ${rel.ano}` : `${MESES_LONGO[rel.mesDe - 1]} a ${MESES_LONGO[rel.mesAte - 1]} de ${rel.ano}`;
    const filtroTxt = [];
    if (rel.filtros.servico) { const s = rel.opcoes.servicos.find((x) => x.key === rel.filtros.servico); if (s) filtroTxt.push('Serviço: ' + s.label); }
    if (rel.filtros.tomador) { const t = rel.opcoes.tomadores.find((x) => x.key === rel.filtros.tomador); if (t) filtroTxt.push('Tomador: ' + t.label); }

    cabecalhoPagina(doc, rel, true);
    let y = 86;
    txt(doc, rel.cliente ? rel.cliente.nome : '', M, y, { fonte: 'Helvetica-Bold', tam: 15, larg: LARG - 140 });
    txt(doc, `Gerado em ${dataBR(rel.hoje)}`, W - M - 130, y + 3, { tam: 8, cor: COR.sub, larg: 130, align: 'right' });
    y += 22;
    txt(doc, [rel.cliente && rel.cliente.cnpj ? 'CNPJ ' + fmtCNPJ(rel.cliente.cnpj) : '', rel.regime, periodo].filter(Boolean).join('  ·  '), M, y, { tam: 9, cor: COR.sub, larg: LARG });
    y += 14;
    if (filtroTxt.length) { txt(doc, 'Filtros aplicados — ' + filtroTxt.join('  ·  '), M, y, { tam: 8, cor: COR.ambar, larg: LARG }); y += 14; }
    y += 6;

    // KPIs
    const w4 = (LARG - 3 * 10) / 4;
    kpi(doc, M, y, w4, 56, 'Faturamento no período', brl(k.total), `${k.notas} nota${k.notas === 1 ? '' : 's'} autorizada${k.notas === 1 ? '' : 's'}`);
    kpi(doc, M + (w4 + 10), y, w4, 56, 'Ticket médio por nota', brl(k.ticketMedio), 'valor médio dos serviços');
    kpi(doc, M + (w4 + 10) * 2, y, w4, 56, 'Tomadores atendidos', String(k.tomadores), k.recorrentes ? `${k.recorrentes} recorrente${k.recorrentes > 1 ? 's' : ''} (2+ meses)` : 'clientes distintos');
    kpi(doc, M + (w4 + 10) * 3, y, w4, 56, 'Média mensal', brl(k.mediaMensal), `em ${k.mesesAtivos} mês${k.mesesAtivos > 1 ? 'es' : ''} de atividade`);
    y += 66;
    const w3 = (LARG - 2 * 10) / 3;
    kpi(doc, M, y, w3, 56, 'Melhor mês', k.melhorMes ? `${MESES_LONGO[k.melhorMes.mes - 1].replace(/^./, (c) => c.toUpperCase())}` : '—', k.melhorMes ? brl(k.melhorMes.valor) : '');
    kpi(doc, M + w3 + 10, y, w3, 56, k.projecao ? 'Projeção até dezembro' : 'Concentração (3 maiores)', k.projecao ? brl(k.projecao) : pct1(k.concentracaoTop3), k.projecao ? 'se mantida a média mensal' : 'do faturamento do período');
    if (k.anterior) kpi(doc, M + (w3 + 10) * 2, y, w3, 56, `Mesmo período de ${rel.ano - 1}`, brl(k.anterior.valor), `${k.anterior.variacao >= 0 ? '▲' : '▼'} ${pct1(Math.abs(k.anterior.variacao))}`.replace(/[▲▼]/g, k.anterior.variacao >= 0 ? '+' : '-'), k.anterior.variacao >= 0 ? COR.verde : COR.verm);
    else kpi(doc, M + (w3 + 10) * 2, y, w3, 56, 'Maior tomador', rel.porTomador[0] ? pct1(rel.porTomador[0].percentual) : '—', rel.porTomador[0] ? rel.porTomador[0].nome : '');
    y += 68;

    // limite
    if (rel.limite) {
      const l = rel.limite;
      const p = Math.min(100, l.percentual);
      const cor = l.percentual >= 90 ? COR.verm : l.percentual >= 70 ? COR.ambar : COR.verde;
      doc.roundedRect(M, y, LARG, 44, 8).fillAndStroke(COR.fundo, COR.linha);
      txt(doc, `Acompanhamento do ${l.nome} (ano ${rel.ano}, todas as notas)`, M + 10, y + 8, { tam: 8.5, fonte: 'Helvetica-Bold', larg: LARG - 20 });
      txt(doc, `${brl(l.acumulado)} de ${brl(l.valor)} — ${pct1(l.percentual)} utilizado`, M + 10, y + 21, { tam: 8, cor: COR.sub, larg: LARG - 20 });
      doc.roundedRect(M + 10, y + 33, LARG - 20, 6, 3).fill('#e2e8f0');
      doc.roundedRect(M + 10, y + 33, Math.max(3, ((LARG - 20) * p) / 100), 6, 3).fill(cor);
      y += 54;
    }

    // mensal
    y = titulo(doc, 'Faturamento mês a mês', y, 'Valor das notas autorizadas por competência');
    y = graficoMensal(doc, rel, y + 4) + 8;

    // serviços
    y = titulo(doc, rel.agrupar === 'codigo' ? 'Faturamento por tipo de serviço' : 'Faturamento por descrição do serviço', y, rel.agrupar === 'codigo' ? 'Agrupado pelo código de tributação nacional' : 'Agrupado pela descrição informada na nota');
    y = listaBarras(doc, rel.porServico, y + 2, { max: 6 }) + 6;

    // página 2
    doc.addPage();
    cabecalhoPagina(doc, rel, false);
    y = 56;
    y = titulo(doc, 'Principais tomadores', y, rel.porTomador.length > 1 ? `Os 3 maiores concentram ${pct1(k.concentracaoTop3)} do faturamento` : '');
    y = listaBarras(doc, rel.porTomador, y + 2, { max: 8, rotuloLarg: 200, cor: '#7a5800' }) + 10;

    y = titulo(doc, 'Resumo mês a mês', y);
    const cols = [{ t: 'Mês', x: M + 8, w: 70, a: 'left' }, { t: 'Notas', x: M + 90, w: 50, a: 'right' }, { t: 'Faturamento', x: M + 160, w: 110, a: 'right' }, { t: 'Variação', x: M + 300, w: 80, a: 'right' }, { t: 'Acumulado', x: M + 400, w: 110, a: 'right' }];
    doc.rect(M, y, LARG, 18).fill('#f1f5f9');
    cols.forEach((c) => txt(doc, c.t, c.x, y + 5, { fonte: 'Helvetica-Bold', tam: 8, cor: COR.sub, larg: c.w, align: c.a }));
    y += 18;
    const iniAtivo = rel.meses.findIndex((m) => m.valor > 0);
    rel.meses.slice(iniAtivo > 0 ? iniAtivo : 0).forEach((m, i) => {
      if (i % 2) doc.rect(M, y, LARG, 17).fill('#fafbfc');
      const v = m.variacao === null ? '—' : (m.variacao >= 0 ? '+' : '-') + pct1(Math.abs(m.variacao));
      txt(doc, MESES_LONGO[m.mes - 1].replace(/^./, (c) => c.toUpperCase()), cols[0].x, y + 4, { tam: 8.5, larg: cols[0].w });
      txt(doc, String(m.notas), cols[1].x, y + 4, { tam: 8.5, larg: cols[1].w, align: 'right' });
      txt(doc, brl(m.valor), cols[2].x, y + 4, { tam: 8.5, fonte: 'Helvetica-Bold', larg: cols[2].w, align: 'right' });
      txt(doc, v, cols[3].x, y + 4, { tam: 8.5, cor: m.variacao === null ? COR.sub : m.variacao >= 0 ? COR.verde : COR.verm, larg: cols[3].w, align: 'right' });
      txt(doc, brl(m.acumulado), cols[4].x, y + 4, { tam: 8.5, larg: cols[4].w, align: 'right' });
      y += 17;
    });
    doc.rect(M, y, LARG, 19).fill('#fdf6e3');
    txt(doc, 'Total', cols[0].x, y + 5, { fonte: 'Helvetica-Bold', tam: 8.5 });
    txt(doc, String(k.notas), cols[1].x, y + 5, { fonte: 'Helvetica-Bold', tam: 8.5, larg: cols[1].w, align: 'right' });
    txt(doc, brl(k.total), cols[2].x, y + 5, { fonte: 'Helvetica-Bold', tam: 8.5, larg: cols[2].w, align: 'right' });
    y += 31;

    y = titulo(doc, 'Destaques e pontos de atenção', y);
    for (const d of rel.destaques) {
      const h = doc.font('Helvetica').fontSize(9).heightOfString(limpa(d), { width: LARG - 16 });
      if (y + h > H - 70) { doc.addPage(); cabecalhoPagina(doc, rel, false); y = 56; }
      doc.circle(M + 4, y + 5, 2).fill(COR.ouro);
      paragrafo(doc, d, M + 14, y, LARG - 16, { tam: 9 });
      y += h + 7;
    }
    y += 6;
    paragrafo(doc, 'Como ler este relatório: considera somente NFS-e autorizadas em ambiente de produção, por mês de competência, pelo valor bruto dos serviços (antes de tributos). Não inclui vendas de mercadorias nem receitas sem NFS-e; por isso o acompanhamento do limite é uma referência e não substitui a apuração do contador.', M, y, LARG, { tam: 7.5, cor: COR.sub });

    // rodapé em todas as páginas
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      doc.moveTo(M, H - 34).lineTo(W - M, H - 34).lineWidth(0.5).strokeColor(COR.linha).stroke();
      txt(doc, 'Aggio Contábil · Relatório de faturamento por NFS-e', M, H - 26, { tam: 7.5, cor: COR.sub, larg: 300 });
      txt(doc, `Página ${i + 1} de ${range.count}`, W - M - 100, H - 26, { tam: 7.5, cor: COR.sub, larg: 100, align: 'right' });
    }
    doc.end();
  });
}

module.exports = { agregar, gerarPdf, MESES, LIMITES, REGIMES };
