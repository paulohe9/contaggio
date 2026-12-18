import { useEffect, useState, useCallback } from 'react'
import { Plug, Trash2, Plus, Mail, Upload, FileDown, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi, abrirArquivoNota } from '../../lib/nfseOnline'
import EmitirOnline, { StatusNota } from '../cliente/EmitirOnline'
import { S, brl, dataBR, digitos } from './estilos'
import { Campo, Certificado } from './CertificadoCard'

// Telas de um cliente: cadastro do emissor de cada cliente (regime, serviços, liberação),
// certificado próprio do cliente (opcional), emissão manual pela equipe e lista de notas.

const REGIME_PADRAO = { opSimpNac: '3', regApTribSN: '1', regEspTrib: '0', pTotTribSN: '', pTotTribFed: '', pTotTribEst: '', pTotTribMun: '' }
const SERVICO_VAZIO = () => ({ id: 's' + Date.now().toString(36), apelido: '', codigoTributacaoNacional: '', codigoTributacaoMunicipal: '', descricao: '', nbs: '', retencaoIss: false })

export function Cadastro({ cliente, emissor, onSalvo }) {
  const ini = () => ({
    cnpj: digitos(cliente.cnpj), nome: cliente.razao_social || '',
    ambiente: emissor ? emissor.ambiente : 'homologacao',
    municipio: emissor ? emissor.municipio : { uf: '', nome: '', ibge: '' },
    inscricaoMunicipal: emissor ? emissor.inscricao_municipal || '' : cliente.inscricao_municipal || '',
    email: emissor ? emissor.email || '' : cliente.email || '', fone: emissor ? emissor.fone || '' : digitos(cliente.telefone),
    regime: emissor ? { ...REGIME_PADRAO, ...emissor.regime } : { ...REGIME_PADRAO },
    certificadoModo: emissor ? emissor.certificado_modo : 'procuracao',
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
              <option value="procuracao">Do escritório (por procuração) — Aggio</option><option value="proprio">Do próprio cliente</option>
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
          : <div style={S.aviso}>Este cliente emite com o certificado do escritório (procuração). O certificado do escritório é enviado em “Certificado do escritório” (botão no alto da página).</div>
      ) : <div style={S.aviso}>Crie o emissor primeiro; depois você poderá enviar o certificado.</div>}
    </form>
  )
}


function EmailModal({ nota, onFechar }) {
  const [info, setInfo] = useState(null)
  const [f, setF] = useState({ para: '', assunto: '', mensagem: '', anexarPdf: true, anexarXml: true })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState({ erro: '', ok: '' })
  useEffect(() => {
    nfseApi('email_preparar', { notaId: nota.id }).then((r) => { setInfo(r); setF((x) => ({ ...x, para: r.para || '', assunto: r.assunto, mensagem: r.mensagem })) }).catch((e) => setMsg({ erro: e.message, ok: '' }))
  }, [nota.id])
  async function enviar(e) {
    e.preventDefault(); setBusy(true); setMsg({ erro: '', ok: '' })
    try { const r = await nfseApi('enviar_email', { notaId: nota.id, ...f }); setMsg({ erro: '', ok: 'E-mail enviado para ' + r.para + '.' }) } catch (er) { setMsg({ erro: er.message, ok: '' }) }
    setBusy(false)
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.5)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }} onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar() }}>
      <form onSubmit={enviar} style={{ background: 'white', borderRadius: 16, padding: 22, width: '100%', maxWidth: 560, maxHeight: '92vh', overflowY: 'auto' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <h2 style={{ ...S.h2, margin: 0 }}>Enviar NFS-e {nota.numero_nfse ? 'nº ' + nota.numero_nfse : ''} por e-mail</h2>
          <button type="button" style={{ ...S.btn2, padding: '6px 8px' }} onClick={onFechar} aria-label="Fechar"><X size={14} /></button>
        </div>
        {!info && !msg.erro && <div style={S.vazio}>Carregando…</div>}
        {info && !info.configurado && (
          <div style={S.aviso}>
            O envio ainda não foi ligado ao Gmail da Aggio. No Vercel (Settings → Environment Variables), crie <b>SMTP_USER</b> (o e-mail do Gmail) e <b>SMTP_PASS</b> (uma <b>senha de app</b> do Google, gerada em myaccount.google.com/apppasswords com a verificação em duas etapas ligada), marque como Sensitive e faça um redeploy.
          </div>
        )}
        {msg.erro && <div style={S.erro}>{msg.erro}</div>}
        {msg.ok && <div style={S.ok}>{msg.ok}</div>}
        {info && (
          <>
            {info.configurado && <div style={{ fontSize: 12, color: '#64748b', marginBottom: 10 }}>Sai de <b>{info.remetente}</b>{info.ultimoEnvio ? ' · último envio para ' + info.ultimoEnvio.para + ' em ' + dataBR(info.ultimoEnvio.em) : ''}</div>}
            <label style={S.label}>Para (separe vários e-mails por vírgula)</label>
            <input style={S.input} value={f.para} onChange={(e) => setF({ ...f, para: e.target.value })} placeholder="cliente@email.com" required />
            <label style={S.label}>Assunto</label>
            <input style={S.input} value={f.assunto} onChange={(e) => setF({ ...f, assunto: e.target.value })} required />
            <label style={S.label}>Mensagem</label>
            <textarea style={{ ...S.input, minHeight: 150, fontFamily: 'inherit' }} value={f.mensagem} onChange={(e) => setF({ ...f, mensagem: e.target.value })} />
            <div style={{ display: 'flex', gap: 18, marginBottom: 14, fontSize: 13 }}>
              <label><input type="checkbox" checked={f.anexarPdf} onChange={(e) => setF({ ...f, anexarPdf: e.target.checked })} /> Anexar PDF (DANFSe)</label>
              <label><input type="checkbox" checked={f.anexarXml} onChange={(e) => setF({ ...f, anexarXml: e.target.checked })} /> Anexar XML</label>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button style={{ ...S.btn, opacity: busy || !info.configurado ? 0.6 : 1 }} disabled={busy || !info.configurado}><Mail size={14} /> {busy ? 'Enviando…' : 'Enviar e-mail'}</button>
              <button type="button" style={S.btn2} onClick={onFechar}>Fechar</button>
            </div>
          </>
        )}
      </form>
    </div>
  )
}

export function ListaNotas({ clientId, cnpj, atualizar }) {
  const [notas, setNotas] = useState(null)
  const [msg, setMsg] = useState('')
  const [emailNota, setEmailNota] = useState(null)
  const [importando, setImportando] = useState(false)
  const carregar = useCallback(async () => {
    // As notas do cliente são as que ele emitiu como prestador (CNPJ); sem CNPJ, cai para o vínculo por cliente.
    let q = supabase.from('nfse_notas').select('id,status,numero_nfse,valor,competencia,tomador_nome,ambiente,erros,pdf_path,xml_path,chave_acesso,created_at,origem')
    q = cnpj ? q.eq('prestador_cnpj', cnpj) : q.eq('client_id', clientId)
    const { data } = await q.order('competencia', { ascending: false }).order('created_at', { ascending: false }).limit(200)
    setNotas(data || [])
  }, [clientId, cnpj])
  useEffect(() => { carregar() }, [carregar, atualizar])

  async function conciliar(n) {
    setMsg('')
    try { const r = await nfseApi('conciliar', { notaId: n.id }); setMsg(r.resultado); carregar() } catch (e) { setMsg(e.message) }
  }
  async function importarXmls(ev) {
    const arqs = Array.from(ev.target.files || [])
    ev.target.value = ''
    if (!arqs.length) return
    setImportando(true); setMsg('')
    let ok = 0; const falhas = []
    try {
      for (let i = 0; i < arqs.length; i += 10) {
        const lote = await Promise.all(arqs.slice(i, i + 10).map(async (f) => ({ nome: f.name, xml: await f.text() })))
        const r = await nfseApi('anexar_xml', { arquivos: lote })
        r.resultados.forEach((x) => { if (x.ok) ok++; else falhas.push(`${x.nome}: ${x.erro}`) })
      }
    } catch (e) { falhas.push(e.message) }
    setMsg(`${ok} XML${ok === 1 ? '' : 's'} importado${ok === 1 ? '' : 's'}${falhas.length ? '. Não deu certo: ' + falhas.slice(0, 3).join(' | ') + (falhas.length > 3 ? ` (+${falhas.length - 3})` : '') : '.'}`)
    setImportando(false); carregar()
  }
  async function cancelar(n) {
    const motivo = window.prompt('Motivo do cancelamento (mínimo 15 caracteres):')
    if (!motivo) return
    try { await nfseApi('cancelar', { notaId: n.id, motivoCodigo: '1', motivo }); setMsg('Nota cancelada.'); carregar() } catch (e) { setMsg(e.message) }
  }
  return (
    <div style={S.card}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
        <h2 style={{ ...S.h2, margin: 0 }}>Notas emitidas</h2>
        <label style={{ ...S.btn2, opacity: importando ? 0.6 : 1 }} title="Use para notas emitidas fora do Contaggio: o sistema liga cada XML à nota pela chave de acesso">
          <Upload size={13} /> {importando ? 'Importando…' : 'Importar XMLs'}
          <input type="file" accept=".xml,text/xml,application/xml" multiple style={{ display: 'none' }} disabled={importando} onChange={importarXmls} />
        </label>
      </div>
      {msg && <div style={S.aviso}>{msg}</div>}
      {emailNota && <EmailModal nota={emailNota} onFechar={() => setEmailNota(null)} />}
      {notas === null ? <div style={S.vazio}>Carregando…</div> : notas.length === 0 ? <div style={S.vazio}>Nenhuma nota ainda.</div> : notas.map((n) => (
        <div key={n.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '10px 0', borderBottom: '1px solid #f1f5f9', alignItems: 'center', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: '#1e293b' }}>{n.numero_nfse ? 'NFS-e nº ' + n.numero_nfse : 'Sem número'} · {brl(n.valor)} {n.ambiente === 'homologacao' ? '· TESTE' : ''}</div>
            <div style={{ fontSize: 12, color: '#64748b' }}>{n.tomador_nome} · {dataBR(n.competencia)}{(n.erros || []).length ? ' · ' + (n.erros[0].codigo || '') + ' ' + (n.erros[0].descricao || '') : ''}</div>
          </div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <StatusNota s={n.status} />
            {n.xml_path && ['autorizada', 'cancelada'].includes(n.status) && <button style={S.btn2} title="DANFSe v2.0 (leiaute nacional)" onClick={() => abrirArquivoNota(n.id, 'pdf').catch((e) => setMsg(e.message))}><FileDown size={13} /> PDF</button>}
            {n.xml_path && <button style={S.btn2} onClick={() => abrirArquivoNota(n.id, 'xml').catch((e) => setMsg(e.message))}><FileDown size={13} /> XML</button>}
            {n.xml_path && n.status === 'autorizada' && <button style={S.btn2} onClick={() => setEmailNota(n)}><Mail size={13} /> E-mail</button>}
            {!n.xml_path && n.status === 'autorizada' && <span style={{ fontSize: 11, color: '#b45309' }}>sem XML — use “Importar XMLs”</span>}
            {['pendente_verificacao', 'enviando'].includes(n.status) && <button style={S.btn2} onClick={() => conciliar(n)}>Conciliar</button>}
            {n.status === 'autorizada' && <button style={S.btn2} onClick={() => cancelar(n)}>Cancelar</button>}
          </div>
        </div>
      ))}
    </div>
  )
}
