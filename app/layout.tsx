import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { AppStateProvider } from '@/lib/app-state'
import { AppShell } from '@/components/app-shell'

export const metadata: Metadata = {
  title: 'StoryLines — A home for the stories you carry',
  description: 'Read, write, and share stories and illustrated work with your creative community.',
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: '#4b3325',
  userScalable: true,
  viewportFit: 'cover', // lets the page use the safe-area insets around notches and home bars
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className="bg-background" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,400;9..144,600;9..144,700&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap"
        />
      </head>
      <body className="antialiased">
        <AppStateProvider>
          <AppShell>{children}</AppShell>
        </AppStateProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}