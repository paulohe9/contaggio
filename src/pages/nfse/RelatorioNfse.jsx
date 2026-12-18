import { useEffect, useMemo, useState, useRef } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { nfseApi } from '../../lib/nfseOnline'
import { S, brl, digitos } from './estilos'

// Sub-menu "Relatórios por cliente": painel estratégico do ano (faturamento, tipos de serviço, tomadores)
// com filtros e download em PDF para enviar ao cliente.

const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']
const MESES_CURTO = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
const OURO = '#A87400'
const OURO_FORTE = '#7a5800'
const TXT = '#1e293b'
const SUB = '#64748b'
const GRADE = '#e2e8f0'

const pct = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%'
const compacto = (v) => {
  const n = Number(v) || 0
  if (n >= 1e6) return (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mi'
  if (n >= 1e4) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 }) + ' mil'
  if (n >= 1e3) return (n / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil'
  return n.toLocaleString('pt-BR', { maximumFractionDigits: 0 })
}
function escala(max) {
  if (max <= 0) return { topo: 1, passo: 0.25 }
  const exp = Math.pow(10, Math.floor(Math.log10(max)))
  const f = max / exp
  const n = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10
  return { topo: n * exp, passo: (n * exp) / 4 }
}
const fmtDoc = (d) => {
  const x = digitos(d)
  if (x.length === 14) return x.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return d || ''
}

function Kpi({ rotulo, valor, nota, cor }) {
  return (
    <div style={{ background: 'white', border: '1px solid #e2e8f0', borderRadius: 14, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ fontSize: 11.5, color: SUB, marginBottom: 4 }}>{rotulo}</div>
      <div style={{ fontSize: 21, fontWeight: 800, color: cor || TXT, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{valor}</div>
      {nota ? <div style={{ fontSize: 11.5, color: SUB, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{nota}</div> : null}
    </div>
  )
}

function GraficoMensal({ meses }) {
  const [hover, setHover] = useState(null)
  const Wd = 720, Ht = 250, ml = 44, mr = 8, mt = 22, mb = 36
  const pw = Wd - ml - mr, ph = Ht - mt - mb
  const esc = escala(Math.max(...meses.map((m) => m.valor), 0))
  const slot = pw / Math.max(1, meses.length)
  const bw = Math.min(46, slot * 0.62)
  const h = hover !== null ? meses[hover] : null
  return (
    <div style={{ position: 'relative' }}>
      <svg viewBox={`0 0 ${Wd} ${Ht}`} style={{ width: '100%', height: 'auto', maxHeight: 320, display: 'block' }} role="img" aria-label="Faturamento por mês">
        {[0, 1, 2, 3, 4].map((i) => {
          const y = mt + ph - (ph * i) / 4
          return (
            <g key={i}>
              <line x1={ml} x2={Wd - mr} y1={y} y2={y} stroke={i === 0 ? '#94a3b8' : GRADE} strokeWidth={i === 0 ? 1 : 0.7} />
              <text x={ml - 6} y={y + 3.5} textAnchor="end" fontSize="10.5" fill={SUB}>{compacto(esc.passo * i)}</text>
            </g>
          )
        })}
        {meses.map((m, i) => {
          const cx = ml + slot * i + slot / 2
          const bh = esc.topo ? (m.valor / esc.topo) * ph : 0
          const r = Math.min(5, bh / 2)
          const x = cx - bw / 2, y = mt + ph - bh
          return (
            <g key={m.mes}>
              {m.valor > 0 && (
                <>
                  <path d={`M${x},${mt + ph} L${x},${y + r} Q${x},${y} ${x + r},${y} L${x + bw - r},${y} Q${x + bw},${y} ${x + bw},${y + r} L${x + bw},${mt + ph} Z`} fill={hover === i ? OURO_FORTE : OURO} />
                  <text x={cx} y={y - 6} textAnchor="middle" fontSize="11" fontWeight="700" fill={TXT}>{compacto(m.valor)}</text>
                </>
              )}
              <text x={cx} y={Ht - 18} textAnchor="middle" fontSize="11.5" fill={SUB}>{m.nome}</text>
              {m.notas > 0 && <text x={cx} y={Ht - 5} textAnchor="middle" fontSize="9.5" fill="#94a3b8">{m.notas} nota{m.notas > 1 ? 's' : ''}</text>}
              <rect x={cx - slot / 2} y={mt} width={slot} height={ph + mb} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onTouchStart={() => setHover(i)} />
            </g>
          )
        })}
      </svg>
      {h && (
        <div style={{ position: 'absolute', top: 0, left: `${Math.min(88, Math.max(12, ((ml + slot * hover + slot / 2) / Wd) * 100))}%`, transform: 'translateX(-50%)', background: '#0f172a', color: 'white', borderRadius: 10, padding: '8px 12px', fontSize: 12, pointerEvents: 'none', whiteSpace: 'nowrap', boxShadow: '0 6px 20px rgba(0,0,0,0.25)', zIndex: 2 }}>
          <div style={{ fontWeight: 700, marginBottom: 2 }}>{MESES[h.mes - 1]}</div>
          <div>{brl(h.valor)} · {h.notas} nota{h.notas === 1 ? '' : 's'}</div>
          <div style={{ color: '#cbd5e1' }}>Acumulado: {brl(h.acumulado)}</div>
        </div>
      )}
    </div>
  )
}

function Barras({ itens, max = 8, cor = OURO, vazio }) {
  if (!itens.length) return <div style={S.vazio}>{vazio || 'Sem dados.'}</div>
  let lista = itens.slice(0, max).map((i) => ({ nome: i.label || i.nome, valor: i.valor, percentual: i.percentual, notas: i.notas }))
  if (itens.length > max) {
    const resto = itens.slice(max)
    lista = lista.concat([{ nome: `Outros (${resto.length})`, valor: resto.reduce((s, i) => s + i.valor, 0), percentual: resto.reduce((s, i) => s + i.percentual, 0), notas: resto.reduce((s, i) => s + i.notas, 0), outros: true }])
  }
  const maxV = Math.max(...lista.map((i) => i.valor), 1)
  return (
    <div>
      {lista.map((i, n) => (
        <div key={n} title={`${i.nome}: ${brl(i.valor)} · ${i.notas} nota${i.notas === 1 ? '' : 's'}`} style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, fontSize: 13, marginBottom: 3 }}>
            <span style={{ color: TXT, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.nome}</span>
            <span style={{ color: TXT, fontWeight: 700, whiteSpace: 'nowrap' }}>{brl(i.valor)} <span style={{ color: SUB, fontWeight: 500 }}>· {pct(i.percentual)}</span></span>
          </div>
          <div style={{ background: '#f1f5f9', borderRadius: 6, height: 10 }}>
            <div style={{ width: `${Math.max(1.5, (i.valor / maxV) * 100)}%`, background: i.outros ? '#cbd5e1' : cor, height: 10, borderRadius: 6 }} />
          </div>
        </div>
      ))}
    </div>
  )
}

export default function RelatorioNfse({ clientId = '' }) {
  const [base, setBase] = useState(null)
  const [f, setF] = useState({ clientId, ano: 0, mesDe: 1, mesAte: 12, servico: '', tomador: '', agrupar: 'codigo' })
  const [rel, setRel] = useState(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [baixando, setBaixando] = useState(false)
  const [soComNotas, setSoComNotas] = useState(true)
  const seq = useRef(0)

  useEffect(() => {
    nfseApi('relatorio_clientes').then((r) => {
      setBase(r)
      const melhor = clientId ? r.clientes.find((c) => c.id === clientId) : ([...r.clientes].filter((c) => c.notas > 0).sort((a, b) => b.total - a.total)[0] || r.clientes[0])
      if (melhor) setF((x) => ({ ...x, clientId: melhor.id, ano: (melhor.anos && melhor.anos[0]) || r.anoAtual }))
      else setF((x) => ({ ...x, ano: r.anoAtual }))
    }).catch((e) => setErro(e.message))
  }, [])

  const cliente = base && base.clientes.find((c) => c.id === f.clientId)

  useEffect(() => {
    if (!f.clientId || !f.ano) return
    const n = ++seq.current
    setCarregando(true); setErro('')
    nfseApi('relatorio', f).then((r) => { if (n === seq.current) setRel(r) }).catch((e) => { if (n === seq.current) { setErro(e.message); setRel(null) } }).finally(() => { if (n === seq.current) setCarregando(false) })
  }, [f])

  const set = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const trocarCliente = (id) => {
    const c = base.clientes.find((x) => x.id === id)
    setF((x) => ({ ...x, clientId: id, ano: (c && c.anos && c.anos[0]) || base.anoAtual, mesDe: 1, mesAte: 12, servico: '', tomador: '' }))
  }
  const anos = useMemo(() => {
    const s = new Set([base ? base.anoAtual : f.ano, f.ano])
    if (cliente) cliente.anos.forEach((a) => s.add(a))
    return [...s].filter(Boolean).sort((a, b) => b - a)
  }, [base, cliente, f.ano])

  async function baixar() {
    setBaixando(true); setErro('')
    try {
      const r = await nfseApi('relatorio_pdf', f)
      const bin = atob(r.pdfBase64)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
      const a = document.createElement('a')
      a.href = url; a.download = r.nome; document.body.appendChild(a); a.click(); a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10000)
    } catch (e) { setErro(e.message) }
    setBaixando(false)
  }

  if (!base) return <div style={{ ...S.card, ...S.vazio }}>{erro ? <span style={{ color: '#dc2626' }}>{erro}</span> : 'Carregando…'}</div>

  const listaClientes = base.clientes.filter((c) => !soComNotas || c.notas > 0 || c.id === f.clientId)
  const k = rel && rel.kpis

  return (
    <div>
      <div style={S.card}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          {!clientId && <div style={{ flex: 2, minWidth: 220 }}>
            <label style={S.label}>Cliente</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.clientId} onChange={(e) => trocarCliente(e.target.value)}>
              {listaClientes.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.notas ? ` — ${c.notas} nota${c.notas > 1 ? 's' : ''}` : ' — sem notas'}</option>)}
            </select>
          </div>}
          <div style={{ width: 100 }}>
            <label style={S.label}>Ano</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.ano} onChange={(e) => set('ano', Number(e.target.value))}>{anos.map((a) => <option key={a} value={a}>{a}</option>)}</select>
          </div>
          <div style={{ width: 130 }}>
            <label style={S.label}>De</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.mesDe} onChange={(e) => { const v = Number(e.target.value); setF((x) => ({ ...x, mesDe: v, mesAte: Math.max(v, x.mesAte) })) }}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          </div>
          <div style={{ width: 130 }}>
            <label style={S.label}>Até</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.mesAte} onChange={(e) => { const v = Number(e.target.value); setF((x) => ({ ...x, mesAte: v, mesDe: Math.min(v, x.mesDe) })) }}>{MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 12 }}>
          <div style={{ flex: 2, minWidth: 220 }}>
            <label style={S.label}>Tipo de serviço</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.servico} onChange={(e) => set('servico', e.target.value)}>
              <option value="">Todos os serviços</option>
              {rel && rel.opcoes.servicos.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div style={{ flex: 2, minWidth: 220 }}>
            <label style={S.label}>Tomador</label>
            <select style={{ ...S.input, marginBottom: 0 }} value={f.tomador} onChange={(e) => set('tomador', e.target.value)}>
              <option value="">Todos os tomadores</option>
              {rel && rel.opcoes.tomadores.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </div>
          <div style={{ minWidth: 190 }}>
            <label style={S.label}>Agrupar serviços por</label>
            <div style={{ display: 'flex', gap: 6 }}>
              {[['codigo', 'Código'], ['descricao', 'Descrição']].map(([v, n]) => (
                <button key={v} type="button" onClick={() => setF((x) => ({ ...x, agrupar: v, servico: '' }))} style={{ ...S.btn2, padding: '10px 14px', background: f.agrupar === v ? '#fdf6e3' : 'white', borderColor: f.agrupar === v ? '#C9960A' : '#cbd5e1', color: f.agrupar === v ? '#7a5800' : '#334155' }}>{n}</button>
              ))}
            </div>
          </div>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <button type="button" style={S.btn2} onClick={() => setF({ ...f, mesDe: 1, mesAte: 12, servico: '', tomador: '' })}><RefreshCw size={13} /> Limpar filtros</button>
            <button type="button" style={{ ...S.btn, background: 'linear-gradient(135deg,#C9960A,#A87400)', opacity: baixando || !rel ? 0.6 : 1 }} disabled={baixando || !rel} onClick={baixar}><Download size={14} /> {baixando ? 'Gerando…' : 'Baixar PDF'}</button>
          </div>
        </div>
        {!clientId && <label style={{ display: 'block', fontSize: 12, color: SUB, marginTop: 10 }}><input type="checkbox" checked={soComNotas} onChange={(e) => setSoComNotas(e.target.checked)} /> Listar só clientes que já têm notas</label>}
      </div>

      {erro && <div style={S.erro}>{erro}</div>}
      {carregando && !rel && <div style={{ ...S.card, ...S.vazio }}>Calculando…</div>}

      {rel && (
        <div style={{ opacity: carregando ? 0.6 : 1, transition: 'opacity .15s' }}>
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 18, fontWeight: 800, color: TXT }}>{rel.cliente.nome}</div>
            <div style={{ fontSize: 12.5, color: SUB }}>{[rel.cliente.cnpj ? 'CNPJ ' + fmtDoc(rel.cliente.cnpj) : '', rel.regime, rel.mesDe === 1 && rel.mesAte === 12 ? `Ano de ${rel.ano}` : `${MESES[rel.mesDe - 1]} a ${MESES[rel.mesAte - 1]} de ${rel.ano}`].filter(Boolean).join(' · ')}</div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 12 }}>
            <Kpi rotulo="Faturamento no período" valor={brl(k.total)} nota={`${k.notas} nota${k.notas === 1 ? '' : 's'} autorizada${k.notas === 1 ? '' : 's'}`} />
            <Kpi rotulo="Ticket médio por nota" valor={brl(k.ticketMedio)} nota="valor médio dos serviços" />
            <Kpi rotulo="Tomadores atendidos" valor={String(k.tomadores)} nota={k.recorrentes ? `${k.recorrentes} recorrente${k.recorrentes > 1 ? 's' : ''} (2+ meses)` : 'clientes distintos'} />
            <Kpi rotulo="Média mensal" valor={brl(k.mediaMensal)} nota={`em ${k.mesesAtivos} mês${k.mesesAtivos > 1 ? 'es' : ''} de atividade`} />
            <Kpi rotulo="Melhor mês" valor={k.melhorMes ? MESES[k.melhorMes.mes - 1] : '—'} nota={k.melhorMes ? brl(k.melhorMes.valor) : ''} />
            {k.projecao
              ? <Kpi rotulo="Projeção até dezembro" valor={brl(k.projecao)} nota="se mantida a média mensal" />
              : <Kpi rotulo="Concentração (3 maiores)" valor={pct(k.concentracaoTop3)} nota="do faturamento do período" />}
            {k.anterior && <Kpi rotulo={`Mesmo período de ${rel.ano - 1}`} valor={brl(k.anterior.valor)} nota={`${k.anterior.variacao >= 0 ? '+' : '-'}${pct(Math.abs(k.anterior.variacao))} no ano atual`} cor={k.anterior.variacao >= 0 ? '#15803d' : '#b91c1c'} />}
          </div>

          {rel.limite && (() => {
            const l = rel.limite
            const cor = l.percentual >= 90 ? '#b91c1c' : l.percentual >= 70 ? '#b45309' : '#15803d'
            return (
              <div style={S.card}>
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
                  <div style={{ fontWeight: 700, color: TXT, fontSize: 14 }}>Acompanhamento do {l.nome} · {rel.ano}</div>
                  <div style={{ fontSize: 13, color: SUB }}>{brl(l.acumulado)} de {brl(l.valor)} · <b style={{ color: cor }}>{pct(l.percentual)}</b> · restam {brl(l.restante)}</div>
                </div>
                <div style={{ background: '#e2e8f0', borderRadius: 6, height: 10 }}><div style={{ width: `${Math.max(0.8, Math.min(100, l.percentual))}%`, background: cor, height: 10, borderRadius: 6 }} /></div>
                <div style={{ fontSize: 11.5, color: SUB, marginTop: 6 }}>Considera todas as notas do ano (sem filtros). Referência apenas: a apuração oficial é feita pelo contador.</div>
              </div>
            )
          })()}

          <div style={S.card}>
            <h2 style={S.h2}>Faturamento mês a mês</h2>
            <GraficoMensal meses={rel.meses} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
            <div style={S.card}>
              <h2 style={S.h2}>{rel.agrupar === 'codigo' ? 'Por tipo de serviço (código)' : 'Por descrição do serviço'}</h2>
              <Barras itens={rel.porServico} max={7} vazio="Nenhuma nota neste filtro." />
            </div>
            <div style={S.card}>
              <h2 style={S.h2}>Principais tomadores</h2>
              <Barras itens={rel.porTomador.map((t) => ({ ...t, label: t.nome }))} max={8} cor={OURO_FORTE} vazio="Nenhuma nota neste filtro." />
            </div>
          </div>

          <div style={S.card}>
            <h2 style={S.h2}>Destaques e pontos de atenção</h2>
            {rel.destaques.map((d, i) => (
              <div key={i} style={{ display: 'flex', gap: 10, fontSize: 13.5, color: TXT, marginBottom: 8, lineHeight: 1.45 }}>
                <span style={{ color: '#C9960A', fontWeight: 900 }}>•</span><span>{d}</span>
              </div>
            ))}
          </div>

          <div style={S.card}>
            <h2 style={S.h2}>Resumo mês a mês</h2>
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
                <thead>
                  <tr style={{ background: '#f1f5f9', color: SUB, fontSize: 12 }}>
                    <th style={{ textAlign: 'left', padding: '8px 10px' }}>Mês</th><th style={{ textAlign: 'right', padding: '8px 10px' }}>Notas</th><th style={{ textAlign: 'right', padding: '8px 10px' }}>Faturamento</th><th style={{ textAlign: 'right', padding: '8px 10px' }}>Variação</th><th style={{ textAlign: 'right', padding: '8px 10px' }}>Acumulado</th>
                  </tr>
                </thead>
                <tbody>
                  {rel.meses.slice(Math.max(0, rel.meses.findIndex((x) => x.valor > 0))).map((m) => (
                    <tr key={m.mes} style={{ borderBottom: '1px solid #f1f5f9' }}>
                      <td style={{ padding: '8px 10px' }}>{MESES[m.mes - 1]}</td>
                      <td style={{ padding: '8px 10px', textAlign: 'right' }}>{m.notas}</td>
                      <td style={{ padding: '8px 10px', textAlign: 'right', fontWeight: 700 }}>{brl(m.valor)}</td>
                      <td style={{ padding: '8px 10px', textAlign: 'right', color: m.variacao === null ? '#94a3b8' : m.variacao >= 0 ? '#15803d' : '#b91c1c' }}>{m.variacao === null ? '—' : (m.variacao >= 0 ? '+' : '-') + pct(Math.abs(m.variacao))}</td>
                      <td style={{ padding: '8px 10px', textAlign: 'right' }}>{brl(m.acumulado)}</td>
                    </tr>
                  ))}
                  <tr style={{ background: '#fdf6e3', fontWeight: 800 }}>
                    <td style={{ padding: '8px 10px' }}>Total</td><td style={{ padding: '8px 10px', textAlign: 'right' }}>{k.notas}</td><td style={{ padding: '8px 10px', textAlign: 'right' }}>{brl(k.total)}</td><td /><td />
                  </tr>
                </tbody>
              </table>
            </div>
            <div style={{ fontSize: 11.5, color: SUB, marginTop: 10 }}>Considera só NFS-e autorizadas em produção, por mês de competência, pelo valor bruto dos serviços. O PDF baixado segue exatamente os filtros acima.</div>
          </div>
        </div>
      )}
      {!rel && !carregando && !erro && <div style={{ ...S.card, ...S.vazio }}>Escolha um cliente para ver o relatório.</div>}
    </div>
  )
}
