import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Search, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi } from '../../lib/nfseOnline'
import { S, brl, digitos } from './estilos'

// Lista de clientes do emissor: cada cartão abre a página do cliente com tudo que é dele.

export const fmtCnpj = (d) => {
  const x = digitos(d)
  if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  if (x.length === 11) return x.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  return d || ''
}

export function Chip({ children, tom = 'neutro' }) {
  const cores = {
    neutro: ['#f1f5f9', '#475569'], ok: ['#ecfdf5', '#15803d'], aviso: ['#fffbeb', '#b45309'],
    ouro: ['#fdf6e3', '#7a5800'], erro: ['#fef2f2', '#b91c1c'], apagado: ['#f8fafc', '#94a3b8'],
  }[tom]
  return <span style={{ display: 'inline-block', fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 9px', background: cores[0], color: cores[1], whiteSpace: 'nowrap' }}>{children}</span>
}

export function chipsEmissor(em) {
  if (!em) return [['Sem emissor', 'apagado']]
  const l = []
  l.push(em.ambiente === 'producao' ? ['Produção', 'ouro'] : ['Teste', 'neutro'])
  l.push(em.certificado_modo === 'procuracao' ? ['Certificado do escritório', 'neutro'] : (em.tem_certificado ? ['Certificado próprio', 'ok'] : ['Falta certificado', 'aviso']))
  if (!em.ativo) l.push(['Inativo', 'erro'])
  return l
}

export default function ClientesNfse() {
  const [clientes, setClientes] = useState(null)
  const [emissores, setEmissores] = useState({})
  const [erro, setErro] = useState('')
  const [busca, setBusca] = useState('')
  const [filtro, setFiltro] = useState('com')

  useEffect(() => {
    Promise.all([
      supabase.from('clients').select('id,cnpj,razao_social,nome_fantasia').order('razao_social'),
      supabase.from('nfse_emissores').select('client_id,ambiente,certificado_modo,tem_certificado,ativo'),
      nfseApi('relatorio_clientes').catch(() => ({ clientes: [] })),
    ]).then(([c, e, r]) => {
      const tot = Object.fromEntries((r.clientes || []).map((x) => [x.id, x]))
      setEmissores(Object.fromEntries((e.data || []).map((x) => [x.client_id, x])))
      setClientes((c.data || []).map((x) => ({ ...x, notas: (tot[x.id] || {}).notas || 0, total: (tot[x.id] || {}).total || 0 })))
    }).catch((er) => setErro(er.message))
  }, [])

  const lista = useMemo(() => {
    if (!clientes) return []
    const q = busca.trim().toLowerCase()
    return clientes
      .filter((c) => (filtro === 'todos' || (filtro === 'com') === !!emissores[c.id]))
      .filter((c) => !q || (c.razao_social + ' ' + (c.nome_fantasia || '') + ' ' + c.cnpj).toLowerCase().includes(q))
      .sort((a, b) => (emissores[b.id] ? 1 : 0) - (emissores[a.id] ? 1 : 0) || b.total - a.total || a.razao_social.localeCompare(b.razao_social))
  }, [clientes, emissores, busca, filtro])

  const nCom = clientes ? clientes.filter((c) => emissores[c.id]).length : 0

  return (
    <div>
      {erro && <div style={S.erro}>{erro}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
          <Search size={15} style={{ position: 'absolute', left: 12, top: 12, color: '#94a3b8' }} />
          <input style={{ ...S.input, marginBottom: 0, paddingLeft: 34 }} placeholder="Buscar cliente por nome ou CNPJ…" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {[['com', `Com emissor (${nCom})`], ['sem', 'Sem emissor'], ['todos', 'Todos']].map(([k, n]) => (
            <button key={k} type="button" onClick={() => setFiltro(k)} style={{ ...S.btn2, padding: '10px 14px', background: filtro === k ? '#fdf6e3' : 'white', borderColor: filtro === k ? '#C9960A' : '#cbd5e1', color: filtro === k ? '#7a5800' : '#334155' }}>{n}</button>
          ))}
        </div>
      </div>

      {clientes === null && !erro && <div style={{ ...S.card, ...S.vazio }}>Carregando…</div>}
      {clientes && lista.length === 0 && <div style={{ ...S.card, ...S.vazio }}>Nenhum cliente encontrado{filtro === 'com' ? ' com emissor. Use “Sem emissor” para ativar o emissor de um cliente.' : '.'}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12 }}>
        {lista.map((c) => {
          const em = emissores[c.id]
          return (
            <Link key={c.id} to={'/emissor-nfse/cliente/' + c.id} style={{ textDecoration: 'none', color: 'inherit' }}>
              <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 16, padding: '16px 18px', height: '100%', boxSizing: 'border-box', opacity: em ? 1 : 0.8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 15, fontWeight: 800, color: '#1e293b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.nome_fantasia || c.razao_social}</div>
                    <div style={{ fontSize: 12, color: '#64748b' }}>{fmtCnpj(c.cnpj)}</div>
                  </div>
                  <ChevronRight size={18} color="#94a3b8" />
                </div>
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
                  {chipsEmissor(em).map(([t, tom]) => <Chip key={t} tom={tom}>{t}</Chip>)}
                </div>
                <div style={{ fontSize: 12.5, color: '#475569' }}>
                  {c.notas ? <><b style={{ color: '#1e293b' }}>{brl(c.total)}</b> em {c.notas} nota{c.notas === 1 ? '' : 's'} autorizada{c.notas === 1 ? '' : 's'}</> : <span style={{ color: '#94a3b8' }}>Nenhuma nota emitida ainda</span>}
                </div>
              </div>
            </Link>
          )
        })}
      </div>
    </div>
  )
}
