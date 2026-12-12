create table geocoleta_private.project_recovery_admins (
  user_id uuid primary key references public.tb_perfil_usuario(id) on delete cascade
);

revoke all on table geocoleta_private.project_recovery_admins from public, anon, authenticated;

create function public.gc_project_recovery_allowed(p_student_id uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select geocoleta_private.is_teacher()
    and exists (
      select from geocoleta_private.project_recovery_admins where user_id = auth.uid()
    )
    and (
      p_student_id is null or exists (
        select from public.tb_perfil_usuario p
        join auth.users u on u.id = p.id
        where p.id = p_student_id and p.role = 'aluno'
          and u.email is not null and u.email_confirmed_at is not null
      )
    )
$$;

revoke execute on function public.gc_project_recovery_allowed(uuid) from public, anon;
grant execute on function public.gc_project_recovery_allowed(uuid) to authenticated;
notify pgrst, 'reload schema';
