-- SuperLanding database schema (PostgreSQL 17). Idempotent: it is applied on every deploy
-- (psql -v ON_ERROR_STOP=1 -f db/schema.sql) and by scripts/migrate-from-supabase.mjs.
-- Gathered from the former supabase/*.sql files with the same tables, columns, defaults and indexes, so rows
-- copied out of Supabase load 1:1. Only the server reaches the database (DATABASE_URL), so there is no RLS.
-- gen_random_uuid() is built into PostgreSQL 13+, no extension needed.

-- ───────────── site content ─────────────

-- Contact requests from /lien-he
create table if not exists leads (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text not null,
  phone       text not null,
  message     text not null,
  status      text not null default 'new',      -- new | contacted | done | spam
  note        text not null default '',
  page        text,
  user_agent  text
);
create index if not exists leads_created_idx on leads (created_at desc);
create index if not exists leads_status_idx on leads (status);

-- News articles
create table if not exists posts (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  slug              text not null unique,
  title             text not null,
  category          text not null,               -- thiet-ke-website | toi-uu-hoa-seo | kinh-doanh-online
  img               text not null default '',
  summary           text not null default '',
  content           text not null default '',    -- HTML
  meta_title        text,
  meta_description  text,
  meta_keywords     text,
  service           text not null default 'thiet-ke-website',
  published         boolean not null default true
);
create index if not exists posts_created_idx on posts (created_at desc);

-- Portfolio projects and demo templates
create table if not exists projects (
  id                uuid primary key default gen_random_uuid(),
  created_at        timestamptz not null default now(),
  slug              text not null unique,
  title             text not null,
  category          text not null,
  category_label    text not null default '',
  code              text not null default '',
  img               text not null default '',
  demo_url          text,
  description       text not null default '',
  content           text not null default '',
  meta_title        text,
  meta_description  text,
  meta_keywords     text,
  home_order        integer not null default 0,
  hub_order         integer not null default 0,
  sample            boolean not null default false,
  published         boolean not null default true
);

-- Site-wide settings (contact details, social links, pricing plans, FAQ) as JSON per key
create table if not exists settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

-- Anonymous interaction events (page views and clicks). No IP address is stored.
create table if not exists events (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  type        text not null,                     -- view | click
  path        text not null,
  kind        text,                              -- click kind: tel | mailto | zalo | external | internal | button
  label       text,
  href        text,
  visitor     text,
  referrer    text,
  device      text
);
create index if not exists events_created_idx on events (created_at desc);
create index if not exists events_type_idx on events (type, created_at desc);

-- Editable legal pages (privacy policy, terms of service)
create table if not exists pages (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  title        text not null,
  description  text,
  content      text not null default '',
  published    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ───────────── online wedding cards (/cong-cu/anh-thiep-cuoi) ─────────────
-- Image URLs inside canvas_json are stored as "r2:<key>" and expanded with R2_PUBLIC_URL when read.

-- Card templates (managed in /admin/mau-thiep)
create table if not exists card_templates (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  slug        text not null unique,
  name        text not null,
  tags        text[] not null default '{}',
  width       integer not null,
  height      integer not null,
  canvas_json jsonb not null,
  thumb_key   text not null default '',
  sort_order  integer not null default 0,
  published   boolean not null default false
);
create index if not exists card_templates_pub_idx on card_templates (published, sort_order);

-- Designs made by visitors. No accounts: whoever holds the edit token can change the design.
create table if not exists card_designs (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  edit_token_hash text not null,                 -- sha256 of the token; the token itself is never stored
  title           text not null default 'Thiệp cưới',
  template_slug   text,
  width           integer not null,
  height          integer not null,
  canvas_json     jsonb not null,
  share_slug      text unique,                   -- null = not shared
  preview_key     text not null default '',      -- JPEG shown on the share page / Open Graph
  meta            jsonb not null default '{}',   -- {groom, bride, date, venue} for titles and previews
  view_count      integer not null default 0,
  ip              text
);
create index if not exists card_designs_updated_idx on card_designs (updated_at desc);

-- ───────────── accounts ─────────────
create table if not exists app_users (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  email         text not null unique,                 -- lower-cased
  name          text not null default '',
  avatar_url    text not null default '',
  google_sub    text unique,
  last_login_at timestamptz
);

-- One-time login codes sent by email (only the hash is stored).
create table if not exists login_codes (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email      text not null,
  code_hash  text not null,
  expires_at timestamptz not null,
  attempts   integer not null default 0,
  used       boolean not null default false
);
create index if not exists login_codes_email_idx on login_codes (email, created_at desc);

-- ───────────── online invitations (/cong-cu/thiep-cuoi-online → /thiep/<slug>) ─────────────
create table if not exists invitations (
  id              uuid primary key default gen_random_uuid(),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  edit_token_hash text not null,                 -- sha256 of the token; the token itself is never stored
  slug            text not null unique,          -- public link: /thiep/<slug>
  published       boolean not null default true,
  data            jsonb not null,                -- InviteData; image/music URLs stored as "r2:<key>"
  view_count      integer not null default 0,
  ip              text,
  owner_id        uuid references app_users(id) on delete set null,
  status          text not null default 'published',  -- draft | published
  published_at    timestamptz
);
-- Databases created before accounts existed.
alter table invitations add column if not exists owner_id uuid references app_users(id) on delete set null;
alter table invitations add column if not exists status text not null default 'published';
alter table invitations add column if not exists published_at timestamptz;
create index if not exists invitations_updated_idx on invitations (updated_at desc);
create index if not exists invitations_owner_idx on invitations (owner_id, updated_at desc);

-- Wishes and RSVPs left by guests on the invitation page.
create table if not exists invitation_wishes (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  invitation_id uuid not null references invitations(id) on delete cascade,
  name          text not null,
  message       text not null default '',
  attend        text,                            -- yes | no | maybe | null
  guests        integer not null default 1,
  hidden        boolean not null default false,  -- the couple can hide a wish from the public page
  ip            text
);
create index if not exists invitation_wishes_inv_idx on invitation_wishes (invitation_id, created_at desc);

-- People allowed to edit an invitation besides its owner. invited_email lets you add someone before they sign up.
create table if not exists invitation_members (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  invitation_id uuid not null references invitations(id) on delete cascade,
  user_id       uuid references app_users(id) on delete cascade,
  invited_email text not null,
  role          text not null default 'editor'
);
create unique index if not exists invitation_members_uniq on invitation_members (invitation_id, invited_email);

-- Guests & RSVP
create table if not exists guest_groups (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  invitation_id uuid not null references invitations(id) on delete cascade,
  name          text not null,
  sort_order    integer not null default 0
);
create index if not exists guest_groups_inv_idx on guest_groups (invitation_id, sort_order);

create table if not exists guests (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  invitation_id uuid not null references invitations(id) on delete cascade,
  group_id      uuid references guest_groups(id) on delete set null,
  code          text not null unique,                 -- short code in the personal link: /thiep/<slug>?k=<code>
  name          text not null,                        -- "Anh Tuấn & Chị Hà"
  greeting      text not null default '',             -- overrides the invitation's default invite line
  max_people    integer,                              -- null = guest decides
  note          text not null default '',
  rsvp_status   text,                                 -- yes | no | maybe | null (not answered)
  rsvp_people   integer,
  rsvp_answers  jsonb not null default '{}',
  rsvp_at       timestamptz,
  opened_at     timestamptz,
  side          text check (side in ('trai', 'gai'))  -- groom's family, bride's, or both (null)
);
alter table guests add column if not exists side text check (side in ('trai', 'gai'));
create index if not exists guests_inv_idx on guests (invitation_id, created_at);
create index if not exists guests_inv_side_idx on guests (invitation_id, side);

-- Every RSVP submitted (from a personal link or the general link).
create table if not exists rsvps (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  invitation_id uuid not null references invitations(id) on delete cascade,
  guest_id      uuid references guests(id) on delete set null,
  name          text not null,
  status        text not null,                        -- yes | no | maybe
  people        integer not null default 1,
  answers       jsonb not null default '{}',
  ip            text
);
create index if not exists rsvps_inv_idx on rsvps (invitation_id, created_at desc);

-- ───────────── sales & stock book ("Quản lý bán hàng") ─────────────
-- One document per account. `version` is bumped on every save so two devices editing at once cannot
-- silently overwrite each other.
create table if not exists shop_books (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  user_id    uuid not null unique references app_users(id) on delete cascade,
  data       jsonb not null default '{}',
  version    integer not null default 1
);

-- People the owner invited to manage a book with them. invited_email lets the owner add someone before they
-- have an account; they get access as soon as they sign in with that email.
create table if not exists shop_members (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  book_id       uuid not null references shop_books(id) on delete cascade,
  user_id       uuid references app_users(id) on delete set null,   -- filled on first visit
  invited_email text not null,                                       -- lower-cased
  role          text not null default 'editor',                      -- editor | viewer
  invited_by    uuid references app_users(id) on delete set null
);
create unique index if not exists shop_members_uniq on shop_members (book_id, invited_email);
create index if not exists shop_members_email_idx on shop_members (invited_email);
