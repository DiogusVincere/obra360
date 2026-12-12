-- G-02c: "Publicar agora" e arquivar avisos com o relógio do servidor.
--
-- Problema: a tela de avisos mandava published_at ("Publicar agora") e archived_at com a hora do aparelho.
-- - Relógio atrasado mais de 5 min: o publication_guard (20261214000100) recusava a publicação como "data no passado".
-- - Relógio adiantado: a tela mostrava "Publicada", mas o portal só exibia o aviso quando a hora do aparelho chegava.
--
-- Regra nova (escritas da aplicação):
-- - published_at a até 5 min (para mais ou para menos) da hora do servidor é "publicar agora": grava now().
--   Data mais distante no futuro continua sendo agendamento; mais de 5 min no passado continua recusada.
-- - archived_at novo (arquivar) é sempre now() do servidor; o valor enviado pelo aparelho só indica a intenção.
-- - A isenção do guard deixa de valer para qualquer papel diferente de authenticated e passa a cobrir só as cargas
--   administrativas, que não passam pela tela: postgres e supabase_admin (migrações, fixtures do pgTAP, manutenção)
--   e service_role (seeds de E2E e scripts de servidor; a chave nunca vai ao aparelho). Qualquer outro papel segue
--   as regras.
-- - TRUNCATE da tabela é bloqueado, como nas demais tabelas com registro imutável (app.prevent_change).
--
-- Reversão:
--   drop trigger immutable_truncate on public.project_updates;
--   recriar app.guard_project_update() com o corpo da migração 20261214000100 (create or replace).

create or replace function app.guard_project_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Cargas administrativas (migrações, fixtures, seeds de servidor) gravam as datas como vieram.
  if current_user in ('postgres', 'supabase_admin', 'service_role') then return new; end if;

  -- Hora do servidor: "publicar agora" com relógio do aparelho até 5 min fora vira now(); arquivar é sempre now().
  if new.published_at is not null
     and (tg_op = 'INSERT' or new.published_at is distinct from old.published_at)
     and new.published_at between now() - interval '5 minutes' and now() + interval '5 minutes' then
    new.published_at := now();
  end if;
  if new.archived_at is not null and (tg_op = 'INSERT' or new.archived_at is distinct from old.archived_at) then
    new.archived_at := now();
  end if;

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

create trigger immutable_truncate before truncate on public.project_updates
  for each statement execute function app.prevent_change();
