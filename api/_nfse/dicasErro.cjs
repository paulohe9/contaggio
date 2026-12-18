// Traduz os códigos de erro da Sefin Nacional (Anexo I, RN DPS) para orientação em português simples.

const DICAS = {
  E0008: 'A data/hora de emissão ficou no futuro. Confira o relógio do computador (fuso e horário).',
  E0010: 'A série precisa estar entre 00001 e 49999 para sistema próprio.',
  E0014: 'Esse número de DPS (série + número) já existe na Sefin. Clique em "Conciliar": se for de outra nota antiga, a sua não foi gerada e o painel passa a pular esse número sozinho; se for a sua, a nota é recuperada.',
  E0015: 'A competência não pode ser posterior à data de emissão.',
  E0016: 'A competência é anterior à data em que o município passou a usar a NFS-e Nacional.',
  E1270: 'A competência é anterior à data em que o município passou a usar a NFS-e Nacional.',
  E0018: 'A competência é anterior à data de abertura do CNPJ.',
  E0037: 'A Sefin não achou o código IBGE do município emissor no cadastro de convênio deste ambiente. Confira (1) se o código IBGE do cliente está certo (Clientes > Dados > Município) e (2) rode "Testar conexão", que agora consulta o convênio do município. Se o código estiver certo, o município pode não constar no ambiente de teste (restrita) mesmo já operando em produção. Esse erro só é dispensado para MEI.',
  E0038: 'O município aderiu, mas ainda não está parametrizado (alíquotas/regimes) para o emissor nacional neste ambiente. Esse erro só é dispensado para MEI.',
  E0039: 'O município ainda não está parametrizado para usar o emissor nacional.',
  E0084: 'O CNPJ não tem estabelecimento no município emissor na data da competência.',
  E0116: 'A Sefin não esperava inscrição municipal para esse CNPJ. Apague a inscrição municipal no cadastro do prestador.',
  E0120: 'O Cadastro Nacional de Contribuintes tem inscrição municipal para esse CNPJ: preencha a inscrição municipal no cadastro do prestador.',
  E0121: 'O prestador emitente não deve informar nome (a Sefin usa o cadastro).',
  E0148: 'E-mail em formato inválido.',
  E0160: 'O regime (MEI / ME-EPP / não optante) não bate com o cadastro do Simples Nacional na data da competência. Confira no Portal do Simples.',
  E0162: 'O regime de apuração do Simples só deve ser informado para ME/EPP.',
  E0166: 'ME/EPP precisa informar o regime de apuração do Simples (1, 2 ou 3).',
  E0204: 'ISS retido exige tomador identificado.',
  E0237: 'ISS retido exige endereço do tomador.',
  E0310: 'O código de tributação nacional do serviço não existe. Confira os 6 dígitos (ex.: 17.14.01).',
  E0312: 'Esse município exige o código de tributação municipal para esse serviço. Preencha no serviço cadastrado.',
  E0315: 'O código de tributação municipal informado não é válido para o município.',
  E0710: 'MEI não informa percentual de tributos do Simples.',
  E0712: 'ME/EPP deve informar o percentual total de tributos do Simples (pTotTribSN), e não o indicador.',
  E0713: 'Não optante deve informar os percentuais federal, estadual e municipal.',
  E0714: 'Assinatura digital inválida. Tente trocar o "perfil de assinatura" no cadastro do prestador (SHA-256 ↔ SHA-1) e emita de novo em teste.',
  E0716: 'O certificado não tem os usos de chave exigidos (assinatura digital / não repúdio) ou não tem CNPJ. Use um e-CNPJ A1.',
  E0718: 'A DPS precisa ser assinada pelo próprio emitente (certificado do mesmo CNPJ), salvo procuração. Se o cliente está em "por procuração", confira se a autorização do NFS-e está ativa e foi aceita por você (aba Recebidas).',
  E1200: 'Problema com o certificado na conexão (autenticação de cliente ou certificado de AC).',
  E1209: 'O certificado não tem o CNPJ ICP-Brasil. Use um e-CNPJ A1.',
  E1228: 'XML com prefixo de namespace não permitido.',
  E2243: 'O CNPJ consultado precisa ter a mesma raiz do certificado, ou o cliente precisa ter dado procuração ao titular do certificado.',
  E2244: 'Foram informados cnpjConsulta e cpfConsulta juntos (não pode).',
  E2245: 'Não há procuração do cliente para o titular do certificado. O cliente cria em servicos.receitafederal.gov.br > Minhas Autorizações de Acesso (serviço NFS-e) e você aceita na aba Recebidas.',
  E1235: 'O XML não passou na validação de esquema da Sefin (não é problema de assinatura). Se citar finNFSe ou ordem de campos, o leiaute da DPS está errado para este ambiente. Com "Leiaute da DPS" em Automático o emissor troca sozinho e reenvia; se mesmo assim falhar, fixe manualmente em Clientes > Ambiente e avançado (Novo ↔ Atual).',
};

function comDicas(erros = []) {
  return erros.map((e) => ({ ...e, dica: DICAS[e.codigo] || null }));
}

module.exports = { DICAS, comDicas };
