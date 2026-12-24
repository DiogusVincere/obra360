-- Aviso agendado não pode sair antes da hora por causa do relógio do aparelho.
--
-- Problema: o banco tratava como "publicar agora" qualquer data até 5 min no futuro. Com o relógio do aparelho 2 min
-- atrasado, um aviso agendado para daqui a 6 min chegava 4 min à frente do servidor e ia ao cliente na hora, sem volta.
-- A tela já manda 'now' em "Publicar agora" (resolvido pelo servidor), então essa folga no futuro não é mais necessária.
-- Regra nova: data futura é sempre agendamento. A folga de 5 min no passado continua.
--
-- Reversão: recriar app.guard_project_update() com o corpo da migração 20261216000100 (create or replace).

create or replace function app.guard_project_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Cargas administrativas (migrações, fixtures, seeds de servidor) gravam as datas como vieram.
  if current_user in ('postgres', 'supabase_admin', 'service_role') then return new; end if;

  -- Hora do servidor: data até 5 min no passado é "publicar agora" e vira now(); data futura é sempre agendamento;
  -- arquivar é sempre now().
  if new.published_at is not null
     and (tg_op = 'INSERT' or new.published_at is distinct from old.published_at)
     and new.published_at between now() - interval '5 minutes' and now() then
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
