-- Tela "Dados da empresa": só o administrador altera razão social e CNPJ; outra empresa não lê nem altera.
-- Dados DEMONSTRATIVO.
begin;
select plan(13);
\ir _fixtures.inc

-- Administrador altera e lê de volta (o CNPJ só com dígitos, como a tela grava).
select tests.login('admin_a');
with u as (
  update public.organizations set legal_name = 'Construtora A DEMONSTRATIVO Ltda', cnpj = '11222333000181'
  where id = tests.org('A') returning id
) select is(count(*)::int, 1, 'Admin altera razão social e CNPJ da própria empresa') from u;
select is((select cnpj from public.organizations where id = tests.org('A')), '11222333000181', 'Admin lê o CNPJ');
select is((select legal_name from public.organizations where id = tests.org('A')), 'Construtora A DEMONSTRATIVO Ltda',
  'Admin lê a razão social');
select throws_ok($$ update public.organizations set cnpj = '1122233300018' where id = tests.org('A') $$, '23514', null,
  'CNPJ que não tem 14 dígitos é recusado pelo banco');

-- Engenheiro, colaborador e cliente: a RLS não deixa alterar nenhuma linha.
select tests.login('eng_a');
with u as (update public.organizations set cnpj = '99999999000199' where id = tests.org('A') returning id)
select is(count(*)::int, 0, 'Engenheiro não altera o CNPJ') from u;
select tests.login('col_a');
with u as (update public.organizations set legal_name = 'Alterada' where id = tests.org('A') returning id)
select is(count(*)::int, 0, 'Colaborador não altera a razão social') from u;
select tests.login('cli_a');
with u as (update public.organizations set cnpj = '99999999000199' where id = tests.org('A') returning id)
select is(count(*)::int, 0, 'Cliente não altera o CNPJ') from u;

-- Outra empresa: não lê nem altera.
select tests.login('admin_b');
select is((select count(*)::int from public.organizations where id = tests.org('A') and cnpj is not null), 0,
  'Admin de outra empresa não lê o CNPJ');
with u as (update public.organizations set cnpj = '99999999000199' where id = tests.org('A') returning id)
select is(count(*)::int, 0, 'Admin de outra empresa não altera') from u;

select tests.logout();
select is((select cnpj from public.organizations where id = tests.org('A')), '11222333000181', 'O CNPJ continua o do admin');
select is((select legal_name from public.organizations where id = tests.org('A')), 'Construtora A DEMONSTRATIVO Ltda',
  'A razão social continua a do admin');

-- Vazio grava nulo.
select tests.login('admin_a');
with u as (update public.organizations set legal_name = null, cnpj = null where id = tests.org('A') returning id)
select is(count(*)::int, 1, 'Admin apaga razão social e CNPJ (nulo)') from u;
select tests.logout();
select is((select cnpj from public.organizations where id = tests.org('A')), null::text, 'CNPJ apagado fica nulo');

select * from finish();
rollback;
