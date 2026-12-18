import { useEffect, useState, useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, LayoutDashboard, FilePlus2, FileText, Handshake, BarChart2, Settings } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import EmitirOnline from '../cliente/EmitirOnline'
import { S, brl, dataBR, digitos } from './estilos'
import { Cadastro, ListaNotas } from './ConfigClientes'
import Tomadores from './Tomadores'
import RelatorioNfse from './RelatorioNfse'
import { Chip, chipsEmissor, fmtCnpj } from './ClientesNfse'

// Página de UM cliente: resumo, emissão, notas, tomadores, relatório e cadastro, tudo filtrado por ele.

const ABAS = [
  { id: 'resumo', label: 'Resumo', icon: LayoutDashboard },
  { id: 'emitir', label: 'Emitir nota', icon: FilePlus2 },
  { id: 'notas', label: 'Notas', icon: FileText },
  { id: 'tomadores', label: 'Tomadores', icon: Handshake },
  { id: 'relatorio', label: 'Relatório', icon: BarChart2 },
  { id: 'cadastro', label: 'Cadastro', icon: Settings },
]

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

function Kpi({ rotulo, valor, nota }) {
  return (
    <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 14, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: '#64748b', marginBottom: 4 }}>{rotulo}</div>
      <div style={{ fontSize: 21, fontWeight: 800, color: '#1e293b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{valor}</div>
      {nota ? <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 2 }}>{nota}</div> : null}
    </div>
  )
}

function Resumo({ cliente, emissor, cnpj, irPara }) {
  const [notas, setNotas] = useState(null)
  const [nTom, setNTom] = useState(null)
  useEffect(() => {
    let vivo = true
    ;(async () => {
      const q = cnpj ? supabase.from('nfse_notas').select('id,status,ambiente,valor,competencia,tomador_nome,numero_nfse').eq('prestador_cnpj', cnpj) : null
      const [n, t] = await Promise.all([
        q ? q.order('competencia', { ascending: false }).limit(1000) : Promise.resolve({ data: [] }),
        supabase.from('nfse_tomadores').select('id', { count: 'exact', head: true }).eq('client_id', cliente.id),
      ])
      if (vivo) { setNotas(n.data || []); setNTom(t.count || 0) }
    })()
    return () => { vivo = false }
  }, [cliente.id, cnpj])

  const calc = useMemo(() => {
    const ok = (notas || []).filter((n) => n.status === 'autorizada' && n.ambiente === 'producao' && n.competencia)
    const hoje = new Date()
    const ano = String(hoje.getFullYear()), mes = ano + '-' + String(hoje.getMonth() + 1).padStart(2, '0')
    const doAno = ok.filter((n) => String(n.competencia).startsWith(ano))
    const doMes = ok.filter((n) => String(n.competencia).startsWith(mes))
    const soma = (l) => l.reduce((s, n) => s + (Number(n.valor) || 0), 0)
    return { ano, nAno: doAno.length, totAno: soma(doAno), nMes: doMes.length, totMes: soma(doMes), mesNome: MESES[hoje.getMonth()], recentes: (notas || []).filter((n) => n.status === 'autorizada').slice(0, 5) }
  }, [notas])

  if (!emissor) {
    return (
      <div style={S.card}>
        <h2 style={S.h2}>Este cliente ainda não tem emissor</h2>
        <div style={{ fontSize: 13.5, color: '#475569', marginBottom: 14, lineHeight: 1.5 }}>Cadastre o regime, o município e os serviços dele para começar a emitir NFS-e. Comece sempre em “Teste” e só libere produção depois de uma nota de teste autorizada.</div>
        <button type="button" style={S.btn} onClick={() => irPara('cadastro')}><Settings size={14} /> Criar emissor</button>
      </div>
    )
  }
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 16 }}>
        <Kpi rotulo={`Faturamento em ${calc.ano}`} valor={notas ? brl(calc.totAno) : '…'} nota={notas ? `${calc.nAno} nota${calc.nAno === 1 ? '' : 's'} autorizada${calc.nAno === 1 ? '' : 's'}` : ''} />
        <Kpi rotulo={`Em ${calc.mesNome}`} valor={notas ? brl(calc.totMes) : '…'} nota={notas ? `${calc.nMes} nota${calc.nMes === 1 ? '' : 's'}` : ''} />
        <Kpi rotulo="Tomadores cadastrados" valor={nTom === null ? '…' : String(nTom)} nota="quem recebe as notas" />
      </div>

      <div style={S.card}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          <h2 style={{ ...S.h2, margin: 0 }}>Últimas notas</h2>
          <button type="button" style={S.btn2} onClick={() => irPara('notas')}>Ver todas</button>
        </div>
        {notas === null ? <div style={S.vazio}>Carregando…</div> : calc.recentes.length === 0 ? <div style={S.vazio}>Nenhuma nota autorizada ainda.</div> : calc.recentes.map((n) => (
          <div key={n.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '9px 0', borderBottom: '1px solid #f1f5f9', fontSize: 13.5 }}>
            <span style={{ color: '#1e293b', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.tomador_nome || '—'} <span style={{ color: '#94a3b8' }}>· NFS-e {n.numero_nfse || '—'} · {dataBR(n.competencia)}</span></span>
            <b style={{ color: '#1e293b', whiteSpace: 'nowrap' }}>{brl(n.valor)}</b>
          </div>
        ))}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" style={S.btn} onClick={() => irPara('emitir')}><FilePlus2 size={14} /> Emitir nota</button>
        <button type="button" style={S.btn2} onClick={() => irPara('relatorio')}><BarChart2 size={14} /> Relatório do ano</button>
        <button type="button" style={S.btn2} onClick={() => irPara('tomadores')}><Handshake size={14} /> Tomadores</button>
      </div>
    </div>
  )
}

export default function ClienteNfse({ id, aba, irPara }) {
  const [cliente, setCliente] = useState(undefined)
  const [emissor, setEmissor] = useState(null)
  const [contador, setContador] = useState(0)

  const carregar = useCallback(async () => {
    const [c, e] = await Promise.all([
      supabase.from('clients').select('id,cnpj,razao_social,nome_fantasia,inscricao_municipal,email,telefone,status').eq('id', id).maybeSingle(),
      supabase.from('nfse_emissores').select('*').eq('client_id', id).maybeSingle(),
    ])
    setCliente(c.data || null)
    setEmissor(e.data || null)
  }, [id])
  useEffect(() => { setCliente(undefined); carregar() }, [carregar])

  if (cliente === undefined) return <div style={{ ...S.card, ...S.vazio }}>Carregando…</div>
  if (cliente === null) return <div style={{ ...S.card, ...S.vazio }}>Cliente não encontrado. <Link to="/emissor-nfse">Voltar para a lista</Link></div>

  const cnpj = digitos(cliente.cnpj)
  const pronto = emissor && (emissor.tem_certificado || emissor.certificado_modo === 'procuracao')
  const atual = ABAS.find((a) => a.id === aba) ? aba : 'resumo'

  return (
    <div>
      <Link to="/emissor-nfse" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600, color: '#64748b', textDecoration: 'none', marginBottom: 10 }}><ArrowLeft size={14} /> Todos os clientes</Link>
      <div style={{ ...S.card, padding: '16px 20px', marginBottom: 12 }}>
        <div style={{ fontSize: 20, fontWeight: 800, color: '#1e293b' }}>{cliente.nome_fantasia || cliente.razao_social}</div>
        <div style={{ fontSize: 12.5, color: '#64748b', marginBottom: 8 }}>{cliente.nome_fantasia ? cliente.razao_social + ' · ' : ''}{fmtCnpj(cliente.cnpj)}</div>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {chipsEmissor(emissor).map(([t, tom]) => <Chip key={t} tom={tom}>{t}</Chip>)}
          {emissor && <Chip tom={emissor.cliente_pode_emitir ? 'ok' : 'neutro'}>{emissor.cliente_pode_emitir ? 'Cliente emite pelo portal' : 'Só a equipe emite'}</Chip>}
        </div>
      </div>

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 14 }}>
        {ABAS.map((a) => {
          const Icon = a.icon, ativo = a.id === atual
          return (
            <Link key={a.id} to={`/emissor-nfse/cliente/${id}/${a.id}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, textDecoration: 'none', border: '1px solid ' + (ativo ? '#C9960A' : '#cbd5e1'), background: ativo ? '#fdf6e3' : 'white', color: ativo ? '#7a5800' : '#334155' }}>
              <Icon size={15} /> {a.label}
            </Link>
          )
        })}
      </div>

      {atual === 'resumo' && <Resumo cliente={cliente} emissor={emissor} cnpj={cnpj} irPara={irPara} />}
      {atual === 'emitir' && (pronto
        ? <EmitirOnline key={cliente.id} emissor={emissor} clientId={cliente.id} onEmitida={() => setContador((x) => x + 1)} />
        : <div style={S.aviso}>Cadastre o emissor (e envie o certificado do cliente, se ele usar o próprio) antes de emitir. <button type="button" style={{ ...S.btn2, marginLeft: 8 }} onClick={() => irPara('cadastro')}>Ir para o cadastro</button></div>)}
      {atual === 'notas' && <ListaNotas clientId={cliente.id} cnpj={cnpj} atualizar={contador} />}
      {atual === 'tomadores' && <Tomadores clientId={cliente.id} />}
      {atual === 'relatorio' && <RelatorioNfse clientId={cliente.id} />}
      {atual === 'cadastro' && <Cadastro cliente={cliente} emissor={emissor} onSalvo={(r) => { setEmissor(r); carregar() }} />}
    </div>
  )
}
