// public/boot-guard.js: tela de falha na abertura do app (script clássico, fora do bundle).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import code from '../../public/boot-guard.js?raw'

beforeAll(() => {
  new Function(code)()
})

let root: HTMLElement
beforeEach(() => {
  document.body.innerHTML = '<div id="app">Carregando…</div>'
  root = document.getElementById('app') as HTMLElement
})

const raise = (error: unknown) => window.dispatchEvent(new ErrorEvent('error', { error }))

describe('boot-guard.js', () => {
  it('erro antes de montar: alerta com "Tentar de novo" e o detalhe, uma vez só', () => {
    raise(new Error('Variável de ambiente ausente: VITE_SUPABASE_URL'))
    raise(new Error('segundo'))
    const alerts = root.querySelectorAll('[role="alert"]')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]?.textContent).toContain('Não foi possível abrir o app.')
    expect(alerts[0]?.textContent).toContain('Detalhe: Variável de ambiente ausente: VITE_SUPABASE_URL')
    expect(root.querySelector('button')?.textContent).toBe('Tentar de novo')
    expect(root.textContent).not.toContain('Carregando')
  })

  it('texto do erro entra como texto, nunca como HTML', () => {
    raise(new Error('<img src=x onerror=alert(1)>'))
    expect(root.querySelector('img')).toBeNull()
    expect(root.textContent).toContain('<img src=x onerror=alert(1)>')
  })

  it('tira query string e fragmento de URLs (podem carregar tokens) e corta mensagens longas', () => {
    raise(new Error('falhou https://x.supabase.co/a?token=abc#access_token=def fim'))
    expect(root.textContent).toContain('Detalhe: falhou https://x.supabase.co/a fim')
    expect(root.textContent).not.toContain('abc')
    document.body.innerHTML = '<div id="app"></div>'
    root = document.getElementById('app') as HTMLElement
    raise(new Error('a'.repeat(300)))
    expect(root.textContent).toContain(`${'a'.repeat(157)}…`)
    expect(root.textContent).not.toContain('a'.repeat(158))
  })

  it('script que não baixou', () => {
    const script = document.createElement('script')
    script.src = 'http://localhost/assets/index-abc.js'
    document.body.append(script)
    script.dispatchEvent(new Event('error'))
    expect(root.textContent).toContain('não foi possível baixar http://localhost/assets/index-abc.js')
  })

  it('promessa rejeitada sem tratamento', () => {
    const event = new Event('unhandledrejection')
    Object.defineProperty(event, 'reason', { value: new Error('rejeitada') })
    window.dispatchEvent(event)
    expect(root.textContent).toContain('rejeitada')
  })

  it('depois que o app montou, não mexe na tela', () => {
    root.setAttribute('data-v-app', '')
    root.textContent = 'app'
    raise(new Error('depois'))
    expect(root.textContent).toBe('app')
  })
})
