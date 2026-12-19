import { expect, it } from 'vitest'

const files = import.meta.glob(['../../../supabase/migrations/*.sql', '../../../supabase/functions/data-export/index.ts'],
  { query: '?raw', import: 'default', eager: true }) as Record<string, string>

it('o manifest da exportação grava a versão da última migração que mexe na lista de tabelas', () => {
  const changes = Object.entries(files)
    .filter(([path, sql]) => path.endsWith('.sql')
      // Comentários fora: os cabeçalhos citam o `delete` da reversão.
      && /\b(insert\s+into|update|delete\s+from)\s+app\.data_export_tables\b/i.test(sql.replace(/--.*$/gm, '')))
    .map(([path]) => path.split('/').pop()!.split('_')[0]!)
    .sort()
  const code = Object.entries(files).find(([path]) => path.endsWith('index.ts'))![1]
  expect(changes.length).toBeGreaterThan(0)
  expect(code.match(/SCHEMA_VERSION = '(\d+)'/)?.[1]).toBe(changes.at(-1))
})
