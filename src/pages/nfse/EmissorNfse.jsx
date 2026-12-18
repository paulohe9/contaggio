import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Users, ShieldCheck } from 'lucide-react'
import { S } from './estilos'
import ClientesNfse from './ClientesNfse'
import ClienteNfse from './ClienteNfse'
import CertificadoEscritorio from './CertificadoEscritorio'

// Emissor de NFS-e:
//   /emissor-nfse                         → lista de clientes
//   /emissor-nfse/cliente/<id>[/<aba>]    → tudo de um cliente (resumo, emitir, notas, tomadores, relatório, cadastro)
//   /emissor-nfse/certificado             → certificado do escritório (Aggio)
export default function EmissorNfse() {
  const { pathname } = useLocation()
  const nav = useNavigate()
  const [, , p1, p2, p3] = pathname.replace(/\/+$/, '').split('/')

  if (p1 && p1 !== 'cliente' && p1 !== 'certificado') return <Navigate to="/emissor-nfse" replace />
  const emCliente = p1 === 'cliente' && p2
  const certificado = p1 === 'certificado'

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h1 style={S.h1}>Emissor de NFS-e</h1>
          <div style={{ fontSize: 13, color: '#64748b' }}>{emCliente ? 'Tudo deste cliente em um só lugar.' : certificado ? 'Certificado A1 da Aggio, usado nas emissões por procuração.' : 'Escolha um cliente para ver e emitir as notas dele.'}</div>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {[['/emissor-nfse', 'Clientes', Users, !certificado], ['/emissor-nfse/certificado', 'Certificado do escritório', ShieldCheck, certificado]].map(([to, n, Icon, ativo]) => (
            <Link key={to} to={to} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, textDecoration: 'none', border: '1px solid ' + (ativo ? '#C9960A' : '#cbd5e1'), background: ativo ? '#fdf6e3' : 'white', color: ativo ? '#7a5800' : '#334155' }}>
              <Icon size={15} /> {n}
            </Link>
          ))}
        </div>
      </div>

      {certificado && <CertificadoEscritorio />}
      {emCliente && <ClienteNfse id={p2} aba={p3 || 'resumo'} irPara={(a) => nav(`/emissor-nfse/cliente/${p2}/${a}`)} />}
      {!certificado && !emCliente && <ClientesNfse />}
    </div>
  )
}
