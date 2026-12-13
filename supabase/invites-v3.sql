-- Online invitations v3: each guest belongs to the groom's family ('trai'), the bride's ('gai'), or both (null).
-- A guest of one family only sees that family's events and gift account. Run once in Supabase → SQL Editor
-- (after invites-v2.sql). Until then the guest list still works, but a guest's family is not saved.

alter table public.guests add column if not exists side text check (side in ('trai', 'gai'));
create index if not exists guests_inv_side_idx on public.guests (invitation_id, side);

-- PostgREST caches the schema: reload it so the new column can be written right away.
notify pgrst, 'reload schema';
