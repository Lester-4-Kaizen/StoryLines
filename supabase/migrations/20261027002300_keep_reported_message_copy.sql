-- Keeps a copy of a reported message, so unsending it no longer removes the evidence.
-- Nobody can select from community_message_reports directly. Staff see the copy
-- through admin_message_moderation_data, which checks the staff role.

alter table public.community_message_reports
  add column if not exists reported_message_content text,
  add column if not exists reported_message_sender_id uuid references public.profiles (id) on delete set null,
  add column if not exists reported_message_created_at timestamptz;

create or replace function public.save_reported_message_copy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Always filled in from the real message, never from what the browser sends.
  new.reported_message_content := null;
  new.reported_message_sender_id := null;
  new.reported_message_created_at := null;

  if new.message_id is not null then
    select message.content, message.sender_id, message.created_at
    into
      new.reported_message_content,
      new.reported_message_sender_id,
      new.reported_message_created_at
    from public.community_direct_messages as message
    where message.id = new.message_id
      and not message.is_deleted;
  end if;

  return new;
end;
$$;

revoke all on function public.save_reported_message_copy() from public, anon, authenticated;

drop trigger if exists save_reported_message_copy on public.community_message_reports;
create trigger save_reported_message_copy
  before insert on public.community_message_reports
  for each row execute function public.save_reported_message_copy();

-- Open reports whose message still exists. Text that was already unsent can't be recovered.
update public.community_message_reports as report
set reported_message_content = message.content,
    reported_message_sender_id = message.sender_id,
    reported_message_created_at = message.created_at
from public.community_direct_messages as message
where message.id = report.message_id
  and report.status = 'open'
  and report.reported_message_content is null
  and not message.is_deleted;

-- Same as 20261027000900, plus the saved copy in the search, content and context.
create or replace function public.admin_message_moderation_data(
  p_search text default '',
  p_status text default 'open'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_search text := pg_catalog.lower(pg_catalog.btrim(coalesce(p_search, '')));
  v_reports jsonb;
begin
  if v_actor is null or not exists (
    select 1
    from public.profiles as profile
    where profile.id = v_actor
      and profile.staff_role in ('moderator', 'admin')
  ) then
    raise exception using errcode = '42501', message = 'Staff access is required.';
  end if;
  if p_status is null or p_status not in ('open', 'dismissed', 'actioned')
    or char_length(coalesce(p_search, '')) > 200
  then
    raise exception using errcode = '22023', message = 'Invalid message report filter.';
  end if;

  with filtered_reports as (
    select report.*
    from public.community_message_reports as report
    where report.status = p_status
      and (
        v_search = ''
        or exists (
          select 1
          from public.profiles as target_profile
          where target_profile.id = report.reported_user_id
            and (
              pg_catalog.lower(target_profile.display_name) like '%' || v_search || '%'
              or pg_catalog.lower(target_profile.username) like '%' || v_search || '%'
            )
        )
        or exists (
          select 1
          from public.profiles as reporter_profile
          where reporter_profile.id = report.reporter_id
            and (
              pg_catalog.lower(reporter_profile.display_name) like '%' || v_search || '%'
              or pg_catalog.lower(reporter_profile.username) like '%' || v_search || '%'
            )
        )
        or pg_catalog.lower(report.reason) like '%' || v_search || '%'
        or pg_catalog.lower(report.details) like '%' || v_search || '%'
        or pg_catalog.lower(report.reported_message_content) like '%' || v_search || '%'
        or exists (
          select 1
          from public.community_direct_messages as search_message
          where search_message.id = report.message_id
            and pg_catalog.lower(search_message.content) like '%' || v_search || '%'
        )
      )
  ),
  grouped_reports as (
    select
      (array_agg(report.id order by report.created_at, report.id))[1] as id,
      report.message_id,
      report.reported_user_id,
      min(report.created_at) as created_at,
      (array_agg(report.reason order by report.created_at, report.id))[1] as reason,
      count(*)::integer as report_count,
      (array_agg(report.reported_message_content order by report.created_at, report.id)
        filter (where report.reported_message_content is not null))[1] as saved_content,
      (array_agg(report.reported_message_created_at order by report.created_at, report.id)
        filter (where report.reported_message_content is not null))[1] as saved_created_at
    from filtered_reports as report
    group by report.reported_user_id, report.message_id,
      case when report.message_id is null then report.id else null::uuid end
  ),
  report_rows as (
    select
      grouped.*,
      target_profile.display_name as reported_name,
      target_profile.username as reported_username,
      target_profile.roles as reported_roles,
      target_profile.staff_role as reported_staff_role,
      target_profile.created_at as reported_joined_at,
      target_profile.account_status,
      target_profile.suspended_until,
      target_profile.warning_count,
      case
        when (message.id is null or message.is_deleted) and grouped.saved_content is not null
          then grouped.saved_content
        when message.is_deleted then '[Message already deleted]'
        when message.id is null then '[No specific message attached to this report]'
        else message.content
      end as content,
      message.sender_id,
      message.recipient_id,
      message.created_at as message_created_at,
      message.is_deleted
    from grouped_reports as grouped
    join public.profiles as target_profile on target_profile.id = grouped.reported_user_id
    left join public.community_direct_messages as message on message.id = grouped.message_id
  ),
  payloads as (
    select
      report_rows.created_at,
      case
        when report_rows.reason = 'harassment' then 2
        when report_rows.created_at < pg_catalog.now() - interval '24 hours' then 1
        else 0
      end as urgency,
      report_rows.report_count,
      pg_catalog.jsonb_build_object(
        'id', report_rows.id,
        'source', 'message',
        'targetType', 'message',
        'targetId', report_rows.message_id,
        'createdAt', report_rows.created_at,
        'reason', report_rows.reason,
        'content', report_rows.content,
        'context', case
          when (report_rows.sender_id is null or report_rows.is_deleted)
            and report_rows.saved_content is not null then
            'This message was removed after it was reported. The text above was saved with the report. Sent by '
              || report_rows.reported_name || ' on '
              || pg_catalog.to_char(
                report_rows.saved_created_at at time zone 'Asia/Manila',
                'FMMonth FMDD, YYYY, FMHH12:MI AM'
              ) || ' (Philippine time).'
          when report_rows.message_id is null then
            'The reporter did not select a specific message.'
          when report_rows.is_deleted then
            'The reported message was deleted before review.'
          else coalesce((
            select pg_catalog.string_agg(
              context_rows.context_line,
              E'\n' order by context_rows.created_at, context_rows.id
            )
            from (
              (
                select
                  neighbor.created_at,
                  neighbor.id,
                  author.display_name || ': ' ||
                    case when neighbor.is_deleted then '[Message deleted]' else left(neighbor.content, 500) end
                    as context_line
                from public.community_direct_messages as neighbor
                join public.profiles as author on author.id = neighbor.sender_id
                where neighbor.sender_id in (report_rows.sender_id, report_rows.recipient_id)
                  and neighbor.recipient_id in (report_rows.sender_id, report_rows.recipient_id)
                  and neighbor.id <> report_rows.message_id
                  and neighbor.created_at < report_rows.message_created_at
                order by neighbor.created_at desc, neighbor.id desc
                limit 2
              )
              union all
              (
                select
                  report_rows.message_created_at,
                  report_rows.message_id,
                  'REPORTED MESSAGE: ' || coalesce(report_rows.content, '[Message unavailable]')
              )
              union all
              (
                select
                  neighbor.created_at,
                  neighbor.id,
                  author.display_name || ': ' ||
                    case when neighbor.is_deleted then '[Message deleted]' else left(neighbor.content, 500) end
                from public.community_direct_messages as neighbor
                join public.profiles as author on author.id = neighbor.sender_id
                where neighbor.sender_id in (report_rows.sender_id, report_rows.recipient_id)
                  and neighbor.recipient_id in (report_rows.sender_id, report_rows.recipient_id)
                  and neighbor.id <> report_rows.message_id
                  and neighbor.created_at > report_rows.message_created_at
                order by neighbor.created_at, neighbor.id
                limit 2
              )
            ) as context_rows
          ), 'No nearby conversation messages are available.')
        end,
        'reportCount', report_rows.report_count,
        'allReportCount', (
          select count(*)::integer
          from public.community_message_reports as all_reports
          where all_reports.reported_user_id = report_rows.reported_user_id
            and (
              (report_rows.message_id is not null and all_reports.message_id = report_rows.message_id)
              or (report_rows.message_id is null and all_reports.id = report_rows.id)
            )
        ),
        'reportedUser', pg_catalog.jsonb_build_object(
          'id', report_rows.reported_user_id,
          'displayName', report_rows.reported_name,
          'username', report_rows.reported_username,
          'roles', report_rows.reported_roles,
          'staffRole', report_rows.reported_staff_role,
          'joinedAt', report_rows.reported_joined_at,
          'status', case
            when report_rows.account_status = 'suspended'
              and report_rows.suspended_until is not null
              and report_rows.suspended_until <= pg_catalog.now()
              then 'active'
            else report_rows.account_status
          end,
          'suspendedUntil', report_rows.suspended_until,
          'warningCount', report_rows.warning_count,
          'reportCount', (
            (select count(*) from public.community_content_reports as received
              where received.reported_user_id = report_rows.reported_user_id)
            + (select count(*) from public.community_message_reports as received
              where received.reported_user_id = report_rows.reported_user_id)
          )::integer,
          'workCount', (
            select count(*)::integer from public.creator_works as works
            where works.author_id = report_rows.reported_user_id
          ),
          'postCount', (
            select count(*)::integer from public.community_posts as posts
            where posts.author_id = report_rows.reported_user_id
          ),
          'accountHistory', coalesce((
            select pg_catalog.jsonb_agg(history.entry order by history.created_at desc)
            from (
              select
                audit.created_at,
                pg_catalog.jsonb_build_object(
                  'action', audit.action,
                  'note', audit.note,
                  'createdAt', audit.created_at
                ) as entry
              from public.moderation_audit_log as audit
              where audit.target_user_id = report_rows.reported_user_id
              order by audit.created_at desc
              limit 8
            ) as history
          ), '[]'::jsonb)
        ),
        'reporters', coalesce((
          select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
            'id', reporter.id,
            'createdAt', reporter.created_at,
            'reason', reporter.reason,
            'note', reporter.details,
            'user', pg_catalog.jsonb_build_object(
              'id', reporter_profile.id,
              'displayName', reporter_profile.display_name,
              'username', reporter_profile.username
            )
          ) order by reporter.created_at, reporter.id)
          from public.community_message_reports as reporter
          join public.profiles as reporter_profile on reporter_profile.id = reporter.reporter_id
          where reporter.status = p_status
            and reporter.reported_user_id = report_rows.reported_user_id
            and (
              (report_rows.message_id is not null and reporter.message_id = report_rows.message_id)
              or (report_rows.message_id is null and reporter.id = report_rows.id)
            )
        ), '[]'::jsonb)
      ) as payload
    from report_rows
  ),
  limited_payloads as (
    select payload, urgency, report_count, created_at
    from payloads
    order by urgency desc, report_count desc, created_at asc
    limit 500
  )
  select coalesce(pg_catalog.jsonb_agg(
    limited_payloads.payload
    order by limited_payloads.urgency desc, limited_payloads.report_count desc, limited_payloads.created_at asc
  ), '[]'::jsonb)
  into v_reports
  from limited_payloads;

  return pg_catalog.jsonb_build_object(
    'reports', coalesce(v_reports, '[]'::jsonb),
    'stats', pg_catalog.jsonb_build_object(
      'openReports', (
        select count(*)::integer from public.community_message_reports where status = 'open'
      ),
      'urgentReports', (
        select count(*)::integer
        from public.community_message_reports
        where status = 'open'
          and (reason = 'harassment' or created_at < pg_catalog.now() - interval '24 hours')
      ),
      'resolvedThisWeek', (
        select count(*)::integer
        from public.community_message_reports
        where status <> 'open'
          and resolved_at >= pg_catalog.now() - interval '7 days'
      )
    ),
    'activity', (
      select coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'date', days.day::date,
        'reports', (
          select count(*)::integer
          from public.community_message_reports as report
          where report.created_at >= days.day
            and report.created_at < days.day + interval '1 day'
        )
      ) order by days.day), '[]'::jsonb)
      from pg_catalog.generate_series(
        pg_catalog.date_trunc('day', pg_catalog.now()) - interval '13 days',
        pg_catalog.date_trunc('day', pg_catalog.now()),
        interval '1 day'
      ) as days(day)
    )
  );
end;
$$;

revoke all on function public.admin_message_moderation_data(text, text)
  from public, anon, authenticated;
grant execute on function public.admin_message_moderation_data(text, text)
  to authenticated;

notify pgrst, 'reload schema';
