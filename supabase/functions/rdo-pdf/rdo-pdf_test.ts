import { test } from 'vitest'
import { CloudflarePdfRenderer, type PdfRenderer } from '../_shared/pdf-renderer.ts'
import { RDO_PDF_NOTICE as RDO_PDF_NOTICE_V2, renderRdoPdf as renderRdoPdfV2 } from './template-v2.ts'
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

// ---- Template v2 (ADR-0006, adendo de 11/12/2026) ----
const reportV2 = {
  report_date: '2026-12-08', closed_at: '2026-12-09T02:00:00Z', closed_by_name: null,
  content_hash: 'a'.repeat(64), closed_by: '12345678-aaaa-bbbb-cccc-000000000000', weather_morning: 'sun', weather_afternoon: 'sun',
  workable_morning: true, workable_afternoon: true, morning_note: null, afternoon_note: null, no_activity: false,
  workforce: [{ role_name: 'Pedreiro DEMONSTRATIVO', own_or_third: 'own', quantity: 2 }, { role_name: 'Servente', own_or_third: 'third', quantity: 1200 }],
  addenda: [{ text: 'Adendo DEMONSTRATIVO', author_name: null, author_id: 'abcdef01-0000-0000-0000-000000000000', created_at: '2026-12-09T14:00:00Z', content_hash: 'b'.repeat(64) }],
} as const

async function htmlV2(source: RdoPdfSource, options?: { appName?: string }) {
  let html = ''
  let footer = ''
  await renderRdoPdfV2({ async render(value, o) { html = value; footer = o.footer; return new Uint8Array() } }, source,
    '9f2e477a-1111-2222-3333-444444444444', '2026-12-11T16:05:09Z', options)
  return { html, footer }
}

test('Template v2: identificação rotulada, aviso jurídico e rodapé sem uuid cru', async () => {
  const source: RdoPdfSource = { version: 1, project_name: 'Obra <X>', project_code: 'OB-7', from: '2026-12-01', to: '2026-12-10', reports: [reportV2] }
  const { html, footer } = await htmlV2(source, { appName: 'Meu Sistema' })
  assert(html.includes('<strong>Obra:</strong> OB-7 · Obra &lt;X&gt;') && html.includes('Meu Sistema'), 'Obra rotulada e nome do sistema configurável')
  assert(html.includes('<title>RDO · OB-7 · Obra &lt;X&gt; · 01/12/2026 a 10/12/2026</title>'), 'Título com obra e período')
  assert(html.includes(RDO_PDF_NOTICE_V2) && ['Lei nº 14.063/2020', 'assinatura eletrônica simples', 'avançada nem qualificada', 'ICP-Brasil', 'RFC 3161', 'laudo', 'ART, RRT ou TRT', 'não equivale à validação técnica', 'responsável técnico']
    .every((term) => RDO_PDF_NOTICE_V2.includes(term)), 'Aviso do ADR-0006 com a Lei 14.063/2020')
  assert(!/Livro de Ordem/i.test(html) && !html.includes('anotações livres'), 'Sem termos proibidos')
  assert(footer.includes('Obra OB-7') && footer.includes('Código da exportação: 9F2E477A') && footer.includes('PDF gerado em') && !footer.includes('9f2e477a-1111')
    && footer.includes('11/12/2026') && footer.includes('horário de Brasília, registro do servidor')
    && footer.includes('pageNumber') && footer.includes('totalPages'), 'Rodapé com obra, código curto e fuso')
})

test('Template v2: cabeçalho com dia da semana, tabelas acessíveis, total e fallbacks', async () => {
  const source: RdoPdfSource = { version: 1, project_name: 'Obra', project_code: 'OB-7', from: '2026-12-08', to: '2026-12-09', reports: [
    reportV2, { ...reportV2, report_date: '2026-12-09', workforce: [], weather_morning: 'neve' as 'sun', addenda: [], equipment: [{ role_name: 'Betoneira', own_or_third: 'third', quantity: 1 }] },
    { ...reportV2, report_date: '2026-12-09', no_activity: true, workforce: [], addenda: [] },
  ] }
  const { html } = await htmlV2(source)
  assert(html.includes('RDO de terça-feira, 08/12/2026') && html.includes('RDO de quarta-feira, 09/12/2026'), 'Dia da semana no cabeçalho do RDO')
  assert(html.includes('<th scope="col">Contratação</th>') && html.includes('<td>Própria</td>') && html.includes('<td>Terceirizada</td>')
    && html.includes('<th scope="col" class="num">Pessoas</th>') && html.includes('<td class="num">1.200</td>'), 'Concordância, scope e números à direita')
  assert(html.includes('Total de pessoas no dia</th><td class="num">1.202</td>'), 'Total de pessoas por dia')
  assert(html.includes('Sem efetivo registrado') && html.includes('Clima: Não informado'), 'Fallbacks de efetivo e clima')
  assert(html.includes('Sem atividade na obra neste dia; sem efetivo em campo.'), 'Dia sem atividade não parece falta de preenchimento')
  assert(html.includes('<th scope="col" class="num">Quantidade</th>') && html.includes('<th scope="col">Posse</th>') && html.includes('Locado ou de terceiros'), 'Equipamentos')
  assert(html.includes('Usuário sem nome cadastrado (identificador 12345678)') && html.includes('Usuário sem nome cadastrado (identificador ABCDEF01)')
    && !html.includes('12345678-aaaa'), 'Signatário e autor sem nome mostram código curto')
  assert(html.includes('Adendo nº 1') && html.includes('09/12/2026, 11:00:00 (horário de Brasília, registro do servidor)'), 'Adendo numerado, com fuso')
  assert(html.includes('@page{size:A4') && html.includes('11pt/1.4') && html.includes('font-weight:700'), 'CSS de página e legibilidade')
})

test('Template v2: período sem RDO fechado mostra mensagem', async () => {
  const { html } = await htmlV2({ version: 1, project_name: 'Obra', project_code: 'OB-7', from: '2026-12-01', to: '2026-12-10', reports: [] })
  assert(html.includes('Nenhum Relatório Diário de Obra fechado com data do RDO no período de 01/12/2026 a 10/12/2026'), 'Mensagem de período vazio')
  assert(html.includes('vale a data do RDO, não a do fechamento') && html.includes('Dias sem RDO lançado e RDOs ainda abertos não constam'), 'Critério do período')
})

// O index.ts (Deno.serve) não pode ser importado no Vitest. Esta checagem estática pega o erro de boot
// "module does not provide an export named ..." em qualquer import local do index.ts.
test('index.ts só importa nomes que o módulo local realmente exporta', async () => {
  const { readFileSync } = await import('node:fs')
  const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8')
  const index = read('./index.ts')
  const imports = [...index.matchAll(/import\s*\{([^}]+)\}\s*from\s*'(\.{1,2}\/[^']+\.ts)'/g)]
  assert(imports.length >= 2, 'Esperava imports locais no index.ts')
  for (const [, names, path] of imports) {
    const exported = new Set<string>()
    const seen = new Set<string>()
    const collect = (file: string) => {
      if (seen.has(file)) return
      seen.add(file)
      const source = read(file)
      for (const m of source.matchAll(/export\s+(?:async\s+)?(?:const|let|function|class|type|interface)\s+(\w+)/g)) exported.add(m[1]!)
      for (const m of source.matchAll(/export\s*\{([^}]+)\}(?:\s*from\s*'([^']+)')?/g)) {
        for (const name of m[1]!.split(',')) exported.add(name.trim().split(/\s+as\s+/).pop()!.replace(/^type\s+/, ''))
      }
    }
    collect(path!)
    for (const raw of names!.split(',')) {
      const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0]!
      if (name) assert(exported.has(name), `${path} não exporta ${name}`)
    }
  }
})

test('Serviços e fotos (US-22): lista serviços, conta fotos com legenda e não leva imagem nem localização', async () => {
  const base = {
    report_date: '2026-11-01', closed_at: '2026-11-02T02:00:00Z', closed_by_name: 'Responsável DEMONSTRATIVO',
    content_hash: 'a'.repeat(64), closed_by: 'autor-demonstrativo', weather_morning: 'sun', weather_afternoon: 'sun',
    workable_morning: true, workable_afternoon: true, morning_note: null, afternoon_note: null, no_activity: false,
    workforce: [{ role_name: 'Pedreiro DEMONSTRATIVO', own_or_third: 'own', quantity: 2 }], addenda: [],
  } as const
  const source: RdoPdfSource = {
    version: 1, project_name: 'Obra DEMONSTRATIVA', project_code: 'RDO-TESTE', from: '2026-11-01', to: '2026-11-02',
    reports: [
      { ...base, services: [{ node_name: 'Alvenaria <térreo>', note: 'Eixo A DEMONSTRATIVO' }],
        photos: [{ description: 'Alvenaria <térreo>', captured_at: '2026-11-01T15:00:00Z' }, { description: null, captured_at: null }] },
      { ...base, report_date: '2026-11-02' },
    ],
  }
  let html = ''
  await renderRdoPdfV2({ async render(value) { html = value; return new Uint8Array() } }, source, 'rdo-demonstrativo',
    '2026-11-02T02:30:00Z')
  assert(html.includes('<h3>Serviços executados</h3>') && html.includes('Alvenaria &lt;térreo&gt;') && html.includes('Eixo A DEMONSTRATIVO'),
    'Serviços devem vir em tabela, escapados')
  assert(html.includes('<h3>Fotos do dia</h3>') && html.includes('2 foto(s)') && html.includes('Sem legenda'),
    'Fotos devem vir com contagem e legenda')
  assert(!html.includes('<img') && !/latitude|longitude/i.test(html), 'O PDF não leva imagem nem localização')
  assert(html.split('<h3>Serviços executados</h3>').length === 2 && html.split('<h3>Fotos do dia</h3>').length === 2,
    'RDO sem serviços ou fotos não imprime seção vazia')
})
