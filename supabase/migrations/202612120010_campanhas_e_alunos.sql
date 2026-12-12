create or replace function geocoleta_private.campaign_access(p_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select geocoleta_private.campaign_teacher(p_id)
    or exists (
      select from public.tb_campanha_membro where campaign_id = p_id and user_id = auth.uid()
    )
    or exists (
      select from public.tb_campanha c
      join public.tb_perfil_usuario p on p.id = auth.uid() and p.role = 'aluno'
      where c.id = p_id and c.training and c.archived_at is null
    )
$$;

create function geocoleta_private.register_campaign_submission() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.campaign_id is not null and new.owner_id = auth.uid()
    and exists (
      select from public.tb_campanha c where c.id = new.campaign_id and c.training and c.archived_at is null
    )
    and exists (
      select from public.tb_perfil_usuario p where p.id = new.owner_id and p.role = 'aluno'
    ) then
    insert into public.tb_campanha_membro(campaign_id, user_id)
      values (new.campaign_id, new.owner_id) on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger register_campaign_submission
after insert or update of campaign_id on public.tb_coleta
for each row execute function geocoleta_private.register_campaign_submission();

revoke execute on function geocoleta_private.register_campaign_submission() from public, anon, authenticated;

create function public.gc_project_students(p_after uuid default null)
returns table(student_id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select u.id,
    case when length(profile.name) between 1 and 120 and strpos(profile.name, '@') = 0 then profile.name end
  from public.tb_perfil_usuario p
  join auth.users u on u.id = p.id
  cross join lateral (
    select trim(regexp_replace(u.raw_user_meta_data->>'full_name', '[[:space:]]+', ' ', 'g')) as name
  ) profile
  where geocoleta_private.is_teacher() and p.role = 'aluno'
    and (p_after is null or u.id > p_after)
  order by u.id
  limit 100
$$;

revoke execute on function public.gc_project_students(uuid) from public, anon;
grant execute on function public.gc_project_students(uuid) to authenticated;
notify pgrst, 'reload schema';
