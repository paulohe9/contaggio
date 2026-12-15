import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { PageHeader, Btn, Badge, Modal, Input, Select, Textarea, TabBar } from '../../components/ui'

const TAGS = ['Aggio avisa', 'Receita', 'Reforma Tributária', 'Prazos', 'Simples Nacional', 'Trabalhista', 'Geral']
const statusCor = { pendente: 'yellow', aprovada: 'green', rejeitada: 'slate' }
const vazio = { titulo: '', resumo: '', corpo: '', link: '', tag: 'Aggio avisa', fixada: true }

const dataBR = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '')
const btn = (cor, fundo, borda) => ({
  padding: '7px 12px', fontSize: 12, fontWeight: 700, borderRadius: 8, cursor: 'pointer',
  color: cor, background: fundo, border: '1px solid ' + borda,
})

export default function NoticiasAdmin() {
  const { profile } = useAuth()
  const gestor = ['admin', 'gerente'].includes(profile?.role)
  const [lista, setLista] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState('pendente')
  const [buscando, setBuscando] = useState(false)
  const [aviso, setAviso] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [editId, setEditId] = useState(null)
  const [form, setForm] = useState(vazio)
  const [saving, setSaving] = useState(false)

  useEffect(() => { carregar().then(() => { if (gestor) buscar(true) }) }, [])

  async function carregar() {
    const { data } = await supabase.from('noticias').select('*').order('created_at', { ascending: false }).limit(300)
    setLista(data || [])
    setLoading(false)
  }

  async function buscar(silencioso) {
    setBuscando(true)
    if (!silencioso) setAviso('')
    try {
      const { data, error } = await supabase.functions.invoke('noticias')
      if (error || !data?.ok) throw new Error(data?.erro || 'Não foi possível buscar agora')
      if (data.novas > 0) await carregar()
      if (!silencioso || data.novas > 0) setAviso(data.novas > 0 ? data.novas + ' notícia(s) nova(s) para revisar' : 'Nenhuma notícia nova no momento')
    } catch (e) {
      if (!silencioso) setAviso('Erro ao buscar: ' + e.message)
    }
    setBuscando(false)
  }

  async function decidir(n, status) {
    const { error } = await supabase.from('noticias').update({
      status, aprovado_por: profile?.id || null, aprovado_em: new Date().toISOString(),
      fixada: status === 'aprovada' ? n.fixada : false,
    }).eq('id', n.id)
    if (error) { alert('Erro: ' + error.message); return }
    setLista(l => l.map(x => x.id === n.id ? { ...x, status, fixada: status === 'aprovada' ? x.fixada : false } : x))
  }

  async function alternarFixada(n) {
    const { error } = await supabase.from('noticias').update({ fixada: !n.fixada }).eq('id', n.id)
    if (!error) setLista(l => l.map(x => x.id === n.id ? { ...x, fixada: !n.fixada } : x))
  }

  async function excluir(n) {
    if (!confirm('Excluir este aviso definitivamente?')) return
    const { error } = await supabase.from('noticias').delete().eq('id', n.id)
    if (!error) setLista(l => l.filter(x => x.id !== n.id))
  }

  function abrirNovo() { setEditId(null); setForm(vazio); setShowForm(true) }
  function abrirEdicao(n) {
    setEditId(n.id)
    setForm({ titulo: n.titulo || '', resumo: n.resumo || '', corpo: n.corpo || '', link: n.link || '', tag: n.tag || 'Aggio avisa', fixada: !!n.fixada })
    setShowForm(true)
  }

  async function salvar(e) {
    e.preventDefault()
    const link = form.link.trim()
    if (link && !/^https:\/\//i.test(link)) { alert('O link precisa começar com https://'); return }
    setSaving(true)
    const base = {
      titulo: form.titulo.trim(), resumo: form.resumo.trim() || null, corpo: form.corpo.trim() || null,
      link: link || null, tag: form.tag, fixada: form.fixada,
    }
    let error
    if (editId) {
      ;({ error } = await supabase.from('noticias').update(base).eq('id', editId))
    } else {
      ;({ error } = await supabase.from('noticias').insert({
        ...base, fonte: 'Aggio Contábil', origem: 'aggio', status: 'aprovada',
        publicada_em: new Date().toISOString(), created_by: profile?.id || null,
        aprovado_por: profile?.id || null, aprovado_em: new Date().toISOString(),
      }))
    }
    setSaving(false)
    if (error) { alert('Erro ao salvar: ' + error.message); return }
    setShowForm(false)
    setTab('aprovada')
    carregar()
  }

  if (!gestor) {
    return <div style={{ padding: 40, color: '#64748b' }}>Somente administradores e gerentes gerenciam as notícias do portal do cliente.</div>
  }

  const cont = (s) => lista.filter(n => n.status === s).length
  const visiveis = lista
    .filter(n => n.status === tab)
    .sort((a, b) => (b.fixada ? 1 : 0) - (a.fixada ? 1 : 0) || String(b.publicada_em || b.created_at).localeCompare(String(a.publicada_em || a.created_at)))

  const tabs = [
    { key: 'pendente', label: 'Para revisar (' + cont('pendente') + ')', icon: '🕓' },
    { key: 'aprovada', label: 'No portal (' + cont('aprovada') + ')', icon: '✅' },
    { key: 'rejeitada', label: 'Rejeitadas (' + cont('rejeitada') + ')', icon: '🚫' },
  ]

  return (
    <div style={{ maxWidth: 1000 }}>
      <PageHeader
        title="Notícias do portal"
        subtitle="O cliente só vê o que você aprovar aqui. Publique também avisos da própria Aggio."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <Btn variant="secondary" onClick={() => buscar(false)} disabled={buscando}>{buscando ? 'Buscando...' : '↻ Buscar notícias novas'}</Btn>
            <Btn onClick={abrirNovo}>📢 Novo aviso da Aggio</Btn>
          </div>
        }
      />
      {aviso && <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', color: '#1e40af', borderRadius: 10, padding: '9px 14px', fontSize: 13, marginBottom: 14 }}>{aviso}</div>}
      <TabBar tabs={tabs} active={tab} onChange={setTab} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
        {loading ? <div style={{ textAlign: 'center', color: '#94a3b8', padding: 40 }}>Carregando...</div>
          : visiveis.length === 0 ? (
            <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 14, padding: 40, textAlign: 'center', color: '#94a3b8' }}>
              Nada por aqui{tab === 'pendente' ? '. Clique em "Buscar notícias novas" para trazer as últimas da Receita.' : '.'}
            </div>
          ) : visiveis.map(n => (
            <div key={n.id} style={{ background: 'white', border: '1px solid ' + (n.origem === 'aggio' ? '#e8c85a' : '#e2e8f0'), borderRadius: 14, padding: '14px 18px' }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 4 }}>
                {n.origem === 'aggio' && <Badge color="yellow">Aggio avisa</Badge>}
                {n.tag && n.origem !== 'aggio' && <Badge color="blue">{n.tag}</Badge>}
                <Badge color={statusCor[n.status]}>{n.status}</Badge>
                {n.fixada && <span style={{ fontSize: 12 }}>📌 Fixada</span>}
                <span style={{ fontSize: 11, color: '#94a3b8' }}>{n.fonte} · {dataBR(n.publicada_em || n.created_at)}</span>
              </div>
              <div style={{ fontWeight: 700, color: '#1e293b', fontSize: 14 }}>{n.titulo}</div>
              {n.resumo && <div style={{ fontSize: 12.5, color: '#64748b', marginTop: 3, lineHeight: 1.45 }}>{n.resumo}</div>}
              {n.corpo && <div style={{ fontSize: 12.5, color: '#475569', marginTop: 6, whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{n.corpo}</div>}
              {n.link && <a href={n.link} target="_blank" rel="noreferrer" style={{ fontSize: 12, color: '#2563eb', display: 'inline-block', marginTop: 6 }}>Abrir original ↗</a>}
              <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
                {n.status !== 'aprovada' && <button onClick={() => decidir(n, 'aprovada')} style={btn('#15803d', '#f0fdf4', '#bbf7d0')}>✓ Aprovar</button>}
                {n.status === 'pendente' && <button onClick={() => decidir(n, 'rejeitada')} style={btn('#b91c1c', '#fef2f2', '#fecaca')}>✕ Rejeitar</button>}
                {n.status === 'aprovada' && <button onClick={() => alternarFixada(n)} style={btn('#92400e', '#fffbeb', '#fde68a')}>{n.fixada ? 'Desafixar' : '📌 Fixar no topo'}</button>}
                {n.status === 'aprovada' && n.origem !== 'aggio' && <button onClick={() => decidir(n, 'rejeitada')} style={btn('#64748b', '#f8fafc', '#e2e8f0')}>Tirar do portal</button>}
                {n.origem === 'aggio' && <button onClick={() => abrirEdicao(n)} style={btn('#1d4ed8', '#eff6ff', '#bfdbfe')}>Editar</button>}
                {n.origem === 'aggio' && <button onClick={() => excluir(n)} style={btn('#b91c1c', '#fef2f2', '#fecaca')}>Excluir</button>}
              </div>
            </div>
          ))}
      </div>

      <Modal open={showForm} onClose={() => setShowForm(false)} title={editId ? 'Editar aviso' : 'Novo aviso da Aggio'} size="lg">
        <form onSubmit={salvar}>
          <Input label="Título *" value={form.titulo} onChange={e => setForm(f => ({ ...f, titulo: e.target.value }))} placeholder="Ex: Atenção: novo prazo da DEFIS" required />
          <Textarea label="Resumo (aparece no card)" value={form.resumo} onChange={e => setForm(f => ({ ...f, resumo: e.target.value }))} rows={2} />
          <Textarea label="Texto completo (opcional)" value={form.corpo} onChange={e => setForm(f => ({ ...f, corpo: e.target.value }))} rows={5} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select label="Categoria" value={form.tag} onChange={e => setForm(f => ({ ...f, tag: e.target.value }))}>
              {TAGS.map(t => <option key={t} value={t}>{t}</option>)}
            </Select>
            <Input label="Link (opcional, https)" value={form.link} onChange={e => setForm(f => ({ ...f, link: e.target.value }))} placeholder="https://..." />
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#374151', margin: '8px 0', cursor: 'pointer' }}>
            <input type="checkbox" checked={form.fixada} onChange={e => setForm(f => ({ ...f, fixada: e.target.checked }))} style={{ width: 15, height: 15 }} />
            Fixar no topo do portal do cliente
          </label>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Btn variant="secondary" onClick={() => setShowForm(false)}>Cancelar</Btn>
            <Btn type="submit" disabled={saving}>{saving ? 'Salvando...' : editId ? 'Salvar' : 'Publicar no portal'}</Btn>
          </div>
        </form>
      </Modal>
    </div>
  )
}
