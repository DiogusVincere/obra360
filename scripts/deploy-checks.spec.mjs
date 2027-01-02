import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { describe, expect, it } from 'vitest'
import { autoConfirmed, backupProblem, ciProblem, confirmationCode, emailProblems, exposedSchemasProblem, otpProblem, forbiddenSecretsProblem, jobOutcome, mainProblem, orderProblem,
  otherSupabaseOrigin, partMb, runningStackProblem, untrackedProblem, waitForSite }
  from './deploy-checks.mjs'

describe('mainProblem', () => {
  const ok = { branch: 'main', behind: 0, ahead: 0, dirty: false }
  it('main igual à origin/main e limpa segue', () => expect(mainProblem(ok)).toBeNull())
  it('outra branch para', () => expect(mainProblem({ ...ok, branch: 'chore/deploy' })).toContain('só da main'))
  it('atrás para', () => expect(mainProblem({ ...ok, behind: 2 })).toContain('2 commit(s) atrás'))
  it('à frente para', () => expect(mainProblem({ ...ok, ahead: 1 })).toContain('não estão na origin/main'))
  it('mudança local para', () => expect(mainProblem({ ...ok, dirty: true })).toContain('não commitados'))
})

describe('partMb', () => {
  it('vazio é sem limite', () => { expect(partMb(undefined)).toBeNull(); expect(partMb('  ')).toBeNull() })
  it('aceita de 1 a 90', () => { expect(partMb('1')).toBe('1'); expect(partMb(' 45 ')).toBe('45'); expect(partMb('90')).toBe('90') })
  it.each(['0', '91', '4.5', '-3', '50MB', 'abc'])('recusa %s', (v) => expect(() => partMb(v)).toThrow('inteiro de 1 a 90'))
})

describe('emailProblems', () => {
  it('{{ .Token }} só dentro de comentário HTML não conta', () => {
    const commented = '<!-- {{ .Token }} --><p>Entre pelo link</p>'
    const { errors } = emailProblems({ smtp_host: 'smtp', mailer_templates_magic_link_content: commented,
      mailer_templates_confirmation_content: commented }, commented)
    expect(errors).toHaveLength(2)
  })
  it('comentário HTML sem fechamento esconde o resto: {{ .Token }} depois dele não conta', () => {
    const open = '<p>Entre</p><!-- rascunho <p>{{ .Token }}</p>'
    const { errors } = emailProblems({ smtp_host: 'smtp', mailer_templates_magic_link_content: open,
      mailer_templates_confirmation_content: open }, open)
    expect(errors).toHaveLength(2)
  })
  it('{{ .Token }} depois de um comentário fechado conta', () => {
    const ok = '<!-- nota --><p>{{ .Token }}</p><!-- fim -->'
    const { errors } = emailProblems({ smtp_host: 'smtp', mailer_templates_magic_link_content: ok,
      mailer_templates_confirmation_content: ok }, ok)
    expect(errors).toHaveLength(0)
  })
  const repo = '<p>Código: {{ .Token }}</p>\n'
  const bom = { smtp_host: 'smtp.exemplo.invalid', smtp_user: 'usuario-secreto', smtp_pass: 'senha-secreta', smtp_admin_email: 'remetente@exemplo.invalid',
    mailer_templates_magic_link_content: repo, mailer_templates_confirmation_content: repo }
  const all = (r) => [...r.errors, ...r.warnings].join(' ')

  it('SMTP próprio e os dois modelos iguais ao repositório: nada', () => expect(emailProblems(bom, repo)).toEqual({ errors: [], warnings: [] }))
  it('sem SMTP próprio para', () => expect(emailProblems({ ...bom, smtp_host: '' }, repo).errors[0]).toContain('sem SMTP próprio'))
  it('modelo sem o código para, dizendo qual', () => {
    const r = emailProblems({ ...bom, mailer_templates_confirmation_content: '<a href="{{ .ConfirmationURL }}">Entrar</a>' }, repo)
    expect(r.errors).toEqual([expect.stringContaining('"Confirm sign up"')])
  })
  it('modelo com o código mas diferente só avisa', () => {
    const r = emailProblems({ ...bom, mailer_templates_magic_link_content: 'Seu código: {{.Token}}' }, repo)
    expect(r).toEqual({ errors: [], warnings: [expect.stringContaining('"Magic link or OTP"')] })
  })
  it('nunca mostra servidor, usuário, senha nem remetente', () => {
    const r = emailProblems({ ...bom, mailer_templates_magic_link_content: 'x', mailer_templates_confirmation_content: 'y {{ .Token }}' }, repo)
    for (const v of ['smtp.exemplo.invalid', 'usuario-secreto', 'senha-secreta', 'remetente@exemplo.invalid']) expect(all(r)).not.toContain(v)
  })
})

describe('untrackedProblem', () => {
  it('sem não rastreado segue', () => { expect(untrackedProblem('')).toBeNull(); expect(untrackedProblem(' M src/a.ts\n')).toBeNull() })
  it('migração não rastreada para, com o nome', () => {
    expect(untrackedProblem('?? supabase/migrations/20270199000100_x.sql\n')).toContain('supabase/migrations/20270199000100_x.sql')
  })
  it('lista longa resume', () => {
    const many = Array.from({ length: 12 }, (_, i) => `?? src/n${i}.ts`).join('\r\n')
    expect(untrackedProblem(many)).toContain('e mais 2')
  })
})

describe('autoConfirmed', () => {
  const ref = 'abcdefghijklmnopqrst'
  it('vale só com projeto e conta', () => {
    expect(confirmationCode(ref, 'conta1')).toBe('abcdefghijklmnopqrst:conta1')
    expect(autoConfirmed(' abcdefghijklmnopqrst:conta1 ', ref, 'conta1')).toBe(true)
  })
  it('só o projeto, ou outra conta, não vale', () => {
    expect(autoConfirmed(ref, ref, 'conta1')).toBe(false)
    expect(autoConfirmed('abcdefghijklmnopqrst:conta2', ref, 'conta1')).toBe(false)
    expect(autoConfirmed(undefined, ref, 'conta1')).toBe(false)
  })
})

describe('jobOutcome', () => {
  it('200 é ok, também como texto', () => expect(jobOutcome('obra360-cleanup-project-pdf', '200', '{}')).toBe('ok'))
  it('401 e 403 são chave recusada', () => {
    expect(jobOutcome('obra360-cleanup-project-pdf', 401, '')).toBe('denied')
    expect(jobOutcome('obra360-cleanup-project-pdf', 403, '')).toBe('denied')
  })
  it('502 com cleared é limpeza incompleta', () => expect(jobOutcome('obra360-cleanup-project-pdf', 502, '{"cleared":3}')).toBe('partial'))
  it('502 com pending na exportação é incompleta', () => expect(jobOutcome('obra360-data-export', 502, '{"pending":2}')).toBe('partial'))
  it('502 sem esses campos e 500 são falha', () => {
    expect(jobOutcome('obra360-cleanup-project-pdf', 502, '{"error":"Falha ao listar envios expirados"}')).toBe('fail')
    expect(jobOutcome('obra360-cleanup-project-pdf', 500, '')).toBe('fail')
  })
})

describe('forbiddenSecretsProblem', () => {
  it('para com o endereço do renderizador falso nos segredos', () => {
    expect(forbiddenSecretsProblem(['PROJECT_PDF_ALLOWED_ORIGIN', 'CLOUDFLARE_PDF_API_BASE'])).toContain('CLOUDFLARE_PDF_API_BASE')
  })
  it('segue sem ele', () => {
    expect(forbiddenSecretsProblem(['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'])).toBeNull()
  })
})

describe('runningStackProblem', () => {
  it('pilha parada: segue sem aviso', () => {
    expect(runningStackProblem({ running: false, reuse: false })).toBeNull()
  })
  it('pilha no ar sem a opção: para, diz que pode ser de outra sessão e não manda parar', () => {
    const r = runningStackProblem({ running: true, reuse: false })
    expect(r?.stop).toMatch(/outr[oa]/)
    expect(r?.stop).toContain('--usar-supabase-no-ar')
    expect(r?.stop).not.toContain('supabase stop')
    expect(r?.warn).toBeUndefined()
  })
  it('pilha no ar com --usar-supabase-no-ar: segue e avisa que grava nela', () => {
    const r = runningStackProblem({ running: true, reuse: true })
    expect(r?.stop).toBeUndefined()
    expect(r?.warn).toMatch(/banco local/)
  })
  it('deploy.mjs: confere a pilha no ar antes de gravar o .env', () => {
    const source = fs.readFileSync(path.join(process.cwd(), 'scripts', 'deploy.mjs'), 'utf8')
    expect(source.indexOf('runningStackProblem({')).toBeGreaterThan(0)
    expect(source.indexOf('runningStackProblem({')).toBeLessThan(source.indexOf('fs.writeFileSync(envFile'))
  })
})

describe('lista "Falta fazer à mão"', () => {
  it('o roteiro e o script listam o mesmo número de itens', () => {
    const script = fs.readFileSync(path.join(process.cwd(), 'scripts', 'deploy.mjs'), 'utf8')
    const inScript = script.match(/const MANUAL = \[\n([\s\S]*?)\n\]/)[1].split('\n').filter((l) => /^ {2}['`]/.test(l)).length
    const guide = fs.readFileSync(path.join(process.cwd(), 'docs', 'implantacao', 'roteiro.md'), 'utf8').replace(/\r\n/g, '\n')
    const inGuide = guide.split('**Depois, à mão**')[1].split('\n\n')[0].split('\n').filter((l) => l.startsWith('- ')).length
    expect(inScript).toBeGreaterThan(0)
    expect(inGuide).toBe(inScript)
  })
})

describe('orderProblem', () => {
  it('acusa passo que grava antes da última conferência', () => {
    expect(orderProblem([{ kind: 'confere', name: 'A' }, { kind: 'grava', name: 'Migrações' }, { kind: 'confere', name: 'Vault' }]))
      .toContain('Migrações')
  })
  it('acusa passo sem tipo', () => {
    expect(orderProblem([{ kind: 'confere', name: 'A' }, { kind: 'x', name: 'B' }])).toContain('B')
  })
  it('deploy.mjs: nenhum passo que grava antes da última conferência', () => {
    // Na ordem do arquivo, que é a da execução: os blocos só do ensaio ou só do deploy não trocam a ordem entre si.
    const source = fs.readFileSync(path.join(process.cwd(), 'scripts', 'deploy.mjs'), 'utf8')
    const declared = [...source.matchAll(/step\('(\w+)', (?:ENSAIO \? '[^']+' : )?'([^']+)'/g)].map((m) => ({ kind: m[1], name: m[2] }))
    expect(declared).toHaveLength((source.match(/\bstep\(/g) ?? []).length)
    expect(declared.map((s) => s.name)).toContain('Aplicar as migrações')
    expect(orderProblem(declared)).toBeNull()
  })
})

describe('otherSupabaseOrigin', () => {
  const csp = "default-src 'self'; connect-src 'self' https://abcdefghijklmnopqrst.supabase.co; img-src 'self' https://abcdefghijklmnopqrst.supabase.co"
  it('o mesmo projeto, sem CSP ou sem Supabase nela: nada a trocar', () => {
    expect(otherSupabaseOrigin(csp, 'https://abcdefghijklmnopqrst.supabase.co')).toBeNull()
    expect(otherSupabaseOrigin(null, 'https://abcdefghijklmnopqrst.supabase.co')).toBeNull()
    expect(otherSupabaseOrigin("default-src 'self'", 'https://abcdefghijklmnopqrst.supabase.co')).toBeNull()
  })
  it('outro projeto na CSP do site publicado é acusado', () => {
    expect(otherSupabaseOrigin(csp, 'https://zzzzzzzzzzzzzzzzzzzz.supabase.co')).toBe('https://abcdefghijklmnopqrst.supabase.co')
  })
})

describe('checagem da Data API', () => {
  it('deploy.mjs confere a coluna documents.published_version_id que o reenvio de PDF usa (migração 20261231000400)', () => {
    const migration = fs.readFileSync(path.join(process.cwd(), 'supabase', 'migrations', '20261231000400_grants_reenvio_pdf.sql'), 'utf8')
    expect(migration).toMatch(/grant select \([^)]*published_version_id[^)]*\)\s+on public\.documents to service_role/)
    const source = fs.readFileSync(path.join(process.cwd(), 'scripts', 'deploy.mjs'), 'utf8')
    expect(source).toContain("has_column_privilege('service_role', 'public.documents', 'published_version_id', 'SELECT')")
  })
})

describe('waitForSite', () => {
  const origin = 'https://demonstrativo.supabase.co'
  const page = (status, csp) => new Response('', { status, headers: { 'content-security-policy': csp } })
  /** Responde em ordem; a última resposta se repete. */
  const answers = (...list) => {
    const get = async () => {
      get.calls++
      const next = list.length > 1 ? list.shift() : list[0]
      if (next instanceof Error) throw next
      return next
    }
    get.calls = 0
    return get
  }

  it('repete enquanto o endereço não existe, dá erro ou serve a CSP de outro projeto', async () => {
    const get = answers(new Error('ENOTFOUND'), page(404, ''), page(200, 'connect-src https://outro.supabase.co'),
      page(200, `connect-src ${origin}`))
    expect(await waitForSite('https://site', origin, { get, pauseMs: 1 })).toBe(true)
    expect(get.calls).toBe(4)
  })
  it('desiste quando o prazo acaba', async () => {
    const get = answers(new Error('ENOTFOUND'))
    expect(await waitForSite('https://site', origin, { get, limitMs: 20, pauseMs: 5 })).toBe(false)
  })
})

describe('otpProblem', () => {
  it('8 números e 600 s conferem', () => expect(otpProblem({ mailer_otp_length: 8, mailer_otp_exp: 600 })).toBeNull())
  it.each([[6, 600], [8, 3600], [undefined, 600], [8, undefined]])('recusa %s / %s e diz onde mudar', (length, exp) => {
    const msg = otpProblem({ mailer_otp_length: length, mailer_otp_exp: exp })
    expect(msg).toContain('Email OTP Length')
    expect(msg).toContain('600')
  })
  it('config local e modelo de e-mail dizem o mesmo que o deploy exige', () => {
    const config = fs.readFileSync(path.join(import.meta.dirname, '..', 'supabase', 'config.jsonc'), 'utf8')
    expect(config).toMatch(/"otp_length": 8,\s*"otp_expiry": 600,/)
    const mail = fs.readFileSync(path.join(import.meta.dirname, '..', 'supabase', 'templates', 'acesso.html'), 'utf8')
    expect(mail).toContain('código de 8 números')
    expect(mail).toContain('10 minutos')
  })
})

describe('exposedSchemasProblem', () => {
  it('só public segue', () => { expect(exposedSchemasProblem('public')).toBeNull(); expect(exposedSchemasProblem(' public ')).toBeNull() })
  it('graphql_public para e diz onde mudar', () => {
    const msg = exposedSchemasProblem('public,graphql_public')
    expect(msg).toContain('graphql_public')
    expect(msg).toContain('Exposed schemas')
  })
  it('campo ausente para', () => { expect(exposedSchemasProblem(undefined)).toContain('db_schema') })
})

describe('backupProblem', () => {
  const root = path.resolve(os.tmpdir(), 'projeto')
  const file = path.resolve(os.tmpdir(), 'copias', 'dados.sql')
  const now = 1_000_000_000_000
  const stat = (over = {}) => ({ isFile: () => true, size: 10, mtimeMs: now - 5 * 60_000, ...over })
  it('arquivo recente, não vazio e fora do projeto segue', () => expect(backupProblem({ file, root, stat: stat(), now })).toBeNull())
  it('dentro do projeto para', () => {
    expect(backupProblem({ file: path.join(root, 'dados.sql'), root, stat: stat(), now })).toContain('fora da pasta')
  })
  it('inexistente para', () => expect(backupProblem({ file, root, stat: null, now })).toContain('não achei'))
  it('vazio para', () => expect(backupProblem({ file, root, stat: stat({ size: 0 }), now })).toContain('vazio'))
  it('pasta no lugar do arquivo para', () => {
    expect(backupProblem({ file, root, stat: stat({ isFile: () => false }), now })).toContain('não achei')
  })
  it('com mais de 60 minutos para', () => {
    expect(backupProblem({ file, root, stat: stat({ mtimeMs: now - 61 * 60_000 }), now })).toContain('60 minutos')
  })
  it('com exatamente 60 minutos ainda vale', () => {
    expect(backupProblem({ file, root, stat: stat({ mtimeMs: now - 60 * 60_000 }), now })).toBeNull()
  })
  it('data no futuro para', () => {
    expect(backupProblem({ file, root, stat: stat({ mtimeMs: now + 3_600_000 }), now })).toContain('futuro')
  })
})

describe('ciProblem', () => {
  const run = (name, status, conclusion) => ({ name, status, conclusion })
  it('tudo verde (ou pulado) segue', () => {
    expect(ciProblem([run('build', 'completed', 'success'), run('opcional', 'completed', 'skipped')])).toBeNull()
  })
  it('sem verificação para', () => { expect(ciProblem([])).toContain('nenhuma'); expect(ciProblem(null)).toContain('nenhuma') })
  it('falha e em andamento param, com os nomes', () => {
    const msg = ciProblem([run('build', 'completed', 'failure'), run('e2e', 'in_progress', null), run('lint', 'completed', 'success')])
    expect(msg).toContain('build (failure)')
    expect(msg).toContain('e2e (in_progress)')
    expect(msg).not.toContain('lint')
  })
})
