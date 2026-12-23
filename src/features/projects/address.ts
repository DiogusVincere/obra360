// Endereço da obra (jsonb `address`): `text` é livre e só a equipe vê; `neighborhood`, `city` e `state` (UF) são o que o
// portal do cliente mostra (app.portal_address_summary). Outras chaves que já existam no objeto não são tocadas.
export type Place = { neighborhood: string; city: string; state: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown) => (typeof value === 'string' ? value : '')

export function readAddress(address: unknown): { text: string } & Place {
  const base = isObject(address) ? address : {}
  return { text: str(base.text), neighborhood: str(base.neighborhood), city: str(base.city), state: str(base.state) }
}

/** Junta o texto livre e o lugar ao objeto que já está no banco: chave vazia sai, as demais ficam como estão. */
export function writeAddress(base: unknown, text: string, place: Place): Record<string, unknown> {
  const next: Record<string, unknown> = { ...(isObject(base) ? base : {}), text: text.trim() }
  for (const key of ['neighborhood', 'city', 'state'] as const) {
    const value = place[key].trim()
    if (value) next[key] = key === 'state' ? value.toUpperCase() : value
    else delete next[key]
  }
  return next
}
