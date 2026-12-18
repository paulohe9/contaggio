// Pedido de registro de evento de CANCELAMENTO de NFS-e (tipo 101101).
//
// Leiaute conferido contra o XSD oficial v1.01 (pedRegEvento / TCInfPedReg / TE101101):
//   pedRegEvento[versao] > infPedReg[Id] > tpAmb, verAplic, dhEvento, CNPJAutor|CPFAutor,
//   chNFSe, e101101 > xDesc ("Cancelamento de NFS-e"), cMotivo (1|2|9), xMotivo (15–255 car.)
//   + Signature (irmã de infPedReg).
//   Id = "PRE" + chave de acesso (50) + tipo do evento (6)  => 59 posições.
//
// O nome do campo do corpo HTTP do evento (pedidoRegistroEventoXmlGZipB64) continua sem
// confirmação em documentação oficial acessível — confirme no primeiro teste em produção
// restrita (a rota de cancelamento fica bloqueada em produção até você validar).

const { create } = require('xmlbuilder2');
const config = require('./config.cjs');
const { NS, dataHoraEmissao } = require('./dpsBuilder.cjs');

const TIPO_CANCELAMENTO = '101101';
const MOTIVOS = { 1: 'Erro na emissão', 2: 'Serviço não prestado', 9: 'Outros' };

function buildPedidoCancelamento({ chaveAcesso, motivoCodigo = '1', motivo }, ctx = config) {
  if (!/^\d{50}$/.test(String(chaveAcesso || ''))) throw new Error('chaveAcesso deve ter 50 dígitos.');
  if (!MOTIVOS[Number(motivoCodigo)]) throw new Error('motivoCodigo deve ser 1 (erro na emissão), 2 (serviço não prestado) ou 9 (outros).');
  const m = String(motivo || '').trim();
  if (m.length < 15 || m.length > 255) throw new Error('O motivo do cancelamento deve ter entre 15 e 255 caracteres.');

  const idPedReg = `PRE${chaveAcesso}${TIPO_CANCELAMENTO}`;
  const raiz = create({ version: '1.0', encoding: 'UTF-8' }).ele('pedRegEvento', { versao: ctx.dps.versao, xmlns: NS });
  const inf = raiz.ele('infPedReg', { Id: idPedReg });
  inf.ele('tpAmb').txt(ctx.isProducao ? '1' : '2').up();
  inf.ele('verAplic').txt(ctx.dps.verAplic).up();
  inf.ele('dhEvento').txt(dataHoraEmissao(new Date(), ctx.dps.tzOffsetMinutes)).up();
  inf.ele('CNPJAutor').txt(ctx.prestador.cnpj).up();
  inf.ele('chNFSe').txt(String(chaveAcesso)).up();
  const ev = inf.ele(`e${TIPO_CANCELAMENTO}`);
  ev.ele('xDesc').txt('Cancelamento de NFS-e').up();
  ev.ele('cMotivo').txt(String(Number(motivoCodigo))).up();
  ev.ele('xMotivo').txt(m).up();

  return { idPedReg, xml: raiz.end({ prettyPrint: false }) };
}

module.exports = { buildPedidoCancelamento, TIPO_CANCELAMENTO, MOTIVOS };
