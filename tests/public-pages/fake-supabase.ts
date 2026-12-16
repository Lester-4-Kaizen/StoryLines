import type { SupabaseClient } from '@supabase/supabase-js'

type Row = Record<string, unknown>
type Result = { data: unknown; error: unknown; count?: number }

export const authSessionMissing = Object.assign(new Error('Auth session missing!'), {
  name: 'AuthSessionMissingError',
})

/** A small stand-in for Supabase. Filters are ignored: each table returns the rows it is given. */
export function fakeSupabase(options: {
  userId?: string
  authError?: Error
  tables?: Record<string, Row[]>
  rpcs?: Record<string, Row[]>
}) {
  const requestedTables: string[] = []

  const query = (rows: Row[]) => {
    const result: Result = { data: rows, error: null, count: rows.length }
    const builder: object = new Proxy({}, {
      get(_target, property) {
        if (property === 'then') return (resolve: (value: Result) => unknown) => Promise.resolve(result).then(resolve)
        if (property === 'maybeSingle') return () => Promise.resolve({ data: rows[0] ?? null, error: null })
        return () => builder
      },
    })
    return builder
  }

  const client = {
    auth: {
      getUser: async () => options.userId
        ? { data: { user: { id: options.userId } }, error: null }
        : { data: { user: null }, error: options.authError ?? authSessionMissing },
    },
    from: (table: string) => {
      requestedTables.push(table)
      return query(options.tables?.[table] ?? [])
    },
    rpc: (name: string) => query(options.rpcs?.[name] ?? []),
    storage: { from: () => ({ getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.test/${path}` } }) }) },
  }
  return { client: client as unknown as SupabaseClient, requestedTables }
}
