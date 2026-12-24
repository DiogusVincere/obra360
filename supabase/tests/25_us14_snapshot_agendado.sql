-- US-14: o snapshot semanal de progresso fica agendado para domingo 23h em America/Sao_Paulo.
-- A migração m03 agenda com pg_cron quando a extensão existe; sem ela, o agendamento vira pendência de implantação
-- (docs/implantacao/roteiro.md). A rotina em si é coberta pelo pgTAP 09.
begin;
select plan(8);

-- Os 6 testes abaixo só pulam se a imagem não tem pg_cron. Tendo e sem a extensão criada, a migração m03 caiu no
-- "exception when others" e o agendamento não existe: falha aqui em vez de virar 6 pulos silenciosos no CI.
select diag('pg_cron: ' || case when exists (select 1 from pg_extension where extname = 'pg_cron') then 'instalado'
  when exists (select 1 from pg_available_extensions where name = 'pg_cron') then 'disponível, não instalado'
  else 'indisponível na imagem' end);
select ok(exists (select 1 from pg_extension where extname = 'pg_cron')
  or not exists (select 1 from pg_available_extensions where name = 'pg_cron'),
  'pg_cron instalado quando a imagem tem a extensão');

create function pg_temp.cron_job(p_field text) returns text language plpgsql as $$
declare
  v text;
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then
    return null;
  end if;
  execute format('select %I::text from cron.job where jobname = %L', p_field, 'obra360-weekly-progress-snapshots') into v;
  return v;
end;
$$;

select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then ok(pg_temp.cron_job('jobid') is not null, 'Snapshot semanal agendado no pg_cron')
  else skip('pg_cron indisponível neste ambiente: agendar na implantação', 1) end;

select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then is(pg_temp.cron_job('schedule'), '0 2 * * 1', 'Segunda 02h UTC (domingo 23h em America/Sao_Paulo)')
  else skip('pg_cron indisponível neste ambiente', 1) end;

select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then is(pg_temp.cron_job('command'), 'select app.take_weekly_progress_snapshots()', 'O job chama a rotina semanal')
  else skip('pg_cron indisponível neste ambiente', 1) end;

-- O pg_cron interpreta a expressão no fuso de cron.timezone (padrão GMT). Se alguém mudar para
-- America/Sao_Paulo, '0 2 * * 1' passaria a rodar segunda 02h locais e o teste acima não perceberia.
select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then ok(coalesce(current_setting('cron.timezone', true), 'GMT') in ('GMT', 'UTC', 'Etc/UTC', 'Etc/GMT'),
          'pg_cron interpreta o agendamento em UTC')
  else skip('pg_cron indisponível neste ambiente', 1) end;

select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then is(pg_temp.cron_job('active'), 'true', 'O job está ativo')
  else skip('pg_cron indisponível neste ambiente', 1) end;

select case when exists (select 1 from pg_extension where extname = 'pg_cron')
  then is(pg_temp.cron_job('database'), current_database()::text, 'O job roda neste banco')
  else skip('pg_cron indisponível neste ambiente', 1) end;

-- O horário UTC do job corresponde a domingo 23h em São Paulo (sem horário de verão desde 2019).
select is(
  extract(isodow from (timestamptz '2026-12-14 02:00:00+00') at time zone 'America/Sao_Paulo')::int * 100
    + extract(hour from (timestamptz '2026-12-14 02:00:00+00') at time zone 'America/Sao_Paulo')::int,
  723, 'Segunda 02h UTC é domingo 23h em America/Sao_Paulo');

select * from finish();
rollback;
