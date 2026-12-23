import { describe, expect, it } from 'vitest'
import { emailProblems, mainProblem, partMb } from './deploy-checks.mjs'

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
