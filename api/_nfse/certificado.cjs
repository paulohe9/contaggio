// Lê o certificado A1 (.pfx/.p12) e entrega chave privada + certificado em PEM.
//
// Por que PEM e não passar o .pfx direto ao https.Agent: muitos A1 emitidos por
// ACs usam cifras antigas (RC2-40/3DES) que o OpenSSL 3 (Node 18+) recusa abrir.
// O node-forge lê essas cifras sem problema, e o agente mTLS passa a usar
// key/cert em PEM.
//
// Também escolhe o certificado "folha" (o que casa com a chave privada), já que
// o .pfx costuma trazer a cadeia da AC junto e o primeiro certBag pode ser a AC.

const fs = require('fs');
const https = require('https');
const forge = require('node-forge');
const config = require('./config.cjs');

const crypto = require('crypto');
const cache = new Map(); // chave: caminho|mtime|hash(senha)

/** CNPJ do titular: extensão ICP-Brasil OtherName OID 2.16.76.1.3.3 (DER: 06 05 60 4C 01 03 03). */
function cnpjDoCertificado(cert) {
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  const oid = '\x06\x05\x60\x4c\x01\x03\x03';
  const i = der.indexOf(oid);
  if (i === -1) return null;
  const m = der.slice(i + oid.length, i + oid.length + 40).match(/\d{14}/);
  return m ? m[0] : null;
}

/** Confere o certificado contra as exigências da Sefin (Anexo I, RN_RECEPCAO_DPS: E1200–E1209, E0716). */
function avisosDoCertificado(cert, cnpjPrestador) {
  const avisos = [];
  const bc = cert.getExtension('basicConstraints');
  if (bc && bc.cA) avisos.push('Certificado é de AC (basicConstraints.cA=true): a Sefin rejeita (E1200).');
  const eku = cert.getExtension('extKeyUsage');
  if (!eku || !eku.clientAuth) avisos.push('Falta extKeyUsage "Autenticação de Cliente": a Sefin rejeita a conexão mTLS (E1200).');
  const ku = cert.getExtension('keyUsage');
  if (!ku || !ku.digitalSignature || !ku.nonRepudiation) avisos.push('keyUsage sem "Assinatura Digital" e "Não Repúdio": a assinatura da DPS é rejeitada (E0716).');
  const cnpj = cnpjDoCertificado(cert);
  if (!cnpj) avisos.push('Sem CNPJ na extensão ICP-Brasil (OID 2.16.76.1.3.3): a Sefin rejeita (E1209/E0716). Use um e-CNPJ A1.');
  else if (cnpjPrestador && cnpj.slice(0, 8) !== cnpjPrestador.slice(0, 8)) {
    avisos.push(`CNPJ do certificado (${cnpj}) tem raiz diferente do prestador (${cnpjPrestador}): a DPS deve ser assinada pelo emitente (E0718), salvo procuração.`);
  }
  return { cnpj, avisos };
}

function carregarDePfxBuffer(pfxBuffer, senha, cnpjPrestador = config.prestador.cnpj) {
  const asn1 = forge.asn1.fromDer(pfxBuffer.toString('binary'));
  const pfx = forge.pkcs12.pkcs12FromAsn1(asn1, senha);

  const keyBags = [
    ...(pfx.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(pfx.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const certs = (pfx.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b) => b.cert);

  if (!keyBags.length || !certs.length) {
    throw new Error('Não foi possível extrair chave/certificado do .pfx — confira caminho e senha.');
  }

  const privateKey = keyBags[0].key;
  const folha = certs.find((c) => c.publicKey.n && privateKey.n && c.publicKey.n.compareTo(privateKey.n) === 0);
  if (!folha) throw new Error('Nenhum certificado do .pfx casa com a chave privada.');

  const cadeia = certs.filter((c) => c !== folha);
  const pem = (c) => forge.pki.certificateToPem(c);

  const diag = avisosDoCertificado(folha, cnpjPrestador);
  return {
    cnpjCertificado: diag.cnpj,
    avisos: diag.avisos,
    privateKeyPem: forge.pki.privateKeyToPem(privateKey),
    certificatePem: pem(folha),
    chainPem: cadeia.map(pem).join(''),
    subject: folha.subject.attributes.map((a) => `${a.shortName}=${a.value}`).join(', '),
    validoAte: folha.validity.notAfter,
  };
}

function chaveDeCache(ctx) {
  const { pfxBuffer, pfxPath, senha } = ctx.certificado;
  const h = crypto.createHash('sha256').update(String(senha)).digest('hex').slice(0, 16);
  const origem = pfxBuffer ? crypto.createHash('sha256').update(pfxBuffer).digest('hex').slice(0, 16) : `${pfxPath}|${fs.statSync(pfxPath).mtimeMs}`;
  return `${origem}|${h}|${ctx.prestador.cnpj}`;
}

function carregarCertificado(ctx = config) {
  if (!ctx.certificado.pfxPath && !ctx.certificado.pfxBuffer) throw new Error('Certificado não configurado.');
  const k = chaveDeCache(ctx);
  let c = cache.get(k);
  if (!c) {
    const pfxBuffer = ctx.certificado.pfxBuffer || fs.readFileSync(ctx.certificado.pfxPath);
    // Por procuração o certificado é do procurador (outra raiz de CNPJ): não avisar sobre isso.
    c = carregarDePfxBuffer(pfxBuffer, ctx.certificado.senha, ctx.certificado.procuracao ? '' : ctx.prestador.cnpj);
    cache.set(k, c);
  }
  if (c.validoAte < new Date()) {
    throw new Error(`Certificado vencido em ${c.validoAte.toISOString()}`);
  }
  return c;
}

/** https.Agent com o certificado do contribuinte (mTLS) — usado nas chamadas à Sefin. */
function criarHttpsAgent(ctx = config) {
  const { privateKeyPem, certificatePem, chainPem } = carregarCertificado(ctx);
  return new https.Agent({
    key: privateKeyPem,
    cert: certificatePem + chainPem,
    rejectUnauthorized: true, // nunca desative a validação do servidor
    keepAlive: true,
  });
}

function limparCache() {
  cache.clear();
}

module.exports = { carregarCertificado, criarHttpsAgent, carregarDePfxBuffer, limparCache, cnpjDoCertificado, chaveDeCache };
