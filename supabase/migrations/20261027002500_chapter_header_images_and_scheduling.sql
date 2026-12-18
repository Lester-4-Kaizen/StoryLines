-- Chapter header images and scheduled chapter publishing.
--
-- Visibility still comes only from is_published, so every existing policy and
-- function (reading, comments, reactions, progress, notifications) keeps working
-- unchanged. A scheduled chapter is stored with is_published = false and a
-- publish_at time; a pg_cron job publishes it once that time has passed.

alter table public.creator_work_chapters
  add column if not exists header_image_url text,
  add column if not exists publish_at timestamptz;

alter table public.creator_work_chapters
  drop constraint if exists creator_work_chapters_header_image_url_check;
alter table public.creator_work_chapters
  add constraint creator_work_chapters_header_image_url_check
  check (
    header_image_url is null
    or (char_length(header_image_url) <= 2048 and header_image_url ~ '^https://')
  );

-- Column grants follow the existing pattern for this table.
grant select (header_image_url, publish_at)
  on public.creator_work_chapters to anon, authenticated;
grant insert (header_image_url, publish_at)
  on public.creator_work_chapters to authenticated;
grant update (header_image_url, publish_at)
  on public.creator_work_chapters to authenticated;

create index if not exists creator_work_chapters_publish_at_idx
  on public.creator_work_chapters (publish_at)
  where publish_at is not null;

-- A chapter scheduled for the future can never be published early from the app:
-- whatever the client sends, it stays unpublished until the job runs.
create or replace function public.hold_scheduled_chapter()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.publish_at is not null and new.publish_at > now() then
    new.is_published := false;
  end if;
  return new;
end;
$$;

drop trigger if exists creator_work_chapters_hold_scheduled on public.creator_work_chapters;
create trigger creator_work_chapters_hold_scheduled
  before insert or update on public.creator_work_chapters
  for each row execute function public.hold_scheduled_chapter();

-- Publishes every chapter whose time has come. If its story is still a draft,
-- the story goes live too, together with its chapters that are not scheduled
-- for later (the same thing that happens when the author presses Publish).
create or replace function public.publish_due_chapters()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  due_work_ids uuid[];
  published_count integer;
begin
  select coalesce(array_agg(distinct chapter.work_id), '{}')
    into due_work_ids
    from public.creator_work_chapters as chapter
   where chapter.publish_at is not null
     and chapter.publish_at <= now();

  if cardinality(due_work_ids) = 0 then
    return 0;
  end if;

  update public.creator_works as work
     set status = 'Ongoing',
         updated_at = now()
   where work.id = any (due_work_ids)
     and work.type = 'story'
     and work.status = 'Draft';

  update public.creator_work_chapters as chapter
     set is_published = true,
         publish_at = null,
         updated_at = now()
   where chapter.work_id = any (due_work_ids)
     and (chapter.publish_at is null or chapter.publish_at <= now())
     and (not chapter.is_published or chapter.publish_at is not null);

  get diagnostics published_count = row_count;
  return published_count;
end;
$$;

revoke all on function public.publish_due_chapters() from public, anon, authenticated;
revoke all on function public.hold_scheduled_chapter() from public, anon, authenticated;

-- Run the job every minute. cron.schedule replaces a job with the same name.
create extension if not exists pg_cron with schema pg_catalog;

select cron.schedule(
  'publish-due-chapters',
  '* * * * *',
  $$select public.publish_due_chapters();$$
);
