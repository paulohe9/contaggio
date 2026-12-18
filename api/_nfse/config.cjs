// Carrega e valida as variáveis de ambiente usadas em todo o projeto.


const somenteDigitos = (v) => String(v || '').replace(/\D/g, '');

const ambiente = process.env.NFSE_AMBIENTE === 'producao' ? 'producao' : 'homologacao';

// Bases públicas da Sefin Nacional (emissão/consulta/eventos da NFS-e Nacional).
// Confirmadas em: manual de contribuintes do Emissor Público (v1.2) e relatos de
// integradores em produção restrita. Podem ser sobrescritas por SEFIN_BASE_URL
// (útil para testes com servidor simulado).
const SEFIN_URLS = {
  homologacao: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional',
  producao: 'https://sefin.nfse.gov.br/SefinNacional',
};

// ADN (Ambiente de Dados Nacional): distribuição de DF-e por NSU (relatório do portal).
const ADN_URLS = {
  homologacao: 'https://adn.producaorestrita.nfse.gov.br/contribuintes',
  producao: 'https://adn.nfse.gov.br/contribuintes',
};

const config = {
  ambiente,
  isProducao: ambiente === 'producao',

  certificado: {
    pfxPath: process.env.CERT_PFX_PATH,
    senha: process.env.CERT_PFX_SENHA,
  },

  prestador: {
    cnpj: somenteDigitos(process.env.PRESTADOR_CNPJ),
    inscricaoMunicipal: process.env.PRESTADOR_INSCRICAO_MUNICIPAL || '',
    codigoMunicipioIBGE: somenteDigitos(process.env.PRESTADOR_CODIGO_MUNICIPIO_IBGE),
    email: process.env.PRESTADOR_EMAIL || '',
    fone: somenteDigitos(process.env.PRESTADOR_FONE),
    // 1 = não optante, 2 = MEI, 3 = ME/EPP optante pelo Simples Nacional
    opSimpNac: process.env.PRESTADOR_OP_SIMP_NAC || '3',
    // Obrigatório quando opSimpNac = 3: 1, 2 ou 3 (regime de apuração do SN)
    regApTribSN: process.env.PRESTADOR_REG_AP_TRIB_SN || '1',
    // 0 = nenhum, 1 = ato cooperado, 2 = estimativa, 3 = microempresa municipal,
    // 4 = notário/registrador, 5 = profissional autônomo, 6 = sociedade de profissionais, 9 = outros
    regEspTrib: process.env.PRESTADOR_REG_ESP_TRIB || '0',
    // totTrib (Lei 12.741) — regra oficial por situação no Simples Nacional:
    //   ME/EPP (3): OBRIGATÓRIO pTotTribSN (indTotTrib é rejeitado: E0712)
    //   MEI (2):    indTotTrib=0 (pTotTribSN é rejeitado: E0710)
    //   Não optante (1): pTotTrib (federal/estadual/municipal) — indTotTrib/pTotTribSN rejeitados (E0713)
    pTotTribSN: process.env.PRESTADOR_P_TOT_TRIB_SN || '',
    pTotTribFed: process.env.PRESTADOR_P_TOT_TRIB_FED || '',
    pTotTribEst: process.env.PRESTADOR_P_TOT_TRIB_EST || '',
    pTotTribMun: process.env.PRESTADOR_P_TOT_TRIB_MUN || '',
  },

  dps: {
    versao: process.env.DPS_VERSAO || '1.01',
    serie: process.env.DPS_SERIE || '900',
    // "atual" (pacote fev/2026) ou "novo" (pacote prod. restrita 20/10/2026, exige finNFSe)
    layout: process.env.DPS_LAYOUT === 'novo' ? 'novo' : 'atual',
    verAplic: process.env.DPS_VER_APLIC || 'nfse-emissor-0.9.4',
    // Fuso do município emissor em minutos (Fortaleza/Brasília = -180)
    tzOffsetMinutes: Number(process.env.DPS_TZ_OFFSET_MINUTES || -180),
  },

  assinatura: {
    // "sha256" (exc-c14n + rsa-sha256) ou "sha1" (c14n inclusivo + rsa-sha1).
    // O perfil aceito pela Sefin precisa ser confirmado no primeiro envio real
    // em produção restrita. E0714 = assinatura inválida (algoritmo/canonicalização
    // incompatível, ou conteúdo alterado após assinar); E1235 = falha de schema XML.
    perfil: process.env.NFSE_ASSINATURA_PERFIL || 'sha256',
  },

  sefin: {
    baseUrl: process.env.SEFIN_BASE_URL || SEFIN_URLS[ambiente],
  },
  adn: {
    baseUrl: process.env.ADN_BASE_URL || ADN_URLS[ambiente],
  },

  dataDir: process.env.DATA_DIR || require('path').join(__dirname, '..', 'data'),
  cancelamentoValidado: process.env.EVENTO_CANCELAMENTO_VALIDADO === 'true',
  port: Number(process.env.PORT || 3333),
  host: process.env.HOST || '127.0.0.1',
};

/**
 * Lista o que falta/está incoerente num contexto de emissão (mesmo formato do `config`).
 * Usado pelo .env (modo antigo) e pelo painel (um contexto por prestador).
 */
function problemasDoContexto(ctx = config) {
  const faltando = [];
  const c = ctx.certificado || {};
  const p = ctx.prestador || {};
  if (!c.pfxPath) faltando.push('certificado A1 (.pfx)');
  if (!c.senha) faltando.push('senha do certificado');
  if (String(p.cnpj || '').length !== 14) faltando.push('CNPJ do prestador (14 dígitos)');
  if (String(p.codigoMunicipioIBGE || '').length !== 7) faltando.push('município (código IBGE de 7 dígitos)');
  if (!['1', '2', '3'].includes(String(p.opSimpNac))) faltando.push('regime: MEI, ME/EPP do Simples ou não optante');
  if (String(p.opSimpNac) === '3') {
    if (!['1', '2', '3'].includes(String(p.regApTribSN))) faltando.push('regime de apuração do Simples (1, 2 ou 3; obrigatório p/ ME/EPP — E0166)');
    if (!p.pTotTribSN) faltando.push('percentual total de tributos do Simples — pTotTribSN (obrigatório p/ ME/EPP; indTotTrib é rejeitado, E0712)');
    if (String(p.regApTribSN) === '1' && String(p.regEspTrib) !== '0') {
      faltando.push('regime especial deve ser "nenhum" quando a apuração é pelo Simples (E0175)');
    }
  }
  if (String(p.opSimpNac) === '2' && String(p.regEspTrib) !== '0') faltando.push('regime especial deve ser "nenhum" para MEI (E0174)');
  if (String(p.opSimpNac) === '1' && !(p.pTotTribFed && p.pTotTribEst && p.pTotTribMun)) {
    faltando.push('percentuais de tributos federal/estadual/municipal (obrigatórios p/ não optante — E0713)');
  }
  return faltando;
}

/** Falha cedo, com mensagem clara, se faltar configuração essencial. */
function validarConfig(ctx = config) {
  const faltando = problemasDoContexto(ctx);
  if (faltando.length) {
    throw new Error(`Configuração incompleta: ${faltando.join('; ')}`);
  }
}

module.exports = config;
module.exports.validarConfig = validarConfig;
module.exports.problemasDoContexto = problemasDoContexto;
module.exports.SEFIN_URLS = SEFIN_URLS;
module.exports.ADN_URLS = ADN_URLS;
