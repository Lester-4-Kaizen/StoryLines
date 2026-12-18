# StoryLines

StoryLines is a web platform for reading, writing and discussing serialized stories and comics. This document describes how the system is built: its architecture, data model, security model and deployment.

## Architecture overview

```
 Browser (React 19 client components)
   │  Supabase JS client (publishable key + user session)
   │
   ├──► Next.js 16 on Vercel ──────────────┐
   │      App Router pages (server shells)  │  @supabase/ssr server client
   │      proxy.ts (session refresh)        │  (same publishable key,
   │      Route handlers in app/api/*       │   user's cookies)
   │                                        ▼
   └──────────────────────────────►  Supabase
                                       Postgres + Row Level Security
                                       Auth (email, Google, Facebook)
                                       Storage (avatars, covers, post images)
                                       Edge Function: delete-account
                                     Cloudflare Images (comic pages)
```

The app is a thin Next.js front end over Supabase. Almost all reads and writes go straight from the browser to Postgres through the Supabase client. **Postgres is the security boundary:** every table has Row Level Security, column-level grants and, where needed, triggers. The Next.js server never holds a service-role key.

## Technology

| Layer | Choice |
|---|---|
| Framework | Next.js 16 (App Router, Turbopack, React Compiler lint rules), React 19, TypeScript 5.7 |
| Styling | Tailwind CSS v4 plus a hand-written design system in `app/globals.css`, using `--sl-*` design tokens for light and dark themes |
| UI primitives | Base UI, lucide-react icons, shadcn-style components in `components/ui` |
| Backend | Supabase: Postgres, Auth, Storage, Edge Functions (Deno) |
| Media | Supabase Storage for covers, avatars and post images; Cloudflare Images for comic pages |
| Text diffing | `diff` (jsdiff) for chapter version comparison |
| Hosting | Vercel, with Vercel Analytics |
| Tests | Vitest (`tests/**/*.test.ts`) |
| Package manager | pnpm |

## Request flow

1. **Session refresh.** `proxy.ts` (the Next.js 16 replacement for middleware) runs on every non-asset request and calls `lib/supabase/update-session.ts`. That function refreshes the Supabase auth cookies, sends guests on protected routes to `/login?next=…`, and blocks accounts whose moderation status forbids access.
2. **Page shell.** Route files in `app/` are small server components. They resolve the optional user (`lib/auth/optional-user.ts`) and render a client view from `components/views` or `components/creator`.
3. **Client state.** `app/layout.tsx` wraps everything in `AppStateProvider` (`lib/app-state.tsx`) and `AppShell`, which provide the header, bottom navigation, theme and account status. Feature stores such as `lib/works-store.tsx` and `lib/community-store.tsx` are React context providers that load from and write to Supabase.
4. **Server-only work** goes through route handlers in `app/api`:
   - `api/auth/username`: checks whether a username is available.
   - `api/creator/comic-upload`: uploads comic pages to Cloudflare Images using server-side credentials.
   - `api/admin`: staff console data, checked against the caller's database staff role.
5. **Privileged operations** that need the service role, such as deleting an account and its stored files, run in the Supabase Edge Function `supabase/functions/delete-account`, never in Next.js.

## Data model

The schema is defined only by the SQL files in `supabase/migrations`, applied in filename order. The main table groups are:

| Domain | Tables |
|---|---|
| Accounts | `profiles` (one row per auth user, created by an auth trigger) |
| Creator works | `creator_works`, `creator_work_chapters`, `creator_comic_pages`, `creator_story_notes`, `creator_chapter_versions` |
| Reading | `library_saved_works`, `library_reading_progress`, `library_chapter_reading_progress`, `creator_work_views`, `creator_work_likes` |
| Discussion | `creator_chapter_comments`, `creator_work_discussion_comments` and their reaction tables |
| Community | `community_posts`, `community_post_comments`, `community_post_likes`, `community_saved_posts`, `community_follows`, feed mutes and hidden posts |
| Messaging | `community_direct_messages`, `community_message_requests`, `community_message_reactions`, conversation states, preferences and mutes, account controls (block and restrict) |
| Collaboration | `collaboration_requests` |
| Notifications | `user_notifications`, followed-update read receipts |
| Moderation | `community_content_reports`, `community_message_reports`, `moderation_warning_appeals`, `moderation_suspension_appeals`, `moderation_audit_log` |

Chapters are unique per `(work_id, chapter_number)`. Reordering renumbers rows through a temporary offset so the constraint holds at every step. Scheduled chapters are held unpublished by a trigger until their `publish_at` time.

Complex or multi-row operations are Postgres functions (RPCs), called with `supabase.rpc(...)`. Examples include recording reading progress, setting conversation state, submitting a report, and every staff moderation action.

## Security model

- **Keys:** the browser and the Next.js server use only the publishable (or legacy anon) key. The service-role key exists only as an Edge Function secret.
- **Row Level Security** is enabled on every public table. Policies tie rows to `auth.uid()`.
- **Column grants:** `anon` and `authenticated` get per-column `select`, `insert` and `update` grants, so clients cannot write server-owned columns such as ids, timestamps, staff roles or hidden flags.
- **Blocking:** blocked accounts and their content are filtered out in policies, so the database itself hides them, not the UI.
- **Moderation gate:** `apply_moderation_rules(regclass)` attaches restrictive policies and a write-gate trigger to a table.
  - Suspended accounts may read only public community content.
  - Banned accounts may not read or write app data or storage.
  - New tables opt in by calling this function in their migration.
- **Staff access:** the staff role is stored in `profiles.staff_role`, which clients cannot read or write. Admin pages, `api/admin` and every staff RPC check it again on the server.
- **Report abuse controls:** reports are submitted through an RPC. It validates the target, rejects duplicates and limits each reporter to five reports per hour.

## Moderation system

The staff console at `/admin` lists content and message reports, account warnings, suspensions, bans and appeals.

- Every staff action is an audited RPC that writes to `moderation_audit_log` and can notify both the reporter and the reported user through `user_notifications`.
- When a message is reported, a copy is kept, so unsending it does not erase evidence.
- Users can appeal warnings and suspensions from Settings or from the `/account-restricted` screen.

## Media and storage

| Asset | Storage | Access |
|---|---|---|
| Profile avatars and banners | Storage bucket `avatars` | Public read; owner write |
| Work covers and chapter header images | Storage bucket `work-covers` | Public read; owner write |
| Community post images | Storage bucket `community-post-images` | Public read, JPEG only, 8 MB limit |
| Comic pages | Cloudflare Images, through `api/creator/comic-upload` | Delivered by Cloudflare URL |

Client uploads go through `lib/creator-image-upload.ts`, which checks size and type before uploading.

## Client-side subsystems

- **Chapter editor** (`components/creator/story-editor-view.tsx`): rich-text writing with autosave, reading-comfort settings, scheduling, and a full-screen phone layout with bottom sheets.
- **Version history:**
  - `lib/version-store.ts` keeps chapter snapshots in IndexedDB, falling back to localStorage. It keeps the newest 50 per chapter plus every published version.
  - Once a chapter is saved and the `creator_chapter_versions` table exists, snapshots sync to that table through `lib/version-store-remote.ts`. If the table is missing, versions stay on the device.
  - `lib/chapter-diff.ts` compares versions paragraph by paragraph, then word by word, in small time slices so typing stays smooth.
- **Theme:** light and dark themes come from `--sl-*` CSS custom properties, toggled by a `dark` class on `<html>`. Motion respects `prefers-reduced-motion`.
- **PWA:** `app/manifest.ts` and an install panel make the site installable.

## Repository layout

```
app/                 Routes (App Router), globals.css, manifest, API route handlers
  api/               Server-only endpoints (auth, admin, creator uploads)
  admin/             Staff moderation console
components/
  views/             Page-level client views (home, browse, reader, messages, …)
  creator/           Creator studio: dashboard, works, story and comic editors
  shared/            Reusable components (dialogs, cover field, comment threads, …)
  moderation/ profile/ settings/ auth/ ui/
lib/                 Supabase clients, context stores, data helpers, validation
  supabase/          Browser and server clients, session refresh
  auth/ admin/ moderation/
supabase/
  migrations/        Ordered SQL schema, policies, grants, functions and triggers
  functions/         Edge Functions (delete-account)
tests/               Vitest suites (auth, editor, moderation, public pages)
proxy.ts             Request proxy: session refresh and route protection
```

## Running locally

1. Install dependencies: `pnpm install`
2. Create `.env.local`:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=https://<project-ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable-key>
   # Optional, only for comic uploads:
   CLOUDFLARE_ACCOUNT_ID=…
   CLOUDFLARE_IMAGES_API_TOKEN=…
   CLOUDFLARE_IMAGES_DELIVERY_HASH=…
   ```
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` is accepted as a legacy alternative to the publishable key.
3. Apply every file in `supabase/migrations` to your Supabase project in filename order.
4. Start the app with `pnpm dev`. Check your work with `pnpm lint`, `pnpm test` and `pnpm build`. The build also runs type checks.

## Deployment

- **Vercel** builds the `main` branch for production at `https://story-lines.vercel.app`. It needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in the Production, Preview and Development environments, plus the Cloudflare variables if comic uploads are used.
- **Supabase Auth:**
  - Set the Site URL to `https://story-lines.vercel.app`.
  - Allow these redirect URLs:
    - `http://localhost:3000/auth/callback`
    - `https://story-lines.vercel.app/auth/callback`
    - the project's Vercel preview pattern; never use `https://*.vercel.app`.
  - Enable the Email, Google and Facebook providers there. OAuth secrets live only in Supabase.
- **Edge Function:** deploy `supabase/functions/delete-account` with the Supabase CLI. It reads `SUPABASE_SERVICE_ROLE_KEY` from its own secrets.
- **Database changes** ship as new migration files and are applied to the project before deploying code that depends on them.
- **First administrator:** set `profiles.staff_role = 'admin'` on that account using the Supabase SQL editor.
