import { useEffect, useState, useCallback } from 'react'
import { Routes, Route, NavLink, Navigate } from 'react-router-dom'
import { Home, FileText, FolderOpen, Receipt, MessageSquare, LogOut, Upload, Send, Calendar, Bell, ChevronLeft, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { enderecoPelaReceita } from '../../lib/emissor'
import EmitirOnline from './EmitirOnline'
import { nfseApi } from '../../lib/nfseOnline'

// Área do cliente do Contaggio: tudo aqui só enxerga a empresa do próprio login (garantido no banco por RLS).

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—')
const digitos = (s) => String(s || '').replace(/\D/g, '')
const tamanho = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB')
const hoje = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const feito = (s) => /conclu|entreg|pag|finaliz|transmit/i.test(s || '')
const diasAte = (d) => Math.round((new Date(String(d).slice(0, 10) + 'T12:00:00') - new Date(hoje() + 'T12:00:00')) / 86400000)

const S = {
  card: { background: 'white', border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, marginBottom: 16 },
  h1: { fontSize: 22, fontWeight: 800, color: '#1e293b', margin: '0 0 4px' },
  sub: { fontSize: 13, color: '#64748b', marginBottom: 20 },
  h2: { fontSize: 15, fontWeight: 700, color: '#1e293b', margin: '0 0 12px' },
  input: { width: '100%', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: 10, padding: '10px 12px', fontSize: 14, marginBottom: 12, background: 'white' },
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 },
  btn: { background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', border: 0, borderRadius: 10, padding: '10px 16px', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 },
  btn2: { background: 'white', color: '#334155', border: '1px solid #cbd5e1', borderRadius: 10, padding: '8px 12px', fontWeight: 600, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 },
  erro: { background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 },
  ok: { background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 },
  vazio: { textAlign: 'center', color: '#94a3b8', padding: 28, fontSize: 13 },
}

const COR = { pendente: ['#fef3c7', '#b45309'], recusado: ['#fee2e2', '#b91c1c'], enviado: ['#dbeafe', '#1d4ed8'], aprovado: ['#dcfce7', '#15803d'],
  aberta: ['#dbeafe', '#1d4ed8'], em_andamento: ['#fef3c7', '#b45309'], concluida: ['#dcfce7', '#15803d'], cancelada: ['#f1f5f9', '#64748b'],
  pendente_verificacao: ['#fef3c7', '#b45309'], nao_gerada: ['#f1f5f9', '#64748b'], autorizada: ['#dcfce7', '#15803d'], rejeitada: ['#fee2e2', '#b91c1c'], enviando: ['#dbeafe', '#1d4ed8'], cancelada_nf: ['#f1f5f9', '#64748b'] }
const ROTULO = { pendente: 'Pendente', recusado: 'Recusado', enviado: 'Em análise', aprovado: 'Aprovado', aberta: 'Aberta', em_andamento: 'Em andamento',
  concluida: 'Concluída', cancelada: 'Cancelada', autorizada: 'Autorizada', rejeitada: 'Rejeitada', enviando: 'Enviando', pendente_verificacao: 'Pendente', nao_gerada: 'Não gerada' }

function Etiqueta({ s }) {
  const c = COR[s] || ['#f1f5f9', '#475569']
  return <span style={{ background: c[0], color: c[1], fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{ROTULO[s] || s || '—'}</span>
}

async function abrirArquivo(path, buckets) {
  for (const b of buckets || ['client-documents']) {
    const { data } = await supabase.storage.from(b).createSignedUrl(path, 300)
    if (data && data.signedUrl) { window.open(data.signedUrl, '_blank'); return true }
  }
  alert('Não foi possível abrir o arquivo.')
  return false
}

/* ---------- Calendário ---------- */
const corEvento = (e) => (e.feito ? '#16a34a' : e.data < hoje() ? '#dc2626' : e.tipo === 'documento' ? '#d97706' : e.tipo === 'certidao' ? '#7c3aed' : '#4f46e5')
const nomeTipo = { obrigacao: 'Obrigação', documento: 'Documento', certidao: 'Certidão' }

function Calendario({ eventos }) {
  const [ref, setRef] = useState(() => { const d = new Date(); return { a: d.getFullYear(), m: d.getMonth() } })
  const [sel, setSel] = useState(hoje())
  const diasNoMes = new Date(ref.a, ref.m + 1, 0).getDate()
  const offset = new Date(ref.a, ref.m, 1).getDay()
  const celulas = []
  for (let i = 0; i < offset; i++) celulas.push(null)
  for (let d = 1; d <= diasNoMes; d++) celulas.push(d)
  const iso = (d) => ref.a + '-' + String(ref.m + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0')
  const porDia = {}
  eventos.forEach((e) => { if (!porDia[e.data]) porDia[e.data] = []; porDia[e.data].push(e) })
  const mover = (n) => setRef((r) => { const d = new Date(r.a, r.m + n, 1); return { a: d.getFullYear(), m: d.getMonth() } })
  const doDia = porDia[sel] || []
  const seta = { ...S.btn2, padding: '6px 8px' }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <button style={seta} onClick={() => mover(-1)} aria-label="Mês anterior"><ChevronLeft size={16} /></button>
        <div style={{ fontWeight: 800, color: '#1e293b', fontSize: 15 }}>{MESES[ref.m]} de {ref.a}</div>
        <button style={seta} onClick={() => mover(1)} aria-label="Próximo mês"><ChevronRight size={16} /></button>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 4, textAlign: 'center' }}>
        {['D', 'S', 'T', 'Q', 'Q', 'S', 'S'].map((x, i) => <div key={i} style={{ fontSize: 11, fontWeight: 700, color: '#94a3b8', padding: '4px 0' }}>{x}</div>)}
        {celulas.map((d, i) => {
          if (!d) return <div key={'v' + i} />
          const k = iso(d), evs = porDia[k] || [], ehHoje = k === hoje(), ehSel = k === sel
          return (
            <button key={k} onClick={() => setSel(k)} style={{
              border: ehSel ? '2px solid #4f46e5' : ehHoje ? '2px solid #a5b4fc' : '1px solid #f1f5f9', borderRadius: 10, padding: '6px 0 4px', cursor: 'pointer',
              background: ehSel ? '#eef2ff' : 'white', minHeight: 48, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
            }}>
              <span style={{ fontSize: 13, fontWeight: ehHoje ? 800 : 600, color: ehHoje ? '#4f46e5' : '#334155' }}>{d}</span>
              <span style={{ display: 'flex', gap: 2, minHeight: 6 }}>
                {evs.slice(0, 3).map((e, n) => <span key={n} style={{ width: 6, height: 6, borderRadius: 3, background: corEvento(e) }} />)}
              </span>
            </button>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', fontSize: 11, color: '#64748b', margin: '12px 0' }}>
        {[['#4f46e5', 'Vencimento'], ['#d97706', 'Documento'], ['#7c3aed', 'Certidão'], ['#dc2626', 'Atrasado'], ['#16a34a', 'Concluído']].map(([c, n]) => (
          <span key={n} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><span style={{ width: 8, height: 8, borderRadius: 4, background: c }} />{n}</span>
        ))}
      </div>
      <div style={{ borderTop: '1px solid #f1f5f9', paddingTop: 10 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: '#475569', marginBottom: 6 }}>{dataBR(sel)}</div>
        {doDia.length === 0 ? <div style={{ fontSize: 13, color: '#94a3b8' }}>Nada neste dia.</div> : doDia.map((e, i) => (
          <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, padding: '4px 0' }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: corEvento(e), flexShrink: 0 }} />
            <span style={{ color: '#1e293b' }}>{e.titulo}</span>
            <span style={{ color: '#94a3b8', fontSize: 11 }}>{nomeTipo[e.tipo]}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Notícias oficiais (Receita Federal) ---------- */
function useNoticias() {
  const [n, setN] = useState(null)
  useEffect(() => {
    supabase.from('noticias').select('id,titulo,resumo,corpo,link,fonte,tag,origem,fixada,publicada_em').eq('status', 'aprovada').order('fixada', { ascending: false }).order('publicada_em', { ascending: false }).limit(40).then(({ data, error }) => setN(error ? [] : (data || []).map((x) => ({ ...x, data: x.publicada_em }))))
  }, [])
  return n
}

function NoticiaItem({ n }) {
  return (
    <a href={n.link || undefined} target="_blank" rel="noopener noreferrer" style={{ display: 'block', textDecoration: 'none', padding: '12px 10px', borderBottom: '1px solid #f1f5f9', background: n.origem === 'aggio' ? '#fffbeb' : 'transparent', borderRadius: n.origem === 'aggio' ? 10 : 0, cursor: n.link ? 'pointer' : 'default' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 4 }}>
        <span style={{ background: n.origem === 'aggio' ? '#fef3c7' : n.tag === 'Reforma Tributária' ? '#ede9fe' : '#e0f2fe', color: n.origem === 'aggio' ? '#92400e' : n.tag === 'Reforma Tributária' ? '#6d28d9' : '#0369a1', fontSize: 10, fontWeight: 700, borderRadius: 999, padding: '2px 8px' }}>{n.origem === 'aggio' ? 'Aggio avisa' : n.tag}</span>{n.fixada && <span style={{ fontSize: 11 }}>📌</span>}
        <span style={{ fontSize: 11, color: '#94a3b8' }}>{dataBR(n.data)} · {n.fonte}</span>
      </div>
      <div style={{ fontSize: 14, fontWeight: 700, color: '#1e293b', lineHeight: 1.35 }}>{n.titulo}</div>
      {n.resumo && <div style={{ fontSize: 12, color: '#64748b', marginTop: 3, lineHeight: 1.4 }}>{n.resumo}</div>}
{n.origem === 'aggio' && n.corpo && <div style={{ fontSize: 13, color: '#334155', marginTop: 6, lineHeight: 1.5, whiteSpace: 'pre-wrap' }}>{n.corpo}</div>}
    </a>
  )
}

function Noticias() {
  const lista = useNoticias()
  const [filtro, setFiltro] = useState('Todas')
  const vis = (lista || []).filter((n) => filtro === 'Todas' || (filtro === 'Aggio avisa' ? n.origem === 'aggio' : n.tag === filtro))
  return (
    <div>
      <h1 style={S.h1}>Notícias</h1>
      <div style={S.sub}>Avisos da Aggio e novidades oficiais da Receita Federal e da Reforma Tributária, selecionadas para a sua empresa.</div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
        {['Todas', 'Aggio avisa', 'Receita', 'Reforma Tributária'].map((f) => (
          <button key={f} onClick={() => setFiltro(f)} style={{ ...S.btn2, background: filtro === f ? '#eef2ff' : 'white', borderColor: filtro === f ? '#6366f1' : '#cbd5e1', color: filtro === f ? '#4338ca' : '#334155' }}>{f}</button>
        ))}
      </div>
      <div style={S.card}>
        {lista === null ? <div style={S.vazio}>Carregando…</div> : vis.length === 0 ? <div style={S.vazio}>Nenhuma notícia publicada ainda.</div> : vis.map((n) => <NoticiaItem key={n.id} n={n} />)}
      </div>
    </div>
  )
}

/* ---------- Faturamento e limite do Simples (a partir do extrato do PGDAS-D) ---------- */
const LIMITE_SN = 4800000
const SUBLIMITE_SN = 3600000

function PainelSimples() {
  const [ex, setEx] = useState(undefined)
  useEffect(() => {
    supabase.from('simples_extratos').select('competencia,anexo,rpa,rbt12,meses').order('competencia', { ascending: false }).limit(1)
      .then(({ data }) => setEx((data && data[0]) || null))
  }, [])
  if (!ex) return null
  const y = Number(String(ex.competencia).slice(0, 4))
  const m = Number(String(ex.competencia).slice(5, 7))
  const serie = []
  for (let i = 11; i >= 0; i--) {
    const d = new Date(y, m - 1 - i, 1)
    const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0')
    serie.push({ k, mes: MESES[d.getMonth()].slice(0, 3), v: Number((ex.meses || {})[k] || 0) })
  }
  const max = Math.max(1, ...serie.map((s) => s.v))
  const rbt = Number(ex.rbt12 || 0)
  const pct = (rbt / LIMITE_SN) * 100
  const cor = pct >= 90 ? '#dc2626' : pct >= 75 ? '#d97706' : '#16a34a'
  const falta = Math.max(0, LIMITE_SN - rbt)
  return (
    <div style={{ ...S.card, marginTop: 16 }}>
      <h2 style={S.h2}>Faturamento e limite do Simples Nacional</h2>
      <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>Com base no extrato do PGDAS-D de {MESES[m - 1]}/{y} (Anexo {ex.anexo || '—'}).</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 130, marginBottom: 6 }}>
        {serie.map((s) => (
          <div key={s.k} title={s.mes + ': ' + brl(s.v)} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <div style={{ height: Math.max(2, (s.v / max) * 100) + '%', background: s.k === y + '-' + String(m).padStart(2, '0') ? '#4f46e5' : '#a5b4fc', borderRadius: '4px 4px 0 0' }} />
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6, marginBottom: 16 }}>
        {serie.map((s) => <div key={s.k} style={{ flex: 1, textAlign: 'center', fontSize: 10, color: '#94a3b8' }}>{s.mes}</div>)}
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, marginBottom: 6, flexWrap: 'wrap' }}>
        <span style={{ color: '#1e293b' }}>Faturamento dos últimos 12 meses: <b>{brl(rbt)}</b></span>
        <span style={{ color: cor, fontWeight: 700 }}>{pct.toFixed(1).replace('.', ',')}% do limite de {brl(LIMITE_SN)}</span>
      </div>
      <div style={{ position: 'relative', height: 12, background: '#f1f5f9', borderRadius: 6, overflow: 'hidden' }}>
        <div style={{ width: Math.min(100, pct) + '%', height: '100%', background: cor }} />
        <div style={{ position: 'absolute', left: (SUBLIMITE_SN / LIMITE_SN) * 100 + '%', top: 0, bottom: 0, width: 2, background: '#475569' }} title="Sublimite estadual" />
      </div>
      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>A marca escura é o sublimite de {brl(SUBLIMITE_SN)} (ICMS e ISS). Ainda cabem {brl(falta)} até o limite.</div>
      {pct >= 90 && <div style={{ ...S.erro, marginTop: 12, marginBottom: 0 }}>Atenção: sua empresa está muito perto do limite do Simples Nacional. Fale com o escritório para planejar os próximos meses.</div>}
      {pct < 90 && rbt > SUBLIMITE_SN && <div style={{ background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginTop: 12 }}>Você passou do sublimite estadual: ICMS e ISS passam a ser recolhidos fora do DAS. Converse com o escritório.</div>}
    </div>
  )
}

/* ---------- Início (painel) ---------- */
function Inicio({ cliente }) {
  const [d, setD] = useState(null)
  const noticias = useNoticias()

  useEffect(() => {
    (async () => {
      const ini = hoje().slice(0, 8) + '01'
      const [a, b, c, e, f, g] = await Promise.all([
        supabase.from('document_requests').select('id,titulo,prazo,status').in('status', ['pendente', 'recusado']),
        supabase.from('client_requests').select('id', { count: 'exact', head: true }).in('status', ['aberta', 'em_andamento']),
        supabase.rpc('cliente_obrigacoes'),
        supabase.rpc('cliente_certidoes'),
        supabase.from('nfse_notas').select('valor,status,competencia').gte('competencia', ini),
supabase.from('obligation_client_marks').select('obligation_id,status'),
      ])
      const eventos = []
      ;(c.data || []).forEach((o) => { if (o.due_date) eventos.push({ data: String(o.due_date).slice(0, 10), tipo: 'obrigacao', titulo: o.title, feito: feito(o.status) || (g.data || []).some((mk) => mk.obligation_id === o.id && mk.status === 'paga') }) })
      ;(a.data || []).forEach((x) => { if (x.prazo) eventos.push({ data: String(x.prazo).slice(0, 10), tipo: 'documento', titulo: 'Enviar: ' + x.titulo, feito: false }) })
      ;(e.data || []).forEach((x) => { if (x.validade) eventos.push({ data: String(x.validade).slice(0, 10), tipo: 'certidao', titulo: 'Vence a certidão ' + x.ambito, feito: false }) })
      const notas = (f.data || []).filter((n) => n.status === 'autorizada')
      setD({ docs: (a.data || []).length, sol: b.count || 0, eventos, certidoes: e.data || [], notasQtd: notas.length, notasTotal: notas.reduce((s, n) => s + Number(n.valor || 0), 0) })
    })()
  }, [])

  if (!d) return <div style={S.vazio}>Carregando…</div>
  const pendentes = d.eventos.filter((e) => !e.feito)
  const atrasados = pendentes.filter((e) => e.data < hoje()).sort((x, y) => (x.data > y.data ? 1 : -1))
  const proximos = pendentes.filter((e) => e.data >= hoje()).sort((x, y) => (x.data > y.data ? 1 : -1))
  const em7 = proximos.filter((e) => diasAte(e.data) <= 7).length
  const hora = new Date().getHours()
  const saudacao = hora < 12 ? 'Bom dia' : hora < 18 ? 'Boa tarde' : 'Boa noite'

  const caixa = (n, t, cor, to) => (
    <NavLink to={to} style={{ textDecoration: 'none', flex: 1, minWidth: 150 }}>
      <div style={{ ...S.card, marginBottom: 0, padding: 16, borderColor: n ? cor : '#e2e8f0' }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: n ? cor : '#94a3b8' }}>{n}</div>
        <div style={{ fontSize: 12, color: '#475569' }}>{t}</div>
      </div>
    </NavLink>
  )
  const situ = (v) => {
    const dias = diasAte(v)
    return dias < 0 ? ['Vencida', '#dc2626', '#fee2e2'] : dias <= 30 ? ['Vence em ' + dias + ' dia' + (dias === 1 ? '' : 's'), '#b45309', '#fef3c7'] : ['Em dia', '#15803d', '#dcfce7']
  }

  return (
    <div>
      <h1 style={S.h1}>{saudacao}, {cliente.nome_fantasia || cliente.razao_social}</h1>
      <div style={S.sub}>Seu painel: tudo o que vence, o que falta enviar e o que mudou na legislação.</div>

      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
        {caixa(atrasados.length, 'Itens atrasados', '#dc2626', '/documentos')}
        {caixa(em7, 'Vencimentos nos próximos 7 dias', '#4f46e5', '/arquivos')}
        {caixa(d.docs, 'Documentos para enviar', '#d97706', '/documentos')}
        {caixa(d.sol, 'Solicitações em aberto', '#2563eb', '/solicitacoes')}
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
        <NavLink to="/emitir" style={{ textDecoration: 'none' }}><span style={S.btn}><Receipt size={14} /> Emitir nota fiscal</span></NavLink>
        <NavLink to="/documentos" style={{ textDecoration: 'none' }}><span style={S.btn2}><Upload size={14} /> Enviar documentos</span></NavLink>
        <NavLink to="/solicitacoes" style={{ textDecoration: 'none' }}><span style={S.btn2}><MessageSquare size={14} /> Falar com o escritório</span></NavLink>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start' }}>
        <div style={{ ...S.card, marginBottom: 0 }}>
          <h2 style={{ ...S.h2, display: 'flex', alignItems: 'center', gap: 6 }}><Calendar size={16} /> Calendário de vencimentos</h2>
          <Calendario eventos={d.eventos} />
        </div>

        <div>
          {atrasados.length > 0 && (
            <div style={{ ...S.card, borderColor: '#fecaca', background: '#fffafa' }}>
              <h2 style={{ ...S.h2, color: '#b91c1c' }}>Atrasados</h2>
              {atrasados.slice(0, 5).map((e, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 13, padding: '6px 0' }}>
                  <span style={{ color: '#1e293b' }}>{e.titulo}</span>
                  <span style={{ color: '#dc2626', whiteSpace: 'nowrap', fontWeight: 600 }}>{dataBR(e.data)}</span>
                </div>
              ))}
            </div>
          )}
          <div style={S.card}>
            <h2 style={S.h2}>Próximos compromissos</h2>
            {proximos.length === 0 ? <div style={S.vazio}>Nenhum compromisso à vista.</div> : proximos.slice(0, 6).map((e, i) => {
              const n = diasAte(e.data)
              return (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', fontSize: 13, padding: '8px 0', borderBottom: '1px solid #f1f5f9' }}>
                  <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><span style={{ width: 8, height: 8, borderRadius: 4, background: corEvento(e), flexShrink: 0 }} /><span style={{ color: '#1e293b' }}>{e.titulo}</span></span>
                  <span style={{ color: '#64748b', whiteSpace: 'nowrap', fontSize: 12 }}>{n === 0 ? 'Hoje' : n === 1 ? 'Amanhã' : dataBR(e.data)}</span>
                </div>
              )
            })}
          </div>
          <div style={S.card}>
            <h2 style={S.h2}>Notas emitidas neste mês</h2>
            <div style={{ fontSize: 26, fontWeight: 800, color: '#1e293b' }}>{brl(d.notasTotal)}</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>{d.notasQtd} nota{d.notasQtd === 1 ? '' : 's'} autorizada{d.notasQtd === 1 ? '' : 's'}</div>
          </div>
        </div>
      </div>

      <PainelSimples />
<div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 16, alignItems: 'start', marginTop: 16 }}>
        <div style={{ ...S.card, marginBottom: 0 }}>
          <h2 style={S.h2}>Situação das certidões</h2>
          {d.certidoes.length === 0 ? <div style={S.vazio}>Nenhuma certidão cadastrada.</div> : d.certidoes.map((c) => {
            const s = c.validade ? situ(c.validade) : ['Sem validade', '#475569', '#f1f5f9']
            return (
              <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13 }}>
                <span style={{ color: '#1e293b' }}>{c.ambito}</span>
                <span style={{ background: s[2], color: s[1], fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{s[0]}</span>
              </div>
            )
          })}
        </div>
        <div style={{ ...S.card, marginBottom: 0 }}>
          <h2 style={{ ...S.h2, display: 'flex', alignItems: 'center', gap: 6 }}><Bell size={16} /> Notícias e avisos</h2>
          {noticias === null ? <div style={S.vazio}>Carregando…</div> : noticias.length === 0 ? <div style={S.vazio}>Nenhuma notícia publicada ainda.</div> : noticias.slice(0, 4).map((n) => <NoticiaItem key={n.id} n={n} />)}
          <NavLink to="/noticias" style={{ display: 'inline-block', marginTop: 10, fontSize: 13, fontWeight: 700, color: '#4f46e5', textDecoration: 'none' }}>Ver todas as notícias →</NavLink>
        </div>
      </div>
    </div>
  )
}

/* ---------- Documentos pedidos pelo escritório ---------- */
function Documentos({ cliente }) {
  const [reqs, setReqs] = useState(null)
  const [arqs, setArqs] = useState({})
  const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState({ erro: '', ok: '' })

  const carregar = useCallback(async () => {
    const { data } = await supabase.from('document_requests').select('*').order('created_at', { ascending: false })
    setReqs(data || [])
    const ids = (data || []).map((r) => r.id)
    if (ids.length) {
      const { data: f } = await supabase.from('document_request_files').select('*').in('request_id', ids).order('created_at')
      const m = {}
      ;(f || []).forEach((x) => { if (!m[x.request_id]) m[x.request_id] = []; m[x.request_id].push(x) })
      setArqs(m)
    }
  }, [])
  useEffect(() => { carregar() }, [carregar])

  async function anexar(req, lista) {
    setBusy(req.id); setMsg({ erro: '', ok: '' })
    try {
      for (const f of Array.from(lista)) {
        if (f.size > 25 * 1024 * 1024) throw new Error('O arquivo "' + f.name + '" passa de 25 MB.')
        const seguro = f.name.replace(/[^\w.\-]+/g, '_')
        const path = cliente.id + '/' + req.id + '/' + Date.now() + '_' + seguro
        const up = await supabase.storage.from('client-documents').upload(path, f, { contentType: f.type || undefined })
        if (up.error) throw up.error
        const ins = await supabase.from('document_request_files').insert({ request_id: req.id, path, nome: f.name, tamanho: f.size, enviado_por: 'cliente' })
        if (ins.error) throw ins.error
      }
      await carregar()
    } catch (e) { setMsg({ erro: e.message || 'Falha ao enviar o arquivo.', ok: '' }) }
    setBusy(null)
  }

  async function enviar(req) {
    setBusy(req.id); setMsg({ erro: '', ok: '' })
    const { error } = await supabase.rpc('cliente_enviar_documentos', { p_request: req.id })
    if (error) setMsg({ erro: error.message, ok: '' })
    else { setMsg({ erro: '', ok: 'Documentos enviados para o escritório.' }); await carregar() }
    setBusy(null)
  }

  return (
    <div>
      <h1 style={S.h1}>Documentos</h1>
      <div style={S.sub}>Envie aqui o que o escritório pediu. Quando terminar de anexar, clique em “Enviar ao escritório”.</div>
      {msg.erro && <div style={S.erro}>{msg.erro}</div>}
      {msg.ok && <div style={S.ok}>{msg.ok}</div>}
      {reqs === null ? <div style={S.vazio}>Carregando…</div> : reqs.length === 0 ? <div style={{ ...S.card, ...S.vazio }}>Nenhum documento solicitado no momento.</div> : reqs.map((r) => {
        const aberto = r.status === 'pendente' || r.status === 'recusado'
        const lista = arqs[r.id] || []
        return (
          <div key={r.id} style={S.card}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontWeight: 700, color: '#1e293b' }}>{r.titulo}</div>
                <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                  {r.competencia ? 'Competência ' + r.competencia + ' · ' : ''}{r.prazo ? 'Prazo ' + dataBR(r.prazo) : 'Sem prazo definido'}
                </div>
                {r.descricao && <div style={{ fontSize: 13, color: '#475569', marginTop: 6 }}>{r.descricao}</div>}
              </div>
              <Etiqueta s={r.status} />
            </div>
            {r.status === 'recusado' && r.motivo_recusa && <div style={{ ...S.erro, marginTop: 10, marginBottom: 0 }}>Motivo: {r.motivo_recusa}</div>}
            {lista.length > 0 && (
              <div style={{ marginTop: 12 }}>
                {lista.map((f) => (
                  <div key={f.id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, padding: '6px 0', borderTop: '1px solid #f1f5f9' }}>
                    <a href="#" onClick={(e) => { e.preventDefault(); abrirArquivo(f.path) }} style={{ color: '#4f46e5' }}>{f.nome}</a>
                    <span style={{ color: '#94a3b8' }}>{tamanho(f.tamanho)}</span>
                  </div>
                ))}
              </div>
            )}
            {aberto && (
              <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
                <label style={{ ...S.btn2, opacity: busy === r.id ? 0.6 : 1 }}>
                  <Upload size={14} /> {busy === r.id ? 'Aguarde…' : 'Anexar arquivos'}
                  <input type="file" multiple style={{ display: 'none' }} disabled={busy === r.id} onChange={(e) => { if (e.target.files.length) anexar(r, e.target.files); e.target.value = '' }} />
                </label>
                <button style={{ ...S.btn, opacity: lista.length && busy !== r.id ? 1 : 0.5 }} disabled={!lista.length || busy === r.id} onClick={() => enviar(r)}>
                  <Send size={14} /> Enviar ao escritório
                </button>
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/* ---------- Arquivos: guias, certidões ---------- */
function Arquivos() {
  const [obrig, setObrig] = useState(null)
  const [cert, setCert] = useState([])
  const [abertos, setAbertos] = useState({})
const [marcas, setMarcas] = useState({})

  useEffect(() => {
    (async () => {
      const [a, b, mk] = await Promise.all([supabase.rpc('cliente_obrigacoes'), supabase.rpc('cliente_certidoes'), supabase.from('obligation_client_marks').select('obligation_id,status')])
      setObrig(a.data || [])
      setCert(b.data || [])
setMarcas(Object.fromEntries((mk.data || []).map((x) => [x.obligation_id, x.status])))
    })()
  }, [])

  async function marcar(o, status) {
const { error } = await supabase.rpc('cliente_marcar_guia', { p_obligation: o.id, p_status: status })
if (error) alert(error.message)
else setMarcas((s) => ({ ...s, [o.id]: status }))
}

async function alternar(o) {
    if (abertos[o.id]) { setAbertos((s) => { const n = { ...s }; delete n[o.id]; return n }); return }
    const { data } = await supabase.storage.from('obligation-files').list('obrigacoes/' + o.id)
    setAbertos((s) => ({ ...s, [o.id]: (data || []).filter((x) => x.name && x.id) }))
  }

  return (
    <div>
      <h1 style={S.h1}>Arquivos</h1>
      <div style={S.sub}>Guias e documentos que o escritório disponibilizou para você.</div>
      <div style={S.card}>
        <h2 style={S.h2}>Guias e obrigações</h2>
        {obrig === null ? <div style={S.vazio}>Carregando…</div> : obrig.length === 0 ? <div style={S.vazio}>Nada disponibilizado ainda.</div> : obrig.map((o) => (
          <div key={o.id} style={{ padding: '10px 0', borderBottom: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 14, color: '#1e293b', fontWeight: 600 }}>{o.title}</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>Vencimento {dataBR(o.due_date)}{marcas[o.id] ? ' · ' + (marcas[o.id] === 'paga' ? '✅ você marcou como paga' : '👀 você marcou como ciente') : ''}</div>
{marcas[o.id] !== 'paga' && (
<div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
{marcas[o.id] !== 'ciente' && <button style={S.btn2} onClick={() => marcar(o, 'ciente')}>Estou ciente</button>}
<button style={S.btn2} onClick={() => marcar(o, 'paga')}>Já paguei</button>
</div>
)}
              </div>
              <button style={S.btn2} onClick={() => alternar(o)}><FolderOpen size={14} /> {abertos[o.id] ? 'Ocultar' : 'Ver arquivos'}</button>
            </div>
            {abertos[o.id] && (
              <div style={{ marginTop: 8 }}>
                {abertos[o.id].length === 0 ? <div style={{ fontSize: 12, color: '#94a3b8' }}>Sem arquivos anexados.</div> : abertos[o.id].map((f) => (
                  <div key={f.id} style={{ fontSize: 13, padding: '4px 0' }}>
                    <a href="#" onClick={(e) => { e.preventDefault(); abrirArquivo('obrigacoes/' + o.id + '/' + f.name, ['obligation-files']) }} style={{ color: '#4f46e5' }}>{f.name.replace(/^\d+_/, '')}</a>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
      <div style={S.card}>
        <h2 style={S.h2}>Certidões</h2>
        {cert.length === 0 ? <div style={S.vazio}>Nenhuma certidão disponível.</div> : cert.map((c) => (
          <div key={c.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: '#1e293b' }}>{c.ambito} · {c.situacao}</div>
              <div style={{ fontSize: 12, color: '#64748b' }}>Emitida em {dataBR(c.emitida_em)} · válida até {dataBR(c.validade)}</div>
            </div>
            {c.arquivo_path && <button style={S.btn2} onClick={() => abrirArquivo(c.arquivo_path, ['client-documents', 'obligation-files'])}><FileText size={14} /> Abrir</button>}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Notas fiscais emitidas ---------- */
function Notas() {
  const [notas, setNotas] = useState(null)
  useEffect(() => {
    supabase.from('nfse_notas').select('*').order('created_at', { ascending: false }).limit(200).then(({ data }) => setNotas(data || []))
  }, [])
  return (
    <div>
      <h1 style={S.h1}>Notas emitidas</h1>
      <div style={S.sub}>NFS-e emitidas em nome da sua empresa.</div>
      <div style={S.card}>
        {notas === null ? <div style={S.vazio}>Carregando…</div> : notas.length === 0 ? <div style={S.vazio}>Nenhuma nota emitida ainda.</div> : notas.map((n) => (
          <div key={n.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '12px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, color: '#1e293b', fontSize: 14 }}>{n.numero_nfse ? 'NFS-e nº ' + n.numero_nfse : 'NFS-e em processamento'} · {brl(n.valor)}</div>
              <div style={{ fontSize: 12, color: '#64748b' }}>{n.tomador_nome || 'Tomador'} · {dataBR(n.competencia)}</div>
            </div>
            <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Etiqueta s={n.status} />
              {n.pdf_path && <button style={S.btn2} onClick={() => abrirArquivo(n.pdf_path)}>PDF</button>}
              {n.xml_path && <button style={S.btn2} onClick={() => abrirArquivo(n.xml_path)}>XML</button>}
              {n.status === 'pendente_verificacao' && <button style={S.btn2} onClick={() => nfseApi('conciliar', { notaId: n.id }).then((r) => { alert(r.resultado); window.location.reload() }).catch((e) => alert(e.message))}>Conciliar</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Solicitações ---------- */
function Solicitacoes({ cliente }) {
  const [lista, setLista] = useState(null)
  const [f, setF] = useState({ title: '', description: '' })
  const [msg, setMsg] = useState({ erro: '', ok: '' })
  const [salvando, setSalvando] = useState(false)
  const carregar = useCallback(async () => {
    const { data } = await supabase.from('client_requests').select('*').order('created_at', { ascending: false })
    setLista(data || [])
  }, [])
  useEffect(() => { carregar() }, [carregar])

  async function criar(e) {
    e.preventDefault(); setSalvando(true); setMsg({ erro: '', ok: '' })
    const { error } = await supabase.from('client_requests').insert({ client_id: cliente.id, title: f.title.trim(), description: f.description.trim() || null, status: 'aberta', author: 'cliente' })
    if (error) setMsg({ erro: error.message, ok: '' })
    else { setMsg({ erro: '', ok: 'Solicitação enviada. O escritório vai responder por aqui.' }); setF({ title: '', description: '' }); carregar() }
    setSalvando(false)
  }

  return (
    <div>
      <h1 style={S.h1}>Solicitações</h1>
      <div style={S.sub}>Peça algo ao escritório e acompanhe o andamento.</div>
      <form onSubmit={criar} style={S.card}>
        <h2 style={S.h2}>Nova solicitação</h2>
        {msg.erro && <div style={S.erro}>{msg.erro}</div>}
        {msg.ok && <div style={S.ok}>{msg.ok}</div>}
        <label style={S.label}>Assunto *</label>
        <input style={S.input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required maxLength={150} placeholder="Ex.: Preciso de uma certidão negativa" />
        <label style={S.label}>Detalhes</label>
        <textarea style={{ ...S.input, minHeight: 90, fontFamily: 'inherit' }} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        <button style={S.btn} disabled={salvando}><Send size={14} /> {salvando ? 'Enviando…' : 'Enviar solicitação'}</button>
      </form>
      <div style={S.card}>
        <h2 style={S.h2}>Suas solicitações</h2>
        {lista === null ? <div style={S.vazio}>Carregando…</div> : lista.length === 0 ? <div style={S.vazio}>Você ainda não fez solicitações.</div> : lista.map((s) => (
          <div key={s.id} style={{ padding: '12px 0', borderBottom: '1px solid #f1f5f9' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ fontWeight: 600, color: '#1e293b', fontSize: 14 }}>{s.title}</div>
              <Etiqueta s={s.status} />
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>Aberta em {dataBR(s.created_at)}</div>
            {s.status === 'concluida' && s.observacoes_conclusao && <div style={{ ...S.ok, marginTop: 8, marginBottom: 0 }}>{s.observacoes_conclusao}</div>}
          </div>
        ))}
      </div>
    </div>
  )
}

/* ---------- Emitir nota (pedido ao escritório) ---------- */
function EmitirNotaPedido({ cliente }) {
  const vazio = { doc: '', nome: '', descricao: '', valor: '', data: hoje(), obs: '' }
  const [f, setF] = useState(vazio)
  const [msg, setMsg] = useState({ erro: '', ok: '' })
  const [salvando, setSalvando] = useState(false)
  const [buscando, setBuscando] = useState(false)

  async function buscar() {
    const d = digitos(f.doc)
    if (d.length !== 14) return
    setBuscando(true)
    const r = await enderecoPelaReceita(d)
    if (r && r.razaoSocial) setF((x) => ({ ...x, nome: x.nome || r.razaoSocial }))
    setBuscando(false)
  }

  async function enviar(e) {
    e.preventDefault(); setMsg({ erro: '', ok: '' })
    const d = digitos(f.doc)
    const valor = Number(String(f.valor).replace(/\./g, '').replace(',', '.'))
    if (d.length !== 11 && d.length !== 14) return setMsg({ erro: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido do tomador.', ok: '' })
    if (!(valor > 0)) return setMsg({ erro: 'Informe o valor da nota.', ok: '' })
    setSalvando(true)
    const descricao = [
      'PEDIDO DE EMISSÃO DE NFS-e',
      'Tomador: ' + f.nome.trim() + ' (' + d + ')',
      'Valor: ' + brl(valor),
      'Data da competência: ' + dataBR(f.data),
      'Descrição do serviço: ' + f.descricao.trim(),
      f.obs.trim() ? 'Observações: ' + f.obs.trim() : '',
    ].filter(Boolean).join('\n')
    const { error } = await supabase.from('client_requests').insert({
      client_id: cliente.id, title: 'Emitir NFS-e — ' + f.nome.trim() + ' — ' + brl(valor), description: descricao, status: 'aberta', author: 'cliente',
    })
    if (error) setMsg({ erro: error.message, ok: '' })
    else { setMsg({ erro: '', ok: 'Pedido enviado! Assim que o escritório emitir, a nota aparece em “Notas emitidas”.' }); setF(vazio) }
    setSalvando(false)
  }

  return (
    <div>
      <h1 style={S.h1}>Emitir nota fiscal</h1>
      <div style={S.sub}>Informe os dados do serviço. O escritório emite a NFS-e com o certificado digital e a nota fica disponível aqui.</div>
      <form onSubmit={enviar} style={S.card}>
        {msg.erro && <div style={S.erro}>{msg.erro}</div>}
        {msg.ok && <div style={S.ok}>{msg.ok}</div>}
        <label style={S.label}>CPF ou CNPJ do tomador *</label>
        <input style={S.input} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} onBlur={buscar} required placeholder="Somente números" />
        <label style={S.label}>Nome / razão social do tomador * {buscando ? '(buscando na Receita…)' : ''}</label>
        <input style={S.input} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
        <label style={S.label}>Descrição do serviço *</label>
        <textarea style={{ ...S.input, minHeight: 80, fontFamily: 'inherit' }} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} required />
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label style={S.label}>Valor (R$) *</label>
            <input style={S.input} value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required inputMode="decimal" placeholder="1.500,00" />
          </div>
          <div style={{ flex: 1, minWidth: 160 }}>
            <label style={S.label}>Data do serviço *</label>
            <input style={S.input} type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} required />
          </div>
        </div>
        <label style={S.label}>Observações</label>
        <input style={S.input} value={f.obs} onChange={(e) => setF({ ...f, obs: e.target.value })} />
        <button style={S.btn} disabled={salvando}><Send size={14} /> {salvando ? 'Enviando…' : 'Pedir emissão'}</button>
      </form>
    </div>
  )
}

/* ---------- Emitir nota: direto (online) quando liberado; senão, pedido ao escritório ---------- */
function EmitirNota({ cliente }) {
  const [em, setEm] = useState(undefined)
  useEffect(() => {
    supabase.from('nfse_emissores').select('*').maybeSingle().then(({ data }) => setEm(data || null))
  }, [])
  if (em === undefined) return <div style={S.vazio}>Carregando…</div>
  if (em && em.ativo && (em.tem_certificado || em.certificado_modo === 'procuracao') && em.cliente_pode_emitir && (em.ambiente !== 'producao' || em.producao_liberada)) {
    return (
      <div>
        <h1 style={S.h1}>Emitir nota fiscal</h1>
        <div style={S.sub}>Preencha os dados, confira e emita a NFS-e na hora. A nota fica disponível em “Notas emitidas”.</div>
        <EmitirOnline emissor={em} />
      </div>
    )
  }
  return <EmitirNotaPedido cliente={cliente} />
}

/* ---------- Casca ---------- */
export default function ClienteApp() {
  const { signOut, profile } = useAuth()
  const [cliente, setCliente] = useState(undefined)

  useEffect(() => {
    supabase.rpc('meu_cliente').then(({ data }) => setCliente((data && data[0]) || null))
  }, [])

  const itens = [
    ['/', 'Início', Home], ['/documentos', 'Documentos', FileText], ['/arquivos', 'Arquivos', FolderOpen],
    ['/notas', 'Notas emitidas', Receipt], ['/emitir', 'Emitir nota', Receipt], ['/solicitacoes', 'Solicitações', MessageSquare], ['/noticias', 'Notícias', Bell],
  ]

  if (cliente === undefined) return <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748b' }}>Carregando…</div>
  if (cliente === null) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, textAlign: 'center' }}>
      <div>
        <div style={{ fontWeight: 700, color: '#1e293b', marginBottom: 6 }}>Seu acesso ainda não está vinculado a uma empresa.</div>
        <div style={{ color: '#64748b', fontSize: 14, marginBottom: 14 }}>Fale com o escritório para concluir o cadastro.</div>
        <button style={S.btn2} onClick={signOut}><LogOut size={14} /> Sair</button>
      </div>
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9' }}>
      <div style={{ background: 'white', borderBottom: '1px solid #e2e8f0', position: 'sticky', top: 0, zIndex: 5 }}>
        <div style={{ maxWidth: 960, margin: '0 auto', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <div>
            <div style={{ fontWeight: 800, color: '#4f46e5', fontSize: 16 }}>Contaggio</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>{cliente.razao_social}</div>
          </div>
          <button style={S.btn2} onClick={signOut} title={profile && profile.email}><LogOut size={14} /> Sair</button>
        </div>
        <div style={{ maxWidth: 960, margin: '0 auto', padding: '0 12px', display: 'flex', gap: 4, overflowX: 'auto' }}>
          {itens.map(([to, nome, Icone]) => (
            <NavLink key={to} to={to} end={to === '/'} style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', gap: 6, padding: '10px 12px', fontSize: 13, fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap',
              color: isActive ? '#4f46e5' : '#64748b', borderBottom: isActive ? '2px solid #4f46e5' : '2px solid transparent',
            })}><Icone size={15} /> {nome}</NavLink>
          ))}
        </div>
      </div>
      <div style={{ maxWidth: 960, margin: '0 auto', padding: '24px 16px 60px' }}>
        <Routes>
          <Route path="/" element={<Inicio cliente={cliente} />} />
          <Route path="/documentos" element={<Documentos cliente={cliente} />} />
          <Route path="/arquivos" element={<Arquivos />} />
          <Route path="/notas" element={<Notas />} />
          <Route path="/noticias" element={<Noticias />} />
          <Route path="/emitir" element={<EmitirNota cliente={cliente} />} />
          <Route path="/solicitacoes" element={<Solicitacoes cliente={cliente} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  )
}
