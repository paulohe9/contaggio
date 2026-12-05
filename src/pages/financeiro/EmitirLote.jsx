import { useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../contexts/AuthContext'
import { Btn, Modal, Select, Input, Badge } from '../../components/ui'
import { emissor, configEmissor, prestadorLembrado, lembrarPrestador, registrarNota, guardarArquivos, enderecoPelaReceita } from '../../lib/emissor'
import { fmtBRL, fmtData, hojeISO } from '../../lib/util'
import { ConfigEmissor } from './EmitirNfse'

const digitos = (s) => String(s || '').replace(/\D/g, '')
// notas nestes estados não podem ser emitidas de novo (já saiu, está em andamento ou precisa conciliar)
const BLOQUEIA = ['autorizada', 'pendente_verificacao', 'enviando']

// ─── Emissão de NFS-e em lote a partir dos títulos recebidos ───────────
// A data (competência) de cada nota é SEMPRE a data do recebimento do título, nunca o dia da emissão.
export default function EmitirLote({ open, titulos, notasPorTitulo, onClose, onEmitida }) {
  const { profile } = useAuth()
  const [etapa, setEtapa] = useState('carregando') // carregando | config | offline | lista
  const [erroConexao, setErroConexao] = useState('')
  const [prestadores, setPrestadores] = useState([])
  const [prestadorId, setPrestadorId] = useState('')
  const [clientesDb, setClientesDb] = useState({})
  const [mes, setMes] = useState(hojeISO().slice(0, 7))
  const [sel, setSel] = useState({})        // id do título → marcado
  const [res, setRes] = useState({})        // id do título → { estado, msg }
  const [confirmaProducao, setConfirmaProducao] = useState(false)
  const [rodando, setRodando] = useState('') // '' | 'conferir' | 'emitir'
  const parar = useRef(false)
  const cacheTomadores = useRef({})
  const cacheEnd = useRef({})

  useEffect(() => { if (open) iniciar() }, [open])

  const prestador = prestadores.find(p => p.id === prestadorId)
  const producao = prestador?.ambiente === 'producao'

  const lista = (titulos || [])
    .filter(t => t.type === 'receber' && t.status === 'pago' && t.data_pagamento)
    .filter(t => !mes || t.data_pagamento.slice(0, 7) === mes)
    .sort((a, b) => a.data_pagamento.localeCompare(b.data_pagamento) || (a.description || '').localeCompare(b.description || ''))
  const elegivel = (t) => !BLOQUEIA.includes(notasPorTitulo[t.id]?.status)
  const marcados = lista.filter(t => sel[t.id] && elegivel(t))
  const totalMarcado = marcados.reduce((s, t) => s + Number(t.amount || 0), 0)

  async function iniciar() {
    setRes({}); setConfirmaProducao(false); setRodando(''); parar.current = false
    cacheTomadores.current = {}; cacheEnd.current = {}
    if (!configEmissor()?.token) { setEtapa('config'); return }
    setEtapa('carregando')
    try {
      const ps = await emissor('/prestadores')
      setPrestadores(ps)
      if (!ps.length) { setErroConexao('O emissor não tem nenhum emitente cadastrado. Cadastre a Aggio (certificado A1) em Clientes no painel do emissor.'); setEtapa('offline'); return }
      setPrestadorId(ps.some(p => p.id === prestadorLembrado()) ? prestadorLembrado() : ps[0].id)
      const ids = [...new Set((titulos || []).map(t => t.client_id).filter(Boolean))]
      const mapa = {}
      for (let i = 0; i < ids.length; i += 100) {
        const { data } = await supabase.from('clients').select('id, razao_social, cnpj, email, telefone').in('id', ids.slice(i, i + 100))
        for (const c of data || []) mapa[c.id] = c
      }
      setClientesDb(mapa)
      setEtapa('lista')
    } catch (e) {
      if (e.tipo === 'config' || e.tipo === 'chave') { setEtapa('config'); return }
      setErroConexao(e.message); setEtapa('offline')
    }
  }

  // marca tudo que dá para emitir sempre que a lista (mês) muda
  useEffect(() => {
    if (etapa !== 'lista') return
    const novo = {}
    for (const t of lista) novo[t.id] = elegivel(t)
    setSel(novo)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [etapa, mes, titulos?.length])

  async function montarCorpo(t) {
    const cli = clientesDb[t.client_id]
    const doc = digitos(cli?.cnpj)
    if (!doc) throw new Error('Cliente sem CNPJ/CPF no cadastro')
    const p = prestador
    if (!cacheTomadores.current[prestadorId]) {
      try { cacheTomadores.current[prestadorId] = await emissor(`/tomadores?prestador=${encodeURIComponent(prestadorId)}`) } catch { cacheTomadores.current[prestadorId] = [] }
    }
    const achado = cacheTomadores.current[prestadorId].find(x => digitos(x.cpfCnpj) === doc)
    const base = { dataCompetencia: t.data_pagamento } // ← data do recebimento
    const svId = p?.servicoPadraoId || p?.servicos?.[0]?.id
    if (achado) return { corpo: { ...base, tomadorId: achado.id, valor: Number(t.amount), servicoId: svId || undefined }, nome: achado.nome }
    const sv = (p?.servicos || []).find(s => s.id === svId) || p?.servicos?.[0]
    if (!sv) throw new Error('O emitente não tem serviço cadastrado no emissor')
    let rec = null
    if (doc.length === 14) {
      if (!(doc in cacheEnd.current)) cacheEnd.current[doc] = await enderecoPelaReceita(doc)
      rec = cacheEnd.current[doc]
    }
    return {
      nome: cli.razao_social,
      corpo: {
        ...base,
        tomador: {
          cpfCnpj: doc, razaoSocial: (cli.razao_social || '').trim(),
          email: (cli.email || rec?.email || '').trim().toLowerCase() || undefined, fone: digitos(cli.telefone) || undefined,
          ...(rec?.endereco ? { endereco: rec.endereco } : {}),
        },
        servico: {
          codigoTributacaoNacional: sv.codigoTributacaoNacional, codigoTributacaoMunicipal: sv.codigoTributacaoMunicipal || undefined,
          nbs: sv.nbs || undefined, descricao: sv.descricao || t.description, valor: Number(t.amount),
          retencaoIss: Boolean(sv.retencaoIss), ibscbs: sv.ibscbs,
        },
      },
    }
  }

  const marca = (id, estado, msg = '') => setRes(r => ({ ...r, [id]: { estado, msg } }))

  async function conferir() {
    setRodando('conferir'); parar.current = false
    for (const t of marcados) {
      if (parar.current) break
      marca(t.id, 'trabalhando', 'conferindo...')
      try {
        const { corpo } = await montarCorpo(t)
        const r = await emissor(`/prestadores/${encodeURIComponent(prestadorId)}/notas/simular`, { method: 'POST', body: corpo })
        if (r.valida) marca(t.id, 'conferida', 'ok, pronta para emitir')
        else marca(t.id, 'erro', (r.errosXsd || []).slice(0, 2).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' · ') || 'não passou na validação')
      } catch (e) { marca(t.id, 'erro', e.message) }
    }
    setRodando('')
  }

  async function emitirLote() {
    setRodando('emitir'); parar.current = false
    lembrarPrestador(prestadorId)
    for (const t of marcados) {
      if (parar.current) break
      if (res[t.id]?.estado === 'emitida') continue
      marca(t.id, 'trabalhando', 'enviando à Sefin...')
      const extra = { transaction_id: t.id, client_id: t.client_id || null, emitida_por: profile?.name || null }
      try {
        const { corpo } = await montarCorpo(t)
        const nota = await emissor(`/prestadores/${encodeURIComponent(prestadorId)}/notas`, { method: 'POST', body: { ...corpo, confirmarProducao: producao ? confirmaProducao : undefined } })
        let reg = await registrarNota(nota, extra)
        if (reg.status === 'autorizada') reg = await guardarArquivos(reg)
        marca(t.id, reg.status === 'autorizada' ? 'emitida' : 'erro', reg.status === 'autorizada' ? `NFS-e nº ${reg.numero_nfse}` : reg.status)
        onEmitida && onEmitida(reg)
      } catch (e) {
        const nota = e.dados?.nota || (e.dados?.idDps ? e.dados : null)
        if (nota?.idDps) {
          let pend = false
          try { const reg = await registrarNota(nota, extra); pend = reg.status === 'pendente_verificacao'; onEmitida && onEmitida(reg) } catch { /* segue */ }
          marca(t.id, pend ? 'pendente' : 'erro', e.message)
          // Sefin sem resposta: para o lote para não duplicar notas; conciliar em Notas fiscais
          if (pend) { parar.current = true; break }
        } else marca(t.id, 'erro', e.message)
      }
    }
    setRodando('')
  }

  const cor = { emitida: '#059669', conferida: '#0369a1', erro: '#dc2626', pendente: '#b45309', trabalhando: '#64748b' }
  const nEmitidas = Object.values(res).filter(r => r.estado === 'emitida').length
  const nErros = Object.values(res).filter(r => r.estado === 'erro').length
  const pendenteNoLote = Object.values(res).some(r => r.estado === 'pendente')

  return (
    <Modal open={open} onClose={rodando ? () => {} : onClose} title={etapa === 'config' ? 'Configurar emissor de NFS-e' : '🧾 Emitir NFS-e em lote'} size="xl">
      {etapa === 'config' && <ConfigEmissor onPronto={iniciar} />}
      {etapa === 'carregando' && <div style={{ padding: 30, textAlign: 'center', color: '#94a3b8' }}>Conectando ao emissor...</div>}
      {etapa === 'offline' && (
        <div>
          <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: '12px 14px', fontSize: 13, color: '#991b1b' }}>{erroConexao}</div>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 14 }}>
            <Btn variant="ghost" onClick={() => setEtapa('config')}>Configurar conexão</Btn>
            <Btn onClick={iniciar}>Tentar de novo</Btn>
          </div>
        </div>
      )}

      {etapa === 'lista' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr auto', gap: 12, alignItems: 'end' }}>
            <Select label="Emitente (prestador)" value={prestadorId} onChange={e => { setPrestadorId(e.target.value); setRes({}); setConfirmaProducao(false) }}>
              {prestadores.map(p => <option key={p.id} value={p.id}>{p.nome} — {p.id}</option>)}
            </Select>
            <Input label="Mês do recebimento" type="month" value={mes} onChange={e => setMes(e.target.value)} />
            <div style={{ marginBottom: 14 }}>{producao ? <Badge color="red">PRODUÇÃO · vale fiscalmente</Badge> : <Badge color="blue">Teste · sem validade fiscal</Badge>}</div>
          </div>
          <div style={{ fontSize: 12.5, color: '#475569', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 10, padding: '8px 12px', marginBottom: 12 }}>
            📅 A data de cada nota é a <b>data em que o dinheiro foi recebido</b> (baixa do título), não a data de hoje. Só entram títulos já recebidos.
          </div>

          {lista.length === 0 ? (
            <div style={{ padding: 24, textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>Nenhum título recebido neste período.</div>
          ) : (
            <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, overflow: 'hidden', maxHeight: '42vh', overflowY: 'auto' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '34px 2fr 100px 110px 1.4fr', gap: 8, padding: '8px 12px', background: '#f8fafc', fontSize: 11, fontWeight: 700, color: '#64748b', textTransform: 'uppercase', position: 'sticky', top: 0 }}>
                <input type="checkbox" disabled={!!rodando} checked={lista.filter(elegivel).length > 0 && lista.filter(elegivel).every(t => sel[t.id])}
                  onChange={e => setSel(Object.fromEntries(lista.map(t => [t.id, e.target.checked && elegivel(t)])))} />
                <span>Cliente</span><span style={{ textAlign: 'right' }}>Valor</span><span>Data da nota</span><span>Situação</span>
              </div>
              {lista.map(t => {
                const cli = clientesDb[t.client_id]
                const nota = notasPorTitulo[t.id]
                const r = res[t.id]
                const ok = elegivel(t)
                return (
                  <div key={t.id} style={{ display: 'grid', gridTemplateColumns: '34px 2fr 100px 110px 1.4fr', gap: 8, padding: '8px 12px', borderTop: '1px solid #f1f5f9', fontSize: 13, alignItems: 'center', opacity: ok ? 1 : 0.55 }}>
                    <input type="checkbox" disabled={!ok || !!rodando} checked={!!sel[t.id] && ok} onChange={e => setSel(s => ({ ...s, [t.id]: e.target.checked }))} />
                    <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{cli?.razao_social || t.description}{!cli?.cnpj && <span style={{ color: '#dc2626', fontSize: 11 }}> · sem CNPJ</span>}</span>
                    <span style={{ textAlign: 'right', fontWeight: 600 }}>{fmtBRL(t.amount)}</span>
                    <span>{fmtData(t.data_pagamento)}</span>
                    <span style={{ fontSize: 12, color: r ? cor[r.estado] : '#64748b' }}>
                      {r ? `${r.estado === 'emitida' ? '✅' : r.estado === 'erro' ? '❌' : r.estado === 'pendente' ? '⏳' : r.estado === 'conferida' ? '✔' : '…'} ${r.msg}`
                        : nota?.status === 'autorizada' ? `Já emitida (nº ${nota.numero_nfse})`
                        : nota?.status === 'pendente_verificacao' ? 'Pendente · conciliar em Notas fiscais'
                        : nota?.status === 'enviando' ? 'Enviando...'
                        : nota ? `Anterior: ${nota.status.replace('_', ' ')}` : 'Sem nota'}
                    </span>
                  </div>
                )
              })}
            </div>
          )}

          {pendenteNoLote && (
            <div style={{ fontSize: 12.5, color: '#92400e', background: '#fffbeb', borderRadius: 8, padding: '8px 12px', marginTop: 10 }}>
              A Sefin não respondeu e o lote foi interrompido. <b>Não emita de novo</b>: use "Conciliar" em Financeiro › Notas fiscais para ver se a nota saiu.
            </div>
          )}
          {(nEmitidas > 0 || nErros > 0) && !rodando && (
            <div style={{ fontSize: 13, marginTop: 10, fontWeight: 600, color: '#0f172a' }}>{nEmitidas} nota(s) emitida(s){nErros ? ` · ${nErros} com erro (veja a coluna Situação)` : ''}</div>
          )}

          {producao && marcados.length > 0 && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 600, color: '#991b1b', background: '#fef2f2', borderRadius: 10, padding: '8px 12px', marginTop: 12, cursor: 'pointer' }}>
              <input type="checkbox" checked={confirmaProducao} onChange={e => setConfirmaProducao(e.target.checked)} />
              Confirmo a emissão em PRODUÇÃO de {marcados.length} nota(s), total {fmtBRL(totalMarcado)}
            </label>
          )}
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
            <Btn variant="secondary" onClick={rodando ? () => { parar.current = true } : onClose}>{rodando ? 'Parar' : 'Fechar'}</Btn>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn variant="secondary" onClick={conferir} disabled={!!rodando || !marcados.length}>{rodando === 'conferir' ? 'Conferindo...' : 'Conferir (não envia)'}</Btn>
              <Btn variant="success" onClick={emitirLote} disabled={!!rodando || !marcados.length || (producao && !confirmaProducao)}>
                {rodando === 'emitir' ? 'Emitindo...' : `🧾 Emitir ${marcados.length} nota(s) · ${fmtBRL(totalMarcado)}`}
              </Btn>
            </div>
          </div>
        </div>
      )}
    </Modal>
  )
}
