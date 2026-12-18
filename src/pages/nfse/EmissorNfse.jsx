import { useEffect, useState, useCallback } from 'react'
import { ShieldCheck, Plug, Trash2, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi, abrirArquivoNota } from '../../lib/nfseOnline'
import EmitirOnline, { StatusNota } from '../cliente/EmitirOnline'
import { S, brl, dataBR, digitos } from './estilos'

// Tela do escritório: cadastra o emissor de NFS-e de cada cliente (certificado, regime, serviços),
// libera a emissão pelo cliente, emite/concilia/cancela notas.

const lerArquivo = (file) => new Promise((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] || '')
  r.onerror = () => no(new Error('Não consegui ler o arquivo.'))
  r.readAsDataURL(file)
})

const REGIME_PADRAO = { opSimpNac: '3', regApTribSN: '1', regEspTrib: '0', pTotTribSN: '', pTotTribFed: '', pTotTribEst: '', pTotTribMun: '' }
const SERVICO_VAZIO = () => ({ id: 's' + Date.now().toString(36), apelido: '', codigoTributacaoNacional: '', codigoTributacaoMunicipal: '', descricao: '', nbs: '', retencaoIss: false })

function Campo({ l, w, children }) {
  return <div style={{ flex: w || 1, minWidth: 150 }}><label style={S.label}>{l}</label>{children}</div>
}

function Certificado({ titulo, info, onSalvar, ajuda }) {
  const [arq, setArq] = useState(null)
  const [senha, setSenha] = useState('')
  const [ver, setVer] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState({ erro: '', ok: '' })

  async function verificar() {
    setBusy(true); setMsg({ erro: '', ok: '' })
    try {
      const b64 = await lerArquivo(arq)
      setVer(await nfseApi('inspecionar_certificado', { pfxBase64: b64, senha }))
    } catch (e) { setMsg({ erro: e.message, ok: '' }); setVer(null) }
    setBusy(false)
  }
  async function salvar() {
    setBusy(true); setMsg({ erro: '', ok: '' })
    try {
      const b64 = await lerArquivo(arq)
      await onSalvar({ pfxBase64: b64, senha })
      setMsg({ erro: '', ok: 'Certificado guardado com segurança no servidor.' })
      setArq(null); setSenha(''); setVer(null)
    } catch (e) { setMsg({ erro: e.message, ok: '' }) }
    setBusy(false)
  }
  return (
    <div style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 14, marginBottom: 14 }}>
      <div style={{ fontWeight: 700, color: '#1e293b', marginBottom: 4, display: 'flex', gap: 6, alignItems: 'center' }}><ShieldCheck size={16} /> {titulo}</div>
      {ajuda && <div style={{ fontSize: 12, color: '#64748b', marginBottom: 8 }}>{ajuda}</div>}
      {info ? <div style={{ fontSize: 13, color: '#15803d', marginBottom: 8 }}>Certificado enviado: {info.titular || '—'}{info.cnpj ? ' · CNPJ ' + info.cnpj : ''} · válido até {dataBR(info.validoAte)}</div> : <div style={{ fontSize: 13, color: '#b45309', marginBottom: 8 }}>Nenhum certificado enviado ainda.</div>}
      {msg.erro && <div style={S.erro}>{msg.erro}</div>}
      {msg.ok && <div style={S.ok}>{msg.ok}</div>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <Campo l="Arquivo do certificado A1 (.pfx / .p12)" w={2}><input style={S.input} type="file" accept=".pfx,.p12" onChange={(e) => { setArq(e.target.files[0] || null); setVer(null) }} /></Campo>
        <Campo l="Senha do certificado (digite aqui)"><input style={S.input} type="password" autoComplete="new-password" value={senha} onChange={(e) => { setSenha(e.target.value); setVer(null) }} /></Campo>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" style={S.btn2} disabled={!arq || !senha || busy} onClick={verificar}>Verificar certificado</button>
        <button type="button" style={{ ...S.btn, opacity: !arq || !senha || busy ? 0.5 : 1 }} disabled={!arq || !senha || busy} onClick={salvar}>Salvar certificado</button>
      </div>
      {ver && (
        <div style={{ ...S.ok, marginTop: 10, marginBottom: 0 }}>
          {ver.nome} {ver.cnpj ? '· CNPJ ' + ver.cnpj : ''} · válido até {dataBR(ver.validoAte)}
          {(ver.avisos || []).map((a, i) => <div key={i} style={{ color: '#b45309' }}>⚠ {a}</div>)}
        </div>
      )}
    </div>
  )
}

function Cadastro({ cliente, emissor, onSalvo }) {
  const ini = () => ({
    cnpj: digitos(cliente.cnpj), nome: cliente.razao_social || '',
    ambiente: emissor ? emissor.ambiente : 'homologacao',
    municipio: emissor ? emissor.municipio : { uf: '', nome: '', ibge: '' },
    inscricaoMunicipal: emissor ? emissor.inscricao_municipal || '' : cliente.inscricao_municipal || '',
    email: emissor ? emissor.email || '' : cliente.email || '', fone: emissor ? emissor.fone || '' : digitos(cliente.telefone),
    regime: emissor ? { ...REGIME_PADRAO, ...emissor.regime } : { ...REGIME_PADRAO },
    certificadoModo: emissor ? emissor.certificado_modo : 'proprio',
    serie: emissor ? emissor.serie : '900',
    assinaturaPerfil: emissor ? emissor.assinatura_perfil : 'sha256',
    layoutDps: emissor ? emissor.layout_dps : 'auto',
    servicos: emissor ? emissor.servicos : [SERVICO_VAZIO()],
    servicoPadraoId: emissor ? emissor.servico_padrao_id || '' : '',
    ativo: emissor ? emissor.ativo : true,
    clientePodeEmitir: emissor ? emissor.cliente_pode_emitir : false,
    producaoLiberada: emissor ? emissor.producao_liberada : false,
  })
  const [d, setD] = useState(ini)
  const [msg, setMsg] = useState({ erro: '', ok: '', det: null })
  const [busy, setBusy] = useState(false)
  const [teste, setTeste] = useState(null)
  const [buscando, setBuscando] = useState(false)
  useEffect(() => { setD(ini()); setTeste(null); setMsg({ erro: '', ok: '', det: null }) }, [cliente.id, emissor && emissor.updated_at]) // eslint-disable-line

  const set = (k, v) => setD((x) => ({ ...x, [k]: v }))
  const reg = (k, v) => setD((x) => ({ ...x, regime: { ...x.regime, [k]: v } }))
  const mun = (k, v) => setD((x) => ({ ...x, municipio: { ...x.municipio, [k]: v } }))
  const sv = (i, k, v) => setD((x) => ({ ...x, servicos: x.servicos.map((s, n) => (n === i ? { ...s, [k]: v } : s)) }))

  async function municipioPelaReceita() {
    setBuscando(true)
    try {
      const r = await nfseApi('consultar_cnpj', { cnpj: d.cnpj })
      if (r.endereco) setD((x) => ({ ...x, municipio: { uf: r.endereco.uf || x.municipio.uf, nome: r.endereco.municipio || x.municipio.nome, ibge: r.endereco.cMun || x.municipio.ibge }, email: x.email || r.email || '', fone: x.fone || r.fone || '' }))
    } catch (e) { setMsg({ erro: e.message, ok: '', det: null }) }
    setBuscando(false)
  }

  async function salvar(certificado) {
    const r = await nfseApi('salvar_emissor', { clientId: cliente.id, dados: d, certificado })
    onSalvo(r.emissor)
    return r
  }
  async function salvarDados(e) {
    e.preventDefault(); setBusy(true); setMsg({ erro: '', ok: '', det: null })
    try { await salvar(); setMsg({ erro: '', ok: 'Cadastro salvo.', det: null }) } catch (er) { setMsg({ erro: er.message, ok: '', det: er.detalhes }) }
    setBusy(false)
  }
  async function testar() {
    setBusy(true); setTeste(null)
    try { setTeste(await nfseApi('testar_conexao', { clientId: cliente.id })) } catch (er) { setTeste({ ok: false, passos: [{ ok: false, texto: er.message }] }) }
    setBusy(false)
  }

  const infoCert = emissor && emissor.tem_certificado ? { titular: emissor.cert_titular, validoAte: emissor.cert_valido_ate } : null
  const mei = String(d.regime.opSimpNac) === '2'
  const naoOptante = String(d.regime.opSimpNac) === '1'

  return (
    <form onSubmit={salvarDados}>
      {msg.erro && <div style={S.erro}>{msg.erro}{Array.isArray(msg.det) && <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>{msg.det.map((x, i) => <li key={i}>{x}</li>)}</ul>}</div>}
      {msg.ok && <div style={S.ok}>{msg.ok}</div>}

      <div style={S.card}>
        <h2 style={S.h2}>Empresa emissora</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="Razão social" w={2}><input style={S.input} value={d.nome} onChange={(e) => set('nome', e.target.value)} required /></Campo>
          <Campo l="CNPJ"><input style={S.input} value={d.cnpj} onChange={(e) => set('cnpj', digitos(e.target.value))} required /></Campo>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="Município (nome)"><input style={S.input} value={d.municipio.nome} onChange={(e) => mun('nome', e.target.value)} /></Campo>
          <Campo l="UF" w={0.4}><input style={S.input} maxLength={2} value={d.municipio.uf} onChange={(e) => mun('uf', e.target.value.toUpperCase())} /></Campo>
          <Campo l="Código IBGE (7 dígitos) *"><input style={S.input} value={d.municipio.ibge} onChange={(e) => mun('ibge', digitos(e.target.value))} required /></Campo>
          <div style={{ alignSelf: 'flex-end' }}><button type="button" style={{ ...S.btn2, height: 40, marginBottom: 12 }} onClick={municipioPelaReceita} disabled={buscando}>{buscando ? '…' : 'Preencher pela Receita'}</button></div>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="Inscrição municipal (se tiver)"><input style={S.input} value={d.inscricaoMunicipal} onChange={(e) => set('inscricaoMunicipal', e.target.value)} /></Campo>
          <Campo l="E-mail"><input style={S.input} value={d.email} onChange={(e) => set('email', e.target.value)} /></Campo>
          <Campo l="Telefone"><input style={S.input} value={d.fone} onChange={(e) => set('fone', e.target.value)} /></Campo>
        </div>
      </div>

      <div style={S.card}>
        <h2 style={S.h2}>Regime tributário</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="Situação no Simples">
            <select style={S.input} value={d.regime.opSimpNac} onChange={(e) => reg('opSimpNac', e.target.value)}>
              <option value="3">ME/EPP optante pelo Simples Nacional</option><option value="2">MEI</option><option value="1">Não optante</option>
            </select>
          </Campo>
          {!mei && !naoOptante && <Campo l="Apuração do Simples"><select style={S.input} value={d.regime.regApTribSN} onChange={(e) => reg('regApTribSN', e.target.value)}><option value="1">1 — Federal e municipal pelo Simples</option><option value="2">2 — ISS fora do Simples</option><option value="3">3 — Federal e ISS fora do Simples</option></select></Campo>}
          {!mei && !naoOptante && <Campo l="% total de tributos do Simples *"><input style={S.input} value={d.regime.pTotTribSN} onChange={(e) => reg('pTotTribSN', e.target.value)} placeholder="ex.: 6,00" /></Campo>}
        </div>
        {naoOptante && <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="% federal"><input style={S.input} value={d.regime.pTotTribFed} onChange={(e) => reg('pTotTribFed', e.target.value)} /></Campo>
          <Campo l="% estadual"><input style={S.input} value={d.regime.pTotTribEst} onChange={(e) => reg('pTotTribEst', e.target.value)} /></Campo>
          <Campo l="% municipal"><input style={S.input} value={d.regime.pTotTribMun} onChange={(e) => reg('pTotTribMun', e.target.value)} /></Campo>
        </div>}
        <div style={{ fontSize: 12, color: '#64748b' }}>Confirme o percentual com o contador responsável pelo cliente (Lei 12.741).</div>
      </div>

      <div style={S.card}>
        <h2 style={S.h2}>Serviços que o cliente emite</h2>
        {d.servicos.map((s, i) => (
          <div key={s.id} style={{ border: '1px solid #e2e8f0', borderRadius: 12, padding: 12, marginBottom: 10 }}>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <Campo l="Apelido"><input style={S.input} value={s.apelido} onChange={(e) => sv(i, 'apelido', e.target.value)} required /></Campo>
              <Campo l="Código de tributação nacional (6 dígitos) *"><input style={S.input} value={s.codigoTributacaoNacional} onChange={(e) => sv(i, 'codigoTributacaoNacional', digitos(e.target.value))} placeholder="ex.: 170101" required /></Campo>
              <Campo l="Código municipal (3 dígitos, se exigido)"><input style={S.input} value={s.codigoTributacaoMunicipal} onChange={(e) => sv(i, 'codigoTributacaoMunicipal', digitos(e.target.value))} /></Campo>
              <Campo l="NBS (9 dígitos, se exigido)"><input style={S.input} value={s.nbs} onChange={(e) => sv(i, 'nbs', digitos(e.target.value))} /></Campo>
            </div>
            <label style={S.label}>Descrição padrão do serviço *</label>
            <textarea style={{ ...S.input, minHeight: 56, fontFamily: 'inherit' }} value={s.descricao} onChange={(e) => sv(i, 'descricao', e.target.value)} required />
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label style={{ fontSize: 13 }}><input type="checkbox" checked={!!s.retencaoIss} onChange={(e) => sv(i, 'retencaoIss', e.target.checked)} /> ISS retido pelo tomador</label>
              {d.servicos.length > 1 && <button type="button" style={S.btn2} onClick={() => setD((x) => ({ ...x, servicos: x.servicos.filter((_, n) => n !== i) }))}><Trash2 size={13} /> Remover</button>}
            </div>
          </div>
        ))}
        <button type="button" style={S.btn2} onClick={() => setD((x) => ({ ...x, servicos: [...x.servicos, SERVICO_VAZIO()] }))}><Plus size={13} /> Adicionar serviço</button>
        {d.servicos.length > 1 && (
          <div style={{ marginTop: 12 }}>
            <label style={S.label}>Serviço padrão</label>
            <select style={S.input} value={d.servicoPadraoId} onChange={(e) => set('servicoPadraoId', e.target.value)}>
              <option value="">O primeiro da lista</option>
              {d.servicos.map((s) => <option key={s.id} value={s.id}>{s.apelido || s.id}</option>)}
            </select>
          </div>
        )}
      </div>

      <div style={S.card}>
        <h2 style={S.h2}>Ambiente e liberação</h2>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <Campo l="Ambiente">
            <select style={S.input} value={d.ambiente} onChange={(e) => set('ambiente', e.target.value)}>
              <option value="homologacao">Teste (homologação) — sem validade fiscal</option><option value="producao">Produção — nota com validade fiscal</option>
            </select>
          </Campo>
          <Campo l="Série da DPS"><input style={S.input} value={d.serie} onChange={(e) => set('serie', digitos(e.target.value))} /></Campo>
          <Campo l="Certificado usado">
            <select style={S.input} value={d.certificadoModo} onChange={(e) => set('certificadoModo', e.target.value)}>
              <option value="proprio">Do próprio cliente</option><option value="procuracao">Do escritório (por procuração)</option>
            </select>
          </Campo>
          <Campo l="Perfil de assinatura"><select style={S.input} value={d.assinaturaPerfil} onChange={(e) => set('assinaturaPerfil', e.target.value)}><option value="sha256">SHA-256 (padrão)</option><option value="sha1">SHA-1</option></select></Campo>
          <Campo l="Leiaute da DPS"><select style={S.input} value={d.layoutDps} onChange={(e) => set('layoutDps', e.target.value)}><option value="auto">Automático</option><option value="novo">Novo</option><option value="atual">Atual</option></select></Campo>
        </div>
        <label style={{ display: 'block', fontSize: 13, marginBottom: 6 }}><input type="checkbox" checked={d.ativo} onChange={(e) => set('ativo', e.target.checked)} /> Emissor ativo</label>
        <label style={{ display: 'block', fontSize: 13, marginBottom: 6 }}><input type="checkbox" checked={d.clientePodeEmitir} onChange={(e) => set('clientePodeEmitir', e.target.checked)} /> O cliente pode emitir sozinho pelo portal (senão, só a equipe emite)</label>
        <label style={{ display: 'block', fontSize: 13 }}><input type="checkbox" checked={d.producaoLiberada} onChange={(e) => set('producaoLiberada', e.target.checked)} /> Liberar emissão em PRODUÇÃO para o cliente (só depois de uma nota de teste autorizada)</label>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16, flexWrap: 'wrap' }}>
        <button style={{ ...S.btn, opacity: busy ? 0.6 : 1 }} disabled={busy}>{emissor ? 'Salvar alterações' : 'Criar emissor'}</button>
        {emissor && <button type="button" style={S.btn2} onClick={testar} disabled={busy}><Plug size={14} /> Testar conexão com a Sefin</button>}
      </div>
      {teste && <div style={{ ...S.card, borderColor: teste.ok ? '#bbf7d0' : '#fecaca' }}>{teste.passos.map((p, i) => <div key={i} style={{ fontSize: 13, color: p.ok ? '#15803d' : '#b91c1c', marginBottom: 4 }}>{p.ok ? '✔' : '✖'} {p.texto}</div>)}</div>}

      {emissor ? (
        d.certificadoModo === 'proprio'
          ? <Certificado titulo="Certificado digital do cliente (A1)" info={infoCert} ajuda="A senha é digitada por você e fica guardada cifrada no servidor; ela não volta para o navegador." onSalvar={(c) => salvar(c)} />
          : <div style={S.aviso}>Este cliente emite com o certificado do escritório (procuração). Envie o certificado do escritório na seção acima.</div>
      ) : <div style={S.aviso}>Crie o emissor primeiro; depois você poderá enviar o certificado.</div>}
    </form>
  )
}

function ListaNotas({ clientId, atualizar }) {
  const [notas, setNotas] = useState(null)
  const [msg, setMsg] = useState('')
  const carregar = useCallback(async () => {
    const { data } = await supabase.from('nfse_notas').select('id,status,numero_nfse,valor,competencia,tomador_nome,ambiente,erros,pdf_path,xml_path,chave_acesso,created_at,origem').eq('client_id', clientId).order('created_at', { ascending: false }).limit(100)
    setNotas(data || [])
  }, [clientId])
  useEffect(() => { carregar() }, [carregar, atualizar])

  async function conciliar(n) {
    setMsg('')
    try { const r = await nfseApi('conciliar', { notaId: n.id }); setMsg(r.resultado); carregar() } catch (e) { setMsg(e.message) }
  }
  async function cancelar(n) {
    const motivo = window.prompt('Motivo do cancelamento (mínimo 15 caracteres):')
    if (!motivo) return
    try { await nfseApi('cancelar', { notaId: n.id, motivoCodigo: '1', motivo }); setMsg('Nota cancelada.'); carregar() } catch (e) { setMsg(e.message) }
  }
  return (
    <div style={S.card}>
      <h2 style={S.h2}>Notas deste cliente</h2>
      {msg && <div style={S.aviso}>{msg}</div>}
      {notas === null ? <div style={S.vazio}>Carregando…</div> : notas.length === 0 ? <div style={S.vazio}>Nenhuma nota ainda.</div> : notas.map((n) => (
        <div key={n.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#1e293b' }}>{n.numero_nfse ? 'NFS-e nº ' + n.numero_nfse : 'Sem número'} · {brl(n.valor)} {n.ambiente === 'homologacao' ? '· TESTE' : ''}</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>{n.tomador_nome} · {dataBR(n.competencia)}{(n.erros || []).length ? ' · ' + (n.erros[0].codigo || '') + ' ' + (n.erros[0].descricao || '') : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusNota s={n.status} />
            {n.pdf_path && <button style={S.btn2} onClick={() => abrirArquivoNota(n.id, 'pdf').catch((e) => alert(e.message))}>PDF</button>}
            {n.xml_path && <button style={S.btn2} onClick={() => abrirArquivoNota(n.id, 'xml').catch((e) => alert(e.message))}>XML</button>}
            {['pendente_verificacao', 'enviando'].includes(n.status) && <button style={S.btn2} onClick={() => conciliar(n)}>Conciliar</button>}
            {n.status === 'autorizada' && <button style={S.btn2} onClick={() => cancelar(n)}>Cancelar</button>}
          </div>
        </div>
      ))}
    </div>
  )
}

export default function EmissorNfse() {
  const [clientes, setClientes] = useState([])
  const [emissores, setEmissores] = useState({})
  const [sel, setSel] = useState(null)
  const [aba, setAba] = useState('cadastro')
  const [busca, setBusca] = useState('')
  const [proc, setProc] = useState(undefined)
  const [contador, setContador] = useState(0)

  const carregar = useCallback(async () => {
    const [c, e, p] = await Promise.all([
      supabase.from('clients').select('id,cnpj,razao_social,nome_fantasia,inscricao_municipal,email,telefone,status').order('razao_social'),
      supabase.from('nfse_emissores').select('*'),
      nfseApi('procurador_info').catch(() => ({ certificado: null })),
    ])
    setClientes(c.data || [])
    setEmissores(Object.fromEntries((e.data || []).map((x) => [x.client_id, x])))
    setProc(p.certificado)
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const cliente = clientes.find((c) => c.id === sel)
  const emissor = sel ? emissores[sel] : null
  const lista = clientes.filter((c) => !busca || (c.razao_social + ' ' + (c.nome_fantasia || '') + ' ' + c.cnpj).toLowerCase().includes(busca.toLowerCase()))

  return (
    <div>
      <h1 style={S.h1}>Emissor de NFS-e</h1>
      <div style={S.sub}>Configure o emissor online de cada cliente: certificado, regime e serviços. Comece sempre em “Teste” e só libere produção depois de uma nota de teste autorizada.</div>

      <div style={S.card}>
        <Certificado titulo="Certificado do escritório (para clientes emitindo por procuração)" info={proc ? { titular: proc.titular, cnpj: proc.cnpj, validoAte: proc.validoAte } : null}
          ajuda="Opcional. Só é usado por clientes marcados como “por procuração”."
          onSalvar={async (c) => { await nfseApi('salvar_procurador', c); carregar() }} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 300px) 1fr', gap: 16, alignItems: 'start' }}>
        <div style={S.card}>
          <input style={S.input} placeholder="Buscar cliente…" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <div style={{ maxHeight: 520, overflowY: 'auto' }}>
            {lista.map((c) => {
              const em = emissores[c.id]
              return (
                <button key={c.id} onClick={() => { setSel(c.id); setAba('cadastro') }} style={{ display: 'block', width: '100%', textAlign: 'left', border: 0, background: sel === c.id ? '#eef2ff' : 'transparent', borderRadius: 8, padding: '8px 10px', cursor: 'pointer', marginBottom: 2 }}>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#1e293b' }}>{c.nome_fantasia || c.razao_social}</div>
                  <div style={{ fontSize: 11, color: em ? (em.tem_certificado ? '#15803d' : '#b45309') : '#94a3b8' }}>{em ? (em.tem_certificado ? 'Emissor pronto · ' + (em.ambiente === 'producao' ? 'produção' : 'teste') : 'Emissor sem certificado') : 'Sem emissor'}</div>
                </button>
              )
            })}
          </div>
        </div>
        <div>
          {!cliente ? <div style={{ ...S.card, ...S.vazio }}>Escolha um cliente na lista.</div> : (
            <>
              <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
                {[['cadastro', 'Cadastro e certificado'], ['emitir', 'Emitir nota'], ['notas', 'Notas']].map(([k, n]) => (
                  <button key={k} onClick={() => setAba(k)} style={{ ...S.btn2, background: aba === k ? '#eef2ff' : 'white', borderColor: aba === k ? '#6366f1' : '#cbd5e1', color: aba === k ? '#4338ca' : '#334155' }}>{n}</button>
                ))}
              </div>
              {aba === 'cadastro' && <Cadastro cliente={cliente} emissor={emissor} onSalvo={(r) => { setEmissores((m) => ({ ...m, [cliente.id]: r })); carregar() }} />}
              {aba === 'emitir' && (emissor && emissor.tem_certificado
                ? <EmitirOnline key={cliente.id} emissor={emissor} clientId={cliente.id} onEmitida={() => setContador((x) => x + 1)} />
                : <div style={S.aviso}>Cadastre o emissor e envie o certificado antes de emitir.</div>)}
              {aba === 'notas' && <ListaNotas clientId={cliente.id} atualizar={contador} />}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
