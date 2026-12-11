export const MAX_PDF_BYTES = 15 * 1024 * 1024

export interface PdfRenderer {
  render(html: string, options: { footer: string }): Promise<Uint8Array<ArrayBuffer>>
}

export function isPdf(bytes: Uint8Array) {
  return bytes.length >= 5 && bytes.length <= MAX_PDF_BYTES
    && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-'
}

export class CloudflarePdfRenderer implements PdfRenderer {
  constructor(private readonly account: string, private readonly token: string) {}

  async render(html: string, { footer }: { footer: string }) {
    if (!/^[a-z0-9]+$/i.test(this.account) || !this.token) throw new Error('Renderização de PDF indisponível')
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${this.account}/browser-rendering/pdf`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({ html, setJavaScriptEnabled: false, rejectRequestPattern: ['^https?://'], pdfOptions: {
        format: 'a4', printBackground: true, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: footer,
        margin: { top: '14mm', bottom: '20mm', left: '14mm', right: '14mm' },
      } }),
    })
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
