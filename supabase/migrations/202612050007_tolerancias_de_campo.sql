alter table public.tb_campanha
  drop constraint tb_campanha_tolerance_check,
  add constraint tb_campanha_tolerance_check check (tolerance in (5,10,15,20,50,100));

alter table public.tb_metadado_coleta
  drop constraint tb_metadado_coleta_tolerance_check,
  add constraint tb_metadado_coleta_tolerance_check check (tolerance in (5,10,15,20,50,100));

alter table geocoleta_private.campaign_tolerances
  drop constraint campaign_tolerances_tolerance_check,
  add constraint campaign_tolerances_tolerance_check check (tolerance in (5,10,15,20,50,100));
