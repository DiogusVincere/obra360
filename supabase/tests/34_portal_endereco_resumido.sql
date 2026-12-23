-- Endereço resumido do portal: só bairro e cidade; o texto livre (rua, número) nunca vai ao cliente.
-- Dados DEMONSTRATIVO.
begin;
select plan(10);

select is(app.portal_address_summary('{"text": "Rua das Flores, 123, apto 4"}'),
  null::text, 'Só texto livre: nada vai ao portal');
select is(app.portal_address_summary('{"text": "Rua das Flores, 123", "neighborhood": "Centro", "city": "Curitiba", "state": "PR"}'),
  'Centro · Curitiba/PR', 'Com bairro e cidade: só bairro e cidade, sem a rua');
select is(app.portal_address_summary('{"text": "Rua das Flores, 123", "city": "Curitiba"}'),
  'Curitiba', 'Só cidade: só a cidade');
select is(app.portal_address_summary('{"neighborhood": "  ", "city": "", "text": "Rua X, 1"}'),
  null::text, 'Campos em branco contam como ausentes');
select is(app.portal_address_summary('{"text": "Rua X, 1", "state": "SP"}'),
  null::text, 'Só a UF: nada vai ao portal');
select is(app.portal_address_summary('{"neighborhood": "Centro", "state": "SP"}'),
  'Centro', 'Bairro e UF sem cidade: só o bairro');
select is(app.portal_address_summary(null::jsonb), null::text, 'Sem endereço: nulo');
-- O que a ficha da obra grava (src/features/projects/address.ts: text, neighborhood, city, state e outras chaves) é o que o portal lê.
select is(app.portal_address_summary('{"text": "Rua DEMONSTRATIVA, 10", "cep": "80000-000", "neighborhood": "Centro", "city": "Curitiba", "state": "PR"}'),
  'Centro · Curitiba/PR', 'Endereço como a ficha o grava: bairro, cidade e UF');
select ok(app.portal_address_summary('{"text": "Rua DEMONSTRATIVA, 10", "cep": "80000-000", "neighborhood": "Centro", "city": "Curitiba", "state": "PR"}') !~ 'Rua|80000',
  'Nem o texto livre nem outras chaves chegam ao portal');
select ok(not has_function_privilege('authenticated', 'app.portal_address_summary(jsonb)', 'EXECUTE'),
  'Cliente não chama a função direto');

select * from finish();
rollback;
