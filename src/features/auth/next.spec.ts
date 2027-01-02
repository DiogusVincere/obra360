import { beforeEach, describe, expect, it } from 'vitest'
import { BIND_WINDOW_MS, bindNextEmail, clearLegacyNext, clearNext, consumeNext, NEXT_TTL_MS, releaseNextEmail, safeNext, saveNext, takeInviteMismatch } from './next'

describe('safeNext', () => {
  it('aceita caminho interno', () => expect(safeNext('/convite/abc')).toBe('/convite/abc'))
  it('rejeita host externo e protocolo', () => {
    expect(safeNext('//evil.example')).toBe('/')
    expect(safeNext('/\\evil.example')).toBe('/')
    expect(safeNext('https://evil.example')).toBe('/')
    expect(safeNext(undefined)).toBe('/')
  })
  it('rejeita caracteres de controle e barra invertida, que o navegador normaliza para host externo', () => {
    expect(safeNext('/\t/evil.example')).toBe('/')
    expect(safeNext('/\n/evil.example')).toBe('/')
    expect(safeNext('/\r/evil.example')).toBe('/')
    expect(safeNext('/a\\b')).toBe('/')
    expect(safeNext('/ok\u0000')).toBe('/')
  })
  it('mantém caminho com query da própria origem, sem fragmento', () => {
    expect(safeNext('/org/1?x=2#y')).toBe('/org/1?x=2')
  })
  it('não volta para o retorno do link nem para o login', () => {
    expect(safeNext('/auth/callback')).toBe('/')
    expect(safeNext('/Entrar')).toBe('/')
  })
})

describe('saveNext / consumeNext', () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear() })
  it('devolve o destino uma única vez, para o e-mail ligado (sem diferenciar caixa/espaço)', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), ' A@X.com ')
    expect(consumeNext('a@x.com')).toBe('/convite/abc')
    expect(consumeNext('a@x.com')).toBe('/')
  })
  it('expira após 15 minutos', () => {
    saveNext('/convite/abc', sessionStorage, 0, 'a@x.com')
    expect(consumeNext('a@x.com', sessionStorage, NEXT_TTL_MS + 1)).toBe('/')
    saveNext('/convite/abc', sessionStorage, 0, 'a@x.com')
    expect(consumeNext('a@x.com', sessionStorage, NEXT_TTL_MS - 1)).toBe('/convite/abc')
  })
  it('fica só na aba (sessionStorage): não vai para o localStorage compartilhado com outras contas', () => {
    saveNext('/convite/segredo')
    expect(localStorage.length).toBe(0)
    expect(sessionStorage.getItem('obra360.postLoginNext')).toContain('/convite/segredo')
  })
  it('clearNext apaga o destino da conta anterior', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), 'a@x.com')
    clearNext()
    expect(consumeNext('a@x.com')).toBe('/')
  })
  it('ignora conteúdo corrompido', () => {
    sessionStorage.setItem('obra360.postLoginNext', '{x')
    expect(consumeNext('a@x.com')).toBe('/')
    bindNextEmail('a@x.com')
  })

  describe('destino do convite com dica do destinatário', () => {
    it('outro e-mail que não bate com a dica não herda o destino; o destinatário sim', () => {
      saveNext('/convite/abc', sessionStorage, Date.now(), undefined, 'jo***@x.com')
      bindNextEmail('maria@x.com')
      expect(consumeNext('maria@x.com')).toBe('/')
      saveNext('/convite/abc', sessionStorage, Date.now(), undefined, 'jo***@x.com')
      bindNextEmail('joao@x.com')
      expect(consumeNext('joao@x.com')).toBe('/convite/abc')
    })
  })

  describe('destino mantido ao sair para pedir outro link', () => {
    it('outra pessoa não herda: e-mail ligado a outro, dica que não bate ou destino parado além da janela são descartados', () => {
      saveNext('/convite/abc', sessionStorage, Date.now(), 'jo@x.com')
      bindNextEmail('maria@x.com')
      expect(consumeNext('maria@x.com')).toBe('/')
      saveNext('/convite/abc', sessionStorage, 0, undefined, 'jo***@x.com')
      bindNextEmail('joao@x.com', sessionStorage, BIND_WINDOW_MS + 1)
      expect(consumeNext('joao@x.com', sessionStorage, BIND_WINDOW_MS + 2)).toBe('/')
    })
    it('o destinatário do convite (e-mail ligado) ainda o recebe depois de sair e pedir o link', () => {
      saveNext('/convite/abc', sessionStorage, Date.now(), 'jo@x.com')
      bindNextEmail('jo@x.com')
      expect(consumeNext('jo@x.com')).toBe('/convite/abc')
    })
  })

  describe('destino sem dono', () => {
    it('parado além da janela: não é ligado a quem pede o link depois, é descartado', () => {
      saveNext('/org/1/eap', sessionStorage, 0)
      bindNextEmail('b@x.com', sessionStorage, BIND_WINDOW_MS + 1)
      expect(consumeNext('b@x.com', sessionStorage, BIND_WINDOW_MS + 2)).toBe('/')
    })
    it('dentro da janela: liga normalmente', () => {
      saveNext('/org/1/eap', sessionStorage, 0)
      bindNextEmail('a@x.com', sessionStorage, BIND_WINDOW_MS - 1)
      expect(consumeNext('a@x.com', sessionStorage, BIND_WINDOW_MS)).toBe('/org/1/eap')
    })
    it('rota guardada na perda de sessão já nasce ligada ao e-mail de quem a tinha: B não a herda', () => {
      saveNext('/org/1/eap', sessionStorage, Date.now(), 'a@x.com')
      bindNextEmail('b@x.com')
      expect(consumeNext('b@x.com')).toBe('/')
    })
  })

  it('e-mail vazio nunca casa: nem liga nem consome', () => {
    saveNext('/org/1', sessionStorage, Date.now(), 'a@x.com')
    expect(consumeNext(undefined)).toBe('/')
    saveNext('/org/1')
    bindNextEmail('')
    expect(consumeNext('')).toBe('/')
  })

  it('armazenamento bloqueado não lança', () => {
    const broken = { getItem: () => { throw new Error('x') }, setItem: () => { throw new Error('x') }, removeItem: () => { throw new Error('x') } } as unknown as Storage
    expect(() => saveNext('/a', broken)).not.toThrow()
    expect(() => bindNextEmail('a@x.com', broken)).not.toThrow()
    expect(consumeNext('a@x.com', broken)).toBe('/')
  })

  it('remove a chave legada do localStorage', () => {
    localStorage.setItem('obra360.postLoginNext', '{"path":"/convite/x"}')
    clearLegacyNext()
    expect(localStorage.getItem('obra360.postLoginNext')).toBeNull()
  })

  describe('destino ligado ao e-mail', () => {
    it('variante 1: destino sem e-mail passa a valer para o e-mail que pediu o link', () => {
      saveNext('/convite/abc')
      bindNextEmail('A@x.com')
      expect(consumeNext('a@x.com')).toBe('/convite/abc')
    })
    it('variante 2: destino ligado a outro e-mail é descartado quando outra pessoa pede o link', () => {
      saveNext('/convite/abc')
      bindNextEmail('a@x.com')
      bindNextEmail('b@x.com')
      expect(consumeNext('b@x.com')).toBe('/')
      expect(consumeNext('a@x.com')).toBe('/')
    })
    it('variante 3: B entra pelo link de outra aba sem pedir nada aqui: não herda o destino de A', () => {
      saveNext('/convite/abc')
      bindNextEmail('a@x.com')
      expect(consumeNext('b@x.com')).toBe('/')
    })
    it('destino que nunca foi ligado a um e-mail não vale para ninguém', () => {
      saveNext('/convite/abc')
      expect(consumeNext('a@x.com')).toBe('/')
    })
    it('o mesmo e-mail pedindo de novo mantém o destino', () => {
      saveNext('/convite/abc', sessionStorage, Date.now(), 'a@x.com')
      bindNextEmail(' A@x.com')
      expect(consumeNext('a@x.com')).toBe('/convite/abc')
    })
  })
})

describe('releaseNextEmail (Usar outro e-mail)', () => {
  beforeEach(() => sessionStorage.clear())
  it('convite com dica: quem errou o e-mail e usa outro, ainda no destinatário certo, mantém o destino', () => {
    saveNext('/convite/abc', sessionStorage, 0, undefined, 'jo***@x.com')
    bindNextEmail('joaoo@x.com', sessionStorage, 1000) // errado, mas bate com a dica: fica ligado a ele
    releaseNextEmail('joaoo@x.com', sessionStorage, BIND_WINDOW_MS + 5000)
    bindNextEmail('joao@x.com', sessionStorage, BIND_WINDOW_MS + 6000)
    expect(consumeNext('joao@x.com', sessionStorage, BIND_WINDOW_MS + 7000)).toBe('/convite/abc')
  })
  it('a dica continua barrando outra pessoa depois de soltar', () => {
    saveNext('/convite/abc', sessionStorage, 0, undefined, 'jo***@x.com')
    bindNextEmail('joaoo@x.com', sessionStorage, 1000)
    releaseNextEmail('joaoo@x.com', sessionStorage, 2000)
    bindNextEmail('maria@x.com', sessionStorage, 3000)
    expect(consumeNext('maria@x.com', sessionStorage, 4000)).toBe('/')
  })
  it('destino sem dica ou já ligado de saída a um e-mail nunca é solto', () => {
    saveNext('/org/1/eap', sessionStorage, 0)
    bindNextEmail('a@x.com', sessionStorage, 1000)
    releaseNextEmail('a@x.com', sessionStorage, 2000)
    bindNextEmail('b@x.com', sessionStorage, 3000)
    expect(consumeNext('b@x.com', sessionStorage, 4000)).toBe('/')
    saveNext('/convite/abc', sessionStorage, 0, 'jo@x.com', 'jo***@x.com')
    releaseNextEmail('jo@x.com', sessionStorage, 2000)
    bindNextEmail('maria@x.com', sessionStorage, 3000)
    expect(consumeNext('maria@x.com', sessionStorage, 4000)).toBe('/')
  })
})

describe('convite aberto com outro e-mail', () => {
  beforeEach(() => sessionStorage.clear())
  it('e-mail que não bate com a dica: descarta o destino e deixa um aviso que vale uma vez, sem guardar o e-mail', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), undefined, 'ab***@empresa.com')
    bindNextEmail('outra@gmail.com')
    expect(consumeNext('outra@gmail.com')).toBe('/')
    expect(sessionStorage.getItem('obra360.inviteOtherEmail')).toBe('1')
    expect(takeInviteMismatch()).toBe(true)
    expect(takeInviteMismatch()).toBe(false)
  })
  it('e-mail que bate com a dica segue para o convite e não deixa aviso', () => {
    saveNext('/convite/abc', sessionStorage, Date.now(), undefined, 'ab***@empresa.com')
    bindNextEmail('abc@empresa.com')
    expect(consumeNext('abc@empresa.com')).toBe('/convite/abc')
    expect(takeInviteMismatch()).toBe(false)
  })
  it('trocar de conta apaga o aviso', () => {
    sessionStorage.setItem('obra360.inviteOtherEmail', '1')
    clearNext()
    expect(takeInviteMismatch()).toBe(false)
  })
})
