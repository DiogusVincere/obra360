// Tela de falha na abertura do app: se o boot quebrar antes de o Vue montar (variável de ambiente ausente, código
// inicial que não baixou, exceção no main.ts), troca o conteúdo de #app por "Não foi possível abrir o app" com
// "Tentar de novo", em vez de deixar a tela vazia (ou em "Carregando…") para sempre.
// Script clássico, fora do bundle: roda antes de qualquer módulo do app (no build, o código do app importa chunks
// que são avaliados antes do próprio main.ts) e obedece à CSP sem script inline. Sem dependências.
;(function () {
  'use strict'

  // Detalhe técnico curto, sem query string nem fragmento de URL (podem carregar tokens).
  function detail(reason) {
    var raw = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : 'erro desconhecido'
    var clean = String(raw).replace(/(https?:\/\/[^\s?#]+)[?#]\S*/g, '$1').replace(/\s+/g, ' ').trim()
    return clean.length > 160 ? clean.slice(0, 157) + '…' : clean
  }

  function el(tag, style, text) {
    var node = document.createElement(tag)
    node.setAttribute('style', style)
    if (text) node.textContent = text
    return node
  }

  function fail(reason) {
    var root = document.getElementById('app')
    // O Vue marca o contêiner com data-v-app ao montar: depois disso, erro não é mais de abertura.
    if (!root || root.hasAttribute('data-v-app') || root.querySelector('[data-boot-failure]')) return
    var box = el('div', 'max-width:28rem;margin:15vh auto 0;padding:0 20px;font-family:system-ui,sans-serif;color:#1f2933;line-height:1.5')
    box.setAttribute('role', 'alert')
    box.setAttribute('data-boot-failure', '')
    var button = el('button', 'min-height:44px;padding:0 20px;font:inherit;font-weight:600;color:#fff;background:#1b4332;border:0;border-radius:8px;cursor:pointer', 'Tentar de novo')
    button.type = 'button'
    button.addEventListener('click', function () { window.location.reload() })
    box.append(
      el('p', 'font-size:1.25rem;font-weight:600', 'Não foi possível abrir o app.'),
      el('p', '', 'Confira a conexão e tente de novo. Se continuar, avise o suporte com o detalhe abaixo.'),
      button,
      el('p', 'margin-top:16px;font-size:0.8125rem;color:#52606d;word-break:break-word', 'Detalhe: ' + detail(reason)),
    )
    root.replaceChildren(box)
  }

  // Erro ao avaliar um módulo (inclusive await de topo rejeitado) e script que não baixou (o evento fica no
  // elemento <script> e não sobe: por isso a captura).
  window.addEventListener('error', function (e) {
    if (e instanceof ErrorEvent) fail(e.error || e.message)
    else if (e.target instanceof HTMLScriptElement) fail('não foi possível baixar ' + e.target.src)
  }, true)
  window.addEventListener('unhandledrejection', function (e) { fail(e.reason) })
})()
