CREATE TABLE avalon_quota (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  day INTEGER NOT NULL DEFAULT -1,
  worker_requests INTEGER NOT NULL DEFAULT 0,
  read_rows INTEGER NOT NULL DEFAULT 0,
  write_rows INTEGER NOT NULL DEFAULT 0,
  storage_floor INTEGER NOT NULL DEFAULT 0,
  storage_pending INTEGER NOT NULL DEFAULT 0,
  games_day INTEGER NOT NULL DEFAULT -1,
  games_today INTEGER NOT NULL DEFAULT 0,
  policy_version INTEGER NOT NULL DEFAULT 1,
  policy TEXT NOT NULL,
  decision TEXT NOT NULL DEFAULT ''
);
--> statement-breakpoint
INSERT INTO avalon_quota(id,policy) VALUES(1,
  '{"pauseCreate":false,"pauseOnline":false,"pauseRelay":false,"disableOptional":false,"maxRooms":24,"thresholds":{"warn":70,"restrict":85,"optional":90,"admit":95}}');
--> statement-breakpoint
CREATE TRIGGER avalon_room_capacity BEFORE INSERT ON avalon_rooms
WHEN (SELECT COUNT(*) FROM (
  SELECT code FROM avalon_rooms WHERE updated_at >= NEW.updated_at - 120000
    LIMIT (SELECT json_extract(policy,'$.maxRooms') FROM avalon_quota WHERE id=1)
)) >= (SELECT json_extract(policy,'$.maxRooms') FROM avalon_quota WHERE id=1)
BEGIN
  SELECT RAISE(ABORT,'QUOTA_ROOMS');
END;
--> statement-breakpoint
CREATE TRIGGER avalon_room_reactivation BEFORE UPDATE OF updated_at ON avalon_rooms
WHEN NEW.updated_at>0 AND NEW.updated_at-OLD.updated_at>120000 AND
 (SELECT COUNT(*) FROM (
    SELECT code FROM avalon_rooms WHERE updated_at>=NEW.updated_at-120000
    LIMIT (SELECT json_extract(policy,'$.maxRooms') FROM avalon_quota WHERE id=1)
 )) >= (SELECT json_extract(policy,'$.maxRooms') FROM avalon_quota WHERE id=1)
BEGIN
  SELECT RAISE(ABORT,'QUOTA_ROOMS');
END;
--> statement-breakpoint
CREATE TRIGGER avalon_game_count AFTER UPDATE OF payload ON avalon_rooms
WHEN json_extract(NEW.payload,'$.room.gameId') IS NOT NULL AND
  json_extract(OLD.payload,'$.room.gameId') IS NOT json_extract(NEW.payload,'$.room.gameId')
BEGIN
  UPDATE avalon_quota SET games_today=CASE WHEN games_day=NEW.updated_at/86400000 THEN games_today+1 ELSE 1 END,
    games_day=NEW.updated_at/86400000 WHERE id=1 AND games_day<=NEW.updated_at/86400000;
END;
--> statement-breakpoint
CREATE INDEX avalon_voice_source_expiry ON avalon_voice_signals(room,epoch,source,source_client,expires);
