import { useEffect, useMemo, useState, useCallback } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi } from '../../lib/nfseOnline'
import { S, brl, digitos } from './estilos'
import { Campo } from './CertificadoCard'

// Sub-menu "Tomadores e clientes": cadastro dos clientes de cada empresa (quem recebe as notas).
// Vale para a equipe e alimenta a lista de “tomadores recentes” na hora de emitir.

const fmtDoc = (d) => {
  const x = digitos(d)
  if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  if (x.length === 11) return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  return d || ''
}
const VAZIO = { id: null, client_id: '', cpf_cnpj: '', razao_social: '', email: '', fone: '', whatsapp: '', valor_padrao: '', observacao: '', endereco: null }

export default function Tomadores({ clientId = '' }) {
  const [lista, setLista] = useState(null)
  const [clientes, setClientes] = useState([])
  const [filtroCliente, setFiltroCliente] = useState(clientId)
  const [busca, setBusca] = useState('')
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState({ erro: '', ok: '' })
  const [busy, setBusy] = useState(false)

  const carregar = useCallback(async () => {
    const [t, c, e] = await Promise.all([
      supabase.from('nfse_tomadores').select('*').order('razao_social').limit(5000),
      supabase.from('clients').select('id,razao_social,nome_fantasia,cnpj').order('razao_social'),
      supabase.from('nfse_emissores').select('client_id'),
    ])
    if (t.error) setMsg({ erro: t.error.message, ok: '' })
    setLista(t.data || [])
    const comEmissor = new Set((e.data || []).map((x) => x.client_id))
    setClientes((c.data || []).map((x) => ({ ...x, temEmissor: comEmissor.has(x.id) })).sort((a, b) => Number(b.temEmissor) - Number(a.temEmissor)))
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const nomeEmpresa = useMemo(() => Object.fromEntries(clientes.map((c) => [c.id, c.nome_fantasia || c.razao_social])), [clientes])
  const visiveis = (lista || []).filter((t) => (!(clientId || filtroCliente) || t.client_id === (clientId || filtroCliente))
    && (!busca || (t.razao_social + ' ' + t.cpf_cnpj + ' ' + (t.email || '')).toLowerCase().includes(busca.toLowerCase())))
  const empresasComTomador = new Set((lista || []).map((t) => t.client_id)).size

  const set = (k, v) => setForm((x) => ({ ...x, [k]: v }))

  async function buscarReceita() {
    const d = digitos(form.cpf_cnpj)
    if (d.length !== 14) return
    setBusy(true); setMsg({ erro: '', ok: '' })
    try {
      const r = await nfseApi('consultar_cnpj', { cnpj: d })
      setForm((x) => ({ ...x, razao_social: r.nome || x.razao_social, email: x.email || r.email || '', fone: x.fone || r.fone || '', endereco: r.endereco && r.endereco.cMun ? r.endereco : x.endereco }))
    } catch (e) { setMsg({ erro: e.message, ok: '' }) }
    setBusy(false)
  }

  async function salvar(e) {
    e.preventDefault()
    const doc = digitos(form.cpf_cnpj)
    if (![11, 14].includes(doc.length)) { setMsg({ erro: 'Informe um CPF (11 dígitos) ou CNPJ (14 dígitos).', ok: '' }); return }
    if (!form.client_id) { setMsg({ erro: 'Escolha a empresa que emite para este tomador.', ok: '' }); return }
    setBusy(true); setMsg({ erro: '', ok: '' })
    const linha = {
      client_id: form.client_id, cpf_cnpj: doc, razao_social: form.razao_social.trim(), tipo: doc.length === 14 ? 'pj' : 'pf',
      email: form.email.trim() || null, fone: digitos(form.fone) || null, whatsapp: digitos(form.whatsapp) || null,
      valor_padrao: form.valor_padrao === '' ? null : Number(String(form.valor_padrao).replace(',', '.')) || null,
      observacao: form.observacao.trim() || null, endereco: form.endereco || null, updated_at: new Date().toISOString(),
    }
    const r = form.id ? await supabase.from('nfse_tomadores').update(linha).eq('id', form.id) : await supabase.from('nfse_tomadores').insert(linha)
    setBusy(false)
    if (r.error) {
      setMsg({ erro: r.error.code === '23505' ? 'Já existe um tomador com este CPF/CNPJ para esta empresa.' : r.error.message, ok: '' })
      return
    }
    setMsg({ erro: '', ok: 'Tomador salvo.' }); setForm(null); carregar()
  }

  async function excluir(t) {
    if (!window.confirm(`Excluir o tomador ${t.razao_social}? As notas já emitidas não são afetadas.`)) return
    const r = await supabase.from('nfse_tomadores').delete().eq('id', t.id)
    if (r.error) setMsg({ erro: r.error.message, ok: '' }); else { setMsg({ erro: '', ok: 'Tomador excluído.' }); carregar() }
  }

  return (
    <div>
      {msg.erro && <div style={S.erro}>{msg.erro}</div>}
      {msg.ok && <div style={S.ok}>{msg.ok}</div>}

      {form && (
        <form onSubmit={salvar} style={S.card}>
          <h2 style={S.h2}>{form.id ? 'Editar tomador' : 'Novo tomador'}</h2>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {!clientId && <Campo l="Empresa que emite a nota *" w={2}>
              <select style={S.input} value={form.client_id} onChange={(e) => set('client_id', e.target.value)} required disabled={!!form.id}>
                <option value="">Escolha…</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{(c.nome_fantasia || c.razao_social) + (c.temEmissor ? '' : ' (sem emissor)')}</option>)}
              </select>
            </Campo>}
            <Campo l="CPF ou CNPJ do tomador *">
              <input style={S.input} value={form.cpf_cnpj} onChange={(e) => set('cpf_cnpj', digitos(e.target.value))} required disabled={!!form.id} />
            </Campo>
            <div style={{ alignSelf: 'flex-end' }}>
              <button type="button" style={{ ...S.btn2, height: 40, marginBottom: 12 }} disabled={busy || digitos(form.cpf_cnpj).length !== 14} onClick={buscarReceita}>Buscar na Receita</button>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Campo l="Nome / razão social *" w={2}><input style={S.input} value={form.razao_social} onChange={(e) => set('razao_social', e.target.value)} required /></Campo>
            <Campo l="E-mail"><input style={S.input} value={form.email} onChange={(e) => set('email', e.target.value)} /></Campo>
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <Campo l="Telefone"><input style={S.input} value={form.fone} onChange={(e) => set('fone', e.target.value)} /></Campo>
            <Campo l="WhatsApp"><input style={S.input} value={form.whatsapp} onChange={(e) => set('whatsapp', e.target.value)} /></Campo>
            <Campo l="Valor padrão da nota (R$)"><input style={S.input} value={form.valor_padrao} onChange={(e) => set('valor_padrao', e.target.value)} placeholder="ex.: 420,00" /></Campo>
          </div>
          <label style={S.label}>Observação</label>
          <input style={S.input} value={form.observacao} onChange={(e) => set('observacao', e.target.value)} />
          <div style={{ display: 'flex', gap: 8 }}>
            <button style={{ ...S.btn, opacity: busy ? 0.6 : 1 }} disabled={busy}>Salvar tomador</button>
            <button type="button" style={S.btn2} onClick={() => { setForm(null); setMsg({ erro: '', ok: '' }) }}>Cancelar</button>
          </div>
        </form>
      )}

      <div style={S.card}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 6 }}>
          {!clientId && <div style={{ flex: 1, minWidth: 200 }}>
            <label style={S.label}>Empresa</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={filtroCliente} onChange={(e) => setFiltroCliente(e.target.value)}>
              <option value="">Todas as empresas</option>
              {clientes.filter((c) => c.temEmissor || (lista || []).some((t) => t.client_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.nome_fantasia || c.razao_social}</option>)}
            </select>
          </div>}
          <div style={{ flex: 2, minWidth: 220 }}>
            <label style={S.label}>Buscar por nome, CPF/CNPJ ou e-mail</label>
            <input style={{ ...S.input, marginBottom: 0 }} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Digite para filtrar…" />
          </div>
          <button type="button" style={S.btn} onClick={() => { setForm({ ...VAZIO, client_id: clientId || filtroCliente }); setMsg({ erro: '', ok: '' }) }}><Plus size={14} /> Novo tomador</button>
        </div>
        <div style={{ fontSize: 12, color: '#64748b', margin: '8px 0 10px' }}>{lista === null ? 'Carregando…' : clientId ? `${visiveis.length} tomador${visiveis.length === 1 ? '' : 'es'} cadastrado${visiveis.length === 1 ? '' : 's'} para este cliente` : `${visiveis.length} tomador${visiveis.length === 1 ? '' : 'es'} na lista · ${(lista || []).length} no total, em ${empresasComTomador} empresa${empresasComTomador === 1 ? '' : 's'}`}</div>

        {lista !== null && visiveis.length === 0 && <div style={S.vazio}>Nenhum tomador encontrado.</div>}
        {visiveis.map((t) => (
          <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '10px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontWeight: 700, fontSize: 14, color: '#1e293b' }}>{t.razao_social} <span style={{ fontSize: 10.5, fontWeight: 700, color: '#7a5800', background: '#fdf6e3', borderRadius: 6, padding: '1px 6px', marginLeft: 4 }}>{digitos(t.cpf_cnpj).length === 14 ? 'PJ' : 'PF'}</span></div>
              <div style={{ fontSize: 12, color: '#64748b' }}>{fmtDoc(t.cpf_cnpj)}{t.email ? ' · ' + t.email : ''}{t.fone || t.whatsapp ? ' · ' + (t.whatsapp || t.fone) : ''}</div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>{clientId ? '' : 'Emite: ' + (nomeEmpresa[t.client_id] || '—')}{t.valor_padrao ? (clientId ? '' : ' · ') + 'valor padrão ' + brl(t.valor_padrao) : ''}{t.observacao ? ' · ' + t.observacao : ''}</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" style={S.btn2} onClick={() => { setForm({ ...VAZIO, ...t, email: t.email || '', fone: t.fone || '', whatsapp: t.whatsapp || '', valor_padrao: t.valor_padrao == null ? '' : String(t.valor_padrao).replace('.', ','), observacao: t.observacao || '' }); setMsg({ erro: '', ok: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}><Pencil size={13} /> Editar</button>
              <button type="button" style={S.btn2} onClick={() => excluir(t)}><Trash2 size={13} /> Excluir</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
