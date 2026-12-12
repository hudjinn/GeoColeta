create function public.gc_campaign_recovery_students(p_campaign_id uuid, p_student_id uuid default null)
returns table(student_id uuid, full_name text)
language sql stable security definer set search_path = '' as $$
  select u.id,
    case when length(profile.name) between 1 and 120 and strpos(profile.name, '@') = 0 then profile.name end as full_name
  from public.tb_campanha c
  join public.tb_campanha_membro m on m.campaign_id = c.id
  join public.tb_perfil_usuario p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
  cross join lateral (
    select trim(regexp_replace(u.raw_user_meta_data->>'full_name', '[[:space:]]+', ' ', 'g')) as name
  ) profile
  where c.id = p_campaign_id and c.archived_at is null
    and geocoleta_private.campaign_teacher(c.id)
    and p.role = 'aluno' and u.email_confirmed_at is not null and u.email is not null
    and (p_student_id is null or m.user_id = p_student_id)
  order by full_name nulls last, u.id;
$$;

revoke execute on function public.gc_campaign_recovery_students(uuid, uuid) from public, anon;
grant execute on function public.gc_campaign_recovery_students(uuid, uuid) to authenticated;
notify pgrst, 'reload schema';
