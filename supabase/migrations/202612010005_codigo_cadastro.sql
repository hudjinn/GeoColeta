create table geocoleta_private.signup_codes (
  teacher_id uuid primary key references auth.users(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9a-f]{24}$'),
  expires_at timestamptz not null
);
revoke all on table geocoleta_private.signup_codes from public, anon, authenticated;

create function public.gc_signup_code_enabled() returns boolean
language sql immutable set search_path = '' as $$
  select true
$$;

create function public.gc_signup_code() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  teacher uuid := auth.uid();
  invitation geocoleta_private.signup_codes%rowtype;
begin
  if not geocoleta_private.is_teacher() then
    raise exception 'Apenas professores podem gerar códigos de cadastro.' using errcode='42501';
  end if;

  -- Uma linha por professor. Chamadas simultâneas reutilizam o mesmo código ativo.
  insert into geocoleta_private.signup_codes (teacher_id,code,expires_at)
    values (teacher, left(replace(gen_random_uuid()::text,'-',''),24), clock_timestamp() + interval '24 hours')
  on conflict (teacher_id) do update
    set code=excluded.code,expires_at=clock_timestamp() + interval '24 hours'
    where signup_codes.expires_at <= clock_timestamp()
  returning * into invitation;
  if not found then
    select * into strict invitation from geocoleta_private.signup_codes where teacher_id=teacher;
  end if;
  return jsonb_build_object('code',invitation.code,'expires_at',invitation.expires_at);
end;
$$;

create function geocoleta_private.signup_code_valid(p_code text) returns boolean
language sql set search_path = '' as $$
  select coalesce(length(p_code) <= 64 and exists (
    select from geocoleta_private.signup_codes as invitation
    join public.tb_perfil_usuario as profile on profile.id=invitation.teacher_id and profile.role='professor'
    where invitation.code=lower(regexp_replace(p_code,'[-[:space:]]','','g'))
      and invitation.expires_at > clock_timestamp()
  ), false)
$$;

-- Configurar esta função como Before User Created em Authentication → Auth Hooks.
create function public.gc_require_signup_code(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  supplied text := coalesce(
    event #>> '{user,user_metadata,geocoleta_signup_code}',
    event #>> '{user,raw_user_meta_data,geocoleta_signup_code}'
  );
begin
  if nullif(trim(event #>> '{user,email}'),'') is not null
    and coalesce(event #>> '{user,app_metadata,provider}','email') = 'email'
    and geocoleta_private.signup_code_valid(supplied) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error',jsonb_build_object(
    'http_code',400,'message','Código de cadastro inválido ou expirado. Peça um código válido ao professor.'
  ));
end;
$$;

-- O Auth relê o usuário após inseri-lo. Uma conta liberada por código segue
-- diretamente para a sessão, sem acionar a mensagem de confirmação.
create function geocoleta_private.confirm_signup_by_code() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if nullif(trim(new.email),'') is null
    or coalesce(new.raw_app_meta_data->>'provider','email') <> 'email'
    or not geocoleta_private.signup_code_valid(new.raw_user_meta_data->>'geocoleta_signup_code') then
    raise exception 'Código de cadastro inválido ou expirado.' using errcode='22023';
  end if;
  new.email_confirmed_at := coalesce(new.email_confirmed_at,clock_timestamp());
  new.raw_user_meta_data := new.raw_user_meta_data - 'geocoleta_signup_code';
  return new;
end;
$$;
create trigger geocoleta_confirm_signup_by_code before insert on auth.users
for each row when (new.raw_user_meta_data ? 'geocoleta_signup_code')
execute function geocoleta_private.confirm_signup_by_code();

-- O Auth também copia os dados do cadastro para a identidade de e-mail.
create function geocoleta_private.strip_identity_signup_code() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.identity_data := new.identity_data - 'geocoleta_signup_code';
  return new;
end;
$$;
create trigger geocoleta_strip_identity_signup_code before insert on auth.identities
for each row when (new.identity_data ? 'geocoleta_signup_code')
execute function geocoleta_private.strip_identity_signup_code();

revoke execute on function public.gc_signup_code() from public, anon;
grant execute on function public.gc_signup_code() to authenticated;
revoke execute on function public.gc_signup_code_enabled() from public;
grant execute on function public.gc_signup_code_enabled() to anon, authenticated;
revoke execute on function public.gc_require_signup_code(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.gc_require_signup_code(jsonb) to supabase_auth_admin;
revoke execute on function geocoleta_private.signup_code_valid(text),geocoleta_private.confirm_signup_by_code(),
  geocoleta_private.strip_identity_signup_code() from public, anon, authenticated;
notify pgrst, 'reload schema';
