begin;

create schema unwrap_private;
revoke all on schema unwrap_private from public, anon, authenticated;

create table unwrap_private.puzzles (
  id uuid primary key,
  school_date date not null unique,
  answer text not null check (char_length(answer) between 1 and 80),
  crop_keys text[] not null check (cardinality(crop_keys) between 2 and 20)
);
create table unwrap_private.privacy (
  user_id uuid primary key references auth.users(id) on delete cascade,
  hidden boolean not null
);
create sequence unwrap_private.solve_order;
create table unwrap_private.plays (
  puzzle_id uuid not null references unwrap_private.puzzles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text,
  guesses integer not null default 0,
  misses integer not null default 0,
  last_guess_at timestamptz,
  solve_order bigint,
  primary key (puzzle_id, user_id)
);
create index unwrap_board on unwrap_private.plays (puzzle_id, guesses, solve_order)
  where solve_order is not null;
create table unwrap_private.receipts (
  puzzle_id uuid not null,
  user_id uuid not null,
  request_id uuid not null,
  result text not null check (result in ('correct', 'wrong')),
  primary key (puzzle_id, user_id, request_id),
  foreign key (puzzle_id, user_id) references unwrap_private.plays on delete cascade
);

alter table unwrap_private.puzzles enable row level security;
alter table unwrap_private.privacy enable row level security;
alter table unwrap_private.plays enable row level security;
alter table unwrap_private.receipts enable row level security;

grant usage on schema unwrap_private to service_role;
grant select on unwrap_private.puzzles to service_role;
grant select, insert, update on unwrap_private.privacy, unwrap_private.plays to service_role;
grant select, insert on unwrap_private.receipts to service_role;
grant usage on sequence unwrap_private.solve_order to service_role;

insert into storage.buckets (id, name, public) values
  ('unwrap-clues', 'unwrap-clues', false),
  ('unwrap-originals', 'unwrap-originals', false);

-- A broad Storage policy for another feature must never make these buckets student-readable.
create policy unwrap_server_objects on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id not in ('unwrap-clues', 'unwrap-originals'))
  with check (bucket_id not in ('unwrap-clues', 'unwrap-originals'));

create function unwrap_private.schedule_time() returns timestamptz
language sql volatile set search_path = '' as $$ select clock_timestamp() $$;
revoke all on function unwrap_private.schedule_time() from public, anon, authenticated;
grant execute on function unwrap_private.schedule_time() to service_role;

create function api.unwrap_game(
  p_user uuid, p_first_name text, p_full_board boolean, p_action text,
  p_round uuid default null, p_hidden boolean default null, p_count integer default null,
  p_request uuid default null, p_guess text default null
) returns jsonb language plpgsql set search_path = '' as $$
declare
  wall_time timestamptz := unwrap_private.schedule_time();
  today date := (wall_time at time zone 'America/New_York')::date;
  opens_at timestamptz := (today + time '08:00') at time zone 'America/New_York';
  closes_at timestamptz := ((today + 1) + time '00:00') at time zone 'America/New_York';
  puzzle unwrap_private.puzzles%rowtype;
  play unwrap_private.plays%rowtype;
  hidden boolean;
  result text;
  board jsonb;
  guessed_at timestamptz;
begin
  if wall_time >= opens_at then
    select * into puzzle from unwrap_private.puzzles where school_date = today;
  end if;
  if puzzle.id is null then
    if p_action <> 'current' then return jsonb_build_object('error', 'closed'); end if;
    select min((school_date + time '08:00') at time zone 'America/New_York')
      into opens_at from unwrap_private.puzzles where school_date > today
        or (school_date = today and wall_time < opens_at);
    return jsonb_build_object('status', 'closed', 'opensAt', opens_at, 'serverTime', wall_time);
  end if;
  if p_action not in ('current', 'clue') and p_round is distinct from puzzle.id then
    return jsonb_build_object('error', 'closed');
  end if;

  if p_action = 'start' then
    insert into unwrap_private.plays (puzzle_id, user_id, first_name)
      values (puzzle.id, p_user, p_first_name) on conflict do nothing;
  elsif p_action = 'privacy' then
    insert into unwrap_private.privacy (user_id, hidden) values (p_user, p_hidden)
      on conflict (user_id) do update set hidden = excluded.hidden;
  end if;

  if p_action = 'guess' then
    select * into play from unwrap_private.plays
      where puzzle_id = puzzle.id and user_id = p_user for update;
  else
    select * into play from unwrap_private.plays
      where puzzle_id = puzzle.id and user_id = p_user;
  end if;

  if p_action = 'clue' then
    if play.user_id is null then return jsonb_build_object('error', 'start'); end if;
    return jsonb_build_object('key', puzzle.crop_keys[least(play.misses + 1, cardinality(puzzle.crop_keys))]);
  elsif p_action = 'guess' then
    if play.user_id is null then return jsonb_build_object('error', 'start'); end if;
    if unwrap_private.schedule_time() >= closes_at then return jsonb_build_object('error', 'closed'); end if;
    select r.result into result from unwrap_private.receipts r
      where puzzle_id = puzzle.id and user_id = p_user and request_id = p_request;

    if result is null then
      if play.guesses <> p_count or play.solve_order is not null then
        return jsonb_build_object('error', 'stale');
      end if;
      guessed_at := clock_timestamp();
      if guessed_at < play.last_guess_at + interval '2 seconds' then
        return jsonb_build_object('error', 'rate');
      end if;
      result := case when p_guess = puzzle.answer then 'correct' else 'wrong' end;
      if result = 'correct' then
        -- Serialize correct submissions for this round so the recorded order also commits in order.
        perform pg_advisory_xact_lock(hashtextextended(puzzle.id::text, 0));
        if unwrap_private.schedule_time() >= closes_at then return jsonb_build_object('error', 'closed'); end if;
        play.solve_order := nextval('unwrap_private.solve_order');
      end if;
      update unwrap_private.plays set
        guesses = play.guesses + 1,
        misses = play.misses + case when result = 'wrong' then 1 else 0 end,
        last_guess_at = guessed_at,
        solve_order = play.solve_order
      where puzzle_id = puzzle.id and user_id = p_user
      returning * into play;
      insert into unwrap_private.receipts values (puzzle.id, p_user, p_request, result);
    end if;
  end if;

  select x.hidden into hidden from unwrap_private.privacy x where x.user_id = p_user;
  select coalesce(jsonb_agg(jsonb_build_object('name', row_name, 'guesses', guesses)
    order by guesses, solve_order), '[]'::jsonb) into board
  from (
    select s.guesses, s.solve_order, case
      when s.first_name is null then 'Anonymous'
      when not coalesce(x.hidden, false) then s.first_name
      when s.user_id = p_user then s.first_name || ' (Hidden)'
      else 'Anonymous' end as row_name
    from unwrap_private.plays s left join unwrap_private.privacy x on x.user_id = s.user_id
    where s.puzzle_id = puzzle.id and s.solve_order is not null
    order by s.guesses, s.solve_order
    limit case when p_full_board then null else 10 end
  ) ranked;

  return jsonb_build_object(
    'status', 'active', 'round', puzzle.id, 'closesAt', closes_at, 'serverTime', wall_time,
    'hidden', coalesce(hidden, false), 'canShowName',
      case when play.user_id is null then p_first_name is not null else play.first_name is not null end,
    'fullBoard', p_full_board, 'board', board, 'result', result,
    'play', case when play.user_id is not null then jsonb_build_object(
      'guesses', play.guesses, 'solved', play.solve_order is not null,
      'fullyRevealed', play.misses >= cardinality(puzzle.crop_keys) - 1
    ) end
  );
end;
$$;
revoke all on function api.unwrap_game(uuid, text, boolean, text, uuid, boolean, integer, uuid, text)
  from public, anon, authenticated;
grant execute on function api.unwrap_game(uuid, text, boolean, text, uuid, boolean, integer, uuid, text)
  to service_role;

commit;
