-- Chapter version history, synced across the author's devices.
-- Each row is one snapshot of a chapter's title and text. Only the author can read,
-- add or remove them; readers never see versions.

create table if not exists public.creator_chapter_versions (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  work_id uuid not null references public.creator_works (id) on delete cascade,
  chapter_id uuid not null references public.creator_work_chapters (id) on delete cascade,
  source text not null check (source in ('autosave', 'draft', 'publish', 'restore', 'manual')),
  title text not null default '' check (char_length(title) <= 300),
  content text not null default '' check (char_length(content) <= 300000),
  word_count integer not null default 0 check (word_count >= 0),
  -- Versions kept on a device before syncing keep their original time,
  -- but none may claim to be from the future.
  created_at timestamptz not null default now() check (created_at <= now() + interval '5 minutes')
);

create index if not exists creator_chapter_versions_chapter_idx
  on public.creator_chapter_versions (chapter_id, created_at desc);

alter table public.creator_chapter_versions enable row level security;

revoke all on public.creator_chapter_versions from anon, authenticated;
grant select, delete on public.creator_chapter_versions to authenticated;
grant insert (work_id, chapter_id, source, title, content, word_count, created_at)
  on public.creator_chapter_versions to authenticated;

drop policy if exists "Authors read their chapter versions" on public.creator_chapter_versions;
create policy "Authors read their chapter versions"
  on public.creator_chapter_versions for select to authenticated
  using (author_id = auth.uid());

-- The chapter must belong to the work, and the work to the author
drop policy if exists "Authors add versions of their own chapters" on public.creator_chapter_versions;
create policy "Authors add versions of their own chapters"
  on public.creator_chapter_versions for insert to authenticated
  with check (
    author_id = auth.uid()
    and exists (
      select 1
      from public.creator_work_chapters as chapter
      join public.creator_works as work on work.id = chapter.work_id
      where chapter.id = creator_chapter_versions.chapter_id
        and chapter.work_id = creator_chapter_versions.work_id
        and work.author_id = auth.uid()
    )
  );

drop policy if exists "Authors remove their chapter versions" on public.creator_chapter_versions;
create policy "Authors remove their chapter versions"
  on public.creator_chapter_versions for delete to authenticated
  using (author_id = auth.uid());

-- Keeps the newest 50 versions per chapter; Published versions are always kept.
create or replace function public.prune_chapter_versions()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.creator_chapter_versions
  where id in (
    select id
    from public.creator_chapter_versions
    where chapter_id = new.chapter_id
      and source <> 'publish'
    order by created_at desc
    offset 50
  );
  return null;
end;
$$;

drop trigger if exists creator_chapter_versions_prune on public.creator_chapter_versions;
create trigger creator_chapter_versions_prune
  after insert on public.creator_chapter_versions
  for each row execute function public.prune_chapter_versions();

-- Suspended and banned accounts follow the same rules as on every other table
select public.apply_moderation_rules('public.creator_chapter_versions');

notify pgrst, 'reload schema';
