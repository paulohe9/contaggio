// Assinatura XML-DSig (enveloped) da DPS e dos eventos, com o certificado A1 do prestador.
//
// Regras já confirmadas por quem emite na Sefin Nacional:
//   - assina-se o elemento infDPS, referenciado por URI="#<Id>";
//   - o <Signature> fica como IRMÃO de infDPS (último filho de <DPS>), não dentro dele;
//   - sem prefixo "ds:"; KeyInfo só com o certificado do titular.
//
// O que NÃO está confirmado em documentação oficial acessível: o par de
// algoritmos exigido. Por isso há dois perfis, selecionáveis por
// NFSE_ASSINATURA_PERFIL. Comece com "sha256"; se a Sefin devolver E0714/E1235,
// teste "sha1".

const { SignedXml } = require('xml-crypto');
const { DOMParser } = require('@xmldom/xmldom');
const config = require('./config.cjs');
const { carregarCertificado } = require('./certificado.cjs');

const PERFIS = {
  sha256: {
    c14n: 'http://www.w3.org/2001/10/xml-exc-c14n#',
    assinatura: 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256',
    digest: 'http://www.w3.org/2001/04/xmlenc#sha256',
  },
  sha1: {
    c14n: 'http://www.w3.org/TR/2001/REC-xml-c14n-20010315',
    assinatura: 'http://www.w3.org/2000/09/xmldsig#rsa-sha1',
    digest: 'http://www.w3.org/2000/09/xmldsig#sha1',
  },
};

function perfilAtual(ctx = config) {
  const perfil = PERFIS[ctx.assinatura.perfil];
  if (!perfil) throw new Error(`Perfil de assinatura inválido: ${ctx.assinatura.perfil} (use sha256 ou sha1)`);
  return perfil;
}

/**
 * Assina o elemento identificado por `id` e anexa o <Signature> como último filho de `raizTag`.
 * @param {string} xml
 * @param {string} id       valor do atributo Id do elemento a assinar (infDPS / infPedReg)
 * @param {string} raizTag  tag raiz que receberá a assinatura (DPS / pedRegEvento)
 */
function assinarElemento(xml, id, raizTag, ctx = config) {
  const { privateKeyPem, certificatePem } = carregarCertificado(ctx);
  const perfil = perfilAtual(ctx);

  const sig = new SignedXml({ privateKey: privateKeyPem, publicCert: certificatePem });
  sig.canonicalizationAlgorithm = perfil.c14n;
  sig.signatureAlgorithm = perfil.assinatura;

  sig.addReference({
    xpath: `//*[@Id='${id}']`,
    digestAlgorithm: perfil.digest,
    transforms: ['http://www.w3.org/2000/09/xmldsig#enveloped-signature', perfil.c14n],
  });

  sig.computeSignature(xml, {
    location: { reference: `/*[local-name(.)='${raizTag}']`, action: 'append' },
  });
  return sig.getSignedXml();
}

const assinarDps = (xml, idDps, ctx) => assinarElemento(xml, idDps, 'DPS', ctx);
const assinarEvento = (xml, idPedReg, ctx) => assinarElemento(xml, idPedReg, 'pedRegEvento', ctx);

/** Verifica a assinatura de um XML assinado por este módulo (usa o cert embutido no KeyInfo). */
function verificarAssinatura(xmlAssinado, certificatePem) {
  const doc = new DOMParser().parseFromString(xmlAssinado, 'text/xml');
  const sigNode = doc.getElementsByTagNameNS('http://www.w3.org/2000/09/xmldsig#', 'Signature')[0];
  if (!sigNode) return { valida: false, motivo: 'Signature ausente' };
  const sig = new SignedXml({ publicCert: certificatePem });
  sig.loadSignature(sigNode);
  let valida = false;
  let motivo;
  try {
    valida = sig.checkSignature(xmlAssinado);
    if (!valida) motivo = 'digest ou assinatura não confere (conteúdo alterado?)';
  } catch (err) {
    motivo = err.message;
  }
  return { valida, motivo };
}

module.exports = { assinarDps, assinarEvento, verificarAssinatura, PERFIS };
