# Game engine and client contract

The authority lives in `server/game.mjs`. Times are milliseconds. Public seat IDs are strings assigned by the server (not credentials). All engine functions are synchronous. An invalid action throws an Error whose `code` is the stable localization key. Never send the persisted state over the network.

## Engine adapter
- `createRoom(code, playerId, nickname, options = {}, now = Date.now()) => room`
- `joinRoom(room, playerId, nickname, now = Date.now())` mutates in place, lobby only
- `applyAction(room, playerId, action, now = Date.now())` mutates in place. Only persist after success. If the last player leaves the lobby, `room.players` is empty.
- `viewRoom(room, playerId, now = Date.now()) => view`; nonmembers rejected.
- `touchPlayer(room, playerId, now = Date.now())` refreshes presence and reclaims a temporarily delegated human seat. Active player cutoff 35 seconds. Refresh from a successfully authenticated fetch/heartbeat.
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

## Authenticated voice signaling

`POST /api/rooms/:code/voice` uses the same seat bearer as game actions. A browser opts in by sending a new random UUID as `clientId` with `join:true`, `config:true`, and the epoch from its own `state.voice`. Each media join/refresh uses a different client ID. New registrations replace older tabs for the same seat. Resume poll/send requests omit `join`. Ordinary game polling continues independently.

```js
{clientId, epoch, after: lastReceivedSignalId, signals: [
  {to: seatId, toClient: recipientClientId, key: crypto.randomUUID(),
   kind: 'offer' /* or 'answer', 'ice' */, data: sdpString /* or RTCIceCandidateInit */}
]}
```

A successful response contains `{voice, peers:[{id,clientId}], signals:[{id,from,fromClient,key,kind,data}]}`. `config:true` requests `iceServers`. `leave:true` removes only the specified client/epoch. A message retry reuses its key. Unavailable/replaced recipient instances get no delivery. Only opted-in humans in the same room, epoch and permitted audience can receive peer IDs or addressed SDP/ICE. The game state and ordinary chat never list enrolled voice clients. Close every old peer connection and detach its tracks on epoch, seat, or session change and on access revocation. A rejected epoch returns STALE_PHASE.

Epochs rotate at game phase changes and sequential speaker changes. Lobbies and completed games allow free discussion. Voting is silent by default. In sequential proposals the speaker can connect to listeners, listeners cannot connect to each other, and receivers play only audio from their permitted sender. Bots can take timed turns through the text/TTS system and have no microphone sessions. The last timed turn opens free discussion; `endVoiceTurn` can advance the clock early. Private assassination discussion includes only evil human seats including Oberon. Server eligibility ends on a phase transition, a kick or enrollment replacement. Audio travels through browser WebRTC connections directly or through the operator's relay. The signaling service accepts one audio media section and stores no audio. ICE/SDP entries expire after 90 seconds and are removed in bounded sweeps on active signaling. A voice presence lease lasts 20 seconds.

The optional environment values STUN_URLS and TURN_URLS are comma-separated WebRTC URLs. TURN_SHARED_SECRET is server-only and yields temporary 1-hour coturn REST credentials. Without a configured relay the public STUN server helps establish direct connections. Peers behind restrictive NAT, firewalls, or UDP-blocking networks may need TURN TCP/TLS. GitHub Pages can access the HTTPS API under the existing allowed-origin policy.


## Version 1.0 bot and speech extensions

Room settings gained the following optional keys. Older saved rooms receive the same defaults.

| Setting | Values | Default |
| --- | --- | --- |
| botCount | 0 to capacity minus the number of seated humans | 0 |
| botDifficulty | easy, normal, hard, expert | normal |
| botPersonality | random, analytical, aggressive, cautious, sociable, unpredictable | random |
| botSpeech | text, tts, interactive | text |
| botSpeed | fast, standard, natural | standard |
| takeover | boolean | false |
| takeoverSeconds | integer, 15–600 | 60 |
| voiceEnabled | boolean | true |
| voiceMode | free, sequential | free |
| voiceDuringVote | boolean | false |
| voiceTurnSeconds | integer, 5–300 | 45 |

Player records expose isBot, botControlled (temporary caretaker), difficulty, personality and avatar. Permanent bots get a random name and avatar index from 0 through 15. They remain ready. Only humans own room credentials or can become host. When the last human leaves a lobby or ends their session after the match, bot seats are removed with that room.

Lobby hosts change botCount with a partial settings action. Fill uses capacity minus seated humans. A botProfile action accepts a target bot seat ID and difficulty, personality, or both. Use target `*` to set all current bots and the defaults for future seats. Individual overrides persist through unrelated settings changes. Kick supports permanent bot seats.

The bot scheduler runs on authenticated room-state polls. Each decision receives a separate copy of its own viewRoom projection. Decisions enter the standard phase, authorization, ballot, team and target checks through applyAction. Human presence, caretaker state, engine actions and the room revision are committed through the same compare-and-swap. A returning human immediately regains the seat and any choices already made remain committed. When everyone closes the room, no background compute is needed; the next authenticated poll resumes the table.

Bot chat records contain `botSpeech:true`, `bilingual:{zh,en}`, `text`, `channel`, `phaseId` and the voice `epoch`. Evil discussion is separately stored and only appears in evil players' projected chat during assassination. Public bot speakers use a bounded number of lines per proposal and can answer directly addressed questions. Bot-led teams appear in the public draft before the vote. System messages botTookOver and humanReturned identify the seat using playerId and name.

Each seat receives `voice:{channel,epoch,mode,canSend,speakerId,endsAt}`. The sequential speaker can use `{type:'endVoiceTurn',epoch,phaseId}`. Drafting is allowed during the speaking queue. Final submission waits until the queue ends. Bot speakers obey the same clock. Dictated chat requires interactive mode and `{type:'chat',dictated:true,text,phaseId,epoch,channel:'public'}` under the current public speaking grant. Ordinary text chat in the private assassination channel uses `channel:'evil'` and requires evil faction membership.
