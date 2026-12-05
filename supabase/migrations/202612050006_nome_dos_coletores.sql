create function public.gc_campaign_collectors(p_campaign_id uuid,p_owner_ids uuid[])
returns table(owner_id uuid,full_name text)
language sql stable security definer set search_path = '' as $$
  select u.id,
    case when length(profile.name) between 1 and 120 and strpos(profile.name,'@')=0 then profile.name end
  from auth.users u
  cross join lateral (select trim(regexp_replace(u.raw_user_meta_data->>'full_name','[[:space:]]+',' ','g')) as name) profile
  where geocoleta_private.campaign_teacher(p_campaign_id)
    and u.id=any(p_owner_ids)
    and exists (
      select from public.tb_coleta c
      where c.campaign_id=p_campaign_id and c.owner_id=u.id and not c.deleted
    );
$$;

revoke execute on function public.gc_campaign_collectors(uuid,uuid[]) from public,anon;
grant execute on function public.gc_campaign_collectors(uuid,uuid[]) to authenticated;
notify pgrst, 'reload schema';
