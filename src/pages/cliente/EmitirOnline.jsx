import { useEffect, useState } from 'react'
import { Send, FileText, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi, abrirArquivoNota, hojeBR, STATUS_NOTA } from '../../lib/nfseOnline'
import { S, brl, dataBR, digitos } from '../nfse/estilos'

// Emissão direta de NFS-e Nacional. Usado pelo cliente (própria empresa) e pela equipe (clientId informado).
export default function EmitirOnline({ emissor, clientId, onEmitida }) {
  const vazio = { doc: '', nome: '', email: '', fone: '', servicoId: '', descricao: '', valor: '', data: hojeBR() }
  const [f, setF] = useState({ ...vazio, servicoId: emissor.servico_padrao_id || '' })
  const [end, setEnd] = useState(null)
  const [etapa, setEtapa] = useState('form')
  const [conf, setConf] = useState(null)
  const [res, setRes] = useState(null)
  const [msg, setMsg] = useState({ erro: '', det: null })
  const [busy, setBusy] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [recentes, setRecentes] = useState([])
  const [confirmo, setConfirmo] = useState(false)
  const servicos = emissor.servicos || []
  const producao = emissor.ambiente === 'producao'

  useEffect(() => {
    let q = supabase.from('nfse_tomadores').select('cpf_cnpj,razao_social,email,fone,endereco').order('created_at', { ascending: false }).limit(50)
    if (clientId) q = q.eq('client_id', clientId)
    q.then(({ data }) => setRecentes(data || []))
  }, [clientId])

  const corpo = () => ({
    clientId,
    dataCompetencia: f.data,
    valor: f.valor,
    descricao: f.descricao,
    servicoId: f.servicoId || undefined,
    tomador: { cpfCnpj: digitos(f.doc), razaoSocial: f.nome, email: f.email, fone: f.fone, endereco: end },
  })

  async function buscar() {
    const d = digitos(f.doc)
    if (d.length !== 14) return
    setBuscando(true)
    try {
      const r = await nfseApi('consultar_cnpj', { cnpj: d })
      setF((x) => ({ ...x, nome: r.nome || x.nome, email: r.email || x.email, fone: r.fone || x.fone }))
      if (r.endereco && r.endereco.cMun && r.endereco.logradouro) setEnd(r.endereco)
    } catch (e) { /* preenche à mão */ }
    setBuscando(false)
  }

  function usarRecente(doc) {
    const t = recentes.find((r) => r.cpf_cnpj === doc)
    if (!t) return
    setF((x) => ({ ...x, doc: t.cpf_cnpj, nome: t.razao_social, email: t.email || '', fone: t.fone || '' }))
    setEnd(t.endereco || null)
  }

  async function conferir(e) {
    e.preventDefault()
    setMsg({ erro: '', det: null }); setBusy(true)
    try {
      setConf(await nfseApi('simular', corpo()))
      setConfirmo(false)
      setEtapa('conferir')
    } catch (er) { setMsg({ erro: er.message, det: er.detalhes }) }
    setBusy(false)
  }

  async function emitir() {
    setMsg({ erro: '', det: null }); setBusy(true)
    try {
      const r = await nfseApi('emitir', { ...corpo(), confirmarProducao: producao ? confirmo : undefined })
      setRes(r); setEtapa('resultado')
      if (onEmitida) onEmitida(r)
    } catch (er) {
      setMsg({ erro: er.message, det: er.detalhes })
      if (er.detalhes && er.detalhes.nota) { setRes({ ok: false, nota: er.detalhes.nota }); setEtapa('resultado') }
    }
    setBusy(false)
  }

  function nova() { setF({ ...vazio, servicoId: emissor.servico_padrao_id || '' }); setEnd(null); setEtapa('form'); setConf(null); setRes(null); setMsg({ erro: '', det: null }) }

  const Erros = () => !msg.erro ? null : (
    <div style={S.erro}>
      {msg.erro}
      {Array.isArray(msg.det) && msg.det.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{msg.det.map((d, i) => <li key={i}>{typeof d === 'string' ? d : JSON.stringify(d)}</li>)}</ul>}
    </div>
  )

  if (etapa === 'resultado' && res && res.nota) {
    const n = res.nota
    return (
      <div style={S.card}>
        {n.status === 'autorizada' ? <div style={S.ok}><b>NFS-e autorizada!</b> Nº {n.numero_nfse || '—'} · {brl(n.valor)} · {n.tomador_nome}{n.ambiente !== 'producao' ? ' (nota de TESTE, sem validade fiscal)' : ''}</div>
          : n.status === 'rejeitada' ? <div style={S.erro}><b>A Sefin rejeitou a nota.</b> Nada foi emitido; confira abaixo e tente de novo.</div>
            : <div style={S.aviso}><b>Nota pendente.</b> A Sefin não confirmou a emissão. Não emita de novo: abra “Notas emitidas” e use Conciliar.</div>}
        {(n.erros || []).map((er, i) => (
          <div key={i} style={{ fontSize: 13, color: '#1e293b', marginBottom: 8 }}>
            <b>{er.codigo || er.Codigo || 'Erro'}</b>: {er.descricao || er.Descricao || ''} {er.complemento ? '(' + er.complemento + ')' : ''}
            {er.dica && <div style={{ color: '#475569', marginTop: 2 }}>{er.dica}</div>}
          </div>
        ))}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          {n.pdf_path && <button style={S.btn} onClick={() => abrirArquivoNota(n.id, 'pdf').catch((e) => alert(e.message))}><FileText size={14} /> Abrir PDF (DANFSe)</button>}
          {n.xml_path && <button style={S.btn2} onClick={() => abrirArquivoNota(n.id, 'xml').catch((e) => alert(e.message))}>Baixar XML</button>}
          <button style={S.btn2} onClick={nova}>Emitir outra nota</button>
        </div>
      </div>
    )
  }

  if (etapa === 'conferir' && conf) {
    const r = conf.resumo
    return (
      <div style={S.card}>
        <h2 style={S.h2}>Confira antes de emitir</h2>
        <Erros />
        {!producao && <div style={S.aviso}>AMBIENTE DE TESTE: esta nota não tem validade fiscal.</div>}
        {producao && <div style={{ ...S.aviso, background: '#fef2f2', borderColor: '#fecaca', color: '#b91c1c' }}>PRODUÇÃO: a nota emitida tem validade fiscal e gera tributos.</div>}
        <div style={{ fontSize: 14, color: '#1e293b', lineHeight: 1.7 }}>
          <div><b>Prestador:</b> {r.prestador}</div>
          <div><b>Tomador:</b> {r.tomador} ({r.tomadorDoc})</div>
          <div><b>Valor:</b> {brl(r.valor)}</div>
          <div><b>Competência:</b> {dataBR(r.competencia)}</div>
          <div><b>Serviço:</b> {r.descricao} (código {r.codigoTributacaoNacional}){r.retencaoIss ? ' · ISS retido' : ''}</div>
        </div>
        {producao && (
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13, margin: '14px 0 4px' }}>
            <input type="checkbox" checked={confirmo} onChange={(e) => setConfirmo(e.target.checked)} /> Conferi os dados e quero emitir esta nota fiscal.
          </label>
        )}
        <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
          <button style={{ ...S.btn, opacity: busy || (producao && !confirmo) ? 0.5 : 1 }} disabled={busy || (producao && !confirmo)} onClick={emitir}><Send size={14} /> {busy ? 'Emitindo… (pode levar até 1 minuto)' : 'Emitir nota'}</button>
          <button style={S.btn2} disabled={busy} onClick={() => setEtapa('form')}>Voltar e corrigir</button>
        </div>
      </div>
    )
  }

  return (
    <form onSubmit={conferir} style={S.card}>
      {!producao && <div style={S.aviso}>AMBIENTE DE TESTE: as notas emitidas aqui não têm validade fiscal.</div>}
      <Erros />
      {recentes.length > 0 && (
        <>
          <label style={S.label}>Tomadores anteriores</label>
          <select style={S.input} value="" onChange={(e) => usarRecente(e.target.value)}>
            <option value="">Escolher um tomador já usado…</option>
            {recentes.map((t) => <option key={t.cpf_cnpj} value={t.cpf_cnpj}>{t.razao_social} — {t.cpf_cnpj}</option>)}
          </select>
        </>
      )}
      <label style={S.label}>CPF ou CNPJ do tomador *</label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input style={S.input} value={f.doc} onChange={(e) => setF({ ...f, doc: e.target.value })} onBlur={buscar} required placeholder="Somente números" />
        <button type="button" style={{ ...S.btn2, height: 40 }} onClick={buscar} disabled={buscando}><Search size={14} /> {buscando ? '…' : 'Buscar'}</button>
      </div>
      <label style={S.label}>Nome / razão social do tomador *</label>
      <input style={S.input} value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} required />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 200 }}><label style={S.label}>E-mail do tomador</label><input style={S.input} type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></div>
        <div style={{ flex: 1, minWidth: 160 }}><label style={S.label}>Telefone</label><input style={S.input} value={f.fone} onChange={(e) => setF({ ...f, fone: e.target.value })} /></div>
      </div>
      {end && <div style={{ fontSize: 12, color: '#64748b', marginBottom: 12 }}>Endereço do tomador (Receita): {end.logradouro}, {end.numero || 'S/N'} — {end.bairro}, {end.municipio}/{end.uf}</div>}
      {servicos.length > 1 && (
        <>
          <label style={S.label}>Serviço</label>
          <select style={S.input} value={f.servicoId} onChange={(e) => setF({ ...f, servicoId: e.target.value })}>
            {servicos.map((s) => <option key={s.id} value={s.id}>{s.apelido}</option>)}
          </select>
        </>
      )}
      <label style={S.label}>Descrição do serviço (deixe em branco para usar a descrição padrão do serviço)</label>
      <textarea style={{ ...S.input, minHeight: 70, fontFamily: 'inherit' }} value={f.descricao} onChange={(e) => setF({ ...f, descricao: e.target.value })} />
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: 160 }}><label style={S.label}>Valor (R$) *</label><input style={S.input} value={f.valor} onChange={(e) => setF({ ...f, valor: e.target.value })} required inputMode="decimal" placeholder="1500,00" /></div>
        <div style={{ flex: 1, minWidth: 160 }}><label style={S.label}>Data do serviço (competência) *</label><input style={S.input} type="date" value={f.data} max={hojeBR()} onChange={(e) => setF({ ...f, data: e.target.value })} required /></div>
      </div>
      <button style={{ ...S.btn, opacity: busy ? 0.6 : 1 }} disabled={busy}>{busy ? 'Conferindo…' : 'Conferir dados'}</button>
    </form>
  )
}

export function StatusNota({ s }) {
  const cor = { autorizada: ['#dcfce7', '#15803d'], rejeitada: ['#fee2e2', '#b91c1c'], enviando: ['#dbeafe', '#1d4ed8'], pendente_verificacao: ['#fef3c7', '#b45309'], cancelada: ['#f1f5f9', '#64748b'], nao_gerada: ['#f1f5f9', '#64748b'] }[s] || ['#f1f5f9', '#475569']
  return <span style={{ background: cor[0], color: cor[1], fontSize: 11, fontWeight: 700, borderRadius: 999, padding: '3px 10px', whiteSpace: 'nowrap' }}>{STATUS_NOTA[s] || s}</span>
}
