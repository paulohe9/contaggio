export const S = {
  card: { background: 'white', border: '1px solid #e2e8f0', borderRadius: 16, padding: 20, marginBottom: 16 },
  h1: { fontSize: 22, fontWeight: 800, color: '#1e293b', margin: '0 0 4px' },
  sub: { fontSize: 13, color: '#64748b', marginBottom: 20 },
  h2: { fontSize: 15, fontWeight: 700, color: '#1e293b', margin: '0 0 12px' },
  input: { width: '100%', boxSizing: 'border-box', border: '1px solid #cbd5e1', borderRadius: 10, padding: '10px 12px', fontSize: 14, marginBottom: 12, background: 'white' },
  label: { display: 'block', fontSize: 12, fontWeight: 600, color: '#475569', marginBottom: 4 },
  btn: { background: 'linear-gradient(135deg,#6366f1,#4f46e5)', color: 'white', border: 0, borderRadius: 10, padding: '10px 16px', fontWeight: 700, fontSize: 13, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 },
  btn2: { background: 'white', color: '#334155', border: '1px solid #cbd5e1', borderRadius: 10, padding: '8px 12px', fontWeight: 600, fontSize: 12, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 },
  erro: { background: '#fef2f2', border: '1px solid #fecaca', color: '#dc2626', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 },
  ok: { background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#15803d', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 },
  aviso: { background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', borderRadius: 10, padding: '10px 14px', fontSize: 13, marginBottom: 12 },
  vazio: { textAlign: 'center', color: '#94a3b8', padding: 28, fontSize: 13 },
}
export const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const dataBR = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '—')
export const digitos = (s) => String(s || '').replace(/\D/g, '')
