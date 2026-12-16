-- After an unblock, the old chat stays readable but no longer counts as an existing chat.
-- Either person needs a new follow or an accepted message request to send again.
-- Run 20261027002200 first.

create table if not exists public.community_chat_resets (
  user_low_id uuid not null references public.profiles (id) on delete cascade,
  user_high_id uuid not null references public.profiles (id) on delete cascade,
  reset_at timestamptz not null default now(),
  primary key (user_low_id, user_high_id),
  constraint community_chat_resets_order check (user_low_id < user_high_id)
);

alter table public.community_chat_resets enable row level security;
-- No grants or read policies: only the functions below use this table.
revoke all on table public.community_chat_resets from public, anon, authenticated;
select public.apply_moderation_rules('public.community_chat_resets');

create or replace function public.reset_chat_when_account_blocked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'blocked'
    and (tg_op = 'INSERT' or old.status is distinct from new.status)
  then
    insert into public.community_chat_resets as resets (user_low_id, user_high_id, reset_at)
    values (
      least(new.owner_id, new.account_id),
      greatest(new.owner_id, new.account_id),
      pg_catalog.now()
    )
    on conflict (user_low_id, user_high_id) do update
      set reset_at = excluded.reset_at;
  end if;
  return new;
end;
$$;

revoke all on function public.reset_chat_when_account_blocked() from public, anon, authenticated;

drop trigger if exists community_message_account_controls_reset_chat
  on public.community_message_account_controls;
create trigger community_message_account_controls_reset_chat
  after insert or update of status on public.community_message_account_controls
  for each row execute function public.reset_chat_when_account_blocked();

-- People who are blocked right now.
insert into public.community_chat_resets (user_low_id, user_high_id)
select distinct
  least(controls.owner_id, controls.account_id),
  greatest(controls.owner_id, controls.account_id)
from public.community_message_account_controls as controls
where controls.status = 'blocked'
on conflict (user_low_id, user_high_id) do nothing;

-- Same as 20261025000700, except that messages from before a block don't count as an existing chat.
create or replace function public.can_send_community_direct_message(
  p_sender_id uuid,
  p_recipient_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select auth.uid()) = p_sender_id
    and p_sender_id <> p_recipient_id
    and not exists (
      select 1
      from public.community_message_account_controls as controls
      where controls.status = 'blocked'
        and (
          (controls.owner_id = p_sender_id and controls.account_id = p_recipient_id)
          or (controls.owner_id = p_recipient_id and controls.account_id = p_sender_id)
        )
    )
    and not exists (
      select 1
      from public.community_message_account_controls as controls
      where controls.owner_id = p_recipient_id
        and controls.account_id = p_sender_id
        and controls.status = 'restricted'
    )
    and (
      exists (
        select 1
        from public.community_follows as follows
        where follows.follower_id = p_recipient_id
          and follows.creator_id = p_sender_id
      )
      or exists (
        select 1
        from public.community_direct_messages as messages
        where (
            (messages.sender_id = p_sender_id and messages.recipient_id = p_recipient_id)
            or (messages.sender_id = p_recipient_id and messages.recipient_id = p_sender_id)
          )
          and not exists (
            select 1
            from public.community_chat_resets as resets
            where resets.user_low_id = least(p_sender_id, p_recipient_id)
              and resets.user_high_id = greatest(p_sender_id, p_recipient_id)
              and messages.created_at <= resets.reset_at
          )
      )
    );
$$;

revoke all on function public.can_send_community_direct_message(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_send_community_direct_message(uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
