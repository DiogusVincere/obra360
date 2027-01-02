-- Exportação com falha não gasta a cota de 3 em 24 horas (revisão de 2027-01-01, achado 4).
-- Antes, toda tentativa contava: quem via "Falhou" e pedia de novo esgotava o dia sem ter recebido arquivo nenhum.
-- Agora a cota de 3 conta só as que não falharam; as falhas têm teto próprio (5 em 24 horas), para que uma falha que se
-- repete (ex.: arquivo acima do limite do armazenamento) não vire tentativa sem fim.
--
-- Reversão: recriar public.request_data_export com o corpo de 20261217000100_c04_exportacao.sql (a contagem volta a
-- ser `count(*) ... >= 3` sem filtro de status e sem o teto de falhas). Assinatura, dono e grants não mudam.
create or replace function public.request_data_export(p_org uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  -- Falha fechada: sem empresa, sem usuário ou com papel indeterminado (NULL), nega.
  if p_org is null or auth.uid() is null
      or coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Só o administrador da empresa pode exportar os dados' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('data-export:' || p_org, 0));
  -- Processamento abandonado (reserva vencida há 10 min ou pedido que nunca começou) libera a vaga.
  update public.data_exports e set status = 'failed', finished_at = now(), lease = null, lease_until = null,
    error_message = 'Processamento interrompido. Solicite uma nova exportação.'
  where e.id in (select x.id from public.data_exports x
    where x.organization_id = p_org and ((x.status = 'running' and x.lease_until < now() - interval '10 minutes')
      or (x.status = 'requested' and x.created_at < now() - interval '10 minutes'))
    order by x.id for update skip locked);
  if exists (select 1 from public.data_exports where organization_id = p_org and status in ('requested', 'running')) then
    raise exception 'Já há uma exportação em andamento para esta empresa. Aguarde a conclusão.' using errcode = 'P0429';
  end if;
  if (select count(*) from public.data_exports
      where organization_id = p_org and created_at > now() - interval '24 hours' and status <> 'failed') >= 3 then
    raise exception 'Limite de 3 exportações em 24 horas atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if (select count(*) from public.data_exports
      where organization_id = p_org and created_at > now() - interval '24 hours' and status = 'failed') >= 5 then
    raise exception 'Houve 5 falhas de exportação nas últimas 24 horas. Fale com o suporte antes de tentar de novo.'
      using errcode = 'P0429';
  end if;
  insert into public.data_exports (organization_id, created_by) values (p_org, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
