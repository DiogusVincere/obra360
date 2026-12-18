// JSON pequeno lido com teto: sem o gateway conferindo JWT, um anônimo não pode encher a memória da função.
export async function readBody(request: Request) {
  if (!request.headers.get('Content-Type')?.startsWith('application/json') || !request.body) return null
  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return JSON.parse(text + decoder.decode())
    size += value.length
    if (size > 1024) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
}
