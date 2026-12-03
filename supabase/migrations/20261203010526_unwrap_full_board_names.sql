begin;

-- May only be called by the server; never grant access to the Auth tables themselves.
create function unwrap_private.google_board_name(p_user uuid) returns text
language sql stable security definer set search_path = '' as $$
  select profile.full_name
  from auth.users u
  join auth.identities i on i.user_id = u.id and i.provider = 'google'
    and lower(btrim(i.identity_data->>'email')) = lower(btrim(u.email))
  cross join lateral (
    select coalesce(
      nullif(btrim(i.identity_data->>'full_name'), ''),
      nullif(btrim(i.identity_data->>'name'), ''),
      nullif(btrim(concat_ws(' ', i.identity_data->>'given_name', i.identity_data->>'family_name')), '')
    ) as full_name
  ) profile
  where u.id = p_user and u.email_confirmed_at is not null
    and lower(btrim(u.email)) ~ '^[^@[:space:]]+@trinityprep[.]org$'
    and char_length(profile.full_name) between 1 and 120
    and profile.full_name !~ '[@[:cntrl:]]'
    and profile.full_name ~ '[[:alpha:]]'
  order by i.updated_at desc nulls last, i.id
  limit 1
$$;

revoke all on function unwrap_private.google_board_name(uuid) from public, anon, authenticated;
grant execute on function unwrap_private.google_board_name(uuid) to service_role;

create or replace function api.unwrap_game(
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
        if unwrap_private.schedule_time() >= closes_at then return jsonb_build_object('error', 'closed'); end if;
        play.solve_order := nextval('unwrap_private.solve_order');
        if play.started_at is not null then
          play.elapsed_seconds := greatest(0, floor(extract(epoch from guessed_at - play.started_at)))::integer;
        end if;
      end if;
      update unwrap_private.plays set
        guesses = play.guesses + 1,
        misses = play.misses + case when result = 'wrong' then 1 else 0 end,
        last_guess_at = guessed_at,
        elapsed_seconds = play.elapsed_seconds,
        solve_order = play.solve_order
      where puzzle_id = puzzle.id and user_id = p_user
      returning * into play;
      insert into unwrap_private.receipts values (puzzle.id, p_user, p_request, result);
    end if;
  end if;

  select x.hidden into hidden from unwrap_private.privacy x where x.user_id = p_user;
  select coalesce(jsonb_agg(jsonb_build_object(
    'name', row_name, 'guesses', guesses, 'elapsedSeconds', elapsed_seconds,
    'rank', place, 'tied', elapsed_seconds is not null and tied_count > 1
  ) order by guesses, elapsed_seconds nulls last, solve_order), '[]'::jsonb) into board
  from (
    select s.guesses, s.elapsed_seconds, s.solve_order,
      rank() over (order by s.guesses, s.elapsed_seconds nulls last) as place,
      count(*) over (partition by s.guesses, s.elapsed_seconds) as tied_count,
      case
        when p_full_board then coalesce(
          coalesce(unwrap_private.google_board_name(s.user_id), s.first_name)
            || case when coalesce(x.hidden, false) then ' (Hidden)' else '' end,
          'Anonymous'
        )
        when s.first_name is null then 'Anonymous'
        when not coalesce(x.hidden, false) then s.first_name
        when s.user_id = p_user then s.first_name || ' (Hidden)'
        else 'Anonymous'
      end as row_name
    from unwrap_private.plays s left join unwrap_private.privacy x on x.user_id = s.user_id
    where s.puzzle_id = puzzle.id and s.solve_order is not null
    order by s.guesses, s.elapsed_seconds nulls last, s.solve_order
    limit case when p_full_board then null else 10 end
  ) ranked;

  return jsonb_build_object(
    'status', 'active', 'round', puzzle.id, 'closesAt', closes_at, 'serverTime', wall_time,
    'timerTime', clock_timestamp(), 'hidden', coalesce(hidden, false), 'canShowName',
      case when play.user_id is null then p_first_name is not null else play.first_name is not null end,
    'fullBoard', p_full_board, 'board', board, 'result', result,
    'play', case when play.user_id is not null then jsonb_build_object(
      'guesses', play.guesses, 'solved', play.solve_order is not null,
      'startedAt', play.started_at, 'elapsedSeconds', play.elapsed_seconds,
      'fullyRevealed', play.misses >= cardinality(puzzle.crop_keys) - 1
    ) end
  );
end;
$$;

commit;
