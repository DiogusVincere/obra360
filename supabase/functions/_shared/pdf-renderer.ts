export const MAX_PDF_BYTES = 15 * 1024 * 1024
export const CLOUDFLARE_API = 'https://api.cloudflare.com'
// Endereço da pilha local do Supabase visto de dentro do edge runtime (SUPABASE_URL do `supabase start`).
const LOCAL_STACK = 'http://kong:8000'
const LOCAL_HOSTS = ['127.0.0.1', 'localhost', 'host.docker.internal']

/**
 * Endereço da API de renderização. CLOUDFLARE_PDF_API_BASE (servidor falso do E2E) só vale com host local, http, sem
 * usuário, caminho ou consulta, e com SUPABASE_URL igual à pilha local; em qualquer outro caso vale o endereço fixo:
 * em produção o HTML leva dados da obra e o pedido leva o token, então nada de fora pode desviar o destino.
 */
export function rendererBase(env: (name: string) => string | undefined): string {
  const override = env('CLOUDFLARE_PDF_API_BASE')?.trim()
  const supabase = env('SUPABASE_URL')?.trim()
  if (!override || !supabase || !URL.canParse(override) || !URL.canParse(supabase)) return CLOUDFLARE_API
  const target = new URL(override)
  const stack = new URL(supabase)
  const local = target.protocol === 'http:' && LOCAL_HOSTS.includes(target.hostname) && !target.username
    && !target.password && target.pathname === '/' && !target.search && !target.hash
  const inStack = stack.origin === LOCAL_STACK && stack.pathname === '/' && !stack.username && !stack.search
  return local && inStack ? target.origin : CLOUDFLARE_API
}

/** Limite da Cloudflare (HTTP 429): a mensagem diz à pessoa quando tentar de novo. */
export class PdfLimitError extends Error {}
/** Falha antes de o navegador ser usado (sem configuração ou sem conexão com a Cloudflare). */
export class PdfNotStartedError extends Error {}

// Browser Run no plano gratuito (developers.cloudflare.com/browser-run/limits, conferir na data): 10 min de navegador por
// dia, renovados no dia UTC seguinte (21h em Brasília), e 1 pedido a cada 10 s. Os dois respondem 429; só o corpo distingue.
export async function limitError(response: Response) {
  const text = await response.text().catch(() => '')
  return new PdfLimitError(/time limit exceeded for today/i.test(text)
    ? 'O limite diário de geração de PDF foi atingido. A cota renova todo dia às 21h (horário de Brasília).'
    : 'Muitos PDFs sendo gerados agora. Aguarde alguns segundos e tente de novo.')
}

export interface PdfRenderer {
  render(html: string, options: { footer: string }): Promise<Uint8Array<ArrayBuffer>>
}

/**
 * Marca se o navegador chegou a ser chamado. Falha antes disso, ou recusa pela configuração, conexão ou limite da
 * Cloudflare, devolve a tentativa à cota diária (release_*_pdf com p_unused); se o navegador abriu, ela conta.
 */
export function trackRenderer(renderer: PdfRenderer) {
  const tracked = {
    called: false,
    render(html: string, options: { footer: string }) { tracked.called = true; return renderer.render(html, options) },
    unused(error?: unknown) { return !tracked.called || error instanceof PdfNotStartedError || error instanceof PdfLimitError },
  }
  return tracked
}

export function isPdf(bytes: Uint8Array) {
  return bytes.length >= 5 && bytes.length <= MAX_PDF_BYTES
    && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-'
}

export class CloudflarePdfRenderer implements PdfRenderer {
  constructor(private readonly account: string, private readonly token: string, private readonly base = CLOUDFLARE_API) {}

  async render(html: string, { footer }: { footer: string }) {
    if (!/^[a-z0-9]+$/i.test(this.account) || !this.token) throw new PdfNotStartedError('Renderização de PDF indisponível')
    // Sem conexão a chamada nem sai; esgotar o tempo conta (o navegador pode ter aberto).
    const response = await fetch(`${this.base}/client/v4/accounts/${this.account}/browser-rendering/pdf`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ html, setJavaScriptEnabled: false, rejectRequestPattern: ['^https?://'], pdfOptions: {
        format: 'a4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer,
        margin: { top: '14mm', bottom: '20mm', left: '14mm', right: '14mm' },
      } }),
    }).catch((error) => { throw error instanceof Error && error.name === 'TimeoutError' ? error : new PdfNotStartedError('Renderização de PDF indisponível') })
    if (response.status === 429) throw await limitError(response)
    if (!response.ok || !response.body || Number(response.headers.get('Content-Length')) > MAX_PDF_BYTES) {
      await response.body?.cancel()
      throw new Error('Renderização de PDF indisponível')
    }
    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      size += value.length
      if (size > MAX_PDF_BYTES) {
        await reader.cancel()
        throw new Error('O PDF passou de 15 MB')
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(size)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.length
    }
    if (!isPdf(bytes)) throw new Error('O renderizador retornou um PDF inválido')
    return bytes
  }
}
