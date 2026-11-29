CREATE TABLE avalon_voice_members (
  room TEXT NOT NULL REFERENCES avalon_rooms(code) ON DELETE CASCADE,
  player TEXT NOT NULL,
  client TEXT NOT NULL,
  epoch TEXT NOT NULL,
  seen INTEGER NOT NULL,
  PRIMARY KEY (room, player)
);
--> statement-breakpoint
CREATE INDEX avalon_voice_members_seen ON avalon_voice_members(seen);
--> statement-breakpoint
CREATE TABLE avalon_voice_signals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  room TEXT NOT NULL REFERENCES avalon_rooms(code) ON DELETE CASCADE,
  epoch TEXT NOT NULL,
  source TEXT NOT NULL,
  source_client TEXT NOT NULL,
  target TEXT NOT NULL,
  target_client TEXT NOT NULL,
  nonce TEXT NOT NULL,
  kind TEXT NOT NULL,
  data TEXT NOT NULL,
  expires INTEGER NOT NULL,
  UNIQUE (room, epoch, source, source_client, nonce)
);
--> statement-breakpoint
CREATE INDEX avalon_voice_inbox ON avalon_voice_signals(room,epoch,target,target_client,id);
--> statement-breakpoint
CREATE INDEX avalon_voice_expiry ON avalon_voice_signals(expires);
