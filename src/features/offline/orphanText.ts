/** Aviso de envios guardados sem usuário ativo (sem mostrar o conteúdo), com concordância de número. */
export function orphanText(n: number): string {
  return n === 1
    ? 'Há 1 envio guardado neste aparelho. Entre para enviá-lo; sair sem enviar não apaga nada, mas ele só segue com o login de quem o criou.'
    : `Há ${n} envios guardados neste aparelho. Entre para enviá-los; sair sem enviar não apaga nada, mas eles só seguem com o login de quem os criou.`
}
