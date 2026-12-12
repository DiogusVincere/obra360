/** Sinal que nunca aborta: para `.abortSignal()` das consultas quando quem chama não passou um sinal. */
export const NO_ABORT: AbortSignal = new AbortController().signal
