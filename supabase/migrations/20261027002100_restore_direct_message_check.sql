-- Restores the follow / existing chat / block / restrict check on direct messages.
-- 20261026000200 recreated this policy for work sharing and left that check out.
-- Every other condition below is unchanged from 20261026000200.

drop policy if exists "Users can send messages as themselves" on public.community_direct_messages;
create policy "Users can send messages as themselves"
  on public.community_direct_messages for insert
  to authenticated
  with check (
    (select auth.uid()) = sender_id
    and community_direct_messages.sender_id <> community_direct_messages.recipient_id
    and public.can_send_community_direct_message(
      community_direct_messages.sender_id,
      community_direct_messages.recipient_id
    )
    and (
      community_direct_messages.reply_to_message_id is null
      or public.can_reply_to_community_message(
        community_direct_messages.reply_to_message_id,
        community_direct_messages.sender_id,
        community_direct_messages.recipient_id
      )
    )
    and (
      community_direct_messages.work_id is null
      or exists (
        select 1
        from public.creator_works as work
        where work.id = community_direct_messages.work_id
          and work.author_id = (select auth.uid())
          and work.status <> 'Draft'
          and work.type in ('story', 'comic')
      )
    )
  );
