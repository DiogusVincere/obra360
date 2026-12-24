-- Tela "Dados da empresa": só o administrador altera razão social e CNPJ; outra empresa não lê nem altera.
-- Dados DEMONSTRATIVO.
begin;
select plan(18);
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

-- CNPJ alfanumérico (IN RFB 2.229/2024): 12 letras ou números e 2 dígitos. A tela normaliza; a tabela só confere.
with u as (update public.organizations set cnpj = 'AB12CD34EF5645' where id = tests.org('A') returning id)
select is(count(*)::int, 1, 'Admin corrige para CNPJ com letras') from u;
select throws_ok($$ update public.organizations set cnpj = 'ab12cd34ef5645' where id = tests.org('A') $$, '23514', null,
  'Minúsculas não entram direto na tabela: a tela grava em maiúsculas');
update public.organizations set cnpj = '11222333000181' where id = tests.org('A');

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

-- Criação: aceita letras e pontuação, passa para maiúsculas e recusa formato errado.
create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy', 'dpa')) as all3 from public.legal_documents;
grant select on docs to authenticated;
select tests.login('outsider');
select lives_ok($$ select public.create_organization('Empresa Alfa (DEMONSTRATIVO)', (select all3 from docs), null,
  '12.abc.345/01de-35') $$, 'Cria empresa com CNPJ com letras, pontuação e minúsculas');
select is((select cnpj from public.organizations where name = 'Empresa Alfa (DEMONSTRATIVO)'), '12ABC34501DE35',
  'CNPJ gravado em maiúsculas e sem pontuação');
select throws_ok($$ select public.create_organization('Empresa Beta (DEMONSTRATIVO)', (select all3 from docs), null,
  '12ABC34501DE3X') $$, '23514', 'Confira o formato do CNPJ', 'Letra nos dígitos verificadores é recusada');
select tests.logout();

select * from finish();
rollback;
