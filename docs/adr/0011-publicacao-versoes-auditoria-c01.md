# ADR-0011 — Publicação por versão e auditoria de documentos

**Status:** Aceito (02/12/2026) · **Data:** 02/12/2026

## Contexto

Publicar o cadastro de um documento dava ao cliente acesso à linha inteira de todas as versões, inclusive observações internas, autores e hashes. Uma URL assinada já emitida continuava válida depois de despublicar.

## Decisão

[FATO] O documento guarda uma referência e um carimbo para a única versão publicada. A chave estrangeira exige que a versão pertença ao mesmo documento, obra e empresa. Publicar ou despublicar muda essa referência e preserva os PDFs e suas versões. Arquivar o documento interrompe o acesso enquanto ele estiver arquivado.

[FATO] A equipe consulta as tabelas pelo RLS. O cliente tem acesso à projeção de versões publicadas, que inclui título, categoria, versão, identificador do anexo e data de publicação. A função de PDF verifica o JWT e a publicação em cada download do cliente. Ela retorna o arquivo sem cache e usa URL assinada apenas para a equipe.

[FATO] A auditoria do C-01 guarda autoria, ação, horário, identificador e valores operacionais. Nomes e contatos do cadastro, títulos livres dos documentos, notas de versão e identificação dos profissionais são omitidos dos registros de auditoria. A função de auditoria da Fundação continua responsável pelas demais tabelas.

## Alternativas e impacto

- Publicar todas as versões exigiria filtrar cada linha e criaria risco de expor rascunhos. O ponteiro permite mudar a publicação sem reescrever o histórico.
- Entregar uma URL assinada ao cliente reduziria o tráfego da função, mas manteria o acesso até a expiração. Revalidar em cada requisição corta novos downloads ao despublicar. Arquivos que já foram baixados permanecem no aparelho.

## Custo

O download do cliente passa pela função de PDF e pelo Storage. O limite de arquivo continua em 15 MiB. A projeção e a auditoria usam o banco existente.
