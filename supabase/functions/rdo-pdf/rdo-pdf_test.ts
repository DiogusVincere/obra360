import { test } from 'vitest'
import { CloudflarePdfRenderer, type PdfRenderer } from '../_shared/pdf-renderer.ts'
import { MAX_RDO_HTML_BYTES, RDO_PDF_NOTICE, RdoPdfTooLargeError, renderRdoPdf, type RdoPdfSource } from './template-v1.ts'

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
      assert(html.includes(RDO_PDF_NOTICE) && RDO_PDF_NOTICE.includes('ICP-Brasil') && RDO_PDF_NOTICE.includes('RFC 3161')
        && RDO_PDF_NOTICE.includes('laudo') && RDO_PDF_NOTICE.includes('ART/RRT/TRT')
        && RDO_PDF_NOTICE.includes('assinatura eletrônica simples') && RDO_PDF_NOTICE.includes('responsável técnico'),
        'Aviso completo do ADR-0006 deve vir impresso')
      assert(html.includes('Fechado no sistema por') && html.includes('Código de integridade do RDO (SHA-256)') && html.includes('o código não se refere ao arquivo deste PDF'),
        'Fechamento e hash devem vir rotulados')
      assert(html.includes('RDOs ainda abertos não constam') && html.includes('<th>Vínculo</th>')
        && html.includes('Clima: Ensolarado · Condição de trabalho: Praticável')
        && html.includes('Clima: Chuva · Condição de trabalho: Impraticável')
        && html.includes('Complementam o RDO sem alterá-lo'), 'Textos revisados pelo RT devem vir impressos')
      assert(html.includes('Autor sem nome cadastrado') && !html.includes('autor-demonstrativo'),
        'Autor sem nome não pode expor o identificador interno')
      assert(footer.includes('Exportação rdo-demonstrativo') && footer.includes('gerada em 01/11/2026')
        && footer.includes('pageNumber') && footer.includes('totalPages'), 'Rodapé deve identificar o PDF e o horário de Brasília')
      return new TextEncoder().encode('%PDF-1.7\nDEMONSTRATIVO')
    },
  }
  const bytes = await renderRdoPdf(renderer, source, 'rdo-demonstrativo', '2026-11-02T02:30:00Z')
  assert(new TextDecoder().decode(bytes).startsWith('%PDF-'), 'Preserve os bytes do renderer falso')
})

test('Template recusa HTML acima do teto sem chamar o renderizador', async () => {
  const addenda = Array.from({ length: 300 }, (_, index) => ({
    text: '<'.repeat(4000), author_name: 'Autor DEMONSTRATIVO', author_id: 'autor-demonstrativo',
    created_at: '2026-11-02T14:00:00Z', content_hash: index.toString(16).padStart(64, '0'),
  }))
  const source: RdoPdfSource = {
    version: 1, project_name: 'Obra DEMONSTRATIVA', project_code: 'RDO-TESTE', from: '2026-11-01', to: '2026-11-01',
    reports: [{
      report_date: '2026-11-01', closed_at: '2026-11-02T02:00:00Z', closed_by_name: null, content_hash: 'a'.repeat(64),
      closed_by: 'autor-demonstrativo', weather_morning: 'sun', weather_afternoon: 'sun', workable_morning: true,
      workable_afternoon: true, morning_note: null, afternoon_note: null, no_activity: true, workforce: [], addenda,
    }],
  }
  let called = false
  const renderer: PdfRenderer = {
    render() {
      called = true
      return Promise.resolve(new TextEncoder().encode('%PDF-1.7'))
    },
  }
  await renderRdoPdf(renderer, source, 'rdo-demonstrativo', '2026-11-02T02:30:00Z').then(
    () => { throw new Error('Aceitou HTML acima do teto') },
    (error: unknown) => assert(error instanceof RdoPdfTooLargeError && error.message.includes('período menor'),
      'Erro amigável de tamanho esperado'),
  )
  assert(!called, 'Não deve chamar o renderizador externo')
  assert(MAX_RDO_HTML_BYTES === 4 * 1024 * 1024, 'Teto documentado de 4 MiB')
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

test('Equipamentos e anotações (US-22) aparecem só quando preenchidos', async () => {
  const base = {
    report_date: '2026-11-01', closed_at: '2026-11-02T02:00:00Z', closed_by_name: 'Responsável DEMONSTRATIVO',
    content_hash: 'a'.repeat(64), closed_by: 'autor-demonstrativo', weather_morning: 'sun', weather_afternoon: 'sun',
    workable_morning: true, workable_afternoon: true, morning_note: null, afternoon_note: null, no_activity: false,
    workforce: [{ role_name: 'Pedreiro DEMONSTRATIVO', own_or_third: 'own', quantity: 2 }], addenda: [],
  } as const
  const source: RdoPdfSource = {
    version: 1, project_name: 'Obra DEMONSTRATIVA', project_code: 'RDO-TESTE', from: '2026-11-01', to: '2026-11-02',
    reports: [
      { ...base, equipment: [{ role_name: 'Betoneira <400 L>', own_or_third: 'third', quantity: 1 }],
        occurrences_note: 'Falta de <energia> DEMONSTRATIVA', next_day_plan: 'Concretar laje DEMONSTRATIVA' },
      { ...base, report_date: '2026-11-02' },
    ],
  }
  let html = ''
  await renderRdoPdf({ async render(value) { html = value; return new Uint8Array() } }, source, 'rdo-demonstrativo',
    '2026-11-02T02:30:00Z')
  assert(html.includes('<h3>Equipamentos</h3>') && html.includes('Betoneira &lt;400 L&gt;') && html.includes('Locado ou de terceiro'),
    'Equipamentos devem vir em tabela, escapados')
  assert(html.includes('<h3>Ocorrências</h3>') && html.includes('Falta de &lt;energia&gt; DEMONSTRATIVA')
    && html.includes('<h3>Plano do dia seguinte</h3>'), 'Anotações preenchidas devem vir rotuladas')
  assert(html.split('<h3>Equipamentos</h3>').length === 2 && !html.includes('<h3>Visitas</h3>'),
    'RDO sem equipamentos ou anotação não imprime seção vazia')
})
