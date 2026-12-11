-- G-02 (revisão): linha do tempo do portal com data de publicação confiável e sem edição depois de publicada.
--
-- Achados na revisão da migração 20261213000100:
-- 1. published_at vinha do aparelho: dava para publicar com data retroativa.
-- 2. Atualização já visível ao cliente podia ser editada ou despublicada sem aviso (só a auditoria registrava).
--
-- Regra (só para escritas da aplicação, papel authenticated):
-- - Publicar: published_at no passado é recusado (tolerância de 5 minutos para relógio do aparelho). Data futura
--   continua valendo como agendamento.
-- - Depois que a data de publicação chega, só é permitido arquivar (retirar do portal). Corrigir = publicar outra.
-- - Agendada e ainda não visível: pode ser editada ou ter a data trocada (de novo sem data passada).
--
-- Reversão: drop trigger publication_guard on public.project_updates; drop function app.guard_project_update();

create function app.guard_project_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Cargas administrativas (migrações, fixtures) não passam por aqui.
  if current_user <> 'authenticated' then return new; end if;

  if tg_op = 'UPDATE' and old.published_at is not null and old.published_at <= now() then
    if (new.type, new.title, new.body, new.published_at, new.wbs_node_id)
       is distinct from (old.type, old.title, old.body, old.published_at, old.wbs_node_id)
       or (old.archived_at is not null and new.archived_at is distinct from old.archived_at) then
      raise exception 'Atualização já publicada ao cliente não muda. Arquive-a e publique uma correção.'
        using errcode = 'check_violation';
    end if;
    return new;
  end if;

  if new.published_at is not null
     and (tg_op = 'INSERT' or new.published_at is distinct from old.published_at)
     and new.published_at < now() - interval '5 minutes' then
    raise exception 'A data de publicação não pode ficar no passado' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_project_update() from public, anon, authenticated;
create trigger publication_guard before insert or update on public.project_updates
  for each row execute function app.guard_project_update();
