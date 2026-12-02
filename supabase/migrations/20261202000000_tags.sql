-- Lets an entry be in several groups at once, and puts groups inside groups.
-- Replaces the single group of the previous migration and keeps what was
-- set there. Run it after the other migrations, right before deploying the
-- code which needs it: the older admin panel cannot change groups after it.
-- Safe to run more than once.

-- A tag is a path, such as `Friends/Choir`. Whoever has it is in
-- `Friends` too, so only the innermost tags are stored.
create or replace function contest.clean_tags(labels text[]) returns text[]
language sql immutable set search_path = '' as $$
  with paths as (
    select distinct array_to_string(array(
      select btrim(name)
      from unnest(string_to_array(label, '/')) with ordinality as part (name, at)
      where btrim(name) <> ''
      order by at
    ), '/') as path
    from unnest(coalesce(labels, '{}')) label
  )
  select coalesce(array_agg(path order by path), '{}')
  from paths
  where path <> '' and not exists (
    select from paths inner_tag
    where starts_with(inner_tag.path, paths.path || '/')
  )
$$;

create or replace function contest.are_tags(tags text[]) returns boolean
language sql immutable set search_path = '' as $$
  select cardinality(tags) <= 20 and not exists (
    select from unnest(tags) tag
    -- Three names of 40 characters, and no name may be blank
    where tag is null or length(tag) > 122 or tag ~ '(^|/)\s*(/|$)'
  )
$$;

-- Not encrypted, unlike the names, so it must not describe a single person
alter table contest.entries add column if not exists tags text[]
  not null default '{}' check (contest.are_tags(tags));

do $$
begin
  if exists (
    select from information_schema.columns
    where table_schema = 'contest' and table_name = 'entries'
      and column_name = 'group_name'
  ) then
    -- A slash had no meaning in the name of a group
    update contest.entries set tags = array[replace(group_name, '/', '-')]
    where group_name is not null and tags = '{}';
    alter table contest.entries drop column group_name;
  end if;
end
$$;
drop function if exists public.admin_set_group(smallint, text, text);

-- Replaces all tags of an entry. An empty list takes it out of every group.
create or replace function public.admin_set_tags(
  contest_year smallint,
  entry_id text,
  labels text[]
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform contest.require_admin();
  -- `updated_at` stays as it is: it tells when the entrant made a change
  update contest.entries
  set tags = contest.clean_tags(labels)
  where year = contest_year and id::text = entry_id;
end
$$;

revoke all on function
  contest.clean_tags,
  contest.are_tags,
  public.admin_set_tags
from public, anon, authenticated;
grant execute on function public.admin_set_tags to authenticated;

notify pgrst, 'reload schema';
