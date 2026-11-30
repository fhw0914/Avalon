ALTER TABLE avalon_rooms ADD COLUMN generation TEXT NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN activity_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN human_until INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN phase_group TEXT NOT NULL DEFAULT 'lobby';
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN phase_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN has_started INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN expires_at INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN expiry_reason TEXT NOT NULL DEFAULT 'empty';
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN closed_at INTEGER;
--> statement-breakpoint
ALTER TABLE avalon_rooms ADD COLUMN life_policy TEXT NOT NULL DEFAULT '{"emptyMinutes":10,"idleMinutes":30,"gameIdleMinutes":60,"lobbyMaxMinutes":120,"maxMinutes":720,"maxStoredRooms":128}';
--> statement-breakpoint
UPDATE avalon_quota SET policy=json_set(policy,'$.lifecycle',json('{"emptyMinutes":10,"idleMinutes":30,"gameIdleMinutes":60,"lobbyMaxMinutes":120,"maxMinutes":720,"maxStoredRooms":128}')) WHERE id=1;
--> statement-breakpoint
-- Older releases recorded the last successful save but had no creation or
-- effective-activity timestamp. Give surviving seats the same migration grace
-- from their latest persisted contact; do not open a fresh window on each read.
UPDATE avalon_rooms SET generation=lower(hex(randomblob(16))), created_at=updated_at, activity_at=updated_at,
  human_until=updated_at+35000, phase_at=updated_at, expires_at=updated_at+635000,
  has_started=coalesce(json_extract(payload,'$.room.phase'),'lobby')<>'lobby',
  phase_group=CASE coalesce(json_extract(payload,'$.room.phase'),'lobby') WHEN 'lobby' THEN 'lobby' WHEN 'ended' THEN 'ended' ELSE 'game' END;
--> statement-breakpoint
CREATE INDEX avalon_rooms_expiry ON avalon_rooms(expires_at,code);
--> statement-breakpoint
CREATE INDEX avalon_rooms_open ON avalon_rooms(code) WHERE closed_at IS NULL;
--> statement-breakpoint
-- Also initialize any rows written by an older Worker during the rolling deployment.
CREATE TRIGGER avalon_lifecycle_legacy_insert AFTER INSERT ON avalon_rooms WHEN NEW.generation=''
BEGIN
  UPDATE avalon_rooms SET generation=lower(hex(randomblob(16))),created_at=NEW.updated_at,activity_at=NEW.updated_at,
    human_until=NEW.updated_at+35000,phase_at=NEW.updated_at,expires_at=NEW.updated_at+635000,
    has_started=coalesce(json_extract(payload,'$.room.phase'),'lobby')<>'lobby',
    phase_group=CASE coalesce(json_extract(payload,'$.room.phase'),'lobby') WHEN 'lobby' THEN 'lobby' WHEN 'ended' THEN 'ended' ELSE 'game' END
    WHERE code=NEW.code;
END;
--> statement-breakpoint
CREATE TRIGGER avalon_stored_room_capacity BEFORE INSERT ON avalon_rooms
WHEN (SELECT COUNT(*) FROM (SELECT code FROM avalon_rooms LIMIT
  (SELECT COALESCE(json_extract(policy,'$.lifecycle.maxStoredRooms'),128) FROM avalon_quota WHERE id=1))) >=
  (SELECT COALESCE(json_extract(policy,'$.lifecycle.maxStoredRooms'),128) FROM avalon_quota WHERE id=1)
BEGIN
  SELECT RAISE(ABORT,'QUOTA_ROOMS');
END;
--> statement-breakpoint
CREATE TABLE avalon_reclamation (id INTEGER PRIMARY KEY CHECK(id=1),day INTEGER NOT NULL DEFAULT -1,total INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
INSERT INTO avalon_reclamation(id) VALUES(1);
--> statement-breakpoint
CREATE TRIGGER avalon_automatic_reclamation AFTER UPDATE OF closed_at ON avalon_rooms
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL AND NEW.expiry_reason <> 'closed'
BEGIN
  UPDATE avalon_reclamation SET total=CASE WHEN day=NEW.closed_at/86400000 THEN total+1 ELSE 1 END,
    day=NEW.closed_at/86400000 WHERE id=1 AND day<=NEW.closed_at/86400000;
END;
