// Conferências puras do deploy (scripts/deploy.mjs), testáveis sem rede: deploy-checks.spec.mjs.

/** O deploy publica o que está nesta pasta: só a main, igual à origin/main e sem mudança local. null = pode seguir. */
export function mainProblem({ branch, behind, ahead, dirty }) {
  if (branch !== 'main') return `a pasta está na branch "${branch}": o deploy sai só da main. Rode \`git switch main\` e \`git pull\`.`
  if (behind > 0) return `a main local está ${behind} commit(s) atrás da origin/main: rode \`git pull\` e de novo.`
  if (ahead > 0) return `a main local tem ${ahead} commit(s) que não estão na origin/main: o deploy publica só o que já está no GitHub.`
  if (dirty) return 'há arquivos alterados e não commitados: o site sairia com eles. Descarte ou commite (fora da main) e rode de novo.'
  return null
}

/** DATA_EXPORT_MAX_PART_MB: vazio = sem limite próprio (null); senão inteiro de 1 a 90, o teto da função data-export. */
export function partMb(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  if (!/^\d+$/.test(text) || Number(text) < 1 || Number(text) > 90) {
    throw new Error('DATA_EXPORT_MAX_PART_MB precisa ser um número inteiro de 1 a 90 (MB), ou ficar vazio.')
  }
  return String(Number(text))
}

const TOKEN = /\{\{\s*\.Token\s*\}\}/
const TEMPLATES = { mailer_templates_magic_link_content: 'Magic link or OTP', mailer_templates_confirmation_content: 'Confirm sign up' }

/**
 * Configuração do Auth (GET /config/auth) contra supabase/templates/acesso.html. Só nomes nas mensagens: nunca o
 * servidor, o usuário, a senha nem o remetente do SMTP.
 */
export function emailProblems(auth, repoTemplate) {
  const errors = []
  const warnings = []
  if (!String(auth.smtp_host ?? '').trim()) {
    errors.push('sem SMTP próprio: o envio embutido da Supabase não serve para uso real (roteiro seção 0, "Autenticação").')
  }
  for (const [field, name] of Object.entries(TEMPLATES)) {
    const content = String(auth[field] ?? '')
    if (!TOKEN.test(content)) errors.push(`o modelo "${name}" não tem o código de 6 dígitos ({{ .Token }}): cole supabase/templates/acesso.html nele.`)
    else if (content.trim() !== repoTemplate.trim()) warnings.push(`o modelo "${name}" difere de supabase/templates/acesso.html.`)
  }
  return { errors, warnings }
}
