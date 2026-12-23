-- Endereço no portal do cliente só como o desenho pede: bairro e cidade (docs/design/portal/01-fluxo-telas.md, telas 1 e 2).
-- A versão de 20261213000100 devolvia primeiro address.text, o texto livre da equipe, que costuma trazer rua, número e
-- complemento. Agora o texto livre nunca vai ao portal: sem bairro nem cidade (UF sozinha não conta), o resumo é nulo e a
-- linha some da tela.
-- Mesma assinatura: create or replace mantém os privilégios (execute revogado de public, anon e authenticated).
-- Reversão: recriar a função como em 20261213000100_g02_portal_cliente.sql (coalesce com address.text primeiro).

create or replace function app.portal_address_summary(p_address jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_address is null or jsonb_typeof(p_address) <> 'object' then null
    else nullif(
      concat_ws(
        ' · ',
        nullif(trim(p_address ->> 'neighborhood'), ''),
        -- UF só acompanha a cidade: sozinha não diz onde é a obra.
        nullif(trim(p_address ->> 'city'), '') || coalesce('/' || nullif(trim(p_address ->> 'state'), ''), '')
      ),
      ''
    )
  end;
$$;
