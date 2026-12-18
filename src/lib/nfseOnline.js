// Fala com o emissor online de NFS-e (função serverless /api/nfse). O certificado nunca chega ao navegador.
import { supabase } from './supabase'

export async function nfseApi(acao, dados = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data && data.session ? data.session.access_token : ''
  let r
  try {
    r = await fetch('/api/nfse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ ...dados, acao }),
    })
  } catch (e) {
    throw new Error('Sem conexão com o servidor de emissão. Verifique a internet e tente de novo.')
  }
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const e = new Error((j && j.erro) || 'Erro ' + r.status + ' no servidor de emissão.')
    e.detalhes = j && j.detalhes
    e.status = r.status
    throw e
  }
  return j
}

export async function abrirArquivoNota(notaId, tipo) {
  const j = await nfseApi('baixar', { notaId, tipo })
  window.open(j.url, '_blank')
}

export const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' })

export const STATUS_NOTA = {
  enviando: 'Enviando',
  autorizada: 'Autorizada',
  rejeitada: 'Rejeitada',
  pendente_verificacao: 'Pendente · conciliar',
  nao_gerada: 'Não gerada',
  cancelada: 'Cancelada',
}
