import { useEffect, useState, useCallback } from 'react'
import { ShieldCheck, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { nfseApi } from '../../lib/nfseOnline'
import { Certificado } from './CertificadoCard'
import { S, dataBR } from './estilos'

// Sub-menu "Certificado": certificado A1 do escritório (Aggio), usado pelos clientes configurados “por procuração”,
// e um quadro com a situação dos certificados de todos os clientes.

const diasAte = (iso) => (iso ? Math.ceil((new Date(String(iso).slice(0, 10) + 'T23:59:59') - new Date()) / 86400000) : null)

function Validade({ iso }) {
  const d = diasAte(iso)
  if (d === null) return <span style={{ color: '#94a3b8' }}>—</span>
  const cor = d < 0 ? '#b91c1c' : d <= 30 ? '#b45309' : '#15803d'
  return <span style={{ color: cor, fontWeight: 600 }}>{dataBR(iso)} {d < 0 ? '(vencido)' : d <= 30 ? `(vence em ${d} dia${d === 1 ? '' : 's'})` : ''}</span>
}

export default function CertificadoEscritorio() {
  const [proc, setProc] = useState(undefined)
  const [linhas, setLinhas] = useState([])
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    try {
      const [p, e, c] = await Promise.all([
        nfseApi('procurador_info').catch(() => ({ certificado: null })),
        supabase.from('nfse_emissores').select('client_id,certificado_modo,tem_certificado,cert_valido_ate,cert_titular,ambiente,ativo'),
        supabase.from('clients').select('id,razao_social,nome_fantasia'),
      ])
      setProc(p.certificado)
      const nomes = Object.fromEntries((c.data || []).map((x) => [x.id, x.nome_fantasia || x.razao_social]))
      setLinhas((e.data || []).map((x) => ({ ...x, nome: nomes[x.client_id] || '—' })).sort((a, b) => a.nome.localeCompare(b.nome)))
    } catch (er) { setErro(er.message) }
  }, [])
  useEffect(() => { carregar() }, [carregar])

  const diasProc = proc ? diasAte(proc.validoAte) : null
  const porProc = linhas.filter((l) => l.certificado_modo === 'procuracao').length

  return (
    <div>
      {erro && <div style={S.erro}>{erro}</div>}

      <div style={S.card}>
        <h2 style={S.h2}>Certificado do escritório (Aggio)</h2>
        <div style={{ fontSize: 13, color: '#475569', marginBottom: 12, lineHeight: 1.5 }}>
          É o certificado A1 usado para assinar e enviar as notas dos clientes marcados como “por procuração”. Hoje {porProc} cliente{porProc === 1 ? '' : 's'} usa{porProc === 1 ? '' : 'm'} este certificado. O arquivo e a senha ficam guardados só no servidor (senha cifrada) e nunca voltam para o navegador.
        </div>
        {proc === undefined && <div style={S.vazio}>Carregando…</div>}
        {proc && diasProc !== null && diasProc <= 30 && (
          <div style={diasProc < 0 ? S.erro : S.aviso}><AlertTriangle size={14} style={{ verticalAlign: -2 }} /> {diasProc < 0 ? 'O certificado do escritório está vencido: as notas por procuração não serão emitidas até enviar um novo.' : `O certificado do escritório vence em ${diasProc} dia${diasProc === 1 ? '' : 's'}. Providencie a renovação e envie o novo aqui.`}</div>
        )}
        {proc !== undefined && (
          <Certificado titulo="Enviar ou trocar o certificado do escritório"
            info={proc ? { titular: proc.titular, cnpj: proc.cnpj, validoAte: proc.validoAte } : null}
            ajuda="Arquivo .pfx / .p12 do certificado A1 da Aggio. Digite a senha aqui mesmo; ela não é exibida nem registrada em nenhum lugar legível."
            onSalvar={async (c) => { await nfseApi('salvar_procurador', c); carregar() }} />
        )}
        <div style={{ ...S.aviso, marginBottom: 0 }}>
          Para um cliente emitir pelo certificado do escritório, ele precisa ter autorizado a Aggio a emitir em seu nome (procuração) e estar com o certificado “Do escritório” em Configuração dos clientes. Certificado A3 (token ou cartão) não pode ser enviado ao sistema; use o A1.
        </div>
      </div>

      <div style={S.card}>
        <h2 style={S.h2}><ShieldCheck size={15} style={{ verticalAlign: -2 }} /> Situação dos certificados por cliente</h2>
        {linhas.length === 0 ? <div style={S.vazio}>Nenhum emissor cadastrado ainda.</div> : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f1f5f9', color: '#64748b', fontSize: 12 }}>
                  <th style={{ textAlign: 'left', padding: '8px 10px' }}>Cliente</th><th style={{ textAlign: 'left', padding: '8px 10px' }}>Certificado usado</th><th style={{ textAlign: 'left', padding: '8px 10px' }}>Situação</th><th style={{ textAlign: 'left', padding: '8px 10px' }}>Ambiente</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.client_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                    <td style={{ padding: '8px 10px', fontWeight: 600, color: '#1e293b' }}>{l.nome}</td>
                    <td style={{ padding: '8px 10px' }}>{l.certificado_modo === 'procuracao' ? 'Do escritório (procuração)' : 'Próprio do cliente'}</td>
                    <td style={{ padding: '8px 10px' }}>
                      {l.certificado_modo === 'procuracao'
                        ? (proc ? <Validade iso={proc.validoAte} /> : <span style={{ color: '#b45309' }}>Falta enviar o do escritório</span>)
                        : (l.tem_certificado ? <Validade iso={l.cert_valido_ate} /> : <span style={{ color: '#b45309' }}>Sem certificado</span>)}
                    </td>
                    <td style={{ padding: '8px 10px' }}>{l.ambiente === 'producao' ? 'Produção' : 'Teste'}{l.ativo ? '' : ' · inativo'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}
