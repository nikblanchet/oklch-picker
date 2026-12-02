-- Lets admins sort entries into groups, such as Work and Friends. Each group
-- gets its own winner. Run it after the other migrations. Safe to run more
-- than once.

-- Not encrypted, unlike the names, so it must not describe a single person
alter table contest.entries add column if not exists group_name text
  check (group_name <> '' and length(group_name) <= 40);

-- A blank label takes the entry out of its group
create or replace function public.admin_set_group(
  contest_year smallint,
  entry_id text,
  label text
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform contest.require_admin();
  -- `updated_at` stays as it is: it tells when the entrant made a change
  update contest.entries
  set group_name = nullif(btrim(label), '')
  where year = contest_year and id::text = entry_id;
end
$$;

revoke all on function public.admin_set_group from public, anon, authenticated;
grant execute on function public.admin_set_group to authenticated;

notify pgrst, 'reload schema';
