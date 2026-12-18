// Só para o vitest (alias em vite.config.ts): o SMTP é usado apenas no teste local com o Mailpit.
export const createTransport = () => { throw new Error('SMTP não disponível no teste') }
