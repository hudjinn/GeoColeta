create extension if not exists postgis with schema extensions;
create schema if not exists geocoleta_private;
revoke all on schema geocoleta_private from public;
grant usage on schema geocoleta_private to authenticated;
grant usage on schema extensions to authenticated;
set search_path = public, extensions;

create table public.tb_perfil_usuario (
  id uuid primary key references auth.users on delete cascade,
  role text not null default 'aluno' check (role in ('aluno','professor'))
);
create table public.tb_campanha (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users,
  name text not null check (length(trim(name)) between 1 and 160),
  tolerance integer not null check (tolerance in (5,10,15,20)),
  training boolean not null default true,
  real_authorized boolean not null default false,
  check (not training or not real_authorized)
);
create table public.tb_campanha_membro (
  campaign_id uuid not null references public.tb_campanha on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  primary key (campaign_id,user_id)
);

create table public.tb_coleta (
  id uuid primary key,
  owner_id uuid not null references auth.users,
  campaign_id uuid references public.tb_campanha,
  kind text not null check (kind in ('lote','infra','diagnostico')),
  payload jsonb not null,
  revision integer not null check (revision > 0),
  mutation uuid not null,
  completed boolean not null default false,
  deleted boolean not null default false
);
create index on public.tb_coleta (owner_id,id);
create index on public.tb_coleta (campaign_id,id);
create table public.tb_lote (
  id uuid primary key references public.tb_coleta on delete cascade,
  code text not null, collector text not null, municipality text not null,
  district text, street text, house_number text, survey_date date not null, land_use text, occupation text, notes text,
  geom geometry(Polygon,4326) not null check (st_isvalid(geom) and not st_isempty(geom)),
  square_meters double precision not null check (square_meters > 0), perimeter double precision not null check (perimeter > 0)
);
create table public.tb_lote_vertice (
  id uuid primary key default gen_random_uuid(),
  lote_id uuid not null references public.tb_lote on delete cascade,
  sequence integer not null check (sequence > 0),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  geom geometry(Point,4326) not null check (st_x(geom) = longitude and st_y(geom) = latitude),
  utm_e double precision, utm_n double precision,
  reading jsonb not null,
  unique(lote_id,sequence)
);
create table public.tb_praca (
  id uuid primary key,
  owner_id uuid not null references auth.users,
  name text not null, municipality text not null, district text not null
);
create table public.tb_infraestrutura_tipo (
  id uuid primary key default gen_random_uuid(),
  code text unique not null, label text not null, color text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  fields jsonb not null check (jsonb_typeof(fields) = 'array')
);
create table public.tb_infraestrutura (
  id uuid primary key references public.tb_coleta on delete cascade,
  praca_id uuid not null references public.tb_praca,
  tipo_id uuid not null references public.tb_infraestrutura_tipo,
  code text not null, collector text not null, survey_time timestamp not null,
  conservation text not null check (conservation in ('Bom','Regular','Ruim','Inoperante','Não avaliado')),
  notes text, extra jsonb not null check (jsonb_typeof(extra) = 'object'),
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  geom geometry(Point,4326) not null check (st_x(geom) = longitude and st_y(geom) = latitude)
);
create table public.tb_diagnostico_identificacao (
  id uuid primary key references public.tb_coleta on delete cascade,
  interview_code text not null, survey_date date not null, respondent text not null,
  community text, municipality text, territory text, collector text not null,
  consent boolean not null check (consent), fictitious boolean not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  geom geometry(Point,4326) not null check (st_x(geom) = longitude and st_y(geom) = latitude)
);
create table public.tb_diagnostico_psei (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_diagnostico_et (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_diagnostico_ape (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_diagnostico_acp (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_diagnostico_vas (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_diagnostico_obgpt (
  id uuid primary key references public.tb_diagnostico_identificacao on delete cascade,
  answers jsonb not null check (jsonb_typeof(answers) = 'object')
);
create table public.tb_fotografia (
  id uuid primary key,
  collection_id uuid not null references public.tb_coleta on delete cascade,
  path text not null unique,
  caption text not null default '',
  taken_at timestamptz not null,
  desired boolean not null default true,
  ready boolean not null default false
);
create index on public.tb_fotografia (collection_id);
create table public.tb_metadado_coleta (
  id uuid primary key references public.tb_coleta on delete cascade,
  tolerance integer not null check (tolerance in (5,10,15,20)),
  source_srid integer not null default 4326 check (source_srid = 4326),
  delivery_srid integer not null default 4674 check (delivery_srid = 4674),
  reading jsonb, history jsonb not null check (jsonb_typeof(history) = 'array'),
  created_at timestamptz not null, updated_at timestamptz not null
);
create index on public.tb_lote using gist (geom);
create index on public.tb_lote_vertice using gist (geom);
create index on public.tb_infraestrutura using gist (geom);
create index on public.tb_diagnostico_identificacao using gist (geom);

create function geocoleta_private.new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.tb_perfil_usuario (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
create trigger geocoleta_new_user after insert on auth.users for each row execute function geocoleta_private.new_user();
insert into public.tb_perfil_usuario(id) select id from auth.users on conflict do nothing;

create function geocoleta_private.is_teacher() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from public.tb_perfil_usuario where id=auth.uid() and role='professor')
$$;
create function geocoleta_private.campaign_teacher(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select geocoleta_private.is_teacher() and exists(select from public.tb_campanha where id=p_id and owner_id=auth.uid())
$$;
create function geocoleta_private.campaign_access(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select geocoleta_private.campaign_teacher(p_id) or exists(
    select from public.tb_campanha_membro where campaign_id=p_id and user_id=auth.uid()
  )
$$;
create function geocoleta_private.collection_access(p_id uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from public.tb_coleta c where c.id=p_id and not c.deleted
    and (c.owner_id=auth.uid() or geocoleta_private.campaign_teacher(c.campaign_id)))
$$;

do $$
declare t text;
begin
  foreach t in array array['tb_perfil_usuario','tb_campanha','tb_campanha_membro','tb_coleta','tb_lote','tb_lote_vertice','tb_praca',
    'tb_infraestrutura_tipo','tb_infraestrutura','tb_diagnostico_identificacao','tb_diagnostico_psei','tb_diagnostico_et',
    'tb_diagnostico_ape','tb_diagnostico_acp','tb_diagnostico_vas','tb_diagnostico_obgpt','tb_fotografia','tb_metadado_coleta']
  loop
    execute format('alter table public.%I enable row level security',t);
    execute format('revoke all on public.%I from public, anon, authenticated',t);
    execute format('grant select on public.%I to authenticated',t);
    -- Escrita é concedida exclusivamente às RPCs com validação e controle de versão.
    execute format('create policy no_insert on public.%I for insert to authenticated with check (false)',t);
    execute format('create policy no_update on public.%I for update to authenticated using (false) with check (false)',t);
    execute format('create policy no_delete on public.%I for delete to authenticated using (false)',t);
  end loop;
  foreach t in array array['tb_lote','tb_infraestrutura','tb_diagnostico_identificacao','tb_diagnostico_psei','tb_diagnostico_et',
    'tb_diagnostico_ape','tb_diagnostico_acp','tb_diagnostico_vas','tb_diagnostico_obgpt','tb_metadado_coleta']
  loop
    execute format('create policy authorized_read on public.%I for select to authenticated using (geocoleta_private.collection_access(id))',t);
  end loop;
end;
$$;
create policy own_profile on public.tb_perfil_usuario for select to authenticated using (id=(select auth.uid()));
create policy campaign_read on public.tb_campanha for select to authenticated using (geocoleta_private.campaign_access(id));
create policy membership_read on public.tb_campanha_membro for select to authenticated using (user_id=(select auth.uid()) or geocoleta_private.campaign_teacher(campaign_id));
create policy category_read on public.tb_infraestrutura_tipo for select to authenticated using (true);
create policy square_read on public.tb_praca for select to authenticated using (owner_id=(select auth.uid()));
create policy collection_read on public.tb_coleta for select to authenticated using (
  owner_id=(select auth.uid()) or (not deleted and geocoleta_private.campaign_teacher(campaign_id))
);
create policy vertex_read on public.tb_lote_vertice for select to authenticated using (geocoleta_private.collection_access(lote_id));
create policy photo_read on public.tb_fotografia for select to authenticated using (desired and ready and geocoleta_private.collection_access(collection_id));

create function public.gc_campaign_create(p_name text,p_tolerance integer,p_training boolean) returns uuid
language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
  if not geocoleta_private.is_teacher() then raise exception 'Acesso de professor necessário' using errcode='42501'; end if;
  insert into public.tb_campanha(owner_id,name,tolerance,training) values(auth.uid(),trim(p_name),p_tolerance,p_training) returning id into result;
  return result;
end;
$$;
create function public.gc_campaign_join(p_id uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or not exists(select from public.tb_campanha where id=p_id and training) then
    raise exception 'Código de campanha de treinamento inválido ou indisponível' using errcode='42501';
  end if;
  insert into public.tb_campanha_membro values(p_id,auth.uid()) on conflict do nothing;
end;
$$;

revoke execute on all functions in schema geocoleta_private from public,anon,authenticated;
grant execute on function geocoleta_private.campaign_teacher(uuid), geocoleta_private.campaign_access(uuid), geocoleta_private.collection_access(uuid) to authenticated;
revoke execute on function public.gc_campaign_create(text,integer,boolean),public.gc_campaign_join(uuid) from public,anon;
grant execute on function public.gc_campaign_create(text,integer,boolean),public.gc_campaign_join(uuid) to authenticated;
