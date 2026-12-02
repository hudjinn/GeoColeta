create function geocoleta_private.point_from_reading(p jsonb) returns extensions.geometry
language plpgsql immutable set search_path = pg_catalog, extensions as $$
declare lat double precision; lon double precision;
begin
  if jsonb_typeof(p->'latitude') is distinct from 'number' or jsonb_typeof(p->'longitude') is distinct from 'number'
    or p->>'source' is distinct from 'EPSG:4326' or coalesce(p->>'method','') not in ('gps','manual','demo','mean') then
    raise exception 'Metadados de coordenada inválidos' using errcode='22023';
  end if;
  lat := (p->>'latitude')::double precision;
  lon := (p->>'longitude')::double precision;
  if not (lat between -90 and 90 and lon between -180 and 180) or
    (p->>'method'='gps' and (jsonb_typeof(p->'accuracy') is distinct from 'number' or (p->>'accuracy')::numeric < 0)) then
    raise exception 'Coordenada ou estimativa inválida' using errcode='22023';
  end if;
  return st_setsrid(st_makepoint(lon,lat),4326);
end;
$$;
create function geocoleta_private.valid_extra(p_extra jsonb,p_fields jsonb) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select case when jsonb_typeof(p_extra) is distinct from 'object' then false else not exists (
    select from jsonb_each(p_extra) val
    left join jsonb_array_elements(p_fields) f on f->>'key'=val.key
    where f is null or (case f->>'type' when 'number' then jsonb_typeof(val.value) <> 'number'
      when 'select' then jsonb_typeof(val.value) <> 'string' or not coalesce((f->'options') ? (val.value #>> '{}'),false)
      else jsonb_typeof(val.value) <> 'string' end)
  ) end
$$;
create function geocoleta_private.clear_projection(p_id uuid) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.tb_lote where id=p_id;
  delete from public.tb_infraestrutura where id=p_id;
  delete from public.tb_diagnostico_identificacao where id=p_id;
  delete from public.tb_metadado_coleta where id=p_id;
end;
$$;

create function public.gc_stage(p_id uuid,p_mutation uuid,p_revision integer,p_payload jsonb,p_delete boolean,p_actor uuid,p_previous uuid default null) returns jsonb
language plpgsql security definer set search_path = pg_catalog, extensions as $$
declare
  u uuid := auth.uid(); current_row public.tb_coleta%rowtype; campaign public.tb_campanha%rowtype;
  category public.tb_infraestrutura_tipo%rowtype; kind text := p_payload->>'kind';
  v jsonb := p_payload->'values'; r jsonb := p_payload->'reading'; photo jsonb;
  coords geometry[]; g geometry; p geometry; ut geometry; pos integer;
  target_campaign uuid; square_id uuid; photo_id uuid; photo_path text;
  next_revision integer; tolerance integer; fictitious boolean;
  clean_payload jsonb; obsolete jsonb;
begin
  if u is null or u is distinct from p_actor then raise exception 'Sessão não corresponde à conta da coleta' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into current_row from public.tb_coleta where id=p_id;
  if found then
    if u <> current_row.owner_id then raise exception 'Operação sem autorização' using errcode='42501'; end if;
    if current_row.mutation = p_mutation then
      select coalesce(jsonb_agg(path),'[]') into obsolete from public.tb_fotografia where collection_id=p_id and not desired;
      return jsonb_build_object('revision',current_row.revision,'completed',current_row.completed,'obsolete',obsolete);
    end if;
    if p_delete and current_row.deleted and current_row.completed then
      return jsonb_build_object('revision',current_row.revision,'completed',true,'obsolete','[]'::jsonb);
    end if;
    if current_row.deleted or (current_row.revision <> p_revision
        and not (p_delete and coalesce(current_row.mutation=p_previous,false)))
        or (not current_row.completed and not (p_delete and coalesce(current_row.mutation=p_previous,false))) then
      raise exception 'A coleta foi alterada em outro dispositivo' using errcode='GC409';
    end if;
  elsif p_delete then
    return jsonb_build_object('revision',0,'completed',true,'obsolete','[]'::jsonb);
  elsif p_revision <> 0 then
    raise exception 'A coleta remota mudou durante a edição' using errcode='GC409';
  end if;
  next_revision := coalesce(current_row.revision,0) + 1;
  if p_delete then
    update public.tb_coleta set revision=next_revision,mutation=p_mutation,deleted=true,completed=false,payload='{}' where id=p_id;
    perform geocoleta_private.clear_projection(p_id);
    update public.tb_fotografia set desired=false,ready=false where collection_id=p_id;
  else
    if kind is null or kind not in ('lote','infra','diagnostico') or (current_row.kind is not null and current_row.kind<>kind)
      or jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(p_payload->'photos') is distinct from 'array' then
      raise exception 'Estrutura de coleta inválida' using errcode='22023';
    end if;
    target_campaign := nullif(p_payload->>'campaignId','')::uuid;
    tolerance := (p_payload->>'tolerance')::integer;
    fictitious := coalesce((p_payload->>'fictitious')::boolean,true);
    if target_campaign is not null then
      if not geocoleta_private.campaign_access(target_campaign) then raise exception 'Campanha sem autorização' using errcode='42501'; end if;
      select * into strict campaign from public.tb_campanha where id=target_campaign;
      if tolerance is distinct from campaign.tolerance then raise exception 'Atualize a tolerância da campanha' using errcode='22023'; end if;
    end if;
    if campaign.training=false and (not campaign.real_authorized or fictitious) then
      raise exception 'Campanha real exige liberação institucional e dados de campo' using errcode='42501';
    end if;
    if kind='diagnostico' and ((v->>'consent') is distinct from 'Sim' or
      (not fictitious and not coalesce(not campaign.training and campaign.real_authorized,false))) then
      raise exception 'Consentimento e autorização institucional necessários' using errcode='42501';
    end if;
    if kind='diagnostico' and not fictitious and (
      r->>'method'='demo' or exists(select 1 from jsonb_array_elements(coalesce(r->'samples','[]')) s where s->>'method'='demo')
    ) then raise exception 'Leitura fictícia em entrevista real' using errcode='22023'; end if;
    if kind='lote' then
      select array_agg(geocoleta_private.point_from_reading(e.item) order by e.n)
        into coords from jsonb_array_elements(p_payload->'vertices') with ordinality as e(item,n);
      if coalesce(cardinality(coords),0)<3 or (select count(distinct value) from unnest(coords) as a(value)) <> cardinality(coords) then
        raise exception 'Use pelo menos três vértices distintos, sem duplicações' using errcode='22023';
      end if;
      if exists(select 1 from generate_subscripts(coords,1) i where abs(st_x(coords[i])-st_x(coords[(i % cardinality(coords))+1]))>180) then
        raise exception 'Perímetro cruza o antimeridiano' using errcode='22023';
      end if;
      g := st_makepolygon(st_makeline(array_append(coords,coords[1])));
      if not st_isvalid(g) or st_area(g::geography)<=0.000001 then
        raise exception 'Polígono inválido: %',st_isvalidreason(g) using errcode='22023';
      end if;
    else
      g := geocoleta_private.point_from_reading(r);
    end if;
    clean_payload := p_payload || jsonb_build_object('id',p_id,'mutation',p_mutation,'geometry',st_asgeojson(g,15)::jsonb);
    insert into public.tb_coleta(id,owner_id,campaign_id,kind,payload,revision,mutation)
      values(p_id,u,target_campaign,kind,clean_payload,next_revision,p_mutation)
      on conflict(id) do update set campaign_id=excluded.campaign_id,payload=excluded.payload,
        revision=excluded.revision,mutation=excluded.mutation,completed=false;

    perform geocoleta_private.clear_projection(p_id);
    if kind='lote' then
      insert into public.tb_lote values(p_id,nullif(trim(v->>'code'),''),nullif(trim(v->>'collector'),''),nullif(trim(v->>'municipality'),''),
        v->>'district',v->>'street',v->>'number',(v->>'date')::date,v->>'use',v->>'occupation',v->>'notes',
        g,st_area(g::geography),st_perimeter(g::geography));
      for pos in 1..cardinality(coords) loop
        p := coords[pos];
        ut := case when st_x(p)>=-42 and st_x(p)<-36 and st_y(p)<0 and st_y(p)>=-80 then st_transform(p,31984) end;
        insert into public.tb_lote_vertice(lote_id,sequence,latitude,longitude,geom,utm_e,utm_n,reading)
          values(p_id,pos,st_y(p),st_x(p),p,st_x(ut),st_y(ut),(p_payload->'vertices')->(pos-1));
      end loop;
    elsif kind='infra' then
      select * into strict category from public.tb_infraestrutura_tipo where id=(v->>'category')::uuid;
      if not geocoleta_private.valid_extra(p_payload->'extra',category.fields) then
        raise exception 'Atributos incompatíveis com a categoria' using errcode='22023';
      end if;
      square_id := (p_payload->'square'->>'id')::uuid;
      insert into public.tb_praca values(square_id,u,nullif(trim(p_payload->'square'->>'name'),''),
        nullif(trim(p_payload->'square'->>'municipality'),''),nullif(trim(p_payload->'square'->>'district'),''))
        on conflict(id) do nothing;
      if not exists(select from public.tb_praca where id=square_id and owner_id=u) then
        raise exception 'Praça sem autorização' using errcode='42501';
      end if;
      insert into public.tb_infraestrutura values(p_id,square_id,category.id,nullif(trim(v->>'code'),''),nullif(trim(v->>'collector'),''),
        (v->>'date')::timestamp,v->>'conservation',v->>'notes',p_payload->'extra',st_y(g),st_x(g),g);
    else
      insert into public.tb_diagnostico_identificacao values(p_id,nullif(trim(v->>'interviewId'),''),(v->>'date')::date,
        nullif(trim(v->>'respondent'),''),v->>'community',v->>'municipality',v->>'territory',nullif(trim(v->>'collector'),''),true,fictitious,
        st_y(g),st_x(g),g);
      insert into public.tb_diagnostico_psei select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('income','people','bolsa','bpc','retirement','defeso','water','sewage','garbage','energy','lights','internet','mobile','transport','clinic','school');
      insert into public.tb_diagnostico_et select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('schoolYears','youth','dropout','dropReason','job1','job2','informal','childLabor','triple');
      insert into public.tb_diagnostico_ape select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('land','lease','tools','animals','fishing','shop','credit','coop','loanShark','debt','debtImpact');
      insert into public.tb_diagnostico_acp select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('culture','frequency','participation','leader','valueCulture','youthCulture','traditionLost','lostName');
      insert into public.tb_diagnostico_vas select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('food','malnutrition','sanitationDisease','domesticViolence','elderAbandonment','substanceUse','mentalAccess','policyArrives','policyMissing');
      insert into public.tb_diagnostico_obgpt select p_id,coalesce(jsonb_object_agg(key,value),'{}')
        from jsonb_each(v) where key in ('problems','strengths','suggestions','priorities');
    end if;
    insert into public.tb_metadado_coleta(id,tolerance,reading,history,created_at,updated_at)
      values(p_id,tolerance,r,p_payload->'history',(p_payload->>'createdAt')::timestamptz,(p_payload->>'updatedAt')::timestamptz);

    update public.tb_fotografia set desired=false,ready=false where collection_id=p_id;
    for photo in select value from jsonb_array_elements(p_payload->'photos') loop
      photo_id := (photo->>'id')::uuid;
      photo_path := u::text || '/' || p_id::text || '/' || photo_id::text || '.jpg';
      if (photo->>'path') is distinct from photo_path then raise exception 'Caminho da fotografia inválido' using errcode='22023'; end if;
      insert into public.tb_fotografia(id,collection_id,path,caption,taken_at) values
        (photo_id,p_id,photo_path,coalesce(photo->>'caption',''),(photo->>'time')::timestamptz)
        on conflict(id) do update set desired=true,caption=excluded.caption,taken_at=excluded.taken_at
        where tb_fotografia.collection_id=p_id;
      if not found then raise exception 'Fotografia já associada a outra coleta' using errcode='42501'; end if;
    end loop;
  end if;
  select coalesce(jsonb_agg(path),'[]') into obsolete from public.tb_fotografia where collection_id=p_id and not desired;
  return jsonb_build_object('revision',next_revision,'completed',false,'obsolete',obsolete);
end;
$$;

create function public.gc_finish(p_id uuid,p_mutation uuid) returns void
language plpgsql security definer set search_path = pg_catalog as $$
declare c public.tb_coleta%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_id::text,0));
  select * into c from public.tb_coleta where id=p_id and owner_id=auth.uid();
  if not found then raise exception 'Operação sem autorização' using errcode='42501'; end if;
  if c.mutation <> p_mutation then raise exception 'A versão da coleta foi alterada' using errcode='GC409'; end if;
  if c.completed then return; end if;
  if exists(select from public.tb_fotografia f where f.collection_id=p_id and f.desired is distinct from
    exists(select from storage.objects o where o.bucket_id='geocoleta-fotos' and o.name=f.path)) then
    raise exception 'Há fotografias pendentes de envio ou exclusão' using errcode='22023';
  end if;
  delete from public.tb_fotografia where collection_id=p_id and not desired;
  update public.tb_fotografia set ready=true where collection_id=p_id;
  update public.tb_coleta set completed=true where id=p_id;
end;
$$;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('geocoleta-fotos','geocoleta-fotos',false,5242880,array['image/jpeg']);
create function geocoleta_private.object_access(p_name text,p_action text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select from public.tb_fotografia f join public.tb_coleta c on c.id=f.collection_id
    where f.path=p_name and case p_action
      when 'read' then (c.owner_id=auth.uid() and not c.completed) or (f.desired and f.ready and not c.deleted and geocoleta_private.collection_access(c.id))
      when 'write' then c.owner_id=auth.uid() and not c.completed and not c.deleted and f.desired
      when 'delete' then c.owner_id=auth.uid() and not c.completed and not f.desired
      else false end)
$$;
create policy geocoleta_photo_select on storage.objects for select to authenticated
  using (bucket_id='geocoleta-fotos' and geocoleta_private.object_access(name,'read'));
create policy geocoleta_photo_insert on storage.objects for insert to authenticated
  with check (bucket_id='geocoleta-fotos' and geocoleta_private.object_access(name,'write'));
create policy geocoleta_photo_update on storage.objects for update to authenticated
  using (bucket_id='geocoleta-fotos' and geocoleta_private.object_access(name,'write'))
  with check (bucket_id='geocoleta-fotos' and geocoleta_private.object_access(name,'write'));
create policy geocoleta_photo_delete on storage.objects for delete to authenticated
  using (bucket_id='geocoleta-fotos' and geocoleta_private.object_access(name,'delete'));

create function public.gc_geometry(p_id uuid,p_srid integer default 4674)
returns table(srid integer,wkt text) language sql stable security invoker set search_path=pg_catalog,extensions as $$
  select p_srid,st_astext(st_transform(g.geom,p_srid)) from (
    select geom from public.tb_lote where id=p_id
    union all select geom from public.tb_infraestrutura where id=p_id
    union all select geom from public.tb_diagnostico_identificacao where id=p_id
  ) g where p_srid in (4326,4674,31984)
$$;

revoke execute on function geocoleta_private.point_from_reading(jsonb),geocoleta_private.valid_extra(jsonb,jsonb),
  geocoleta_private.clear_projection(uuid),geocoleta_private.object_access(text,text) from public,anon,authenticated;
grant execute on function geocoleta_private.object_access(text,text) to authenticated;
revoke execute on function public.gc_stage(uuid,uuid,integer,jsonb,boolean,uuid,uuid),public.gc_finish(uuid,uuid),public.gc_geometry(uuid,integer) from public,anon;
grant execute on function public.gc_stage(uuid,uuid,integer,jsonb,boolean,uuid,uuid),public.gc_finish(uuid,uuid),public.gc_geometry(uuid,integer) to authenticated;
