import { useEffect, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './contexts/AuthContext'
import Layout from './components/Layout'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Clientes from './pages/clientes/Clientes'
import ClienteForm from './pages/clientes/ClienteForm'
import ClienteDetalhe from './pages/clientes/ClienteDetalhe'
import ContratoCliente from './pages/clientes/ContratoCliente'
import Financeiro from './pages/financeiro/Financeiro'
import Obrigacoes from './pages/obrigacoes/Obrigacoes'
import Legalizacao from './pages/legalizacao/LegalizacaoHub'
import Solicitacoes from './pages/solicitacoes/Solicitacoes'
import Usuarios from './pages/Usuarios'
import AcessoEmail from './pages/AcessoEmail'
import Relatorios from './pages/relatorios/Relatorios'
import Funil from './pages/comercial/Funil'
import Documentos from './pages/documentos/Documentos'
import PortalCliente from './pages/PortalCliente'
import AberturaPublica from './pages/AberturaPublica'
import Comissionadores from './pages/comercial/Comissionadores'
import DocumentoComercial from './pages/comercial/DocumentoComercial'
import ClienteApp from './pages/cliente/ClienteApp'
import NoticiasAdmin from './pages/noticias/NoticiasAdmin'
import EmissorNfse from './pages/nfse/EmissorNfse'

function Carregando() {
  const { signOut } = useAuth()
  const [demora, setDemora] = useState(false)
  useEffect(() => { const x = setTimeout(() => setDemora(true), 8000); return () => clearTimeout(x) }, [])
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-100">
      <div className="text-slate-500 text-center">
        Carregando...
        {demora && <div style={{ marginTop: 12 }}><button onClick={signOut} style={{ border: '1px solid #cbd5e1', borderRadius: 8, padding: '6px 12px', background: 'white' }}>Sair e tentar de novo</button></div>}
      </div>
    </div>
  )
}

// Exige login. Com apenasEquipe, o cliente do portal é levado de volta para a página dele.
function PrivateRoute({ children, apenasEquipe }) {
  const { user, profile, loading } = useAuth()
  if (loading || (user && !profile)) return <Carregando />
  if (!user) return <Navigate to="/login" replace />
  if (apenasEquipe && profile?.role === 'cliente') return <Navigate to="/" replace />
  return children
}

// Depois do login: cliente vê o portal dele; equipe vê o sistema completo.
function AreaLogada({ children }) {
  const { profile } = useAuth()
  return profile?.role === 'cliente' ? <ClienteApp /> : children
}

function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/acesso/:token" element={<AcessoEmail />} />
      <Route path="/portal/:token" element={<PortalCliente />} />
      <Route path="/abertura" element={<AberturaPublica />} />
      <Route path="/abertura/:token" element={<AberturaPublica />} />
      <Route path="/comercial/documento/:id" element={<PrivateRoute apenasEquipe><DocumentoComercial /></PrivateRoute>} />
      <Route path="/clientes/:id/contrato" element={<PrivateRoute apenasEquipe><ContratoCliente /></PrivateRoute>} />
      <Route path="/*" element={
        <PrivateRoute><AreaLogada>
          <Layout>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/clientes" element={<Clientes />} />
              <Route path="/clientes/novo" element={<ClienteForm />} />
              <Route path="/clientes/:id" element={<ClienteDetalhe />} />
              <Route path="/clientes/:id/editar" element={<ClienteForm />} />
              <Route path="/financeiro" element={<Financeiro />} />
              <Route path="/obrigacoes" element={<Obrigacoes />} />
              <Route path="/legalizacao" element={<Legalizacao />} />
              <Route path="/solicitacoes" element={<Solicitacoes />} />
              <Route path="/documentos" element={<Documentos />} />
              <Route path="/comercial/servicos" element={<Funil key="servicos" funil="servicos" />} />
              <Route path="/comercial/obras" element={<Funil key="obras" funil="obras" />} />
              <Route path="/comercial/comissionadores" element={<Comissionadores />} />
              <Route path="/relatorios" element={<Relatorios />} />
              <Route path="/usuarios" element={<Usuarios />} />
<Route path="/noticias-admin" element={<NoticiasAdmin />} />
<Route path="/emissor-nfse/*" element={<EmissorNfse />} />
            </Routes>
          </Layout>
        </AreaLogada></PrivateRoute>
      } />
    </Routes>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </BrowserRouter>
  )
}
