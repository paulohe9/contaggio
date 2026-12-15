import { useEffect, useState, useCallback } from 'react'
import { Routes, Route, NavLink, Navigate } from 'react-router-dom'
import { Home, FileText, FolderOpen, Receipt, MessageSquare, LogOut, Upload, Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { enderecoPelaReceita } from '../../lib/emissor'

// Área do cliente do Contaggio: tudo aqui só enxerga a empresa do próprio login (garantido no banco por RLS).

const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—')
const digitos = (s) => String(s || '').replace(/\D/g, '')
const tamanho = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB')
const hoje = () => new Date().toISOString().slice(0, 10)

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
  autorizada: ['#dcfce7', '#15803d'], rejeitada: ['#fee2e2', '#b91c1c'], enviando: ['#dbeafe', '#1d4ed8'], cancelada_nf: ['#f1f5f9', '#64748b'] }
const ROTULO = { pendente: 'Pendente', recusado: 'Recusado', enviado: 'Em análise', aprovado: 'Aprovado', aberta: 'Aberta', em_andamento: 'Em andamento',
  concluida: 'Concluída', cancelada: 'Cancelada', autorizada: 'Autorizada', rejeitada: 'Rejeitada', enviando: 'Enviando' }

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

/* ---------- Início ---------- */
function Inicio({ cliente }) {
  const [d, setD] = useState({ docs: 0, sol: 0, obrig: [] })
  useEffect(() => {
    (async () => {
      const [a, b, c] = await Promise.all([
        supabase.from('document_requests').select('id', { count: 'exact', head: true }).in('status', ['pendente', 'recusado']),
        supabase.from('client_requests').select('id', { count: 'exact', head: true }).in('status', ['aberta', 'em_andamento']),
        supabase.rpc('cliente_obrigacoes'),
      ])
      const lista = (c.data || []).filter((o) => o.due_date >= hoje()).sort((x, y) => (x.due_date > y.due_date ? 1 : -1)).slice(0, 6)
      setD({ docs: a.count || 0, sol: b.count || 0, obrig: lista })
    })()
  }, [])
  const caixa = (n, t, cor, to) => (
    <NavLink to={to} style={{ textDecoration: 'none', flex: 1, minWidth: 180 }}>
      <div style={{ ...S.card, marginBottom: 0, borderColor: n ? cor : '#e2e8f0' }}>
        <div style={{ fontSize: 32, fontWeight: 800, color: n ? cor : '#94a3b8' }}>{n}</div>
        <div style={{ fontSize: 13, color: '#475569' }}>{t}</div>
      </div>
    </NavLink>
  )
  return (
    <div>
      <h1 style={S.h1}>Olá, {cliente.nome_fantasia || cliente.razao_social}</h1>
      <div style={S.sub}>Resumo do que precisa da sua atenção.</div>
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
        {caixa(d.docs, 'Documentos para você enviar', '#d97706', '/documentos')}
        {caixa(d.sol, 'Solicitações em aberto', '#2563eb', '/solicitacoes')}
      </div>
      <div style={S.card}>
        <h2 style={S.h2}>Próximos vencimentos</h2>
        {d.obrig.length === 0 ? <div style={S.vazio}>Nenhum vencimento próximo.</div> : d.obrig.map((o) => (
          <div key={o.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderBottom: '1px solid #f1f5f9', fontSize: 14 }}>
            <span style={{ color: '#1e293b' }}>{o.title}</span>
            <span style={{ color: '#64748b', whiteSpace: 'nowrap' }}>{dataBR(o.due_date)}</span>
          </div>
        ))}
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

  useEffect(() => {
    (async () => {
      const [a, b] = await Promise.all([supabase.rpc('cliente_obrigacoes'), supabase.rpc('cliente_certidoes')])
      setObrig(a.data || [])
      setCert(b.data || [])
    })()
  }, [])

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
                <div style={{ fontSize: 12, color: '#64748b' }}>Vencimento {dataBR(o.due_date)}</div>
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
function EmitirNota({ cliente }) {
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

/* ---------- Casca ---------- */
export default function ClienteApp() {
  const { signOut, profile } = useAuth()
  const [cliente, setCliente] = useState(undefined)

  useEffect(() => {
    supabase.rpc('meu_cliente').then(({ data }) => setCliente((data && data[0]) || null))
  }, [])

  const itens = [
    ['/', 'Início', Home], ['/documentos', 'Documentos', FileText], ['/arquivos', 'Arquivos', FolderOpen],
    ['/notas', 'Notas emitidas', Receipt], ['/emitir', 'Emitir nota', Receipt], ['/solicitacoes', 'Solicitações', MessageSquare],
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
          <Route path="/emitir" element={<EmitirNota cliente={cliente} />} />
          <Route path="/solicitacoes" element={<Solicitacoes cliente={cliente} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </div>
    </div>
  )
}
