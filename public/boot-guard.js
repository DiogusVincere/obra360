// Tela de falha na abertura do app: se o boot quebrar antes de o Vue montar (variável de ambiente ausente, código
// inicial que não baixou, exceção no main.ts), troca o conteúdo de #app por "Não foi possível abrir o app" com
// "Tentar de novo", em vez de deixar a tela vazia (ou em "Carregando…") para sempre.
// Script clássico, fora do bundle e no <head> com defer: roda antes de qualquer módulo do app (no build, o código do
// app importa chunks avaliados antes do próprio main.ts; módulos com defer executam e disparam "error" na ordem do
// documento, depois deste). Sem dependências; sem estilo inline (CSP): as classes estão em /boot-guard.css.
;(function () {
  'use strict'

  // Nunca mostra a mensagem do erro (pode carregar URL com credencial, token, nome interno): só uma categoria e um
  // código curto para o suporte.
  var KINDS = {
    config: { code: 'BOOT-CONFIG', text: 'O app foi publicado com uma configuração incompleta.' },
    download: { code: 'BOOT-DOWNLOAD', text: 'Parte do app não baixou. Confira a conexão.' },
    erro: { code: 'BOOT-ERRO', text: 'Ocorreu um erro ao iniciar o app.' },
  }

  function kindOf(reason) {
    var text = reason && reason.message ? String(reason.message) : String(reason || '')
    if (reason === 'download' || /dynamically imported module|importing a module script failed|failed to fetch/i.test(text)) {
      return KINDS.download
    }
    if (/vari[aá]vel de ambiente/i.test(text)) return KINDS.config
    return KINDS.erro
  }

  function el(tag, className, text) {
    var node = document.createElement(tag)
    if (className) node.className = className
    if (text) node.textContent = text
    return node
  }

  var pending = null

  function render(reason, force) {
    var root = document.getElementById('app')
    if (!root) {
      // #app ainda não existe (erro muito cedo): mostra quando o documento terminar de carregar.
      if (!pending) {
        pending = reason
        document.addEventListener('DOMContentLoaded', function () { render(pending) }, { once: true })
      }
      return
    }
    // O Vue marca o contêiner com data-v-app ao montar: depois disso, erro não é mais de abertura.
    if ((!force && root.hasAttribute('data-v-app')) || root.querySelector('.boot-failure')) return
    if (!document.querySelector('link[data-boot-failure]')) {
      var css = el('link')
      css.rel = 'stylesheet'
      css.href = '/boot-guard.css'
      css.setAttribute('data-boot-failure', '')
      document.head.append(css)
    }
    var kind = kindOf(reason)
    var box = el('main', 'boot-failure')
    box.setAttribute('role', 'alert')
    var title = el('h1', 'boot-failure__title', 'Não foi possível abrir o app.')
    title.tabIndex = -1
    var button = el('button', 'boot-failure__button', 'Tentar de novo')
    button.type = 'button'
    button.addEventListener('click', function () {
      button.disabled = true
      button.textContent = 'Abrindo…'
      window.location.reload()
    })
    box.append(
      title,
      el('p', '', kind.text + ' Tente de novo. Se continuar, avise o suporte com o código abaixo.'),
      button,
      el('p', 'boot-failure__code', 'Código: ' + kind.code),
    )
    root.replaceChildren(box)
    title.focus()
  }

  // O app (src/app/loadFailure.ts) chama isto quando o código da primeira rota não baixa depois de o Vue montar, já com o
  // Vue desmontado. Só troca a tela: a fila offline e os dados locais não são tocados.
  window.__obra360BootFailure = function (reason) { render(reason || 'download', true) }

  var sameOrigin = function (url) { return typeof url === 'string' && url.indexOf(location.origin + '/') === 0 }

  // Erro ao avaliar um módulo do próprio app (inclusive await de topo rejeitado, que o navegador reporta aqui) e
  // script ou modulepreload do app que não baixou (o evento fica no elemento e não sobe: por isso a captura).
  // Erro de outra origem (extensão, script de terceiros) não conta. Rejeição solta de promessa também não: pode ser
  // de algo não fatal (ex.: atualização do service worker) e a abertura seguiria normalmente.
  window.addEventListener('error', function (e) {
    var t = e.target
    if (e instanceof ErrorEvent) {
      if (sameOrigin(e.filename)) render(e.error || e.message)
    } else if (t instanceof HTMLScriptElement && sameOrigin(t.src)) render('download')
    else if (t instanceof HTMLLinkElement && t.rel === 'modulepreload' && sameOrigin(t.href)) render('download')
  }, true)
})()
