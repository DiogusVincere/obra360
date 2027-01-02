// PWA (ADR-0016): registro do service worker e aviso de nova versão. Código de tela que não baixa: loadFailure.ts.
import { ref } from 'vue'
import { hasUnsavedEdits, openLinkHint } from '@/shared/lib/unsavedEdits'

/** Há versão nova instalada e esperando a pessoa tocar em "Atualizar". */
export const needRefresh = ref(false)
/** Outra aba ativou a versão nova, mas esta tem edição não salva: espera a pessoa salvar e tocar em "Recarregar". */
export const reloadBlocked = ref(false)
/** A pessoa confirmou, nesta aba, atualizar e perder o que não foi salvo. */
let discardConfirmed = false
/** A página vai recarregar: a tela fica inerte (App.vue), porque o que fosse digitado até ela sair se perderia. */
export const reloading = ref(false)
/** Sem recarga neste prazo, a tela volta ao normal e a confirmação de descarte deixa de valer. */
export const RELOAD_WAIT_MS = 10_000
let reloadTimer: ReturnType<typeof setTimeout> | undefined

function releaseScreen() {
  clearTimeout(reloadTimer)
  reloading.value = false
  discardConfirmed = false
}

function holdScreen(expired: () => void = releaseScreen) {
  clearTimeout(reloadTimer)
  reloading.value = true
  reloadTimer = setTimeout(expired, RELOAD_WAIT_MS)
}

let applyUpdate: ((reload?: boolean) => Promise<void>) | null = null
let initialized = false

/** Ativa a versão nova; a recarga vem com a troca de controle (handleNeedReload). */
export async function performUpdate(discardEdits = false): Promise<void> {
  holdScreen()
  discardConfirmed = discardEdits
  try {
    await applyUpdate?.(true)
  } catch (err) {
    releaseScreen()
    throw err
  }
}

function askToReload() {
  releaseScreen()
  needRefresh.value = false
  reloadBlocked.value = true
}

/**
 * A versão nova assumiu o controle (em TODAS as abas abertas). Recarrega a aba em que a pessoa confirmou o
 * descarte e as abas sem edição aberta (o precache antigo foi apagado: ficar na versão velha quebraria a próxima
 * tela). Aba com edição não salva ou link que só está na memória não recarrega: mostra o aviso e espera a pessoa.
 */
export function handleNeedReload(reload: () => void = () => location.reload(), unsaved: () => boolean = () => hasUnsavedEdits() || !!openLinkHint()) {
  if (discardConfirmed || !unsaved()) {
    // Se a página não sair, a versão nova já está ativa: só resta oferecer "Recarregar".
    holdScreen(askToReload)
    reload()
    return
  }
  askToReload()
}

/** "Recarregar" do aviso. Com edição aberta, quem pergunta é o navegador, e a tela segue livre se a pessoa desistir. */
export function reloadPage(reload: () => void = () => location.reload()) {
  if (!hasUnsavedEdits()) holdScreen()
  reload()
}

/**
 * A troca de versão é ouvida no navegador, e não no onNeedReload do plugin: ele só passa a ouvir depois do evento "waiting",
 * que não chega à aba em segundo plano (temporizador atrasado) se outra aba ativar a versão nova antes.
 * Sem controle ao abrir (1ª instalação), a página veio inteira da rede e não precisa recarregar.
 */
export function watchVersionSwitch(sw: ServiceWorkerContainer, onSwitch: () => void = () => handleNeedReload()) {
  if (sw.controller) sw.addEventListener('controllerchange', () => onSwitch())
}

/** Tela sempre à vista (tablet na obra) não passa por visibilitychange: a versão também é conferida neste intervalo. */
export const UPDATE_CHECK_MS = 60 * 60 * 1000

export const loadUpdateBanner = () => import('./UpdateBanner.vue')

/** Idempotente: chamar mais de uma vez não registra outro service worker. */
export function initPwa() {
  if (initialized) return
  initialized = true
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  watchVersionSwitch(navigator.serviceWorker)
  // 1ª instalação (nenhum SW controla a página): o registro espera a 1ª tela, porque o precache (~1 MB) disputava o
  // 4G lento com os dados e os chunks da EAP e atrasava o botão de foto (7,21 s contra 5,62 s sem o SW, ensaio #31).
  // Com SW já instalado, o precache existe e o registro só confere a versão: imediato, para o aviso de versão nova
  // aparecer logo.
  const schedule = navigator.serviceWorker.controller ? (run: () => void) => run() : afterFirstScreen
  // O aviso baixa já aqui: depois que outra aba ativa a versão nova, o arquivo dele nesta versão não existe mais.
  schedule(() => void loadUpdateBanner().catch(() => undefined))
  schedule(() => void import('virtual:pwa-register').then(({ registerSW }) => {
    let registration: ServiceWorkerRegistration | undefined
    const check = () => { void registration?.update().catch(() => undefined) }
    applyUpdate = registerSW({
      onNeedRefresh() { needRefresh.value = true },
      // Vazio de propósito: sem ele, o plugin recarregaria sozinho. Quem recarrega é watchVersionSwitch.
      onNeedReload() {},
      onRegisteredSW(_url, r) { registration = r; check() },
      // Na 1ª instalação a espera pelo "load" já aconteceu em afterFirstScreen; com SW instalado, não precisa.
      immediate: true,
    })
    // Antes do registro terminar, registration fica indefinido e a checagem não faz nada.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
    setInterval(check, UPDATE_CHECK_MS)
  }))
}

/** Folga depois do "load" para a 1ª tela buscar dados e chunks antes do precache começar. */
export const REGISTER_DELAY_MS = 5_000

/** Roda depois do "load", da folga e de um momento ocioso (no máximo 5 s a mais). */
export function afterFirstScreen(run: () => void, win: Window = window) {
  const idle = () => {
    if ('requestIdleCallback' in win) win.requestIdleCallback(() => run(), { timeout: 5_000 })
    else run()
  }
  const wait = () => { win.setTimeout(idle, REGISTER_DELAY_MS) }
  if (win.document.readyState === 'complete') wait()
  else win.addEventListener('load', wait, { once: true })
}

/** Somente para testes. */
export function resetPwaForTests() {
  initialized = false
  applyUpdate = null
  needRefresh.value = false
  reloadBlocked.value = false
  releaseScreen()
}
