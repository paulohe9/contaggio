// Leitura do Extrato da Declaração do PGDAS-D (PDF) — base do faturamento, RBT12 e alertas de limite do Simples.
const PDFJS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'

let pdfjsPromise = null
function carregarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib)
  if (!pdfjsPromise) {
    pdfjsPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = PDFJS_URL
      s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; resolve(window.pdfjsLib) }
      s.onerror = () => { pdfjsPromise = null; reject(new Error('Não foi possível carregar o leitor de PDF.')) }
      document.head.appendChild(s)
    })
  }
  return pdfjsPromise
}

export async function extrairTextoPdf(file) {
  const lib = await carregarPdfJs()
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise
  let text = ''
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p)
    const tc = await page.getTextContent()
    let lastY = null
    for (const item of tc.items) {
      const y = item.transform ? item.transform[5] : null
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 3) text += '\n'
      text += item.str + ' '
      lastY = y
    }
    text += '\n'
  }
  return text
}

const MONEY_RE = '((?:\\d{1,3}(?:\\.\\d{3})*|\\d+),\\d{2})'
const parseMoney = (s) => parseFloat(String(s).replace(/\./g, '').replace(',', '.'))

export function parsePgdas(text) {
  const out = { meses: new Map(), nome: null, cnpj: null, anexo: null, pa: null, rpa: null }
  const clean = text.replace(/ /g, ' ').replace(/[ \t]{2,}/g, ' ')

  let m = clean.match(/CNPJ\s*(?:Matriz|B[áa]sico)?\s*:?\s*(\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2})/i)
  if (m) out.cnpj = m[1]
  m = clean.match(/Nome\s+empresarial\s*:?\s*([^\n]{3,120}?)\s*(?=\n|$|\s(?:CNPJ|Data\s+de\s+abertura|Per[ií]odo\s+de|Optante|Regime\s+de|N[ºo°]\s+da)\b)/i)
  if (m) out.nome = m[1].trim()
  m = clean.match(/Anexo\s+(III|II|IV|V|I)\b/i)
  if (m) out.anexo = m[1].toUpperCase()

  m = clean.match(/Per[ií]odo\s+de\s+Apura[çc][ãa]o\s*(?:\(PA\))?\s*:?\s*(?:\d{2}\/)?(0[1-9]|1[0-2])\/(\d{4})/i)
  if (m) out.pa = m[2] + '-' + m[1]

  const rpaIdx = clean.search(/Receita\s+Bruta\s+do\s+PA\s*\(RPA\)/i)
  if (rpaIdx >= 0) {
    const trecho = clean.slice(rpaIdx, rpaIdx + 400)
    const vals = [...trecho.matchAll(new RegExp(MONEY_RE, 'g'))].map((x) => parseMoney(x[1]))
    if (vals.length) out.rpa = vals[0] + (vals.length > 1 ? vals[1] : 0)
  }

  let escopo = clean
  const antIdx = clean.search(/Receitas?\s+Brutas?\s+Anteriores/i)
  if (antIdx >= 0) {
    const rest = clean.slice(antIdx)
    const endRel = rest.search(/Folha\s+de\s+Sal[áa]rios|2\.3\)|Fator\s+r|Valores\s+Fixos|Resumo\s+da\s+Declara|Receita\s+Bruta\s+do\s+PA/i)
    escopo = endRel > 0 ? rest.slice(0, endRel) : rest
  }
  const re = new RegExp('(?<![\\d/])(0[1-9]|1[0-2])\\/(\\d{4})\\s+' + MONEY_RE + '(?:\\s+' + MONEY_RE + '(?!\\s*\\/))?', 'g')
  for (const mm of escopo.matchAll(re)) {
    const comp = mm[2] + '-' + mm[1]
    const val = parseMoney(mm[3]) + (mm[4] !== undefined ? parseMoney(mm[4]) : 0)
    if (!isNaN(val)) out.meses.set(comp, (out.meses.get(comp) || 0) + val)
  }
  if (out.pa && out.rpa !== null && !isNaN(out.rpa)) out.meses.set(out.pa, out.rpa)
  return out
}

// RBT12 = soma dos 12 meses anteriores ao período de apuração.
export function calcularRbt12(parsed) {
  const [y, m] = parsed.pa.split('-').map(Number)
  let soma = 0
  let achados = 0
  for (let i = 1; i <= 12; i++) {
    const d = new Date(y, m - 1 - i, 1)
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    if (parsed.meses.has(k)) { soma += parsed.meses.get(k); achados++ }
  }
  return { rbt12: Math.round(soma * 100) / 100, mesesAchados: achados }
}

// Competência (yyyy-mm) de uma obrigação: usa o campo competencia; sem ele, o mês anterior ao vencimento.
export function competenciaDaObrigacao(o) {
  if (o.competencia) return String(o.competencia).slice(0, 7)
  if (!o.due_date) return null
  const [y, m] = String(o.due_date).slice(0, 10).split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
}

// DAS de cliente do Simples Nacional (MEI fica de fora).
export function ehDasSimples(obrigacao, cliente) {
  const trib = String((cliente && cliente.tributacao) || '')
  if (!trib.startsWith('simples')) return false
  return /\bDAS\b|PGDAS|Simples/i.test(String(obrigacao.title || ''))
}

export async function buscarExtrato(supabase, clientId, ym) {
  const { data } = await supabase.from('simples_extratos').select('id,competencia').eq('client_id', clientId).eq('competencia', ym + '-01').maybeSingle()
  return data || null
}

// Lê o PDF, confere empresa e competência e devolve os dados prontos para gravar.
export async function lerExtrato(file, { cnpjCliente, ymEsperado }) {
  const texto = await extrairTextoPdf(file)
  const p = parsePgdas(texto)
  if (!p.pa || p.rpa === null || !p.meses.size) {
    throw new Error('Não consegui ler este PDF. Use o Extrato da Declaração do PGDAS-D baixado no portal do Simples (não digitalizado).')
  }
  if (ymEsperado && p.pa !== ymEsperado) {
    const f = (s) => s.slice(5) + '/' + s.slice(0, 4)
    throw new Error('Este extrato é da competência ' + f(p.pa) + ', mas a guia é de ' + f(ymEsperado) + '.')
  }
  const so = (s) => String(s || '').replace(/\D/g, '')
  if (p.cnpj && cnpjCliente && so(p.cnpj).slice(0, 8) !== so(cnpjCliente).slice(0, 8)) {
    throw new Error('O CNPJ do extrato (' + p.cnpj + ') não é o do cliente desta guia.')
  }
  const { rbt12, mesesAchados } = calcularRbt12(p)
  return { parsed: p, rbt12, mesesAchados }
}

export async function salvarExtrato(supabase, { clientId, file, parsed, rbt12, userId }) {
  const path = 'extratos/' + clientId + '/' + parsed.pa + '_' + file.name.replace(/[^\w.\-]+/g, '_')
  const up = await supabase.storage.from('obligation-files').upload(path, file, { upsert: true, contentType: 'application/pdf' })
  if (up.error) throw up.error
  const meses = {}
  parsed.meses.forEach((v, k) => { meses[k] = Math.round(v * 100) / 100 })
  const row = {
    client_id: clientId, competencia: parsed.pa + '-01', anexo: parsed.anexo, rpa: parsed.rpa, rbt12,
    meses, arquivo_path: path, enviado_por: userId || null,
  }
  const { error } = await supabase.from('simples_extratos').upsert(row, { onConflict: 'client_id,competencia' })
  if (error) throw error
  return row
}
