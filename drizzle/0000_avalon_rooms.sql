CREATE TABLE avalon_rooms (
  code TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX avalon_rooms_updated_at ON avalon_rooms(updated_at);
--> statement-breakpoint
CREATE TABLE avalon_limits (
  bucket TEXT PRIMARY KEY NOT NULL,
  hits INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX avalon_limits_expires_at ON avalon_limits(expires_at);
