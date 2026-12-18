// Emissor de NFS-e Nacional dentro do Contaggio (roda como função serverless na Vercel).
// Reaproveita o emissor local (DPS, assinatura, mTLS com a Sefin, DANFSe) e guarda tudo no Supabase.
//
// Segurança: o token do usuário (Supabase) é validado a cada chamada; clientes só enxergam/emitem
// para o próprio cadastro; certificado e senha ficam só no servidor (tabela nfse_segredos, sem acesso
// pelo navegador; senha cifrada com AES-256-GCM).

const crypto = require('crypto');
const { createClient } = require('@supabase/supabase-js');
const config = require('./config.cjs');
const P = require('./prestadores.cjs');
const { buildDpsXml, montarIdDps } = require('./dpsBuilder.cjs');
const { assinarDps, assinarEvento } = require('./xmlSigner.cjs');
const { buildPedidoCancelamento } = require('./eventoBuilder.cjs');
const sefin = require('./sefinClient.cjs');
const { carregarCertificado } = require('./certificado.cjs');
const { comDicas } = require('./dicasErro.cjs');
const { consultarCnpj } = require('./consultaCnpj.cjs');
const { gerarDanfsePdf, lerNfse } = require('./danfse.cjs');
const R = require('./relatorio.cjs');
const { somenteDigitos, cpfValido, cnpjValido } = require('./documentos.cjs');

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || 'https://yooxnlvqzpnevsuxntei.supabase.co';
const BUCKET = 'client-documents';

const erro = (status, msg, detalhes) => Object.assign(new Error(msg), { status, detalhes });

let _admin;
function admin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw erro(503, 'O servidor de emissão ainda não está configurado (falta a chave SUPABASE_SERVICE_ROLE_KEY na Vercel).');
  if (!_admin) _admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return _admin;
}

// ------------------------------------------------------------------ cofre (senha do certificado)
function chaveCofre() {
  const base = process.env.NFSE_CRYPTO_KEY || `contaggio-nfse-v1|${process.env.SUPABASE_SERVICE_ROLE_KEY || ''}`;
  return crypto.createHash('sha256').update(base).digest();
}
function cifrar(texto) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', chaveCofre(), iv);
  const enc = Buffer.concat([c.update(String(texto), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
function decifrar(txt) {
  const [iv, tag, enc] = String(txt).split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', chaveCofre(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}

// ------------------------------------------------------------------ autenticação
async function autenticar(req) {
  const h = req.headers.authorization || req.headers.Authorization || '';
  const token = String(h).startsWith('Bearer ') ? String(h).slice(7) : '';
  if (!token) throw erro(401, 'Entre no sistema para continuar.');
  const db = admin();
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw erro(401, 'Sessão expirada. Entre novamente.');
  const { data: u } = await db.from('users').select('role').eq('id', data.user.id).maybeSingle();
  const role = u?.role || null;
  let clientId = null;
  if (role === 'cliente') {
    const { data: cu } = await db.from('client_users').select('client_id').eq('user_id', data.user.id).maybeSingle();
    clientId = cu?.client_id || null;
  }
  return {
    userId: data.user.id, role, clientId,
    staff: ['admin', 'gerente', 'user'].includes(role),
    gestao: ['admin', 'gerente'].includes(role),
  };
}

/** Cliente: sempre o próprio cadastro. Equipe: o informado. */
function clienteAlvo(a, corpo) {
  if (a.role === 'cliente') {
    if (!a.clientId) throw erro(403, 'Seu usuário não está vinculado a nenhuma empresa.');
    return a.clientId;
  }
  if (!a.staff) throw erro(403, 'Sem permissão.');
  const id = String(corpo.clientId || '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw erro(400, 'Informe o cliente.');
  return id;
}
const exigirGestao = (a) => { if (!a.gestao) throw erro(403, 'Apenas administradores/gerentes podem fazer isso.'); };

// ------------------------------------------------------------------ dados
async function carregarEmissor(clientId) {
  const { data, error } = await admin().from('nfse_emissores').select('*').eq('client_id', clientId).maybeSingle();
  if (error) throw erro(500, error.message);
  if (!data) throw erro(404, 'Este cliente ainda não tem emissor de NFS-e configurado.');
  return data;
}

async function carregarSegredo(chave) {
  const { data, error } = await admin().from('nfse_segredos').select('*').eq('chave', chave).maybeSingle();
  if (error) throw erro(500, error.message);
  return data;
}

/** Certificado em uso: o do cliente ou, por procuração, o do escritório. */
async function segredoDoEmissor(linha) {
  const chave = linha.certificado_modo === 'procuracao' ? 'procuracao' : `cliente:${linha.client_id}`;
  const s = await carregarSegredo(chave);
  if (!s?.pfx_b64 || !s?.senha_cifrada) {
    throw erro(400, linha.certificado_modo === 'procuracao' ? 'O certificado do escritório (procuração) ainda não foi enviado.' : 'O certificado digital deste cliente ainda não foi enviado.');
  }
  return { pfxBuffer: Buffer.from(s.pfx_b64, 'base64'), senha: decifrar(s.senha_cifrada), validoAte: s.valido_ate };
}

async function contextoDe(linha) {
  const p = P.deLinha(linha);
  const seg = await segredoDoEmissor(linha);
  const ctx = P.paraContexto(p, seg);
  return { p, ctx };
}

function exigirCadastroCompleto(ctx) {
  const problemas = config.problemasDoContexto({ ...ctx, certificado: { pfxPath: 'ok', senha: 'ok' } });
  if (problemas.length) throw erro(400, `Cadastro do emissor incompleto: ${problemas.join('; ')}`);
}

function explicarFalhaDeRede(err) {
  const m = `${err.code || ''} ${err.message || ''}`;
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return 'Não foi possível encontrar o endereço da Sefin.';
  if (/ECONNREFUSED|ECONNRESET|ETIMEDOUT|timeout|aborted/i.test(m)) return 'A Sefin não respondeu a tempo. Tente novamente em instantes.';
  if (/certificate|CERT_|SSL|TLS|alert/i.test(m)) return `Falha de certificado na conexão segura: ${err.message}`;
  return err.message;
}

// ------------------------------------------------------------------ emissão
function montarCorpo(p, corpo) {
  const c = corpo || {};
  const t = c.tomador || {};
  const doc = somenteDigitos(t.cpfCnpj);
  const end = t.endereco || null;
  const tomador = {
    cpfCnpj: doc,
    nome: String(t.razaoSocial || t.nome || '').trim().toUpperCase(),
    email: String(t.email || '').trim(),
    fone: somenteDigitos(t.fone),
    endereco: end && [end.cep, end.logradouro, end.bairro, end.cMun].some((x) => String(x || '').trim())
      ? { cep: somenteDigitos(end.cep), logradouro: String(end.logradouro || '').trim(), numero: String(end.numero || '').trim() || 'S/N', complemento: String(end.complemento || '').trim(), bairro: String(end.bairro || '').trim(), cMun: somenteDigitos(end.cMun) }
      : null,
    personalizado: false,
  };
  const valor = Number(String(c.valor ?? '').replace(',', '.'));
  const r = P.resolverNota({ servicos: p.servicos, servicoPadraoId: p.servicoPadraoId }, tomador, { valor, descricao: c.descricao, servicoId: c.servicoId });
  return { dataCompetencia: c.dataCompetencia, tomador: r.tomador, servico: r.servico, tomadorNome: tomador.nome };
}

/** Monta + assina (sem enviar). */
function prepararDps(ctx, corpoNota, numeroDps) {
  let built;
  try {
    built = buildDpsXml({ numeroDps, serie: ctx.dps.serie, dataCompetencia: corpoNota.dataCompetencia, tomador: corpoNota.tomador, servico: corpoNota.servico }, new Date(), ctx);
  } catch (e) {
    if (e.validacao) throw erro(400, 'Confira os dados da nota.', e.validacao);
    throw e;
  }
  const xml = assinarDps(built.xml, built.idDps, ctx);
  return { built, xml };
}

async function ehE1235(r) {
  return !r.ok && !r.ambiguo && (r.erros || []).some((e) => String(e.codigo || e.Codigo) === 'E1235');
}

async function guardarArquivos(clientId, numero, chave, nfseXml, cancelada) {
  const db = admin();
  const base = `nfse/${clientId}`;
  const nome = String(numero || chave);
  const xmlPath = `${base}/NFSe-${nome}.xml`;
  const pdfPath = `${base}/DANFSe-${nome}.pdf`;
  await db.storage.from(BUCKET).upload(xmlPath, Buffer.from(nfseXml, 'utf-8'), { contentType: 'application/xml', upsert: true });
  let pdfOk = false;
  try {
    const pdf = await gerarDanfsePdf(nfseXml, { cancelada });
    const up = await db.storage.from(BUCKET).upload(pdfPath, pdf, { contentType: 'application/pdf', upsert: true });
    pdfOk = !up.error;
  } catch (e) {
    console.error('[nfse] falha ao gerar DANFSe:', e.message);
  }
  return { xmlPath, pdfPath: pdfOk ? pdfPath : null };
}

async function registrarResultado(nota, r) {
  const db = admin();
  if (r.ok) {
    const numeroNfse = (r.nfseXml.match(/<nNFSe>(\d+)<\/nNFSe>/) || [])[1];
    const arq = await guardarArquivos(nota.client_id, numeroNfse, r.chaveAcesso, r.nfseXml, false);
    const patch = { status: 'autorizada', chave_acesso: r.chaveAcesso || null, numero_nfse: numeroNfse || null, erros: [], xml_path: arq.xmlPath, pdf_path: arq.pdfPath, updated_at: new Date().toISOString() };
    const { data } = await db.from('nfse_notas').update(patch).eq('id', nota.id).select('*').single();
    return data;
  }
  const patch = r.ambiguo
    ? { status: 'pendente_verificacao', resposta_sefin: r.bruto }
    : { status: 'rejeitada', erros: r.erros || [], resposta_sefin: r.bruto };
  const { data } = await db.from('nfse_notas').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', nota.id).select('*').single();
  return data;
}

const paraTela = (n) => {
  if (!n) return n;
  const { xml_dps, resposta_sefin, ...resto } = n;
  return { ...resto, erros: comDicas(n.erros || []) };
};

async function acaoSimular(a, corpo) {
  const clientId = clienteAlvo(a, corpo);
  const linha = await carregarEmissor(clientId);
  verificarPermissaoEmitir(a, linha);
  const { p, ctx } = await contextoDe(linha);
  exigirCadastroCompleto(ctx);
  const nota = montarCorpo(p, corpo);
  const { built } = prepararDps(ctx, nota, 1);
  return {
    valida: true,
    ambiente: ctx.ambiente,
    layout: ctx.dps.layout,
    resumo: {
      prestador: p.nome,
      tomador: nota.tomadorNome,
      tomadorDoc: nota.tomador.cpfCnpj,
      valor: nota.servico.valor,
      competencia: nota.dataCompetencia,
      descricao: nota.servico.descricao,
      codigoTributacaoNacional: nota.servico.codigoTributacaoNacional,
      retencaoIss: nota.servico.retencaoIss,
    },
    idDpsExemplo: built.idDps,
  };
}

function verificarPermissaoEmitir(a, linha) {
  if (!linha.ativo) throw erro(403, 'O emissor deste cliente está desativado.');
  // Por procuração usa o certificado do escritório (se faltar, segredoDoEmissor avisa); nos demais, precisa do certificado do cliente.
  if (linha.certificado_modo !== 'procuracao' && !linha.tem_certificado) throw erro(400, 'O certificado digital deste cliente ainda não foi enviado.');
  if (a.role === 'cliente') {
    if (!linha.cliente_pode_emitir) throw erro(403, 'A emissão online ainda não foi liberada para a sua empresa. Fale com o escritório.');
    if (linha.ambiente === 'producao' && !linha.producao_liberada) throw erro(403, 'A emissão em produção ainda não foi liberada. Fale com o escritório.');
  }
}

async function acaoEmitir(a, corpo) {
  const clientId = clienteAlvo(a, corpo);
  const linha = await carregarEmissor(clientId);
  verificarPermissaoEmitir(a, linha);
  const { p, ctx } = await contextoDe(linha);
  exigirCadastroCompleto(ctx);
  if (ctx.isProducao && corpo.confirmarProducao !== true) {
    throw erro(400, 'Este emissor está em PRODUÇÃO: a nota tem validade fiscal. Confirme a emissão.');
  }
  const db = admin();
  const nota = montarCorpo(p, corpo);
  prepararDps(ctx, nota, 1); // valida os dados antes de gastar numeração

  // Reserva o nDPS (contador atômico no banco), pulando números que a Sefin diz já existirem.
  let numeroDps;
  for (let i = 0; i < 100; i++) {
    const { data: n, error } = await db.rpc('nfse_proximo_numero', { p_cnpj: ctx.prestador.cnpj, p_ambiente: ctx.ambiente, p_serie: ctx.dps.serie });
    if (error) throw erro(500, `Falha ao reservar a numeração: ${error.message}`);
    const id = montarIdDps({ cLocEmi: ctx.prestador.codigoMunicipioIBGE, cnpj: ctx.prestador.cnpj, serie: ctx.dps.serie, numeroDps: n });
    const { data: jaTemos } = await db.from('nfse_notas').select('id').eq('id_dps', id).maybeSingle();
    if (jaTemos) continue; // numeração já usada por outra nota nossa (ex.: outro ambiente ou emissor local)
    let ocupado = false;
    try { ocupado = await sefin.dpsFoiGerada(id, ctx); } catch (_) { ocupado = false; }
    if (!ocupado) { numeroDps = Number(n); break; }
    console.log(`[nfse] nDPS ${n} (${ctx.dps.serie}) já existe na Sefin: pulado.`);
  }
  if (!numeroDps) throw erro(500, 'Não foi possível reservar um número de DPS livre.');

  const prep = prepararDps(ctx, nota, numeroDps);
  const ins = await db.from('nfse_notas').insert({
    client_id: clientId,
    prestador_cnpj: ctx.prestador.cnpj,
    prestador_nome: p.nome,
    id_dps: prep.built.idDps,
    status: 'enviando',
    ambiente: ctx.ambiente,
    valor: nota.servico.valor,
    competencia: nota.dataCompetencia,
    descricao: nota.servico.descricao,
    tomador_doc: nota.tomador.cpfCnpj,
    tomador_nome: nota.tomadorNome,
    serie: ctx.dps.serie,
    numero_dps: numeroDps,
    xml_dps: prep.xml,
    tomador: nota.tomador,
    servico: nota.servico,
    origem: 'online',
    criado_por: a.userId,
    emitida_por: a.role === 'cliente' ? 'cliente' : 'escritorio',
  }).select('*').single();
  if (ins.error) throw erro(500, `Não foi possível registrar a nota antes do envio (${ins.error.message}). Nada foi enviado.`);
  let registro = ins.data;
  // Guarda o tomador para a próxima vez (melhor esforço).
  try {
    await db.from('nfse_tomadores').upsert({ client_id: clientId, cpf_cnpj: nota.tomador.cpfCnpj, razao_social: nota.tomadorNome, email: nota.tomador.email || null, fone: nota.tomador.fone || null, endereco: nota.tomador.endereco || null }, { onConflict: 'client_id,cpf_cnpj' });
  } catch (_) { /* não atrapalha a emissão */ }

  let resultado;
  try {
    resultado = await sefin.enviarDps(prep.xml, ctx);
    if (await ehE1235(resultado) && (!p.layoutDps || p.layoutDps === 'auto')) {
      const outro = ctx.dps.layout === 'novo' ? 'atual' : 'novo';
      console.log(`[nfse] E1235 com o leiaute ${ctx.dps.layout}: tentando ${outro}`);
      const ctx2 = { ...ctx, dps: { ...ctx.dps, layout: outro } };
      const prep2 = prepararDps(ctx2, nota, numeroDps);
      if (prep2.built.idDps === prep.built.idDps) {
        await db.from('nfse_notas').update({ xml_dps: prep2.xml }).eq('id', registro.id);
        const r2 = await sefin.enviarDps(prep2.xml, ctx2);
        if (!(await ehE1235(r2))) {
          resultado = r2;
          await db.from('nfse_emissores').update({ layout_dps: outro, updated_at: new Date().toISOString() }).eq('id', linha.id);
        }
      }
    }
  } catch (err) {
    const { data } = await db.from('nfse_notas').update({ status: 'pendente_verificacao', erros: [{ descricao: err.message }], updated_at: new Date().toISOString() }).eq('id', registro.id).select('*').single();
    throw erro(502, `Sem resposta da Sefin (${explicarFalhaDeRede(err)}). A nota ficou "pendente": use Conciliar antes de tentar de novo.`, { nota: paraTela(data) });
  }
  try {
    registro = await registrarResultado(registro, resultado);
  } catch (err) {
    console.error('[nfse] ERRO ao registrar resposta:', err.stack || err.message);
    const { data } = await db.from('nfse_notas').update({ status: 'pendente_verificacao', erros: [{ descricao: err.message }], resposta_sefin: resultado.bruto, updated_at: new Date().toISOString() }).eq('id', registro.id).select('*').single();
    throw erro(502, `A Sefin respondeu, mas houve um erro ao guardar a resposta (${err.message}). A nota ficou "pendente": use Conciliar.`, { nota: paraTela(data) });
  }
  return { ok: resultado.ok, nota: paraTela(registro), ambiente: ctx.ambiente };
}

function divergencia(nota, nfseXml) {
  try {
    const n = lerNfse(nfseXml);
    if (!n.dps) return '';
    const d = n.dps;
    const docNota = String(nota.tomador_doc || '').replace(/\D/g, '');
    const docSefin = String(n.toma?.doc || '').replace(/\D/g, '');
    const q = [];
    if (docNota !== docSefin) q.push(`tomador ${n.toma?.nome || 'sem tomador'}`);
    if (Number(nota.valor) !== Number(d.vServ)) q.push(`valor R$ ${d.vServ}`);
    return q.length ? `emitida em ${String(d.dhEmi || '').slice(0, 10)} — ${q.join(', ')}` : '';
  } catch (_) { return ''; }
}

async function notaDoAtor(a, notaId) {
  const { data: nota, error } = await admin().from('nfse_notas').select('*').eq('id', notaId).maybeSingle();
  if (error || !nota) throw erro(404, 'Nota não encontrada.');
  if (a.role === 'cliente' && nota.client_id !== a.clientId) throw erro(403, 'Sem permissão.');
  if (a.role !== 'cliente' && !a.staff) throw erro(403, 'Sem permissão.');
  return nota;
}

async function acaoConciliar(a, corpo) {
  const nota = await notaDoAtor(a, corpo.notaId);
  const linha = await carregarEmissor(nota.client_id);
  const { ctx } = await contextoDe(linha);
  const db = admin();
  try {
    const gerada = await sefin.dpsFoiGerada(nota.id_dps, ctx);
    if (!gerada) {
      const { data } = await db.from('nfse_notas').update({ status: 'nao_gerada', updated_at: new Date().toISOString() }).eq('id', nota.id).select('*').single();
      return { resultado: 'A Sefin não gerou NFS-e para esta DPS. É seguro emitir de novo (novo número).', nota: paraTela(data) };
    }
    const dps = await sefin.consultarDps(nota.id_dps, ctx);
    const completa = dps.chaveAcesso ? await sefin.consultarNfse(dps.chaveAcesso, ctx) : null;
    if (completa?.ok) {
      const dif = divergencia(nota, completa.nfseXml);
      if (dif) {
        const { data } = await db.from('nfse_notas').update({ status: 'nao_gerada', erros: [{ descricao: `Número de DPS ocupado por outra nota: ${dif}` }], updated_at: new Date().toISOString() }).eq('id', nota.id).select('*').single();
        return { resultado: `Essa numeração já pertence a OUTRA NFS-e (${dif}). A sua DPS não foi gerada: é seguro emitir de novo.`, nota: paraTela(data) };
      }
      return { resultado: 'NFS-e encontrada e conciliada.', nota: paraTela(await registrarResultado(nota, completa)) };
    }
    throw erro(502, 'A DPS existe, mas não consegui baixar o XML da NFS-e agora. Tente conciliar de novo.');
  } catch (err) {
    if (err.status) throw err;
    throw erro(502, explicarFalhaDeRede(err));
  }
}

async function cancelamentoValidado() {
  const s = await carregarSegredo('cancelamento_validado');
  return Boolean(s);
}

async function acaoCancelar(a, corpo) {
  exigirGestao(a);
  const nota = await notaDoAtor(a, corpo.notaId);
  if (!nota.chave_acesso) throw erro(404, 'NFS-e autorizada não encontrada.');
  const linha = await carregarEmissor(nota.client_id);
  const { ctx } = await contextoDe(linha);
  if (ctx.isProducao && !(await cancelamentoValidado())) {
    throw erro(409, 'Cancelamento em produção ainda bloqueado: faça primeiro um cancelamento de teste no ambiente de teste (confirma o formato do pedido com a Sefin).');
  }
  let pedido;
  try {
    pedido = buildPedidoCancelamento({ chaveAcesso: nota.chave_acesso, motivoCodigo: corpo.motivoCodigo, motivo: corpo.motivo }, ctx);
  } catch (err) { throw Object.assign(err, { status: 400 }); }
  const xmlEvento = assinarEvento(pedido.xml, pedido.idPedReg, ctx);
  let r;
  try { r = await sefin.registrarEvento(nota.chave_acesso, xmlEvento, ctx); } catch (err) { throw erro(502, explicarFalhaDeRede(err)); }
  if (!r.ok) throw erro(422, 'A Sefin não aceitou o cancelamento.', { erros: comDicas(r.erros), bruto: r.bruto });
  const db = admin();
  const { data } = await db.from('nfse_notas').update({ status: 'cancelada', updated_at: new Date().toISOString() }).eq('id', nota.id).select('*').single();
  if (!ctx.isProducao) await db.from('nfse_segredos').upsert({ chave: 'cancelamento_validado', updated_at: new Date().toISOString() });
  return { ok: true, nota: paraTela(data) };
}

async function lerXmlDaNota(db, nota) {
  if (!nota.xml_path) throw erro(404, 'Esta nota ainda não tem o XML guardado. Use “Importar XML” na aba Notas.');
  const { data, error } = await db.storage.from(BUCKET).download(nota.xml_path);
  if (error || !data) throw erro(404, 'Não encontrei o arquivo XML desta nota.');
  return Buffer.from(await data.arrayBuffer()).toString('utf-8');
}

/** DANFSe v2.0 sempre gerado na hora, a partir do XML guardado (o leiaute segue a NT 008/2026 e pode evoluir). */
async function pdfDaNota(db, nota, xml) {
  const buf = await gerarDanfsePdf(xml, { cancelada: nota.status === 'cancelada' });
  const pdfPath = nota.pdf_path || `nfse/${nota.client_id}/DANFSe-${nota.numero_nfse || nota.chave_acesso}.pdf`;
  const up = await db.storage.from(BUCKET).upload(pdfPath, buf, { contentType: 'application/pdf', upsert: true });
  if (!up.error && pdfPath !== nota.pdf_path) await db.from('nfse_notas').update({ pdf_path: pdfPath }).eq('id', nota.id);
  return { buf, pdfPath };
}

const nomeArquivo = (nota, ext) => `${ext === 'pdf' ? 'DANFSe' : 'NFSe'}-${String(nota.numero_nfse || nota.chave_acesso || 'nota').replace(/[^\w-]/g, '')}.${ext}`;

async function acaoBaixar(a, corpo) {
  const nota = await notaDoAtor(a, corpo.notaId);
  const db = admin();
  const xml = await lerXmlDaNota(db, nota);
  let caminho;
  if (corpo.tipo === 'xml') caminho = nota.xml_path;
  else caminho = (await pdfDaNota(db, nota, xml)).pdfPath;
  const { data, error } = await db.storage.from(BUCKET).createSignedUrl(caminho, 300, { download: nomeArquivo(nota, corpo.tipo === 'xml' ? 'xml' : 'pdf') });
  if (error) throw erro(500, error.message);
  return { url: data.signedUrl };
}

/** Guarda o XML autorizado (de notas importadas ou emitidas fora do Contaggio) e liga à nota pela chave de acesso. */
async function acaoAnexarXml(a, corpo) {
  exigirGestao(a);
  const lista = Array.isArray(corpo.arquivos) ? corpo.arquivos.slice(0, 15) : [];
  if (!lista.length) throw erro(400, 'Nenhum arquivo enviado.');
  const db = admin();
  const resultados = [];
  for (const f of lista) {
    const nome = String(f.nome || 'arquivo.xml');
    try {
      const xml = String(f.xml || '');
      if (xml.length > 400000) throw new Error('Arquivo grande demais para uma NFS-e.');
      const n = lerNfse(xml);
      if (!/^\d{50}$/.test(n.chave)) throw new Error('Não é uma NFS-e autorizada (chave de acesso não encontrada).');
      const { data: nota } = await db.from('nfse_notas').select('*').eq('chave_acesso', n.chave).maybeSingle();
      if (!nota) throw new Error('Nenhuma nota no Contaggio com a chave ' + n.chave.slice(-12) + '.');
      const xmlPath = `nfse/${nota.client_id}/NFSe-${nota.numero_nfse || n.nNFSe || n.chave}.xml`;
      const up = await db.storage.from(BUCKET).upload(xmlPath, Buffer.from(xml, 'utf-8'), { contentType: 'application/xml', upsert: true });
      if (up.error) throw new Error(up.error.message);
      await db.from('nfse_notas').update({ xml_path: xmlPath, updated_at: new Date().toISOString() }).eq('id', nota.id);
      resultados.push({ nome, ok: true, numero: nota.numero_nfse || n.nNFSe });
    } catch (e) { resultados.push({ nome, ok: false, erro: e.message }); }
  }
  return { resultados };
}

// ------------------------------------------------------------------ envio por e-mail (Gmail da Aggio, SMTP com senha de app)
const emailConfig = () => {
  const user = String(process.env.SMTP_USER || '').trim();
  const pass = String(process.env.SMTP_PASS || '').replace(/\s+/g, '');
  return { user, pass, ok: !!(user && pass), nome: process.env.SMTP_FROM_NAME || 'Aggio Contábil', host: process.env.SMTP_HOST || 'smtp.gmail.com', porta: Number(process.env.SMTP_PORT || 465) };
};
const emailValido = (e) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]{2,}$/.test(e);

async function acaoEmailPreparar(a, corpo) {
  exigirGestao(a);
  const nota = await notaDoAtor(a, corpo.notaId);
  const db = admin();
  let para = '';
  if (nota.tomador_doc) {
    const { data: t } = await db.from('nfse_tomadores').select('email').eq('client_id', nota.client_id).eq('cpf_cnpj', nota.tomador_doc).maybeSingle();
    if (t && t.email) para = t.email;
  }
  if (!para && nota.xml_path) { try { const n = lerNfse(await lerXmlDaNota(db, nota)); para = (n.toma && n.toma.email) || ''; } catch (_) { /* sem sugestão */ } }
  const { data: ult } = await db.from('nfse_envios').select('para,created_at,ok').eq('nota_id', nota.id).eq('ok', true).order('created_at', { ascending: false }).limit(1);
  const c = emailConfig();
  return {
    configurado: c.ok, remetente: c.ok ? c.user : '', para,
    assunto: `NFS-e nº ${nota.numero_nfse || ''} - ${nota.prestador_nome || ''}`.trim(),
    mensagem: `Olá!\n\nSegue em anexo a NFS-e nº ${nota.numero_nfse || ''} emitida por ${nota.prestador_nome || 'nosso escritório'}, no valor de ${Number(nota.valor || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}, em PDF (DANFSe) e XML.\n\nQualquer dúvida, é só responder este e-mail.\n\nAtenciosamente,\n${c.nome}`,
    ultimoEnvio: ult && ult[0] ? { para: ult[0].para, em: ult[0].created_at } : null,
  };
}

async function acaoEnviarEmail(a, corpo) {
  exigirGestao(a);
  const c = emailConfig();
  if (!c.ok) throw erro(503, 'O envio por e-mail ainda não foi configurado no servidor (faltam SMTP_USER e SMTP_PASS no Vercel).');
  const nota = await notaDoAtor(a, corpo.notaId);
  if (nota.status !== 'autorizada' && nota.status !== 'cancelada') throw erro(400, 'Só é possível enviar notas autorizadas.');
  const destinos = String(corpo.para || '').split(/[,;\s]+/).map((x) => x.trim()).filter(Boolean);
  if (!destinos.length) throw erro(400, 'Informe o e-mail do destinatário.');
  if (destinos.length > 5) throw erro(400, 'No máximo 5 destinatários por envio.');
  const ruins = destinos.filter((x) => !emailValido(x));
  if (ruins.length) throw erro(400, 'E-mail inválido: ' + ruins[0]);
  const assunto = String(corpo.assunto || '').slice(0, 200) || `NFS-e nº ${nota.numero_nfse || ''}`;
  const mensagem = String(corpo.mensagem || '').slice(0, 5000);
  const anexarPdf = corpo.anexarPdf !== false, anexarXml = corpo.anexarXml !== false;
  if (!anexarPdf && !anexarXml) throw erro(400, 'Escolha ao menos um anexo.');
  const db = admin();
  const xml = await lerXmlDaNota(db, nota);
  const anexos = [];
  if (anexarPdf) anexos.push({ filename: nomeArquivo(nota, 'pdf'), content: (await pdfDaNota(db, nota, xml)).buf, contentType: 'application/pdf' });
  if (anexarXml) anexos.push({ filename: nomeArquivo(nota, 'xml'), content: Buffer.from(xml, 'utf-8'), contentType: 'application/xml' });
  const nodemailer = require('nodemailer');
  const transp = nodemailer.createTransport({ host: c.host, port: c.porta, secure: c.porta === 465, auth: { user: c.user, pass: c.pass }, connectionTimeout: 15000, socketTimeout: 30000 });
  const esc = (t) => String(t).replace(/[&<>]/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[m]));
  let ok = true, msgErro = null;
  try {
    await transp.sendMail({ from: `"${c.nome}" <${c.user}>`, to: destinos.join(', '), subject: assunto, text: mensagem, html: `<div style="font-family:Arial,sans-serif;font-size:14px;color:#1e293b;line-height:1.5">${esc(mensagem).replace(/\n/g, '<br>')}</div>`, attachments: anexos });
  } catch (e) {
    ok = false; msgErro = e.message;
  }
  await db.from('nfse_envios').insert({ nota_id: nota.id, para: destinos.join(', '), assunto, ok, erro: msgErro, enviado_por: a.userId || null });
  if (!ok) {
    const auth = /Invalid login|Username and Password|535|534|auth/i.test(msgErro || '');
    throw erro(502, auth ? 'O Gmail recusou o login. Confira o e-mail e a senha de app configurados no Vercel (SMTP_USER / SMTP_PASS).' : 'Não consegui enviar o e-mail: ' + msgErro);
  }
  return { ok: true, para: destinos.join(', ') };
}

// ------------------------------------------------------------------ cadastro do emissor (equipe)
async function acaoInspecionarCertificado(a, corpo) {
  exigirGestao(a);
  const i = P.inspecionarPfx(corpo.pfxBase64, corpo.senha);
  return { cnpj: i.cnpj, nome: i.nome, titular: i.titular, validoAte: i.validoAte, avisos: i.avisos };
}

async function acaoSalvarEmissor(a, corpo) {
  exigirGestao(a);
  const clientId = clienteAlvo(a, corpo);
  const db = admin();
  const { data: existenteLinha } = await db.from('nfse_emissores').select('*').eq('client_id', clientId).maybeSingle();
  const existente = existenteLinha ? P.deLinha(existenteLinha) : null;
  const dados = P.normalizar(corpo.dados, existente);
  const problemas = [];
  if (!cnpjValido(dados.cnpj)) problemas.push('CNPJ inválido.');
  if (!dados.nome) problemas.push('Informe o nome / razão social.');
  if (!/^\d{7}$/.test(dados.municipio.ibge)) problemas.push('Informe o município (código IBGE de 7 dígitos).');
  if (dados.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dados.email)) problemas.push('E-mail inválido.');
  dados.servicos.forEach((sv, i) => {
    if (sv.nbs && sv.nbs.length !== 9) problemas.push(`Serviço ${i + 1}: o NBS deve ter 9 dígitos.`);
    if (sv.codigoTributacaoNacional && sv.codigoTributacaoNacional.length !== 6) problemas.push(`Serviço ${i + 1}: o código nacional deve ter 6 dígitos.`);
  });
  if (problemas.length) throw erro(400, 'Cadastro incompleto', problemas);

  const linha = {
    ...P.paraLinha(dados),
    client_id: clientId,
    ativo: corpo.dados?.ativo !== false,
    cliente_pode_emitir: corpo.dados?.clientePodeEmitir === true,
    producao_liberada: corpo.dados?.producaoLiberada === true,
    updated_at: new Date().toISOString(),
  };

  // Certificado novo (senha digitada pelo próprio usuário; nunca volta ao navegador).
  if (corpo.certificado?.pfxBase64) {
    const info = P.inspecionarPfx(corpo.certificado.pfxBase64, corpo.certificado.senha);
    if (info.validoAte < new Date()) throw erro(400, 'Esse certificado já está vencido.');
    const { error } = await db.from('nfse_segredos').upsert({
      chave: `cliente:${clientId}`, pfx_b64: info.buf.toString('base64'), senha_cifrada: cifrar(corpo.certificado.senha),
      valido_ate: info.validoAte.toISOString(), titular: info.titular, cnpj: info.cnpj, updated_at: new Date().toISOString(),
    });
    if (error) throw erro(500, error.message);
    linha.tem_certificado = true;
    linha.cert_valido_ate = info.validoAte.toISOString();
    linha.cert_titular = info.nome || info.titular;
  }
  const { data, error } = await db.from('nfse_emissores').upsert(linha, { onConflict: 'client_id' }).select('*').single();
  if (error) throw erro(500, error.message);
  return { emissor: P.deLinha(data) };
}

async function acaoProcuradorInfo(a) {
  if (!a.staff) throw erro(403, 'Sem permissão.');
  const s = await carregarSegredo('procuracao');
  return { certificado: s?.pfx_b64 ? { titular: s.titular, cnpj: s.cnpj, validoAte: s.valido_ate } : null };
}
async function acaoSalvarProcurador(a, corpo) {
  exigirGestao(a);
  const info = P.inspecionarPfx(corpo.pfxBase64, corpo.senha);
  if (info.validoAte < new Date()) throw erro(400, 'Esse certificado já está vencido.');
  const { error } = await admin().from('nfse_segredos').upsert({
    chave: 'procuracao', pfx_b64: info.buf.toString('base64'), senha_cifrada: cifrar(corpo.senha),
    valido_ate: info.validoAte.toISOString(), titular: info.nome || info.titular, cnpj: info.cnpj, updated_at: new Date().toISOString(),
  });
  if (error) throw erro(500, error.message);
  return { certificado: { titular: info.nome || info.titular, cnpj: info.cnpj, validoAte: info.validoAte } };
}

async function acaoTestarConexao(a, corpo) {
  exigirGestao(a);
  const clientId = clienteAlvo(a, corpo);
  const linha = await carregarEmissor(clientId);
  const { p, ctx } = await contextoDe(linha);
  const passos = [];
  try {
    const c = carregarCertificado(ctx);
    passos.push({ ok: true, texto: `Certificado aberto (válido até ${c.validoAte.toLocaleDateString('pt-BR')}).` });
    c.avisos.forEach((x) => passos.push({ ok: false, texto: x }));
  } catch (err) {
    passos.push({ ok: false, texto: `Certificado: ${err.message}` });
    return { ok: false, passos };
  }
  try {
    const cServ = p.servicos[0]?.codigoTributacaoNacional || '010101';
    const r = await sefin.parametrosMunicipais(p.municipio.ibge, cServ, ctx);
    passos.push({ ok: true, texto: `A Sefin (${p.ambiente === 'producao' ? 'produção' : 'ambiente de teste'}) respondeu à conexão segura (HTTP ${r.status}).` });
    if (r.status === 401 || r.status === 403) passos.push({ ok: false, texto: 'A Sefin recusou o certificado. Confirme se o CNPJ do certificado é o do prestador (ou se a procuração está ativa).' });
    else if (r.ok) passos.push({ ok: true, texto: 'Parâmetros do município consultados com sucesso.' });
    else passos.push({ ok: true, texto: `Parâmetros do município: a Sefin respondeu ${r.status} (consulta opcional; não interfere na emissão).` });
  } catch (err) {
    passos.push({ ok: false, texto: explicarFalhaDeRede(err) });
  }
  return { ok: !passos.some((x) => !x.ok), passos };
}

async function acaoConsultarCnpj(a, corpo) {
  if (!a.staff && a.role !== 'cliente') throw erro(403, 'Sem permissão.');
  return consultarCnpj(corpo.cnpj);
}

// ------------------------------------------------------------------ relatórios (equipe: admin/gerente)
const hojeBR = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });

/** Lê todas as notas autorizadas em produção que batem com o filtro (páginas de 1000). */
async function lerNotasAutorizadas(filtrar, colunas) {
  const db = admin();
  let todas = [];
  for (let de = 0; ; de += 1000) {
    const { data, error } = await filtrar(db.from('nfse_notas').select(colunas).eq('status', 'autorizada').eq('ambiente', 'producao').order('competencia').order('id').range(de, de + 999));
    if (error) throw erro(500, error.message);
    todas = todas.concat(data || []);
    if (!data || data.length < 1000) break;
  }
  return todas;
}

async function acaoRelatorioClientes(a) {
  exigirGestao(a);
  const db = admin();
  const [{ data: clientes }, notas] = await Promise.all([
    db.from('clients').select('id,cnpj,razao_social,nome_fantasia').order('razao_social'),
    lerNotasAutorizadas((q) => q.not('competencia', 'is', null), 'prestador_cnpj,valor,competencia'),
  ]);
  const por = new Map();
  for (const n of notas) {
    const g = por.get(n.prestador_cnpj) || { notas: 0, total: 0, anos: new Set() };
    g.notas += 1; g.total += Number(n.valor) || 0; g.anos.add(Number(String(n.competencia).slice(0, 4)));
    por.set(n.prestador_cnpj, g);
  }
  return {
    anoAtual: Number(hojeBR().slice(0, 4)),
    clientes: (clientes || []).map((c) => {
      const g = por.get(somenteDigitos(c.cnpj));
      return { id: c.id, nome: c.nome_fantasia || c.razao_social, razao: c.razao_social, cnpj: c.cnpj, notas: g ? g.notas : 0, total: g ? Math.round(g.total * 100) / 100 : 0, anos: g ? [...g.anos].sort((x, y) => y - x) : [] };
    }),
  };
}

async function montarRelatorio(a, corpo) {
  exigirGestao(a);
  const clientId = clienteAlvo(a, corpo);
  const db = admin();
  const { data: cli } = await db.from('clients').select('id,cnpj,razao_social,nome_fantasia').eq('id', clientId).maybeSingle();
  if (!cli) throw erro(404, 'Cliente não encontrado.');
  const cnpj = somenteDigitos(cli.cnpj);
  if (cnpj.length !== 14) throw erro(400, 'Este cliente não tem CNPJ cadastrado.');
  const hoje = hojeBR();
  const ano = Number(corpo.ano) || Number(hoje.slice(0, 4));
  if (ano < 2020 || ano > 2100) throw erro(400, 'Ano inválido.');
  const [notas, ant, { data: em }] = await Promise.all([
    lerNotasAutorizadas((q) => q.eq('prestador_cnpj', cnpj).gte('competencia', `${ano}-01-01`).lte('competencia', `${ano}-12-31`), 'numero_nfse,valor,competencia,descricao,tomador_doc,tomador_nome,servico'),
    lerNotasAutorizadas((q) => q.eq('prestador_cnpj', cnpj).gte('competencia', `${ano - 1}-01-01`).lte('competencia', `${ano - 1}-12-31`), 'valor,competencia'),
    db.from('nfse_emissores').select('regime').eq('client_id', clientId).maybeSingle(),
  ]);
  const totalAnoAnterior = {};
  for (const n of ant) { const m = Number(String(n.competencia).slice(5, 7)); totalAnoAnterior[m] = (totalAnoAnterior[m] || 0) + (Number(n.valor) || 0); }
  return R.agregar(notas, {
    ano, mesDe: corpo.mesDe, mesAte: corpo.mesAte, servico: corpo.servico || '', tomador: corpo.tomador || '', agrupar: corpo.agrupar,
    hoje, totalAnoAnterior, regimeOp: em && em.regime ? em.regime.opSimpNac : '',
    cliente: { nome: cli.razao_social, cnpj: cli.cnpj },
  });
}

async function acaoRelatorio(a, corpo) { return montarRelatorio(a, corpo); }

async function acaoRelatorioPdf(a, corpo) {
  const rel = await montarRelatorio(a, corpo);
  const pdf = await R.gerarPdf(rel);
  const slug = String(rel.cliente.nome || 'cliente').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return { nome: `Relatorio-NFSe-${slug}-${rel.ano}.pdf`, pdfBase64: pdf.toString('base64') };
}

async function acaoMarcarPendentes() {
  // "enviando" há mais de 90 s não está mais em andamento: vira pendente para conciliar.
  const limite = new Date(Date.now() - 90_000).toISOString();
  await admin().from('nfse_notas').update({ status: 'pendente_verificacao' }).eq('status', 'enviando').eq('origem', 'online').lt('created_at', limite);
}

const ACOES = {
  simular: acaoSimular,
  emitir: acaoEmitir,
  conciliar: acaoConciliar,
  cancelar: acaoCancelar,
  baixar: acaoBaixar,
  anexar_xml: acaoAnexarXml,
  email_preparar: acaoEmailPreparar,
  enviar_email: acaoEnviarEmail,
  consultar_cnpj: acaoConsultarCnpj,
  inspecionar_certificado: acaoInspecionarCertificado,
  salvar_emissor: acaoSalvarEmissor,
  procurador_info: acaoProcuradorInfo,
  salvar_procurador: acaoSalvarProcurador,
  testar_conexao: acaoTestarConexao,
  relatorio_clientes: acaoRelatorioClientes,
  relatorio: acaoRelatorio,
  relatorio_pdf: acaoRelatorioPdf,
};

async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method !== 'POST') throw erro(405, 'Use POST.');
    let corpo = req.body;
    if (typeof corpo === 'string') { try { corpo = JSON.parse(corpo); } catch (_) { corpo = {}; } }
    corpo = corpo || {};
    const fn = ACOES[corpo.acao];
    if (!fn) throw erro(400, 'Ação desconhecida.');
    const a = await autenticar(req);
    if (['conciliar', 'emitir'].includes(corpo.acao)) await acaoMarcarPendentes();
    const out = await fn(a, corpo);
    res.status(200).json(out);
  } catch (err) {
    const status = err.status || 500;
    if (status >= 500) console.error('[nfse]', err);
    res.status(status).json({ erro: err.message, detalhes: err.detalhes });
  }
}

module.exports = handler;
module.exports.cifrar = cifrar;
module.exports.decifrar = decifrar;
