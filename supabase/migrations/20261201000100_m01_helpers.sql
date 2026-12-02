-- Módulo 1 — Fundação · helpers globais
-- Schema `app`: funções internas (não exposto pela API REST). Padrões que TODOS os módulos devem reutilizar:
--   app.uuid_v7()                 id padrão (registros offline trazem o próprio uuid v7)
--   app.set_updated_at()          trigger before update
--   app.forbid_org_change()       trigger before update: organization_id é imutável
--   app.audit()                   trigger after insert/update/delete -> public.audit_logs
--   app.prevent_change()          trigger before update/delete: registro totalmente imutável
--   app.forbid_change_when(col, v1, v2...)  trigger before update/delete: imutável quando col em estado final
--   app.sha256_jsonb(jsonb)       hash canônico (jsonb::text é determinístico)
--   app.chain_append(...)         encadeamento de integridade por organização (ADR-0005)
-- Reversão: drop schema app cascade.

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;
-- EXECUTE padrão para PUBLIC desligado para todas as funções futuras criadas por postgres (vale para todos os schemas).
alter default privileges for role postgres revoke execute on functions from public;

-- UUID v7 (Postgres 17 não tem nativo). 48 bits de timestamp ms + versão 7 + variante RFC 4122.
create or replace function app.uuid_v7()
returns uuid
language plpgsql
volatile
set search_path = ''
as $$
declare
  v_ms bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v_bytes bytea := extensions.gen_random_bytes(16);
begin
  v_bytes := overlay(v_bytes placing substring(int8send(v_ms) from 3 for 6) from 1 for 6);
  v_bytes := set_byte(v_bytes, 6, (get_byte(v_bytes, 6) & 15) | 112);  -- versão 7
  v_bytes := set_byte(v_bytes, 8, (get_byte(v_bytes, 8) & 63) | 128);  -- variante
  return encode(v_bytes, 'hex')::uuid;
end;
$$;

create or replace function app.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function app.forbid_org_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    raise exception 'organization_id é imutável (%.%)', tg_table_schema, tg_table_name
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create or replace function app.prevent_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Registro imutável: % em %.% não é permitido', tg_op, tg_table_schema, tg_table_name
    using errcode = 'insufficient_privilege';
end;
$$;

-- Uso: create trigger ... before update or delete ... execute function app.forbid_change_when('status', 'closed');
create or replace function app.forbid_change_when()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_value text := to_jsonb(old) ->> tg_argv[0];
begin
  if v_value = any (tg_argv[1:]) then
    raise exception 'Registro em estado final (% = %) não pode sofrer %', tg_argv[0], v_value, tg_op
      using errcode = 'insufficient_privilege';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create or replace function app.sha256_jsonb(p jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p::text, 'UTF8'), 'sha256'), 'hex');
$$;

-- Cabeçalhos da requisição PostgREST (IP e user-agent para trilhas de aceite).
create or replace function app.request_ip()
returns inet
language plpgsql
stable
set search_path = ''
as $$
declare
  v_headers json := current_setting('request.headers', true)::json;
  v_xff text[] := string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ',');
  v text;
begin
  -- O 1º item de x-forwarded-for é controlado pelo cliente. Usa o cabeçalho do proxy de borda quando existe
  -- (cf-connecting-ip / x-real-ip) e, na falta, o ÚLTIMO item (acrescentado pelo gateway). Revalidar na topologia de produção.
  v := coalesce(v_headers ->> 'cf-connecting-ip', v_headers ->> 'x-real-ip', v_xff[array_length(v_xff, 1)]);
  return nullif(trim(v), '')::inet;
exception when others then
  return null;
end;
$$;

create or replace function app.request_user_agent()
returns text
language sql
stable
set search_path = ''
as $$
  select left(current_setting('request.headers', true)::json ->> 'user-agent', 500);
$$;
