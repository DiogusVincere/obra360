// public/boot-guard.js: tela de falha na abertura do app (script clássico, fora do bundle).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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

describe('"Tentar de novo" com service worker: sai da versão quebrada', () => {
  class FakeWorker extends EventTarget {
    postMessage = vi.fn()
    constructor(public state: string) { super() }
    go(state: string) { this.state = state; this.dispatchEvent(new Event('statechange')) }
  }
  // O location do jsdom não deixa espionar reload(): o script recebe outro window, com o resto igual ao real.
  const reload = vi.fn()
  const clickRetry = async (registration: object | undefined) => {
    Object.defineProperty(navigator, 'serviceWorker', { value: { getRegistration: async () => registration }, configurable: true })
    const win = { addEventListener: () => undefined, location: { reload } } as unknown as { __obra360BootFailure: (r: unknown) => void }
    new Function('window', code)(win)
    win.__obra360BootFailure(new Error('x'))
    root.querySelector('button')?.click()
    await vi.advanceTimersByTimeAsync(0)
  }
  beforeEach(() => { vi.useFakeTimers(); reload.mockReset() })
  afterEach(() => { vi.useRealTimers(); Reflect.deleteProperty(navigator, 'serviceWorker') })

  it('versão nova já esperando: ativa e só então recarrega, uma vez', async () => {
    const waiting = new FakeWorker('installed')
    await clickRetry({ waiting })
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()
    waiting.go('activated')
    await vi.advanceTimersByTimeAsync(30_000)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('versão nova ainda baixando: espera instalar, ativa e recarrega', async () => {
    const installing = new FakeWorker('installing')
    await clickRetry({ waiting: null, installing, update: async () => undefined })
    await vi.advanceTimersByTimeAsync(10_000)
    expect(reload).not.toHaveBeenCalled()
    installing.go('installed')
    expect(installing.postMessage).toHaveBeenCalledOnce()
    installing.go('activated')
    expect(reload).toHaveBeenCalledOnce()
  })

  it.each([
    ['sem service worker instalado', undefined],
    ['sem versão nova', { waiting: null, installing: null, update: async (): Promise<void> => undefined }],
    ['sem rede', { waiting: null, update: async () => { throw new Error('rede') } }],
  ])('%s: recarrega logo', async (_name, registration) => {
    await clickRetry(registration)
    expect(reload).toHaveBeenCalledOnce()
  })

  it('a procura não responde: recarrega em 3 s', async () => {
    await clickRetry({ waiting: null, update: () => new Promise(() => undefined) })
    expect(reload).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(3_000)
    expect(reload).toHaveBeenCalledOnce()
  })
})
