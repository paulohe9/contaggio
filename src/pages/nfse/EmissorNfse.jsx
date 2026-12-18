import { Link, Navigate, useLocation } from 'react-router-dom'
import { Users, Handshake, ShieldCheck, BarChart2 } from 'lucide-react'
import { S } from './estilos'
import ConfigClientes from './ConfigClientes'
import Tomadores from './Tomadores'
import CertificadoEscritorio from './CertificadoEscritorio'
import RelatorioNfse from './RelatorioNfse'

// Emissor de NFS-e: página com sub-menus (rotas /emissor-nfse/<aba>).
export const ABAS_NFSE = [
  { id: 'clientes', label: 'Configuração dos clientes', icon: Users, titulo: 'Configuração dos clientes', desc: 'Cadastro do emissor de cada cliente (regime, serviços, liberação), emissão pela equipe e lista de notas. Comece sempre em “Teste” e só libere produção depois de uma nota de teste autorizada.' },
  { id: 'tomadores', label: 'Tomadores e clientes', icon: Handshake, titulo: 'Tomadores e clientes', desc: 'Os clientes de cada empresa (quem recebe as notas). Já vêm do emissor antigo e também são salvos automaticamente a cada nota emitida.' },
  { id: 'certificado', label: 'Certificado', icon: ShieldCheck, titulo: 'Certificado digital', desc: 'Certificado A1 da Aggio, usado nas emissões por procuração, e a validade dos certificados de todos os clientes.' },
  { id: 'relatorios', label: 'Relatórios por cliente', icon: BarChart2, titulo: 'Relatórios por cliente', desc: 'Painel estratégico do ano com filtros e PDF pronto para enviar ao cliente.' },
]

export default function EmissorNfse() {
  const { pathname } = useLocation()
  if (!pathname.split('/')[2]) return <Navigate to="/emissor-nfse/clientes" replace />
  const id = pathname.split('/')[2]
  const aba = ABAS_NFSE.find((a) => a.id === id) || ABAS_NFSE[0]

  return (
    <div>
      <h1 style={S.h1}>Emissor de NFS-e</h1>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0 14px' }}>
        {ABAS_NFSE.map((a) => {
          const Icon = a.icon
          const ativo = a.id === aba.id
          return (
            <Link key={a.id} to={'/emissor-nfse/' + a.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '9px 14px', borderRadius: 10, fontSize: 13, fontWeight: 700, textDecoration: 'none', border: '1px solid ' + (ativo ? '#C9960A' : '#cbd5e1'), background: ativo ? '#fdf6e3' : 'white', color: ativo ? '#7a5800' : '#334155' }}>
              <Icon size={15} /> {a.label}
            </Link>
          )
        })}
      </div>
      <div style={S.sub}>{aba.desc}</div>

      {aba.id === 'clientes' && <ConfigClientes />}
      {aba.id === 'tomadores' && <Tomadores />}
      {aba.id === 'certificado' && <CertificadoEscritorio />}
      {aba.id === 'relatorios' && <RelatorioNfse />}
    </div>
  )
}
