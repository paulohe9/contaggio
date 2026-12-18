import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { nfseApi } from '../../lib/nfseOnline'
import { S, dataBR } from './estilos'

export const lerArquivo = (file) => new Promise((ok, no) => {
  const r = new FileReader()
  r.onload = () => ok(String(r.result).split(',')[1] || '')
  r.onerror = () => no(new Error('Não consegui ler o arquivo.'))
  r.readAsDataURL(file)
})

export function Campo({ l, w, children }) {
  return <div style={{ flex: w || 1, minWidth: 150 }}><label style={S.label}>{l}</label>{children}</div>
}

export function Certificado({ titulo, info, onSalvar, ajuda }) {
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
