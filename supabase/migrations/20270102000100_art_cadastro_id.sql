-- O cadastro de ART/RRT/TRT envia o id gerado na tela, para repetir sem duplicar quando a resposta se perde. Sem esta
-- permissão de coluna, todo registro novo era recusado ("permission denied for table technical_responsibilities").
-- As políticas de acesso não mudam: só quem gerencia a obra da empresa cadastra. O id não pode ser alterado depois.
-- Reversão: revoke insert (id) on public.technical_responsibilities from authenticated;
grant insert (id) on public.technical_responsibilities to authenticated;
