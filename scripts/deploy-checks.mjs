import path from 'node:path'

// Conferências puras do deploy (scripts/deploy.mjs), testáveis sem rede: deploy-checks.spec.mjs.

/** O deploy publica o que está nesta pasta: só a main, igual à origin/main e sem mudança local. null = pode seguir. */
export function mainProblem({ branch, behind, ahead, dirty }) {
  if (branch !== 'main') return `a pasta está na branch "${branch}": o deploy sai só da main. Rode \`git switch main\` e \`git pull\`.`
  if (behind > 0) return `a main local está ${behind} commit(s) atrás da origin/main: rode \`git pull\` e de novo.`
  if (ahead > 0) return `a main local tem ${ahead} commit(s) que não estão na origin/main: o deploy publica só o que já está no GitHub.`
  if (dirty) return 'há arquivos alterados e não commitados: o site sairia com eles. Descarte ou commite (fora da main) e rode de novo.'
  return null
}

/** Pastas e arquivos que o build e o deploy publicam: arquivo novo não rastreado aqui sairia sem estar no GitHub. */
export const PUBLISHED_PATHS = ['supabase', 'src', 'public', 'scripts', 'index.html', 'vite.config.ts', 'package.json',
  'package-lock.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'wrangler.jsonc']

/**
 * Saída de `git status --porcelain --untracked-files=all -- <PUBLISHED_PATHS>`: os não rastreados ("??") param o deploy.
 * Ex.: uma migração nova em supabase/migrations que não foi commitada seria aplicada pelo db push. null = pode seguir.
 */
export function untrackedProblem(porcelain) {
  const files = String(porcelain ?? '').split(/\r?\n/).filter((l) => l.startsWith('?? ')).map((l) => l.slice(3).trim())
  if (!files.length) return null
  const shown = files.slice(0, 10).join(', ') + (files.length > 10 ? ` e mais ${files.length - 10}` : '')
  return `há arquivo(s) não rastreado(s) no que é publicado: ${shown}. Apague ou commite (fora da main) e rode de novo.`
}

/** Confirmação automática (DEPLOY_CONFIRMAR): o código do projeto Supabase e a conta da Cloudflare, como "ref:conta". */
export const confirmationCode = (ref, account) => `${ref}:${account}`
export const autoConfirmed = (value, ref, account) => String(value ?? '').trim() === confirmationCode(ref, account)

/**
 * Resposta de um agendamento executado pelo script (net._http_response): ok, chave recusada (401/403), limpeza
 * incompleta (a chave valeu, mas parte dos itens ficou para a próxima execução: avisa e segue) ou falha.
 */
export function jobOutcome(name, status, body) {
  const code = Number(status)
  const text = String(body ?? '')
  if (code === 200) return 'ok'
  if (code === 401 || code === 403) return 'denied'
  // data-export: 502 com "pending" = sobrou item (roteiro seção 4); project-pdf: 502 com "cleared" = parte não foi limpa.
  if (code === 502 && ((name.endsWith('data-export') && /"pending"/.test(text)) || /"cleared"\s*:/.test(text))) return 'partial'
  return 'fail'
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
    // Comentário HTML não chega ao e-mail: um {{ .Token }} só dentro dele não conta. Sem '-->', o resto é comentário.
    const [head, ...rest] = String(auth[field] ?? '').split('<!--')
    const content = head + rest.map((part) => (part.includes('-->') ? part.slice(part.indexOf('-->') + 3) : '')).join('')
    if (!TOKEN.test(content)) errors.push(`o modelo "${name}" não tem o código de 8 dígitos ({{ .Token }}): cole supabase/templates/acesso.html nele.`)
    else if (String(auth[field]).trim() !== repoTemplate.trim()) warnings.push(`o modelo "${name}" difere de supabase/templates/acesso.html.`)
  }
  return { errors, warnings }
}

/**
 * Ensaio com o Supabase local já no ar: pode ser a pilha de outra sessão ou pasta com o mesmo project_id.
 * Sem --usar-supabase-no-ar, para antes de gravar qualquer coisa; com ela, segue e avisa.
 */
export function runningStackProblem({ running, reuse }) {
  if (!running) return null
  if (!reuse) {
    return {
      stop: 'o Supabase local já está no ar e pode ser de outro ensaio ou de outra pasta deste projeto: nada foi gravado.'
        + ' Confira de quem é a pilha (`npx supabase status` nesta pasta, Docker Desktop > Containers) antes de pará-la.'
        + ' Se é a do seu ensaio anterior, rode de novo com --usar-supabase-no-ar.',
    }
  }
  return { warn: 'AVISO: usando o Supabase local que já estava no ar (--usar-supabase-no-ar): as migrações, a chave de'
    + ' demonstração e os agendamentos vão para esse banco local.' }
}

/**
 * Segredos que não podem existir no projeto hospedado. CLOUDFLARE_PDF_API_BASE desvia o renderizador de PDF para o
 * servidor falso do E2E: as funções já a ignoram fora da pilha local, e o deploy recusa para ninguém contar com ela.
 */
export const FORBIDDEN_SECRETS = ['CLOUDFLARE_PDF_API_BASE']
export function forbiddenSecretsProblem(names) {
  const found = FORBIDDEN_SECRETS.filter((n) => names.includes(n))
  return found.length
    ? `o projeto tem o segredo ${found.join(', ')}, que só serve para o teste local. Apague-o em Edge Functions > Secrets`
      + ' e rode de novo.'
    : null
}

/**
 * Outro projeto Supabase na CSP do site que já está publicado (null = nenhum, ou o mesmo). O Worker obra360-web é um só por
 * conta Cloudflare: publicar por cima do site de outro ambiente troca o banco dele.
 */
export function otherSupabaseOrigin(csp, supabaseUrl) {
  const found = String(csp ?? '').match(/https:\/\/[a-z0-9-]+\.supabase\.co/gi) ?? []
  return found.find((origin) => origin.toLowerCase() !== String(supabaseUrl).toLowerCase()) ?? null
}

/** Nenhum passo que grava antes da última conferência que só lê: se a conferência falhar, nada pode ter mudado. */
export function orderProblem(steps) {
  const lastCheck = steps.findLastIndex((s) => s.kind === 'confere')
  const early = steps.slice(0, lastCheck).filter((s) => s.kind === 'grava').map((s) => s.name)
  if (early.length) return `passo que grava antes de "${steps[lastCheck].name}": ${early.join(', ')}.`
  const unknown = steps.filter((s) => !['confere', 'grava', 'depois'].includes(s.kind)).map((s) => s.name)
  return unknown.length ? `passo sem tipo: ${unknown.join(', ')}.` : null
}

/**
 * Espera a página inicial responder 200 com a CSP do Supabase de destino: logo depois de publicar, o DNS e o certificado de
 * um endereço novo ainda podem não valer. true = respondeu; false = o prazo acabou.
 */
export async function waitForSite(url, supabaseOrigin, { get = fetch, limitMs = 180_000, pauseMs = 5000 } = {}) {
  const end = Date.now() + limitMs
  for (;;) {
    const res = await get(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) }).catch(() => null)
    if (res?.status === 200 && (res.headers.get('content-security-policy') ?? '').includes(supabaseOrigin)) return true
    if (Date.now() + pauseMs >= end) return false
    await new Promise((resolve) => setTimeout(resolve, pauseMs))
  }
}

/** Código de acesso por e-mail: 8 números, 10 minutos (vale também para o link). Igual a supabase/config.jsonc. */
export const OTP_LENGTH = 8
export const OTP_EXPIRY_SECONDS = 600

/** Autenticação hospedada (GET /config/auth) contra o que o app e os textos prometem. null = confere. */
export function otpProblem(auth) {
  if (Number(auth.mailer_otp_length) === OTP_LENGTH && Number(auth.mailer_otp_exp) === OTP_EXPIRY_SECONDS) return null
  return `o código de acesso por e-mail está com ${auth.mailer_otp_length ?? '(não informado)'} números e validade de`
    + ` ${auth.mailer_otp_exp ?? '(não informada)'} segundos; o app e os textos dizem ${OTP_LENGTH} números e`
    + ` ${OTP_EXPIRY_SECONDS} segundos (10 minutos, valem também para o link). Ajuste no painel da Supabase, em Authentication >`
    + ' Sign In / Providers > Email: "Email OTP Length" = 8 e "Email OTP Expiration" = 600. Depois rode de novo.'
}

/** Schemas expostos pela API de dados (GET /postgrest, campo db_schema, lista separada por vírgula). Só `public` é aceito. */
export function exposedSchemasProblem(dbSchema) {
  if (typeof dbSchema !== 'string') return 'a API da Supabase não informou db_schema: confira em Settings > API > Exposed schemas (só "public").'
  const extra = dbSchema.split(',').map((s) => s.trim()).filter((s) => s && s !== 'public')
  if (!extra.length) return null
  return `a API de dados expõe também: ${extra.join(', ')}. Tire no painel da Supabase, em Settings > API > Data API Settings >`
    + ' Exposed schemas (deixe só "public"), salve e rode de novo.'
}

/**
 * Arquivo de cópia do banco: existe, não vazio, modificado há menos de 60 minutos e fora do repositório.
 * file e root já resolvidos (path.resolve/realpath); stat = fs.statSync do arquivo, ou null se não existe.
 */
export const BACKUP_MAX_AGE_MS = 60 * 60 * 1000
export function backupProblem({ file, root, stat, now = Date.now() }) {
  const rel = path.relative(root, file)
  if (!rel || (!rel.startsWith('..') && !path.isAbsolute(rel))) return 'o arquivo de backup precisa ficar fora da pasta do projeto (o repositório é público).'
  if (!stat?.isFile()) return `não achei o arquivo de backup "${file}".`
  if (stat.size <= 0) return 'o arquivo de backup está vazio.'
  if (now - stat.mtimeMs > BACKUP_MAX_AGE_MS) return 'o arquivo de backup tem mais de 60 minutos: faça uma cópia nova e rode de novo.'
  if (stat.mtimeMs - now > 5 * 60 * 1000) return 'a data do arquivo de backup está no futuro: confira o relógio e o arquivo.'
  return null
}

/**
 * check-runs do commit (GitHub): precisa haver ao menos um, todos concluídos e sem falha. Só nomes nas mensagens.
 * runs = [{ name, status, conclusion }].
 */
export function ciProblem(runs) {
  if (!Array.isArray(runs) || !runs.length) return 'o GitHub não mostra verificação nenhuma neste commit.'
  const bad = runs.filter((r) => r.status !== 'completed' || !['success', 'skipped', 'neutral'].includes(r.conclusion))
  if (!bad.length) return null
  return `verificações do commit sem sucesso: ${bad.slice(0, 8).map((r) => `${r.name} (${r.status === 'completed' ? r.conclusion : r.status})`).join(', ')}.`
    + ' Espere ficarem verdes no GitHub (aba Actions) e rode de novo.'
}
