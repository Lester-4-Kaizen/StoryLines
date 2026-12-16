-- 20261027000300 added the suspension and ban rules to every table that existed then.
-- This turns that loop into a function, and runs it on the five tables added later.
-- After creating any table, call: select public.apply_moderation_rules('public.<table>');

create or replace function public.apply_moderation_rules(p_table regclass)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_schema name;
  v_name name;
  v_rls boolean;
begin
  select nsp.nspname, cls.relname, cls.relrowsecurity
  into v_schema, v_name, v_rls
  from pg_catalog.pg_class as cls
  join pg_catalog.pg_namespace as nsp on nsp.oid = cls.relnamespace
  where cls.oid = p_table
    and cls.relkind in ('r', 'p');

  if v_schema is distinct from 'public' then
    raise exception 'Moderation rules can only be added to a table in the public schema.';
  end if;
  if not v_rls then
    raise exception 'Turn on row level security for % first.', v_name;
  end if;
  -- Warned and suspended people must still be able to appeal.
  if v_name in ('moderation_warning_appeals', 'moderation_suspension_appeals') then
    raise exception 'Moderation rules must not be added to appeal tables.';
  end if;

  execute pg_catalog.format('drop policy if exists moderation_select_gate on public.%I', v_name);
  execute pg_catalog.format(
    'create policy moderation_select_gate on public.%I as restrictive for select to authenticated using (public.moderation_account_can_read(%L))',
    v_name,
    v_name
  );

  execute pg_catalog.format('drop policy if exists moderation_insert_gate on public.%I', v_name);
  execute pg_catalog.format(
    'create policy moderation_insert_gate on public.%I as restrictive for insert to authenticated with check (public.moderation_account_is_active())',
    v_name
  );

  execute pg_catalog.format('drop policy if exists moderation_update_gate on public.%I', v_name);
  execute pg_catalog.format(
    'create policy moderation_update_gate on public.%I as restrictive for update to authenticated using (public.moderation_account_is_active()) with check (public.moderation_account_is_active())',
    v_name
  );

  execute pg_catalog.format('drop policy if exists moderation_delete_gate on public.%I', v_name);
  execute pg_catalog.format(
    'create policy moderation_delete_gate on public.%I as restrictive for delete to authenticated using (public.moderation_account_is_active())',
    v_name
  );

  execute pg_catalog.format('drop trigger if exists moderation_write_gate on public.%I', v_name);
  execute pg_catalog.format(
    'create trigger moderation_write_gate before insert or update or delete on public.%I for each row execute function public.reject_restricted_account_write()',
    v_name
  );
end;
$$;

revoke all on function public.apply_moderation_rules(regclass) from public, anon, authenticated;

select public.apply_moderation_rules('public.community_shared_conversation_preferences');
select public.apply_moderation_rules('public.community_conversation_updates');
select public.apply_moderation_rules('public.creator_chapter_discussion_reactions');
select public.apply_moderation_rules('public.creator_work_discussion_comments');
select public.apply_moderation_rules('public.creator_work_discussion_comment_reactions');

notify pgrst, 'reload schema';
