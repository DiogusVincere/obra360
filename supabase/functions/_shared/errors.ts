// Erros do banco que chegam à pessoa. Mensagens de 23514/23505 só saem se forem as escritas de propósito nas migrações
// (o Postgres usa os mesmos códigos para violação de constraint, com texto cru de tabela e coluna). O teste
// errors_test.ts confere as migrações contra esta lista: mensagem nova numa migração precisa entrar aqui.
const KNOWN_MESSAGES = new Set([
  'Arquivo pendente de envio',
  'O vínculo entre registros principais cria um ciclo',
  'Revogue o acesso do cliente antes de alterar o e-mail',
  'Organização arquivada',
  'O cliente precisa estar ativo, ter e-mail e não ter conta vinculada',
  'A conta já está vinculada a outro cliente desta organização',
  'O cadastro do cliente mudou. Atualize a tela.',
  'O cadastro do cliente mudou. Peça um novo convite.',
  'Obra arquivada',
  'O PDF deve ser registrado como documento interno',
  'O documento foi publicado. Atualize a tela antes de substituir o PDF',
  'A obra só aceita vínculo com colaborador ativo',
  'Tamanho do PDF difere do objeto armazenado',
  'Obra arquivada ou cancelada não recebe fotos',
  'Em serviço oculto, informe o local (pavimento, cômodo, elemento)',
  'Serviço inativo não recebe fotos',
  'Foto de serviço oculto precisa do arquivo original',
  'Localização incompleta',
  'Adendo exige RDO fechado',
  'Informe o efetivo como uma lista',
  'Informe até 200 linhas de efetivo por RDO',
  'Há linhas de efetivo repetidas',
  'Já existe um RDO para esta data. Abra o registro existente.',
  'Informe o clima nos dois turnos antes de fechar o RDO',
  'Informe o motivo dos turnos impraticáveis antes de fechar o RDO',
  'Remova o efetivo positivo ou desmarque Sem atividade no dia',
  'Informe o efetivo do dia ou marque que não houve atividade',
  'Selecione um período de até 31 dias',
  'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.',
  'Nenhum RDO fechado nesse período',
  'O período tem conteúdo demais para um único PDF. Selecione um período menor.',
  'O PDF armazenado diverge da exportação registrada',
  'Reserva de geração do PDF vencida ou de outro pedido',
  'PDF indisponível no armazenamento',
  'Exportação sem partes gravadas',
  'Informe os equipamentos como uma lista',
  'Informe até 200 linhas de equipamentos por RDO',
  'Há linhas de equipamentos repetidas',
  'Período ou tipo de relatório inválido',
  'Período com mais de 60 fotos. Selecione um intervalo menor.',
  'Uma foto deixou de ser visível ao cliente. Gere o relatório de novo.',
  'Validade deve ser de 1 a 30 dias',
  'Informe os serviços como uma lista',
  'Informe até 100 serviços por RDO',
  'Há serviços repetidos ou incompletos',
  'A observação do serviço deve ter até 500 caracteres e não pode conter CPF',
  'Informe as fotos como uma lista de identificadores',
  'Identificador de foto inválido',
  'Informe até 100 fotos por RDO',
  'Há fotos repetidas',
  'Há fotos do RDO ainda não enviadas ao servidor. Aguarde a sincronização',
  'A legenda de uma foto do RDO contém CPF. Desvincule a foto antes de fechar',
  'Cliente indisponível. Atualize a lista e confira o cadastro.',
  'O arquivo mudou depois do primeiro envio. Escolha o arquivo de novo e envie.',
])

type DbError = { code?: string; message?: string } | null | undefined

/**
 * Texto seguro para mostrar. P0429 (limite) e P0507 (espaço cheio) são códigos próprios do projeto: a mensagem é sempre
 * escrita para a pessoa. 23514 e 23505 só com mensagem conhecida; qualquer outra coisa vira o texto genérico.
 */
export function friendlyMessage(error: DbError, fallback: string): string {
  const message = error?.message ?? ''
  if (error?.code === 'P0429' || error?.code === 'P0507') return message || fallback
  if ((error?.code === '23514' || error?.code === '23505') && KNOWN_MESSAGES.has(message)) return message
  return fallback
}

/** Só a identificação do erro para o log (nunca a mensagem: pode trazer dado da obra ou da pessoa). */
export function errorTag(error: unknown): string {
  const e = error as { code?: unknown; name?: unknown } | null
  return typeof e?.code === 'string' ? e.code : typeof e?.name === 'string' ? e.name : 'desconhecido'
}
