/**
 * Guarda "só a mais recente vale" para consultas em segundo plano: cada chamada a `start` invalida as anteriores,
 * e `invalidate` descarta todas (ex.: ao desmontar a tela). Respostas atrasadas não sobrescrevem as novas.
 */
export function latestOnly() {
  let current = 0
  return {
    start(): () => boolean {
      const mine = ++current
      return () => mine === current
    },
    invalidate(): void { current++ },
  }
}
