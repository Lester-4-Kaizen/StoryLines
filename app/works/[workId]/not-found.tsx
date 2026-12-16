import Link from 'next/link'
import { Panel } from '@/components/shared/panel'

export default function WorkNotFound() {
  return (
    <Panel className="mx-auto max-w-3xl p-6">
      <h1 className="font-serif text-2xl font-bold">Hindi makita ang gawa</h1>
      <p className="mt-2 text-sm text-muted-foreground">Baka mali ang link, o hindi na available ang gawang ito.</p>
      <Link href="/browse" className="mt-4 inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-bold text-accent-foreground">
        Mag-browse ng mga gawa
      </Link>
    </Panel>
  )
}
