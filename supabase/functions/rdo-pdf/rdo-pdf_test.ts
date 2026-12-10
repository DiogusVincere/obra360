import { test } from 'vitest'
import { CloudflarePdfRenderer, type PdfRenderer } from '../_shared/pdf-renderer.ts'
import { renderRdoPdf, type RdoPdfSource } from './template-v1.ts'

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message)
}

test('Template por período usa renderer falso, escapa conteúdo e imprime identificador e paginação', async () => {
  const source: RdoPdfSource = {
    version: 1, project_name: '<Obra & equipe DEMONSTRATIVA>', project_code: 'RDO-TESTE',
    from: '2026-11-01', to: '2026-11-02', reports: [{
      report_date: '2026-11-01', closed_at: '2026-11-02T02:00:00Z', closed_by_name: 'Responsável DEMONSTRATIVO',
      content_hash: 'a'.repeat(64), closed_by: 'autor-demonstrativo', weather_morning: 'sun', weather_afternoon: 'rain', workable_morning: true,
      workable_afternoon: false, morning_note: null, afternoon_note: 'Chuva e <vento>', no_activity: false,
      workforce: [{ role_name: 'Equipe DEMONSTRATIVA', own_or_third: 'own', quantity: 1200 }],
      addenda: [{ text: '<script>DEMONSTRATIVO</script>', author_name: null, author_id: 'autor-demonstrativo', created_at: '2026-11-02T14:00:00Z', content_hash: 'b'.repeat(64) }],
    }],
  }
  const renderer: PdfRenderer = {
    async render(html, { footer }) {
      assert(html.includes('data:font/woff2;base64,'), 'Fonte Barlow deve vir embutida')
      assert(html.includes('&lt;Obra &amp; equipe DEMONSTRATIVA&gt;'), 'Nome da obra deve vir escapado')
      assert(html.includes('&lt;script&gt;DEMONSTRATIVO&lt;/script&gt;'), 'O adendo deve vir escapado')
      assert(html.includes('1.200'), 'O efetivo deve usar formato pt-BR')
      assert(footer.includes('rdo-demonstrativo') && footer.includes('01/11/2026')
        && footer.includes('pageNumber') && footer.includes('totalPages'), 'Rodapé deve identificar o PDF e o horário de Brasília')
      return new TextEncoder().encode('%PDF-1.7\nDEMONSTRATIVO')
    },
  }
  const bytes = await renderRdoPdf(renderer, source, 'rdo-demonstrativo', '2026-11-02T02:30:00Z')
  assert(new TextDecoder().decode(bytes).startsWith('%PDF-'), 'Preserve os bytes do renderer falso')
})

test('PdfRenderer chama /pdf com HTML e rodapé e rejeita resposta que não é PDF', async () => {
  const originalFetch = globalThis.fetch
  let response = '%PDF-1.7\nDEMONSTRATIVO'
  globalThis.fetch = (input, init) => {
    assert(String(input).endsWith('/accounts/demo/browser-rendering/pdf'), 'Use o endpoint /pdf')
    const payload = JSON.parse(String(init?.body))
    assert(payload.html === '<article>DEMONSTRATIVO</article>', 'HTML deve ser enviado ao renderizador')
    assert(payload.pdfOptions.footerTemplate === 'rodapé' && payload.pdfOptions.displayHeaderFooter, 'Rodapé deve ficar habilitado')
    return Promise.resolve(new Response(response))
  }
  try {
    const renderer = new CloudflarePdfRenderer('demo', 'credencial-demonstrativa')
    const render = () => renderer.render('<article>DEMONSTRATIVO</article>', { footer: 'rodapé' })
    assert(new TextDecoder().decode(await render()) === response, 'Preserve os bytes do PDF')
    response = '{"success":false}'
    await render().then(
      () => { throw new Error('Aceitou resposta inválida como PDF') },
      (error: unknown) => assert(error instanceof Error && error.message.includes('PDF inválido'), 'Erro de tipo de arquivo esperado'),
    )
  } finally {
    globalThis.fetch = originalFetch
  }
})
