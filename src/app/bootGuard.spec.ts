// public/boot-guard.js: tela de falha na abertura do app (script clássico, fora do bundle).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import code from '../../public/boot-guard.js?raw'

beforeAll(() => {
  new Function(code)()
})

let root: HTMLElement
beforeEach(() => {
  document.head.querySelectorAll('link[data-boot-failure]').forEach((l) => l.remove())
  document.body.innerHTML = '<div id="app">Carregando…</div>'
  root = document.getElementById('app') as HTMLElement
})

const own = (file = 'assets/index-abc.js') => `${location.origin}/${file}`
const raise = (error: unknown, filename = own()) => window.dispatchEvent(new ErrorEvent('error', { error, filename }))

describe('boot-guard.js', () => {
  it('erro do app antes de montar: alerta com título em h1 focado, botão e código, uma vez só', () => {
    raise(new Error('Variável de ambiente ausente: VITE_SUPABASE_URL'))
    raise(new Error('segundo'))
    const alerts = root.querySelectorAll('[role="alert"]')
    expect(alerts).toHaveLength(1)
    const title = root.querySelector('h1')
    expect(title?.textContent).toBe('Não foi possível abrir o app.')
    expect(document.activeElement).toBe(title)
    expect(root.textContent).toContain('Código: BOOT-CONFIG')
    expect(root.querySelector('button')?.textContent).toBe('Tentar de novo')
    expect(root.textContent).not.toContain('Carregando')
    expect(document.head.querySelector('link[data-boot-failure]')?.getAttribute('href')).toBe('/boot-guard.css')
  })

  it('nunca mostra a mensagem do erro (credencial, token, nome interno)', () => {
    raise(new Error('falhou https://u:senha@x.supabase.co/a?token=abc Bearer eyJhbGciOi.x.y VITE_SUPABASE_URL'))
    expect(root.textContent).not.toMatch(/senha|token|abc|Bearer|eyJ|VITE_|supabase/)
    expect(root.textContent).toContain('Código: BOOT-ERRO')
  })

  it('sem estilo inline (CSP sem unsafe-inline): só classes', () => {
    raise(new Error('x'))
    expect(root.querySelectorAll('[style]')).toHaveLength(0)
    expect(root.querySelector('.boot-failure')).not.toBeNull()
  })

  it('script ou modulepreload do app que não baixou', () => {
    const script = document.createElement('script')
    script.src = own()
    document.body.append(script)
    script.dispatchEvent(new Event('error'))
    expect(root.textContent).toContain('Código: BOOT-DOWNLOAD')
    document.body.innerHTML = '<div id="app"></div>'
    root = document.getElementById('app') as HTMLElement
    const link = document.createElement('link')
    link.rel = 'modulepreload'
    link.href = own('assets/supabase-x.js')
    document.head.append(link)
    link.dispatchEvent(new Event('error'))
    expect(root.textContent).toContain('Código: BOOT-DOWNLOAD')
    link.remove()
  })

  it('erro de outra origem (extensão, terceiros) e rejeição solta não derrubam a abertura', () => {
    raise(new Error('x'), 'chrome-extension://abc/content.js')
    raise(new Error('x'), 'https://cdn.terceiro.com/a.js')
    const script = document.createElement('script')
    script.src = 'https://cdn.terceiro.com/b.js'
    document.body.append(script)
    script.dispatchEvent(new Event('error'))
    const event = new Event('unhandledrejection')
    Object.defineProperty(event, 'reason', { value: new Error('atualização do SW falhou') })
    window.dispatchEvent(event)
    expect(root.textContent).toBe('Carregando…')
  })

  it('depois que o app montou, não mexe na tela', () => {
    root.setAttribute('data-v-app', '')
    root.textContent = 'app'
    raise(new Error('depois'))
    expect(root.textContent).toBe('app')
  })

  it('erro antes de #app existir: guarda e mostra no DOMContentLoaded', () => {
    document.body.innerHTML = ''
    raise(new Error('cedo'))
    document.body.innerHTML = '<div id="app"></div>'
    document.dispatchEvent(new Event('DOMContentLoaded'))
    expect(document.getElementById('app')?.textContent).toContain('Código: BOOT-ERRO')
  })

  it('"Tentar de novo" fica desabilitado depois do clique', () => {
    raise(new Error('x'))
    const button = root.querySelector('button') as HTMLButtonElement
    button.click()
    expect(button.disabled).toBe(true)
    expect(button.textContent).toBe('Abrindo…')
  })
})
