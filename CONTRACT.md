# Game engine and client contract

The authority lives in `server/game.mjs`. Times are milliseconds. Public seat IDs are strings assigned by the server (not credentials). All engine functions are synchronous. An invalid action throws an Error whose `code` is the stable localization key. Never send the persisted state over the network.

## Engine adapter
- `createRoom(code, playerId, nickname, options = {}, now = Date.now()) => room`
- `joinRoom(room, playerId, nickname, now = Date.now())` mutates in place, lobby only
- `applyAction(room, playerId, action, now = Date.now())` mutates in place. Only persist after success. If the last player leaves the lobby, `room.players` is empty.
- `viewRoom(room, playerId, now = Date.now()) => view`; nonmembers rejected.
- `touchPlayer(room, playerId, now = Date.now())` updates lastSeenAt only. Active player cutoff 35 seconds. Refresh from a successfully authenticated fetch/heartbeat.
- `QUEST_SIZES` maps 5..10 to arrays. `getDeck(settings)` returns the role IDs for an accepted configuration. `faction(role)` returns good/evil.

## Public player-specific view
```
{
 code, hostId, me, phase, phaseId, phaseSince, gameId,
 settings: {capacity, preset, customRoles, lady, targeting, speechSeconds, voteSeconds},
 deck: [roleId], questSizes: [2,3,2,3,3],
 players: [{id,name,seat,ready,online,confirmed,voted}], // ordered, seat starts at 1
 leaderId, quest, eligibleQuests: [1,2,...], team: [id], rejections,
 history: [{quest,leaderId,team,votes:{playerId:boolean},approved}], // completed proposals only
 results: [{quest,team,leaderId,success,failCount,successCount}],
 submissions: number, // anonymous count in mission
 ladyId, ladyUsed:[id], // previous examiners
 private: {role, faction, known:[id], inspections:[{target,faction}], submitted, voted, assassinTargets:[id]},
 chat: [{id,at,playerId,text} | {id,at,event,data}], // system events structured below
 startedAt,endedAt,winner,ending,targetId,revealed: {playerId:roleId} | null
}
```
Private role/faction are null before starting. `me` is an ID. Phases: lobby, reveal, propose, vote, mission, lady, assassinate, ended. `quest` is 1..5. `team` reflects the current public draft. `ending`: fiveRejections / threeFails / merlinFound / merlinSafe. `gameId` is regenerated on every start. For each phase-sensitive action include the current `phaseId` (opaque string); this blocks stale actions from earlier votes/Quests, even after a round trip or reconnect.
Roles: merlin, percival, loyal, assassin, morgana, mordred, oberon, minion. Presets: basic, recommended, custom; `customRoles` contains optional unique role IDs (percival/morgana/mordred/oberon). Base includes merlin + assassin, with ordinary roles filling remaining slots. Settings may be supplied as a partial object. Changing settings clears ready state. Everyone including host must be ready. Recommended variants can be combined; with Targeting the Lady activates after the second/third/fourth *completed* Quest.
## Action objects
```
{type:'ready',ready:boolean}
{type:'settings',settings:{...}}
{type:'kick',target:id}
{type:'leave'} // lobby/ended removes the member; underway marks offline, seat reserved
{type:'start',phaseId}
{type:'confirm',phaseId}
{type:'draft',quest:1,team:[id],phaseId} // incomplete allowed, leader only
{type:'propose',quest:1,team:[id],phaseId} // exact size
{type:'vote',approve:boolean,phaseId}
{type:'mission',success:boolean,phaseId}
{type:'inspect',target:id,phaseId}
{type:'assassinate',target:id,phaseId}
{type:'rematch',phaseId} // any participant at end, returns everyone to the lobby
{type:'chat',text:string}
```
System events with `data`: `joined`/`left`/`removed` = {playerId,name}, `started` = {}, `proposed` = {quest,leaderId,team}, `teamApproved`/`teamRejected` = {quest}, `questSuccess`/`questFail` = {quest,failCount}, `ladyPassed` = {from,target}, `gameEnded` = {winner,ending}, `rematch` = {}.
Engine error keys: ACCESS, BAD_INPUT, INVALID_CONFIG, ROOM_FULL, ROOM_STARTED, NAME_TAKEN, HOST_ONLY, WRONG_PHASE, STALE_PHASE, NOT_READY, NOT_LEADER, ILLEGAL_TEAM, ILLEGAL_QUEST, DUPLICATE, NOT_MEMBER_OF_TEAM, GOOD_CANNOT_FAIL, NOT_HOLDER, ILLEGAL_TARGET, NOT_ASSASSIN, CHAT_TOO_FAST. API auth/HTTP errors are defined by the API adapter.

## Multiplayer HTTP API

The configured base URL is an origin. All routes are under `/api` and use JSON.
- `POST /api/rooms` with `{name,settings?}` creates a room.
- `POST /api/rooms/:code/join` with `{name}` joins a lobby.
- Both return `{code,playerId,token,state,revision}`. Room codes are six decimal digits. Keep leading zeroes. The token is a secret for this device and must never be placed in an invitation URL, diagnostic log or chat.
- `GET /api/rooms/:code/state` with `Authorization: Bearer <token>` returns `{code,playerId,state,revision}`. Polls maintain presence. Poll roughly every 2–3 seconds in the foreground and 12–15 seconds in the background; back off on temporary network failures.
- `POST /api/rooms/:code/action` with the same header and `{action,requestId}` returns the same shape. Use a new UUID for each new operation; transport retries reuse the original UUID. Include the engine's phaseId inside actions as documented above. A successful leave that removes the seat returns `state: null`.
- Errors use `{error: code}`. Additional adapter codes are ROOM_NOT_FOUND, BUSY, UNAVAILABLE, RATE_LIMIT, ORIGIN and METHOD. Auth and malformed-input errors use ACCESS and BAD_INPUT, respectively. A missing/expired room returns 404, revoked sessions return 403 and transient busy/unavailable responses return 503. Expire inactive rooms after seven days. Rejoin a reserved seat using its original token.
