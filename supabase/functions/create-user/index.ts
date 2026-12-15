import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  let criadoId: string | null = null
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  try {
    // Só um ADMIN logado pode criar usuários (a chave anônima pública também passa no verify_jwt, por isso conferimos aqui)
    const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
    const { data: quem } = jwt ? await supabase.auth.getUser(jwt) : { data: null }
    if (!quem?.user) return json({ ok: false, error: 'Não autenticado' }, 401)
    const { data: perfilQuem } = await supabase.from('users').select('role').eq('id', quem.user.id).maybeSingle()
    if (perfilQuem?.role !== 'admin') return json({ ok: false, error: 'Apenas administradores podem criar usuários' }, 403)

    const { name, email, password, role, client_id } = await req.json()
    if (!['admin', 'gerente', 'user', 'cliente'].includes(role)) throw new Error('Perfil inválido')
    if (!email || !name) throw new Error('Informe nome e e-mail')
    if (String(password || '').length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres')

    // Acesso de cliente precisa estar ligado a uma empresa existente
    if (role === 'cliente') {
      if (!client_id) throw new Error('Escolha a empresa do cliente')
      const { data: emp } = await supabase.from('clients').select('id').eq('id', client_id).maybeSingle()
      if (!emp) throw new Error('Empresa não encontrada')
    }

    // Cria o usuário no Auth com e-mail já confirmado
    const { data: authData, error: authError } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    })
    if (authError) throw new Error(authError.message)
    criadoId = authData.user.id

    // Cria o perfil na tabela users
    const { error: profileError } = await supabase.from('users').upsert({
      id: authData.user.id,
      email,
      name,
      role,
    })
    if (profileError) throw new Error(profileError.message)

    // Liga o login do cliente à empresa dele
    if (role === 'cliente') {
      const { error: vincError } = await supabase.from('client_users').insert({ user_id: authData.user.id, client_id })
      if (vincError) throw new Error(vincError.message)
    }

    return json({ ok: true, id: authData.user.id })
  } catch (err) {
    // desfaz o que foi criado pela metade
    if (criadoId) {
      await supabase.from('users').delete().eq('id', criadoId)
      await supabase.auth.admin.deleteUser(criadoId)
    }
    return json({ ok: false, error: (err as Error).message }, 400)
  }
})
