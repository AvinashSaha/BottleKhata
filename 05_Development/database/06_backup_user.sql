-- Nightly automatic backup: a read-only "backup" login.
-- Before running: in Supabase > Authentication > Users > Add user > Create new user, make the login
-- below (tick "Auto Confirm User") and choose a long random password. Only you keep that password.
-- Then change the email on the LAST line to that login's email and run this whole file.

alter table staff drop constraint if exists staff_role_check;
alter table staff add constraint staff_role_check check (role in ('owner','staff','backup'));

create or replace function is_backup() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from staff where auth_id = auth.uid() and role = 'backup' and active)
$$;

-- Restrictive policies are ANDed with the existing ones: the backup login can read, never change anything.
do $$
declare t text;
begin
  foreach t in array array['licences','pack_types','categories','excise_heads','brands','products','mrp_history',
    'purchases','purchase_lines','stock_days','banks','bank_entries','wallet_opening','staff','audit_log']
  loop
    execute format('create policy "backup no insert" on %I as restrictive for insert to authenticated with check (not is_backup())', t);
    execute format('create policy "backup no update" on %I as restrictive for update to authenticated using (not is_backup()) with check (not is_backup())', t);
    execute format('create policy "backup no delete" on %I as restrictive for delete to authenticated using (not is_backup())', t);
  end loop;
end $$;

-- LAST LINE: put the backup login's email between the quotes, then run.
insert into staff (auth_id, name, role)
select id, 'Nightly backup', 'backup' from auth.users where email = 'PUT-THE-BACKUP-LOGIN-EMAIL-HERE';
