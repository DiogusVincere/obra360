// Deploy em um comando (docs/implantacao/roteiro.md, seção "Deploy em um comando"). Segue a ordem do roteiro:
// conferências (destino, backup, build, wrangler, autenticação, domínio, Vault: só leem), extensões, migrações, conferência
// do banco, Site URL e Redirect URLs, segredos, Edge Functions, agendamentos, publicação na Cloudflare e checagem de saúde.
//
// Uso:
//   node scripts/deploy.mjs            projeto Supabase hospedado + Cloudflare (valores em .env.deploy ou no ambiente)
//   node scripts/deploy.mjs --ensaio   Supabase local (Docker) + build local, sem Cloudflare e sem serviço externo;
//                                      no fim, deixa o app no ar em http://localhost:5173
//   --sem-navegador                    (com --ensaio) só confere e sai, sem deixar o app no ar
//
// Sem domínio próprio, SITE_URL é o endereço gratuito *.workers.dev que o painel da Cloudflare mostra (roteiro, "Deploy em
// um comando"); vazio, o script só o descobre com DEPLOY_CLOUDFLARE_API_TOKEN. As origens das funções e as URLs de retorno
// da autenticação saem dele. Para trocar pelo domínio, preencher SITE_URL com ele e rodar de novo.
//
// Ordem: toda conferência que só lê (destino, backup, build, wrangler, autenticação, domínio, Vault) vem antes da primeira
// gravação; se uma falhar, nada mudou no banco, nos serviços nem no site.
//
// Regras: nunca imprime nem grava segredo em arquivo; para no primeiro erro dizendo o passo; pode rodar de novo
// (migração já aplicada não roda outra vez, função e job com o mesmo nome são substituídos, segredo é regravado).
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import readline from 'node:readline/promises'
import { autoConfirmed, backupProblem, ciProblem, confirmationCode, emailProblems, exposedSchemasProblem, forbiddenSecretsProblem, jobOutcome, mainProblem, orderProblem,
  otherSupabaseOrigin, otpProblem, partMb, PUBLISHED_PATHS, runningStackProblem, untrackedProblem, waitForSite }
  from './deploy-checks.mjs'

const OPTIONS = ['--ensaio', '--sem-navegador', '--usar-supabase-no-ar']
const unknown = process.argv.slice(2).filter((a) => !OPTIONS.includes(a))
if (unknown.length) {
  // Um erro de digitação (--ensaios) não pode virar deploy de verdade.
  console.error(`Opção desconhecida: ${unknown.join(' ')}. Opções aceitas: ${OPTIONS.join(', ')} (nenhuma = deploy de verdade).`)
  process.exit(1)
}
const ENSAIO = process.argv.includes('--ensaio')
if (process.argv.includes('--sem-navegador') && !ENSAIO) {
  console.error('--sem-navegador só vale junto com --ensaio.')
  process.exit(1)
}
const REUSE_STACK = process.argv.includes('--usar-supabase-no-ar')
if (REUSE_STACK && !ENSAIO) {
  console.error('--usar-supabase-no-ar só vale junto com --ensaio.')
  process.exit(1)
}
const KEEP_RUNNING = ENSAIO && !process.argv.includes('--sem-navegador')
// Endereço do app no ensaio: o mesmo do site_url do supabase/config.jsonc, para o link de login voltar a ele.
const LOCAL_SITE = 'http://localhost:5173'
const ROOT = path.resolve(import.meta.dirname, '..')
const SUPABASE_CLI = path.join(ROOT, 'node_modules', 'supabase', 'dist', 'supabase.js')
const WRANGLER = 'wrangler@4.176.0'
const FUNCTIONS = ['project-pdf', 'project-photo', 'rdo-pdf', 'report-pdf', 'data-export', 'email-dispatch']
// Como as migrações deixam os buckets (c01b, m04b, c04): privado, limite em bytes e tipos aceitos.
const BUCKETS = {
  'org-exports': { limit: 104857600, mime: ['application/zip'] },
  'org-files': { limit: 15728640, mime: ['application/pdf', 'image/jpeg', 'image/webp'] },
}
const VAULT_KEY = 'obra360_service_key'
// Nomes que nunca vão para a tela nem para processos que não precisam deles.
const SECRET_NAMES = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD', 'PDF_CLOUDFLARE_API_TOKEN',
  'DEPLOY_CLOUDFLARE_API_TOKEN', 'RESEND_API_KEY', 'CLOUDFLARE_API_TOKEN']

class StepError extends Error {}
/** Porta ocupada por qualquer programa (não só HTTP); 1 s sem resposta conta como livre. */
const portBusy = (port) => new Promise((resolve) => {
  const s = net.connect(Number(port), '127.0.0.1')
  s.setTimeout(1000)
  s.once('connect', () => { s.destroy(); resolve(true) })
  s.once('timeout', () => { s.destroy(); resolve(false) })
  s.once('error', () => resolve(false))
})
const fail = (message) => { throw new StepError(message) }

// ---------------------------------------------------------------- variáveis

const ENV_FILE = path.join(ROOT, '.env.deploy')
/** Lê .env.deploy (NOME=valor por linha). O ambiente vence o arquivo. Não imprime nada. */
function loadEnv() {
  const env = {}
  if (fs.existsSync(ENV_FILE)) {
    for (const raw of fs.readFileSync(ENV_FILE, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
      const line = raw.trim()
      if (!line || line.startsWith('#')) continue
      const i = line.indexOf('=')
      if (i < 1) continue
      let value = line.slice(i + 1).trim()
      const quoted = value.match(/^(['"])(.*)\1$/)
      // Sem aspas, " #" começa um comentário na mesma linha; um # colado ao valor (senha) continua fazendo parte dele.
      value = quoted ? quoted[2] : value.replace(/\s+#.*$/, '')
      env[line.slice(0, i).trim()] = value
    }
  }
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && v !== '') env[k] = v
  return env
}
const E = loadEnv()
const need = (...names) => {
  const missing = names.filter((n) => !E[n])
  if (!missing.length) return
  // O Bloco de Notas costuma salvar como .env.deploy.txt, com a extensão escondida.
  const txt = ['.env.deploy.txt', 'env.deploy', '.env.deploy.example.txt'].find((f) => fs.existsSync(path.join(ROOT, f)))
  const where = fs.existsSync(ENV_FILE) ? `no arquivo ${ENV_FILE}` : `procurei o arquivo ${ENV_FILE} e ele não existe`
  fail(`faltam variáveis: ${missing.join(', ')} (${where}; modelo em .env.deploy.example).`
    + (txt ? `\n      Achei ${path.join(ROOT, txt)}: renomeie para .env.deploy (exatamente esse nome, sem .txt).` : ''))
}
// SUPABASE_PROJECT_ID herdado venceria o projeto ligado na CLI: o alvo é sempre o id confirmado no passo 2.
const DROP_FROM_CHILDREN = new Set([...SECRET_NAMES, 'SUPABASE_PROJECT_ID'])
/** Ambiente para processos filhos, sem os segredos; `extra` acrescenta só o que aquele processo precisa. */
function childEnv(extra = {}) {
  // No Windows o nome da variável não diferencia maiúsculas: compara em maiúsculas.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !DROP_FROM_CHILDREN.has(k.toUpperCase())))
  return { ...env, ...extra }
}
/** Troca qualquer valor secreto conhecido por [oculto]. Tudo o que vai para a tela passa por aqui, antes de recortar. */
function redact(text) {
  let out = String(text ?? '').replace(/\r\n/g, '\n')
  // Valores do maior para o menor, para um segredo contido em outro não deixar sobra; cada linha de um valor
  // multilinha também é ocultada. Abaixo de 4 caracteres a troca embaralharia a saída toda (senha do banco tem mais).
  // Também as formas em que um valor costuma reaparecer em erros: URL (senha na connection string), JSON e base64.
  const values = SECRET_NAMES.flatMap((n) => [E[n], ...(E[n] ?? '').replace(/\r\n/g, '\n').split('\n')])
    .map((v) => v?.trim()).filter((v) => v?.length >= 4)
    .flatMap((v) => [v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1), Buffer.from(v).toString('base64')])
    .sort((a, b) => b.length - a.length)
  for (const v of values) out = out.split(v).join('[oculto]')
  return out.replace(/\b(sb_secret_|sbp_)[\w-]+/g, '$1[oculto]').replace(/eyJ[\w-]+\.eyJ[\w-]+\.[\w-]+/g, '[jwt oculto]')
}

// ---------------------------------------------------------------- processos

const indent = (text) => redact(text).trim().split('\n').map((l) => `      ${l}`).join('\n')
const tail = (r) => indent(redact(`${r.stderr ?? ''}\n${r.stdout ?? ''}`).trim().split('\n').slice(-12).join('\n'))

/** Roda um comando sem shell e sem ecoar a saída; devolve stdout. Erro: código e as últimas linhas da saída. */
function run(cmd, args, { env = childEnv(), show = false } = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'] })
  if (r.error) fail(`${path.basename(cmd)}: ${redact(r.error.message)}`)
  if (show && r.stdout.trim()) console.log(indent(r.stdout))
  if (r.status !== 0) fail(`comando terminou com código ${r.status}: ${[path.basename(cmd), ...args.slice(0, 3)].join(' ')}\n${tail(r)}`)
  return r.stdout
}
const supaEnv = () => childEnv(ENSAIO ? {} : {
  SUPABASE_ACCESS_TOKEN: E.SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD: E.SUPABASE_DB_PASSWORD })
const supabase = (args, opts = {}) => run(process.execPath, [SUPABASE_CLI, ...args], { env: supaEnv(), ...opts })
// CLI 3.x: sem --remote, `db push` e `db query` miram o banco local mesmo depois do link (supabase db push --help).
const REMOTE = () => `--remote=${E.SUPABASE_PROJECT_REF}`

/** SQL no banco (local no ensaio, o projeto ligado no deploy). Sem segredo no texto. Devolve as linhas. */
function sql(text, { write = false } = {}) {
  const args = ['db', 'query', '--output-format', 'json', text]
  if (!ENSAIO) args.splice(2, 0, REMOTE(), ...(write ? ['--yes'] : ['--read-only']))
  return rowsOf(supabase(args))
}
function rowsOf(out) {
  const start = out.search(/[[{]/)
  if (start < 0) return []
  const data = JSON.parse(out.slice(start))
  if (Array.isArray(data)) return data
  for (const key of ['rows', 'result', 'data']) if (Array.isArray(data?.[key])) return data[key]
  return []
}
const yes = (v) => v === true || v === 't' || v === 'true'

// ---------------------------------------------------------------- APIs

// Management API da Supabase (referência consultada em 20/12/2026):
// https://supabase.com/docs/reference/api/v1-get-auth-service-config (mailer_autoconfirm, site_url, uri_allow_list,
// password_min_length), https://supabase.com/docs/reference/api/v1-update-auth-service-config e
// https://supabase.com/docs/reference/api/v1-bulk-create-secrets (array de { name, value }).
async function managementApi(method, route, body) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${E.SUPABASE_PROJECT_REF}${route}`, {
    method,
    headers: { Authorization: `Bearer ${E.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  })
  // A resposta de erro da API não traz valor de segredo; o corpo é cortado mesmo assim.
  if (!res.ok) fail(`API da Supabase ${method} ${route}: HTTP ${res.status} ${redact(await res.text()).slice(0, 200)}`)
  const text = await res.text()
  return text ? JSON.parse(text) : null
}

async function http(url, init = {}) {
  try {
    return await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000), ...init })
  } catch (err) {
    return fail(`${init.method ?? 'GET'} ${url}: ${err.cause?.code ?? err.message}`)
  }
}

// ---------------------------------------------------------------- contexto e passos

const ctx = {
  partMb: null, // DATA_EXPORT_MAX_PART_MB já validado; null = sem limite próprio
  supabaseUrl: '', // URL pública da API (build, CSP e checagem)
  functionsFromDb: '', // URL das funções vista de dentro do banco (agendamentos)
  publishableKey: '',
  siteUrl: '',
  email: false,
  startedSupabase: false,
  authNotes: [],
}
const steps = []
/** kind: 'confere' só lê e vem antes de toda gravação; 'grava' muda banco, serviço ou site; 'depois' só lê o que foi gravado. */
const step = (kind, name, fn) => steps.push({ kind, name, fn })

/** Lê uma linha digitada mesmo sem TTY (no Git Bash o Node não vê um terminal, mas recebe o que for digitado). */
function ask(text) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false })
    let answered = false
    rl.on('close', () => { if (!answered) resolve(null) })
    process.stdout.write(`${text}\n      (Se nada acontecer depois do Enter, feche com Ctrl+C e rode o mesmo comando no PowerShell.)\n      > `)
    rl.once('line', (line) => { answered = true; rl.close(); resolve(line.trim()) })
  })
}

/** Só a chave pública pode ir ao site: sb_publishable_ ou a antiga, um JWT com role anon. */
function isServerKey(key) {
  if (key.startsWith('sb_secret_')) return true
  if (!key.startsWith('eyJ')) return false
  try {
    return JSON.parse(Buffer.from(key.split('.')[1] ?? '', 'base64url').toString('utf8'))?.role !== 'anon'
  } catch {
    return true
  }
}

/** Endereço gratuito do Worker: https://<nome no wrangler.jsonc>.<subdomínio da conta>.workers.dev */
async function workersDevUrl() {
  const token = E.DEPLOY_CLOUDFLARE_API_TOKEN
  if (!token) fail('SITE_URL vazio. Sem domínio, preencha SITE_URL com https://obra360-web.SEUSUBDOMINIO.workers.dev, em que'
    + ' SEUSUBDOMINIO é o escolhido em Cloudflare > Workers & Pages > Your subdomain (obra360-web é fixo; o Worker só'
    + ' aparece no painel depois do primeiro deploy).\n      Ou preencha DEPLOY_CLOUDFLARE_API_TOKEN para o script descobrir o subdomínio.')
  // https://developers.cloudflare.com/api/resources/workers/subresources/subdomains/methods/get/
  const res = await http(`https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/workers/subdomain`,
    { headers: { Authorization: `Bearer ${token}` } })
  const sub = res.ok ? (await res.json())?.result?.subdomain : null
  if (!sub) fail(`não foi possível ler o subdomínio workers.dev da conta (HTTP ${res.status}); preencha SITE_URL.`)
  return `https://${workerName()}.${sub}.workers.dev`
}

/** Token de deploy só se informado; sem ele vale o `wrangler login` deste computador (roteiro seção 0). */
const wranglerEnv = () => childEnv({ CLOUDFLARE_ACCOUNT_ID: E.CLOUDFLARE_ACCOUNT_ID,
  ...(E.DEPLOY_CLOUDFLARE_API_TOKEN ? { CLOUDFLARE_API_TOKEN: E.DEPLOY_CLOUDFLARE_API_TOKEN } : {}) })

/** Nome do Worker no wrangler.jsonc (obra360-web). */
function workerName() {
  const name = fs.readFileSync(path.join(ROOT, 'wrangler.jsonc'), 'utf8').match(/"name"\s*:\s*"([\w-]+)"/)?.[1]
  return name ?? fail('wrangler.jsonc sem "name".')
}

function installDependencies() {
  console.log('      instalando as dependências do projeto (npm ci; pode levar alguns minutos)')
  // Comando fixo, sem valor vindo de fora: o shell só serve para achar o npm no Windows.
  const r = spawnSync('npm ci', { cwd: ROOT, env: childEnv(), shell: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (r.status !== 0 || !fs.existsSync(SUPABASE_CLI)) fail(`npm ci terminou com código ${r.status}\n${tail(r)}`)
}

step('confere', 'Conferir ferramentas e variáveis', async () => {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 22 || (major === 22 && minor < 19)) {
    fail(`Node ${process.versions.node} é antigo: instale a versão LTS (22.19 ou mais nova) em https://nodejs.org, feche e abra o terminal e rode de novo.`)
  }
  if (ENSAIO) {
    if (!fs.existsSync(SUPABASE_CLI)) installDependencies()
    const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { stdio: 'ignore' })
    if (docker.error || docker.status !== 0) {
      fail(docker.error?.code === 'ENOENT'
        ? 'Docker não encontrado: instale o Docker Desktop (https://www.docker.com/products/docker-desktop/), abra-o e rode de novo.'
        : 'O Docker não está respondendo: abra o Docker Desktop, espere aparecer "Engine running" e rode de novo.')
    }
    // Antes de mexer em banco e build: a porta do app precisa estar livre no fim.
    const port = new URL(LOCAL_SITE).port
    if (await portBusy(port)) {
      fail(`a porta ${port} já está em uso (outro ensaio ou npm run dev?): feche-o e rode de novo.`)
    }
    return
  }
  // O site e as funções saem desta pasta: fora da main (ou atrás dela) publicaria código que não está aprovado.
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: ROOT, env: childEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    if (r.error || r.status !== 0) fail(`git ${args[0]} falhou: o deploy precisa de uma cópia do repositório com git.\n${tail(r)}`)
    return r.stdout.trim()
  }
  git('fetch', '--quiet', 'origin', 'main')
  const [behind, ahead] = git('rev-list', '--left-right', '--count', 'origin/main...HEAD').split(/\s+/).map(Number)
  const branchIssue = mainProblem({ branch: git('rev-parse', '--abbrev-ref', 'HEAD'), behind, ahead,
    dirty: !!git('status', '--porcelain', '--untracked-files=no') })
  if (branchIssue) fail(branchIssue)
  // --untracked-files=no acima não vê arquivo novo: uma migração não commitada seria aplicada pelo db push.
  const untracked = untrackedProblem(git('status', '--porcelain', '--untracked-files=all', '--', ...PUBLISHED_PATHS))
  if (untracked) fail(untracked)
  // Só publica commit com as verificações verdes no GitHub. Sem `gh`, a pessoa confirma que conferiu.
  const sha = git('rev-parse', 'HEAD')
  const gh = spawnSync('gh', ['api', `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`, '--jq', '.check_runs | map({name, status, conclusion})'],
    { cwd: ROOT, env: childEnv(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  if (gh.error?.code === 'ENOENT') {
    console.log('      AVISO: o `gh` (GitHub CLI) não está instalado: não consegui conferir as verificações do commit.')
    const typed = await ask('      Confirme que o commit está verde na aba Actions do GitHub: digite VERDE e tecle Enter.')
    if (typed === null) {
      fail('não consegui ler a confirmação e o `gh` não está instalado. Duas saídas: instale o GitHub CLI (https://cli.github.com)'
        + ', rode `gh auth login` e rode de novo; ou rode este comando no PowerShell, que aceita digitar. Nada foi alterado.')
    }
    if (typed !== 'VERDE') fail('verificações do commit não confirmadas; nada foi alterado.')
  } else {
    let runs = null
    try { runs = gh.status === 0 ? JSON.parse(gh.stdout) : null } catch { /* cai na falha abaixo */ }
    if (!runs) fail(`o \`gh\` não leu as verificações do commit (rode \`gh auth login\`).\n${tail(gh)}`)
    const ci = ciProblem(runs)
    if (ci) fail(ci)
  }
  try { ctx.partMb = partMb(E.DATA_EXPORT_MAX_PART_MB) } catch (err) { fail(err.message) }
  need('SUPABASE_PROJECT_REF', 'SUPABASE_ACCESS_TOKEN', 'SUPABASE_DB_PASSWORD', 'VITE_SUPABASE_ANON_KEY',
    'VITE_APP_NAME', 'CLOUDFLARE_ACCOUNT_ID', 'PDF_CLOUDFLARE_API_TOKEN')
  if (!/^[a-z]{20}$/.test(E.SUPABASE_PROJECT_REF)) fail('SUPABASE_PROJECT_REF precisa ser o id de 20 letras do projeto.')
  if (E.SITE_URL) {
    const site = URL.canParse(E.SITE_URL) ? new URL(E.SITE_URL) : null
    if (site?.protocol !== 'https:' || site.origin !== E.SITE_URL) fail('SITE_URL precisa ser só a origem https, sem barra no fim.')
  }
  if (isServerKey(E.VITE_SUPABASE_ANON_KEY)) fail('VITE_SUPABASE_ANON_KEY recebeu a chave de servidor: use a pública.')
  // O endereço vem antes de tudo: segredos e autenticação são gravados antes de publicar funções e site (roteiro).
  ctx.siteUrl = E.SITE_URL || await workersDevUrl()
  console.log(`      endereço do site: ${ctx.siteUrl}`)
  ctx.supabaseUrl = `https://${E.SUPABASE_PROJECT_REF}.supabase.co`
  ctx.functionsFromDb = ctx.supabaseUrl
  ctx.publishableKey = E.VITE_SUPABASE_ANON_KEY
  // A chave pública de outro projeto (ex.: homologação) gera um site que abre e não acessa nada: confere antes de gravar.
  const keyCheck = await http(`${ctx.supabaseUrl}/auth/v1/settings`, { headers: { apikey: ctx.publishableKey } })
  if (keyCheck.status === 401 || keyCheck.status === 403) {
    fail(`VITE_SUPABASE_ANON_KEY não é aceita pelo projeto ${E.SUPABASE_PROJECT_REF}: copie a chave pública deste projeto`
      + ' (Settings > API Keys).')
  }
  if (!keyCheck.ok) fail(`não consegui conferir a chave pública no projeto ${E.SUPABASE_PROJECT_REF} (HTTP ${keyCheck.status}).`)
  ctx.email = !!E.RESEND_API_KEY
  if (ctx.email) need('EMAIL_FROM_ADDRESS')
  // Sempre, e só depois de conferir a main: node_modules de antes de um `git pull` publicaria dependências antigas.
  installDependencies()
})

step('confere', ENSAIO ? 'Subir o Supabase local' : 'Confirmar o projeto de destino', async () => {
  if (ENSAIO) {
    const running = spawnSync(process.execPath, [SUPABASE_CLI, 'status'], { cwd: ROOT, env: childEnv(), stdio: 'ignore' }).status === 0
    // Antes de gravar qualquer coisa, inclusive o .env abaixo: a pilha no ar pode ser de outra sessão.
    const stack = runningStackProblem({ running, reuse: REUSE_STACK })
    if (stack?.stop) fail(stack.stop)
    if (stack?.warn) console.log(`      ${stack.warn}`)
    // As funções locais leem as origens de supabase/functions/.env (ignorado pelo git) ao subir, como no CI.
    // Só origens, nenhum segredo; outras linhas do arquivo ficam como estão.
    const envFile = path.join(ROOT, 'supabase', 'functions', '.env')
    // Normaliza CRLF: só regrava (e exige reiniciar) quando o conteúdo muda de fato.
    const before = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8').replace(/\r\n/g, '\n') : ''
    const origins = ['PROJECT_PDF_ALLOWED_ORIGIN', 'PROJECT_PHOTO_ALLOWED_ORIGIN', 'DATA_EXPORT_ALLOWED_ORIGIN']
    const kept = before.split(/\r?\n/).filter((l) => l.trim() && !origins.some((n) => l.startsWith(`${n}=`)))
    const after = [...kept, ...origins.map((n) => `${n}=${LOCAL_SITE}`)].join('\n') + '\n'
    if (after !== before) {
      // A pilha no ar só lê o .env ao subir: gravar agora não adiantaria.
      if (running) {
        fail('as origens de supabase/functions/.env precisam mudar, e o Supabase local no ar só lê o arquivo ao subir.'
          + ' Nada foi gravado. Se a pilha é do seu ensaio, pare-a com `npx supabase stop` nesta pasta e rode de novo'
          + ' sem --usar-supabase-no-ar; se não é, não pare a pilha de outra sessão.')
      }
      fs.writeFileSync(envFile, after)
    }
    if (!running) {
      console.log('      subindo o Supabase local (na primeira vez baixa as imagens do Docker; pode levar alguns minutos)')
      supabase(['start'])
      ctx.startedSupabase = true
    }
    const vars = Object.fromEntries(supabase(['status', '-o', 'env']).split(/\r?\n/)
      .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
    ctx.supabaseUrl = vars.API_URL
    ctx.publishableKey = vars.PUBLISHABLE_KEY || vars.ANON_KEY
    ctx.localSecretKey = vars.SECRET_KEY || vars.SERVICE_ROLE_KEY
    // O banco roda num contêiner: chega às funções pelo gateway da rede do Docker, não pelo 127.0.0.1.
    ctx.functionsFromDb = E.DEPLOY_FUNCOES_URL_BANCO || 'http://kong:8000'
    ctx.mailpitUrl = vars.MAILPIT_URL || vars.INBUCKET_URL
    ctx.siteUrl = LOCAL_SITE
    if (!ctx.supabaseUrl || !ctx.publishableKey || !ctx.localSecretKey) fail('`supabase status` não trouxe URL e chaves locais.')
    return
  }
  console.log(`      Supabase: projeto ${E.SUPABASE_PROJECT_REF}`)
  // Homologação e produção na mesma conta publicam no mesmo Worker: o destino do site também precisa ser conferido.
  console.log(`      Cloudflare: conta ${E.CLOUDFLARE_ACCOUNT_ID}  ·  Worker ${workerName()}  ·  site ${ctx.siteUrl}`)
  // O Worker é um só por conta: se o site já publicado usa outro Supabase, este deploy o trocaria. Vale mesmo com
  // DEPLOY_CONFIRMAR; sem site no ar (ainda não publicado, sem resposta), não há o que trocar.
  const live = await fetch(`${ctx.siteUrl}/`, { redirect: 'manual', signal: AbortSignal.timeout(15_000) }).catch(() => null)
  const other = otherSupabaseOrigin(live?.headers.get('content-security-policy'), ctx.supabaseUrl)
  if (other) {
    console.log(`      ATENÇÃO: ${ctx.siteUrl} já usa o Supabase ${other}; este deploy o trocaria por ${ctx.supabaseUrl}.`
      + ' Se isso é homologação e produção na mesma conta Cloudflare, pare: use uma conta Cloudflare por ambiente (roteiro, "Um site, um banco").')
    const typed = await ask('      Para publicar por cima mesmo assim, digite TROCAR e tecle Enter.')
    if (typed !== 'TROCAR') fail('o site publicado usa outro Supabase e a troca não foi confirmada; nada foi alterado.')
  }
  // Automática só com os dois destinos: o mesmo projeto numa conta Cloudflare trocada também pergunta.
  if (autoConfirmed(E.DEPLOY_CONFIRMAR, E.SUPABASE_PROJECT_REF, E.CLOUDFLARE_ACCOUNT_ID)) return
  if (E.DEPLOY_CONFIRMAR) console.log('      DEPLOY_CONFIRMAR não confere com os destinos acima: confirme digitando.')
  const typed = await ask('      Confira os destinos acima. Digite o código do projeto Supabase (20 letras) e tecle Enter.')
  if (typed === null) {
    fail('não consegui ler a confirmação digitada. Rode o comando no PowerShell, ou ponha no .env.deploy a linha'
      + `\n      DEPLOY_CONFIRMAR=${confirmationCode(E.SUPABASE_PROJECT_REF, E.CLOUDFLARE_ACCOUNT_ID)} (projeto Supabase e conta Cloudflare) e rode de novo.`)
  }
  if (typed !== E.SUPABASE_PROJECT_REF) fail('o código digitado não confere; nada foi alterado.')
})

if (!ENSAIO) step('confere', 'Ligar ao projeto Supabase', () => { supabase(['link', '--project-ref', E.SUPABASE_PROJECT_REF]) })

// Backup é a única volta atrás de uma migração que dá errado: com migrações já aplicadas, exige o arquivo da cópia. Projeto novo e vazio não precisa.
if (!ENSAIO) step('confere', 'Confirmar o backup do banco', async () => {
  const [table] = sql("select to_regclass('supabase_migrations.schema_migrations') is not null as existe")
  const applied = yes(table?.existe)
    ? Number(sql('select count(*)::int as n from supabase_migrations.schema_migrations')[0]?.n ?? 0) : 0
  if (!applied) { console.log('      projeto sem migrações aplicadas: backup não exigido.'); return }
  console.log(`      O projeto já tem ${applied} migrações aplicadas: o backup tem de estar feito (roteiro seção 5).`)
  // Prazo curto: um arquivo de cópia feito antes de migrações novas não vale. Fora da pasta do projeto (repositório público).
  const given = String(E.DEPLOY_BACKUP_ARQUIVO ?? '').trim()
    || await ask('      Digite o caminho do arquivo da cópia do banco (feita há menos de 60 minutos, fora da pasta do projeto) e tecle Enter.')
  if (!given) {
    fail('sem caminho do arquivo de backup. Rode no PowerShell, ou ponha no .env.deploy a linha DEPLOY_BACKUP_ARQUIVO=<caminho>'
      + ' e rode de novo.')
  }
  const file = path.resolve(given.replace(/^"(.*)"$/, '$1'))
  const real = (p) => { try { return fs.realpathSync(p) } catch { return p } }
  const problem = backupProblem({ file: real(file), root: real(ROOT), stat: fs.existsSync(file) ? fs.statSync(file) : null })
  if (problem) fail(`${problem} Nada foi alterado.`)
})

step('confere', 'Montar o site', () => {
  const env = childEnv({ VITE_SUPABASE_URL: ctx.supabaseUrl, VITE_SUPABASE_ANON_KEY: ctx.publishableKey,
    VITE_APP_NAME: E.VITE_APP_NAME || 'Obra360 DEMONSTRATIVO', VITE_PRIVACY_CONTACT_EMAIL: E.VITE_PRIVACY_CONTACT_EMAIL ?? '' })
  run(process.execPath, [path.join(ROOT, 'node_modules', 'vue-tsc', 'bin', 'vue-tsc.js'), '-b'], { env })
  run(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { env })
  const headers = fs.readFileSync(path.join(ROOT, 'dist', '_headers'), 'utf8')
  if (headers.includes('{{')) fail('dist/_headers ficou com marcador sem valor.')
  if (!headers.includes(new URL(ctx.supabaseUrl).origin)) fail('dist/_headers não traz a origem do Supabase de destino.')
})

if (!ENSAIO) {
  // Antes de trocar autenticação e CORS: se o wrangler não tiver acesso à conta, o site antigo seguiria no ar com eles trocados.
  step('confere', 'Conferir o acesso do wrangler à conta da Cloudflare', async () => {
    const r = spawnSync(`npx --yes ${WRANGLER} whoami`, { cwd: ROOT, env: wranglerEnv(), shell: true, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'] })
    if (r.status !== 0) {
      fail(`o wrangler não está autenticado: rode \`npx ${WRANGLER} login\` (ou preencha DEPLOY_CLOUDFLARE_API_TOKEN) e rode`
        + ` de novo.\n${tail(r)}`)
    }
    if (`${r.stdout}`.includes(E.CLOUDFLARE_ACCOUNT_ID)) return
    // Token restrito pode não listar contas: prova o acesso lendo os Workers da conta, antes da primeira escrita.
    // https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/list/
    const token = E.DEPLOY_CLOUDFLARE_API_TOKEN
    const res = token ? await http(`https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/workers/scripts`,
      { headers: { Authorization: `Bearer ${token}` } }) : null
    if (!res?.ok) {
      fail(`o wrangler não listou a conta ${E.CLOUDFLARE_ACCOUNT_ID}`
        + (res ? ` e a leitura dos Workers dela foi recusada (HTTP ${res.status})` : ' (login sem DEPLOY_CLOUDFLARE_API_TOKEN)')
        + ': confira CLOUDFLARE_ACCOUNT_ID e o acesso do login ou do token a ela. Nada foi alterado.')
    }
  })

  // Não usa `supabase config push`: o config local tem a confirmação de e-mail desligada (roteiro, "Autenticação").
  step('confere', 'Conferir a autenticação', async () => {
    const auth = await managementApi('GET', '/config/auth')
    if (auth.mailer_autoconfirm !== false) {
      fail(auth.mailer_autoconfirm === true
        ? '"Confirm email" está desligada: ligue em Authentication > Sign In / Providers > Email e rode de novo.'
        : 'a API não informou mailer_autoconfirm: confira "Confirm email" no painel antes de seguir.')
    }
    const otp = otpProblem(auth)
    if (otp) fail(otp)
    // Convite cria a conta no primeiro acesso: com o cadastro desligado, o convidado novo não entra.
    if (auth.disable_signup !== false) {
      fail('"Allow new users to sign up" está desligada: ligue em Authentication > Sign In / Providers > Email e rode de novo.')
    }
    const chars = String(auth.password_required_characters ?? '')
    if (!(Number(auth.password_min_length) >= 8) || !chars.includes('abcdefghijklmnopqrstuvwxyz') || !chars.includes('0123456789')) {
      fail('a senha precisa ter no mínimo 8 caracteres e exigir letras e números (roteiro seção 0, "Autenticação"):'
        + ' ajuste em Authentication > Sign In / Providers > Email e rode de novo.')
    }
    // A API de dados só expõe `public`: outro schema (ex.: graphql_public) abre caminho que o app não usa. Só lê, não altera.
    const schemas = exposedSchemasProblem((await managementApi('GET', '/postgrest'))?.db_schema)
    if (schemas) fail(schemas)
    // SMTP e modelos: só nomes vão para a tela, nunca o servidor, o usuário, a senha nem o remetente.
    const mail = emailProblems(auth, fs.readFileSync(path.join(ROOT, 'supabase', 'templates', 'acesso.html'), 'utf8'))
    if (mail.errors.length) fail(`e-mail de acesso: ${mail.errors.join(' ')} Ajuste em Authentication > Emails e rode de novo.`)
    for (const note of mail.warnings) console.log(`      AVISO: ${note}`)
    for (const note of ctx.authNotes) console.log(`      AVISO: ${note}`)
  })

  // Domínio próprio: confere, antes de gravar autenticação e CORS, que ele já responde pela Cloudflare. A ligação ao
  // Worker obra360-web em si só se confirma na checagem de saúde, depois de publicar.
  if (E.SITE_URL && !E.SITE_URL.endsWith('.workers.dev')) {
    step('confere', 'Conferir que o domínio responde pela Cloudflare', async () => {
      const hint = `\n      Ligue ${E.SITE_URL} ao Worker obra360-web (Cloudflare > Workers & Pages > obra360-web > Domains & Routes)`
        + ' e espere o DNS propagar antes de rodar de novo.'
      // Com o token o script descobre o *.workers.dev sozinho; sem ele, a pessoa copia o endereço do painel.
      const firstTime = E.DEPLOY_CLOUDFLARE_API_TOKEN
        ? '\n      Na 1ª vez use o *.workers.dev (deixe SITE_URL vazio); depois ligue o domínio no painel e rode de novo.'
        : '\n      Na 1ª vez, ponha em SITE_URL o endereço *.workers.dev que o painel da Cloudflare mostra; depois ligue o domínio'
          + ' no painel e rode de novo.'
      // O Worker só passa a existir na 1ª publicação: sem ele, o domínio não tem a que se ligar.
      // https://developers.cloudflare.com/api/resources/workers/subresources/scripts/methods/list/
      if (E.DEPLOY_CLOUDFLARE_API_TOKEN) {
        const res = await http(`https://api.cloudflare.com/client/v4/accounts/${E.CLOUDFLARE_ACCOUNT_ID}/workers/scripts`,
          { headers: { Authorization: `Bearer ${E.DEPLOY_CLOUDFLARE_API_TOKEN}` } })
        const scripts = res.ok ? (await res.json())?.result : null
        if (Array.isArray(scripts) && !scripts.some((w) => w?.id === workerName())) {
          fail(`o Worker ${workerName()} ainda não existe na conta.${firstTime}`)
        }
      }
      const res = await fetch(`${E.SITE_URL}/`, { redirect: 'manual', signal: AbortSignal.timeout(30_000) })
        .catch((err) => fail(`${E.SITE_URL} não respondeu (${err.cause?.code ?? err.message}).${hint}${firstTime}`))
      if (res.headers.get('server') !== 'cloudflare') fail(`${E.SITE_URL} não é servido pela Cloudflare.${hint}${firstTime}`)
    })
  }

  // Só lê. Sem o Vault ligado o esquema nem existe: a mesma instrução serve para os dois casos.
  step('confere', 'Conferir a chave do agendador no Vault', () => {
    const howTo = `o Vault não tem o segredo ${VAULT_KEY}. No painel, ligue supabase_vault (Database > Extensions); no Vault`
      + ' (Integrations > Vault), crie-o com a secret key do projeto (Settings > API Keys) e rode de novo. Não cole a chave'
      + ' no SQL Editor (roteiro seção 4).'
    const [table] = sql("select to_regclass('vault.secrets') is not null as existe")
    if (!yes(table?.existe)) fail(howTo)
    const [row] = sql(`select count(*)::int as n from vault.secrets where name = '${VAULT_KEY}'`)
    if (!(Number(row?.n ?? 0) > 0)) fail(howTo)
  })

  // Só lê e só usa os nomes: um segredo de teste no projeto hospedado para o deploy antes de qualquer gravação.
  step('confere', 'Conferir os segredos das funções', async () => {
    const problem = forbiddenSecretsProblem((await managementApi('GET', '/secrets')).map((s) => s.name))
    if (problem) fail(problem)
  })
}

step('grava', 'Habilitar extensões (pg_cron, pg_net, Vault)', () => {
  const have = () => new Set(sql("select extname from pg_extension where extname in ('pg_cron', 'pg_net', 'supabase_vault')")
    .map((r) => r.extname))
  if (have().size < 3) {
    try {
      sql(`create extension if not exists pg_net with schema extensions;
           create extension if not exists pg_cron with schema pg_catalog;
           create extension if not exists supabase_vault with schema vault;`, { write: true })
    } catch (err) {
      fail(`${err.message}\n      Habilite pg_cron, pg_net e Vault no painel (Database > Extensions) e rode de novo.`)
    }
  }
  const missing = ['pg_cron', 'pg_net', 'supabase_vault'].filter((e) => !have().has(e))
  if (missing.length) fail(`extensões ausentes: ${missing.join(', ')}. Habilite no painel (Database > Extensions).`)
})

step('grava', 'Aplicar as migrações', () => {
  if (ENSAIO) { supabase(['migration', 'up'], { show: true }); return }
  supabase(['db', 'push', REMOTE(), '--dry-run'], { show: true })
  supabase(['db', 'push', REMOTE(), '--yes'], { show: true })
})

step('depois', 'Conferir buckets, acessos da Data API e gatilho de senha', () => {
  const buckets = sql('select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id')
  for (const [id, want] of Object.entries(BUCKETS)) {
    const b = buckets.find((r) => r.id === id)
    if (!b) fail(`bucket ${id} não existe depois das migrações.`)
    if (yes(b.public)) fail(`bucket ${id} está público.`)
    const mime = (Array.isArray(b.allowed_mime_types) ? b.allowed_mime_types
      : String(b.allowed_mime_types ?? '').replace(/[{}"]/g, '').split(',')).filter(Boolean).sort()
    if (Number(b.file_size_limit) !== want.limit || mime.join() !== [...want.mime].sort().join()) {
      fail(`bucket ${id} com limite ${b.file_size_limit} ou tipos ${mime.join(' ')} diferentes das migrações.`)
    }
  }
  const [grants] = sql(`select has_column_privilege('authenticated', 'public.organizations', 'name', 'SELECT') as empresas,
    has_column_privilege('authenticated', 'public.organization_members', 'role', 'SELECT') as membros,
    has_column_privilege('authenticated', 'public.profiles', 'full_name', 'SELECT') as perfis,
    has_column_privilege('service_role', 'public.attachments', 'storage_key', 'SELECT') as anexos,
    has_column_privilege('service_role', 'public.data_exports', 'parts', 'SELECT') as exportacoes,
    has_column_privilege('service_role', 'public.document_versions', 'attachment_id', 'SELECT') as documentos,
    has_column_privilege('service_role', 'public.documents', 'published_version_id', 'SELECT') as publicacao`)
  const denied = Object.entries(grants ?? {}).filter(([, v]) => !yes(v)).map(([k]) => k)
  if (!grants || denied.length) fail(`acesso da Data API faltando: ${denied.join(', ') || 'consulta vazia'}. Chame quem mantém o código.`)
  const [trigger] = sql("select tgenabled from pg_trigger where tgname = 'drop_unused_password' and tgrelid = 'auth.users'::regclass")
  if (trigger?.tgenabled !== 'O') fail('gatilho drop_unused_password ausente ou desligado (roteiro seção 5).')
})


// Só no ensaio, depois das extensões: a chave é a de demonstração do Supabase local, não um segredo.
if (ENSAIO) step('grava', 'Gravar a chave de demonstração no Vault local', () => {
  const count = () => Number(sql(`select count(*)::int as n from vault.secrets where name = '${VAULT_KEY}'`)[0]?.n ?? 0)
  if (count() > 0) return
  sql(`select vault.create_secret('${ctx.localSecretKey.replace(/'/g, "''")}', '${VAULT_KEY}')`, { write: true })
  if (count() === 0) fail(`o Vault local não guardou o segredo ${VAULT_KEY}.`)
})

if (!ENSAIO) {
  // Só Site URL e Redirect URLs, calculados do endereço do site; o resto da autenticação não é tocado.
  step('grava', 'Apontar a autenticação para o site', async () => {
    const auth = await managementApi('GET', '/config/auth')
    const callback = `${ctx.siteUrl}/auth/callback`
    const allowed = String(auth.uri_allow_list ?? '').split(',').map((s) => s.trim()).filter(Boolean)
    const patch = {}
    if (auth.site_url !== ctx.siteUrl) patch.site_url = ctx.siteUrl
    // Acrescenta, não substitui: o endereço anterior continua aceito até alguém tirá-lo no painel.
    if (!allowed.includes(callback)) patch.uri_allow_list = [...allowed, callback].join(',')
    if (!Object.keys(patch).length) { console.log('      já estava apontada.'); return }
    // Só a origem do endereço antigo, e pelo filtro: a URL inteira poderia trazer um valor sensível na query.
    const before = URL.canParse(auth.site_url ?? '') ? new URL(auth.site_url).origin : '(vazio ou inválido)'
    if (patch.site_url) console.log(redact(`      Site URL: ${before} → ${ctx.siteUrl}`))
    if (patch.uri_allow_list) console.log(`      Redirect URLs: + ${callback}`)
    await managementApi('PATCH', '/config/auth', patch)
  })

  step('grava', 'Gravar os segredos das funções', async () => {
    const appName = E.APP_NAME || E.VITE_APP_NAME
    const secrets = {
      PROJECT_PDF_ALLOWED_ORIGIN: ctx.siteUrl,
      PROJECT_PHOTO_ALLOWED_ORIGIN: ctx.siteUrl,
      DATA_EXPORT_ALLOWED_ORIGIN: ctx.siteUrl,
      APP_NAME: appName,
      CLOUDFLARE_ACCOUNT_ID: E.CLOUDFLARE_ACCOUNT_ID,
      CLOUDFLARE_API_TOKEN: E.PDF_CLOUDFLARE_API_TOKEN,
      ...(ctx.partMb ? { DATA_EXPORT_MAX_PART_MB: ctx.partMb } : {}),
    }
    if (ctx.email) {
      Object.assign(secrets, { RESEND_API_KEY: E.RESEND_API_KEY, EMAIL_FROM_ADDRESS: E.EMAIL_FROM_ADDRESS,
        EMAIL_APP_URL: E.EMAIL_APP_URL || ctx.siteUrl, EMAIL_APP_NAME: E.EMAIL_APP_NAME || appName })
    }
    // Pela API, não pela linha de comando nem por arquivo: o valor não fica em histórico nem em disco.
    await managementApi('POST', '/secrets', Object.entries(secrets).map(([name, value]) => ({ name, value })))
    const names = new Set((await managementApi('GET', '/secrets')).map((s) => s.name))
    const missing = Object.keys(secrets).filter((n) => !names.has(n))
    if (missing.length) fail(`segredos não aparecem na lista: ${missing.join(', ')}`)
    console.log(`      ${Object.keys(secrets).length} segredos gravados (conferidos só pelos nomes).`)
    if (!ctx.partMb && names.has('DATA_EXPORT_MAX_PART_MB')) {
      const note = 'DATA_EXPORT_MAX_PART_MB continua gravada de uma rodada anterior, mas não foi informada agora: a exportação'
        + ' segue com o limite antigo. Para voltar ao padrão (45 MB), apague o segredo em Edge Functions > Secrets.'
      console.log(`      AVISO: ${note}`)
      ctx.authNotes.push(note)
    }
    if (!ctx.email && names.has('RESEND_API_KEY')) {
      const note = 'RESEND_API_KEY continua gravada de uma rodada anterior, mas não foi informada agora: o envio de e-mail'
        + ' não foi desligado. Para desligar, siga a seção 4b, "Desligar e religar".'
      console.log(`      AVISO: ${note}`)
      ctx.authNotes.push(note)
    }
  })

  // --yes: sem terminal, a CLI 3.x recusa mudança no projeto hospedado sem ele (supabase functions deploy --help).
  step('grava', 'Publicar as Edge Functions', () => {
    const done = []
    for (const fn of FUNCTIONS) {
      try {
        supabase(['functions', 'deploy', fn, REMOTE(), '--no-verify-jwt', '--use-api', '--yes'])
      } catch (err) {
        fail(`${err.message}\n      Funções já publicadas nesta rodada: ${done.join(', ') || 'nenhuma'}. Faltam: `
          + `${FUNCTIONS.slice(done.length).join(', ')}.`)
      }
      done.push(fn)
    }
  })
}

/** Cabeçalho decidido na execução do job: chave nova vai em apikey; a antiga (eyJ...), em Authorization. */
const AUTH_HEADER = `(select case when s like 'eyJ%' then jsonb_build_object('Authorization', 'Bearer ' || s)
    else jsonb_build_object('apikey', s) end
  from (select decrypted_secret as s from vault.decrypted_secrets where name = '${VAULT_KEY}') k)`
const httpJob = (fn, query, body, timeout) => `select net.http_post(
    url := '${ctx.functionsFromDb}/functions/v1/${fn}${query}',
    headers := ${AUTH_HEADER} || jsonb_build_object('Content-Type', 'application/json'),
    body := '${body}'::jsonb,
    timeout_milliseconds := ${timeout})`
function jobs() {
  const list = [
    ['obra360-weekly-progress-snapshots', '0 2 * * 1', 'select app.take_weekly_progress_snapshots()'],
    ['obra360-cleanup-project-pdf', '0 3 * * *', httpJob('project-pdf', '?action=cleanup', '{}', 120000)],
    ['obra360-cleanup-project-photo', '10 3 * * *', httpJob('project-photo', '?action=cleanup', '{}', 120000)],
    ['obra360-cleanup-data-export', '*/15 3-5 * * *', httpJob('data-export', '', '{"action":"cleanup"}', 60000)],
  ]
  // E-mail só com o Resend configurado; mesmo agendado, nada sai até `updates_enabled` (roteiro 4b, passo 8).
  if (ctx.email || ENSAIO) list.push(['obra360-email-dispatch', '*/5 * * * *', httpJob('email-dispatch', '', '{}', 100000)])
  return list
}

step('grava', 'Criar os agendamentos', () => {
  const list = jobs()
  const inList = list.map(([n]) => `'${n}'`).join(', ')
  // Antes de gravar: mesmo nome com outro dono vira um segundo job em vez de ser substituído. A RLS de cron.job pode
  // esconder jobs de outros donos; por isso o aviso no fim manda conferir também no painel.
  const twice = sql(`select jobname from cron.job where jobname in (${inList}) group by jobname having count(*) > 1`)
  if (twice.length) fail(`jobs duplicados: ${twice.map((r) => r.jobname).join(', ')}. Apague o que sobra em cron.job e rode de novo.`)
  // write: só lê, mas precisa rodar com o usuário que grava; no hospedado, --read-only usa outro e todo job pareceria alheio.
  const other = sql(`select jobname, username from cron.job where jobname in (${inList}) and username <> current_user`, { write: true })
  if (other.length) fail(`jobs de outro usuário do banco: ${other.map((r) => `${r.jobname} (${r.username})`).join(', ')}.`
    + ' Gravar criaria um segundo job: apague o antigo em Integrations > Cron e rode de novo.')
  // Pausado à mão (manutenção?): o script não religa por conta própria.
  const paused = sql(`select jobname from cron.job where jobname in (${inList}) and not active`)
  if (paused.length) fail(`jobs pausados: ${paused.map((r) => r.jobname).join(', ')}. Se a pausa acabou, religue em`
    + ' Integrations > Cron e rode de novo; se não, termine a manutenção antes do deploy.')
  if (!ENSAIO) console.log('      AVISO: jobs de outro usuário do banco não aparecem para o script; confira em Integrations > Cron'
    + ' que cada obra360-* aparece uma vez só.')
  // cron.schedule com o mesmo nome substitui o job: rodar de novo não duplica.
  sql(list.map(([name, cron, cmd]) => `select cron.schedule('${name}', '${cron}', $job$${cmd}$job$);`).join('\n'), { write: true })
  const rows = sql(`select jobname, active from cron.job where jobname in (${inList})`)
  const missing = list.map(([n]) => n).filter((n) => !rows.some((r) => r.jobname === n))
  if (missing.length) fail(`jobs não aparecem em cron.job: ${missing.join(', ')}`)
  const dup = list.map(([n]) => n).filter((n) => rows.filter((r) => r.jobname === n).length > 1)
  if (dup.length) fail(`jobs duplicados depois de gravar: ${dup.join(', ')}. Apague o que sobra em cron.job.`)
  const off = rows.filter((r) => !yes(r.active)).map((r) => r.jobname)
  if (off.length) fail(`jobs desligados: ${off.join(', ')}`)
  if (!ctx.email && !ENSAIO) {
    const left = sql("select count(*)::int as n from cron.job where jobname = 'obra360-email-dispatch'")[0]?.n
    if (Number(left) > 0) ctx.authNotes.push('o job obra360-email-dispatch continua agendado de uma rodada anterior, mas RESEND_API_KEY'
      + ' não foi informado agora: se os avisos estiverem ligados, e-mails continuam saindo. Para desligar, siga a seção 4b,'
      + ' "Desligar e religar".')
  }
  console.log(`      ${list.length} jobs: ${list.map(([n]) => n.replace('obra360-', '')).join(', ')}`)
})

/** Roda cada pedido pelo pg_net, como o agendador faria, e espera as respostas. */
async function runJobs(list) {
  if (!list.length) fail('nenhum agendamento para conferir: a lista de jobs do script não tem o esperado.')
  const ids = list.map(([name, , cmd]) => [name, Number(sql(`${cmd} as id`, { write: true })[0]?.id)])
  if (ids.some(([, id]) => !Number.isInteger(id))) fail('net.http_post não devolveu o número do pedido.')
  const pending = new Set(ids.map(([n]) => n))
  let failed = false
  let denied = false
  for (let i = 0; i < 60 && pending.size; i++) {
    await new Promise((r) => setTimeout(r, 2000))
    const rows = sql(`select id, status_code, error_msg, content::text as body from net._http_response where id in (${ids.map(([, id]) => id).join(',')})`)
    for (const row of rows) {
      const name = ids.find(([, id]) => id === Number(row.id))?.[0]
      if (!pending.delete(name)) continue
      // data-export: 502 com "pending" = sobrou item para a próxima execução (roteiro seção 4); "Falha na limpeza" é falha.
      // O resultado do SQL pode trazer o número como texto.
      const outcome = jobOutcome(name, row.status_code, row.body)
      const label = { ok: 'ok    ', partial: 'AVISO ', denied: 'FALHOU', fail: 'FALHOU' }[outcome]
      console.log(redact(`      ${label} ${name}: HTTP ${row.status_code ?? '-'}${row.error_msg ? ` ${row.error_msg}` : ''}`
        + { ok: '', partial: ' (a chave valeu; parte dos itens fica para a próxima execução)', denied: ' (a chave do Vault não foi aceita)',
          fail: '' }[outcome]))
      if (outcome === 'denied') denied = true
      else if (outcome === 'fail') failed = true
    }
  }
  if (pending.size) fail(`sem resposta em 2 min: ${[...pending].join(', ')}`)
  if (denied) fail('a chave do Vault foi recusada (401 ou 403, acima): recrie o segredo do Vault com a secret key atual do'
    + ' projeto (roteiro seção 4).')
  if (failed) fail('algum agendamento não respondeu como esperado (acima): veja os logs da função no painel da Supabase.')
}

if (ENSAIO) {
  step('grava', 'Executar cada agendamento uma vez (pg_net de verdade)', async () => {
    sql('select app.take_weekly_progress_snapshots()', { write: true })
    await runJobs(jobs().slice(1))
  })
} else {
  // A contagem no Vault não prova que a chave vale: uma limpeza de PDFs vencidos (a mesma da madrugada) prova.
  step('grava', 'Conferir que o agendador autentica nas funções', async () => {
    await runJobs(jobs().filter(([name]) => name === 'obra360-cleanup-project-pdf'))
  })
}

if (!ENSAIO) {
  step('grava', 'Publicar o site na Cloudflare', () => {
    // Comando fixo, sem valor vindo de fora: o shell só serve para achar o npx no Windows.
    const r = spawnSync(`npx --yes ${WRANGLER} deploy`, { cwd: ROOT, env: wranglerEnv(), shell: true, encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'] })
    if (r.status !== 0) fail(`wrangler deploy terminou com código ${r.status}\n${tail(r)}`)
    const url = r.stdout.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0]
    if (url) console.log(`      publicado em ${url}`)
    if (!E.SITE_URL && url && url !== ctx.siteUrl) fail(`o wrangler publicou em ${url}, mas o script calculou ${ctx.siteUrl}.`)
  })
}

step('depois', 'Checar a saúde', async () => {
  // No ensaio o servidor local escuta só em 127.0.0.1; o navegador usa localhost (o mesmo do site_url local).
  const base = ENSAIO ? ctx.siteUrl.replace('localhost', '127.0.0.1') : ctx.siteUrl
  if (ENSAIO) {
    if (await portBusy(new URL(base).port)) fail(`a porta ${new URL(base).port} já está em uso: feche o outro servidor (npm run dev?).`)
    ctx.server = spawn(process.execPath, [path.join(ROOT, 'scripts', 'serve-dist.mjs'), new URL(base).port],
      { cwd: ROOT, stdio: 'ignore' })
    await new Promise((r) => setTimeout(r, 1500))
  }
  let ok = false
  const domainHint = E.SITE_URL && !ENSAIO && !E.SITE_URL.endsWith('.workers.dev')
    ? '\n      Domínio próprio: confira se ele está ligado ao Worker obra360-web (Cloudflare > Domains & Routes).' : ''
  const restartHint = ENSAIO ? '\n      Se for CORS e a pilha for deste ensaio: rode `npx supabase stop` nesta pasta e o ensaio de novo (as funções leem as origens ao subir).' : ''
  try {
    const problems = []
    if (!ENSAIO) {
      console.log('      esperando o site responder (até 3 min; endereço novo demora a entrar no ar)')
      // Não decide nada: se o prazo acabar, as conferências abaixo dizem o que falta.
      await waitForSite(`${base}/`, new URL(ctx.supabaseUrl).origin)
    }
    const home = await http(`${base}/`)
    const h = (name) => home.headers.get(name) ?? ''
    if (home.status !== 200) problems.push(`site: HTTP ${home.status}`)
    if (!h('content-security-policy').includes(new URL(ctx.supabaseUrl).origin)) problems.push('CSP sem a origem do Supabase')
    for (const name of ['strict-transport-security', 'referrer-policy', 'permissions-policy']) if (!h(name)) problems.push(`sem ${name}`)
    if (h('x-content-type-options') !== 'nosniff') problems.push('x-content-type-options diferente de nosniff')
    if (!h('cache-control').includes('no-cache')) problems.push('página inicial sem cache-control no-cache')
    const callback = await http(`${base}/auth/callback`)
    if (callback.status !== 200 || !(callback.headers.get('content-type') ?? '').includes('text/html')) {
      problems.push(`/auth/callback: HTTP ${callback.status}`)
    }
    const deep = await http(`${base}/org/rota-de-teste/obras`)
    if (deep.status !== 200 || !(deep.headers.get('content-type') ?? '').includes('text/html')) {
      problems.push(`rota interna /org/...: HTTP ${deep.status} (esperado 200 com a página do app)`)
    }
    const assetPath = (await home.text()).match(/\/assets\/[\w.-]+\.js/)?.[0]
    if (!assetPath) problems.push('página inicial sem arquivo /assets/*.js')
    else {
      const asset = await http(`${base}${assetPath}`)
      const ah = (name) => asset.headers.get(name) ?? ''
      if (asset.status !== 200 || !ah('content-type').includes('javascript')) problems.push(`${assetPath}: HTTP ${asset.status}`)
      if (!ah('cache-control').includes('max-age=86400')) problems.push(`${assetPath}: cache-control "${ah('cache-control')}" (esperado 1 dia)`)
      if (ah('cross-origin-resource-policy') !== 'same-origin') problems.push(`${assetPath}: sem cross-origin-resource-policy`)
    }
    const missingAsset = await http(`${base}/assets/nao-existe.js`)
    if (missingAsset.status !== 404) problems.push(`/assets/nao-existe.js: HTTP ${missingAsset.status} (esperado 404)`)
    if (missingAsset.headers.get('x-content-type-options') !== 'nosniff') problems.push('404 de asset sem nosniff')
    if ((missingAsset.headers.get('content-type') ?? '').includes('javascript')) problems.push('404 de asset servido como JavaScript')
    // Funções: sem chave, o e-mail recusa (403); as outras respondem ao pedido de CORS do site.
    const email = await http(`${ctx.supabaseUrl}/functions/v1/email-dispatch`, { method: 'POST' })
    if (email.status !== 403) problems.push(`email-dispatch sem chave: HTTP ${email.status} (esperado 403)`)
    // rdo-pdf e report-pdf usam a mesma origem do project-pdf; a primeira chamada depois de subir é lenta (até 60 s).
    for (const fn of FUNCTIONS.filter((f) => f !== 'email-dispatch')) {
      let res
      for (let i = 0; i < 30; i++) {
        res = await http(`${ctx.supabaseUrl}/functions/v1/${fn}`, { method: 'OPTIONS',
          headers: { Origin: ctx.siteUrl, 'Access-Control-Request-Method': 'POST' } })
        if (res.status < 500) break
        await new Promise((r) => setTimeout(r, 2000))
      }
      if (res.status >= 400) problems.push(`${fn}: HTTP ${res.status}`)
      else if (res.headers.get('access-control-allow-origin') !== ctx.siteUrl) {
        problems.push(`${fn}: CORS não libera ${ctx.siteUrl} (segredo *_ALLOWED_ORIGIN)`)
      }
    }
    if (problems.length) fail(problems.join('\n      ') + domainHint + restartHint)
    console.log('      site, cabeçalhos, rotas, cache, 404 de asset e as 6 funções responderam como esperado.')
    ok = true
  } catch (err) {
    // Falha de DNS, TLS ou conexão também ganha a dica do domínio.
    if (err instanceof StepError && !err.message.includes('Domínio próprio:')) err.message += domainHint
    throw err
  } finally {
    if (!ok || !KEEP_RUNNING) ctx.server?.kill()
  }
})

// ---------------------------------------------------------------- execução

const MANUAL = [
  `Histórico de migrações: npx supabase migration list --remote=${E.SUPABASE_PROJECT_REF ?? '<código>'} mostra cada versão nas duas colunas.`,
  'O DNS do e-mail e o SMTP já foram feitos no item 7 do roteiro (o script conferiu SMTP e modelos).',
  'Backup externo das fotos (roteiro seção 0) e, toda semana, a consulta de limpeza dos ZIPs (seção 4).',
  'E-mail "nova atualização": ligar só pelo passo 8 da seção 4b, depois do domínio verificado.',
  'Administrador da plataforma (seção 0, "Depois do primeiro acesso") e segundo fator (seção 6b).',
  'Publicar em /dev os textos revisados de Termos, Privacidade e DPA antes de liberar para clientes reais.',
  'Testes básicos no site publicado (seção 6), com dados DEMONSTRATIVO.',
]

const misplaced = orderProblem(steps)
if (misplaced) { console.error(`ERRO no próprio script: ${misplaced} Nada foi feito. Chame quem mantém o código.`); process.exit(1) }

console.log(ENSAIO ? 'Deploy: ENSAIO local (Supabase local, sem Cloudflare)\n' : 'Deploy: projeto hospedado\n')
const written = []
for (const [i, s] of steps.entries()) {
  console.log(`[${i + 1}/${steps.length}] ${s.name}`)
  try {
    await s.fn()
    if (s.kind === 'grava') written.push(s.name)
  } catch (err) {
    const msg = redact(err instanceof StepError ? err.message : (err?.stack ?? String(err)))
    const done = written.length
      ? `Já gravado antes deste passo: ${written.join('; ')}.`
      : 'Nada foi gravado no banco, nos serviços nem no site.'
    const partial = s.kind === 'grava' ? ' Este passo grava e pode ter ficado pela metade; rodar de novo o completa.' : ''
    const stack = ENSAIO && ctx.startedSupabase
      ? '\nO Supabase local iniciado por este ensaio ficou no ar. Para repetir com ele, rode de novo com'
        + ' --usar-supabase-no-ar; para pará-lo, `npx supabase stop` nesta pasta.'
      : ''
    console.error(`\nPAROU no passo ${i + 1} (${s.name}):\n      ${msg}\n${done}${partial}`
      + '\nOs passos seguintes não foram feitos. Corrija e rode de novo (o script pode rodar outra vez sem estragar nada).'
      + stack)
    process.exit(1)
  }
}
console.log('\nTudo certo.')
if (ENSAIO) {
  if (ctx.startedSupabase) console.log('O Supabase local foi iniciado por este ensaio; pare com `npx supabase stop`.')
  if (KEEP_RUNNING) {
    console.log(`\nApp no ar em ${ctx.siteUrl} (dados só neste computador).`)
    if (ctx.mailpitUrl) console.log(`O e-mail de login chega na caixa de teste local: ${ctx.mailpitUrl}`)
    console.log('Abra esse endereço no navegador. Para parar o app: Ctrl+C nesta janela.')
    process.on('SIGINT', () => { ctx.server?.kill(); process.exit(0) })
  }
} else {
  if (E.SITE_URL && !E.SITE_URL.endsWith('.workers.dev')) {
    console.log(`Domínio: o script não liga ${E.SITE_URL} ao Worker. Confira no painel da Cloudflare (Workers & Pages >`
      + ' obra360-web > Domains & Routes) que o domínio está associado; sem isso a checagem de saúde já teria falhado.')
  }
  console.log('Falta fazer à mão:')
  for (const item of [...ctx.authNotes.map((n) => `Corrigir: ${n}`), ...MANUAL]) console.log(`  - ${item}`)
}
