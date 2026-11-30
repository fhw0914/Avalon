# Game engine and client contract

The authority lives in `server/game.mjs`. Times are milliseconds. Public seat IDs are strings assigned by the server (not credentials). All engine functions are synchronous. An invalid action throws an Error whose `code` is the stable localization key. Never send the persisted state over the network.

## Current room protocol, version 2

New rooms expose `flowVersion:2`. Tables already playing on the previous protocol retain their original game state and action names. Rematch upgrades them after the last game. The initial team, final team and simultaneous result displays are persisted server phases. The UI can hide a result locally without changing the shared clock.

| Phase | Authorized action and transition |
| --- | --- |
| lobby | Each human can choose an open chair, exchange with an AI, or request another human’s consent. The host can place AI players, change capacity and propose a random seating arrangement. See Lobby seating below. |
| reveal | A player's own projection includes their role, faction, known seat IDs and clue type. Every seat sends `confirm` before the first initial team. |
| initialTeam | The leader can `draft {quest,team}`, explain the proposal, then submit `initialTeam {quest,team}`. Submission requires exactly the Quest's team size. |
| discussion | Sequential rooms give each nonleader a turn, clockwise from the captain’s neighbor. The current seat sends `endVoiceTurn {epoch}` or a configured timer expires. Open rooms grant public voice/text to every seat. Only the captain can edit the live draft or lock it with `finalTeam {quest,team}`. That action enters `vote` directly. |
| finalTeam | The leader summarizes and may change members using `draft`. The chosen Quest is fixed. The leader submits `finalTeam {quest,team}` to lock the ballot. |
| vote | Every seat casts a sealed vote on the same final team. The last vote enters `voteReveal`. |
| voteReveal | The public record displays individual votes, totals, team and leader, the attempt, rejection count and next stage. Expiry starts the mission, passes the captaincy to a new initial proposal, or awards the fifth-rejection win. |
| mission | Team members submit private cards. On the last submission the engine erases individual cards and enters `missionReveal`. |
| missionReveal | Anonymous counts, failure threshold, score and the upcoming stage remain visible until expiry. The next stage may be a new initial team, Lady check, assassination or game end. |

Phase-sensitive actions carry the current opaque `phaseId`. Speaking turns also require the currently issued voice epoch. In sequential mode, after the nonleaders have spoken, the captain's final summary uses `finalTeam` with its own phase ID and speaking grant. Voting and mission rules, optional variants, room authentication and the public HTTP response envelope remain compatible.

- Open discussion has no exclusive speaker, order, turn timer or skip action. In sequential mode, `discussion` contains `order` (the leader is last), `speakerId`, `nextSpeakerId`, `completed`, the current seat's `endsAt` (null for unlimited), and `canSkip`. An absent speaker has 60 seconds from their last presence or the start of the turn, whichever is later, to reconnect. After five minutes on an unresponsive seat’s turn, the host can use `skipAbsentSpeaker {phaseId,epoch}`. Players can use text on their turn with room voice disabled. The array is recomputed after each rejected proposal and when a new Quest begins.
- `players[].seat` is an absolute seat number. In-game numbers survive reconnects, language changes and temporary AI control. `private.knownType` is one of `none`, `evilAllies`, `visibleEvil`, `merlinCandidates`, or `merlin`. The latter applies to Percival when Morgana is absent. Known seat IDs are always ordered by seat. Under the V3 house rule, a non-Oberon Evil seat receives `private.knownRoles`, an object mapping its known ally IDs to their exact `assassin`, `morgana`, `mordred`, or `minion` card. The map excludes the viewer and Oberon. All Good seats, Oberon and the lobby receive an empty object. Human and AI seats receive the same projection. Older game snapshots gain this clue on their next authorized read without changing the deal, current phase or public records.
- Each attempt exposes `attemptId`, `attempt`, `teamRevision`, public live `team`, immutable submitted `initialTeam`, and `finalTeam` (empty until ballot lock). A draft can contain zero players. Only the captain can change it. Send `teamRevision` from the current view in `draft`, `initialTeam` and `finalTeam` to reject a stale same-phase tab edit. Older clients may omit it. `teamChanges:{added,removed}` contains public member IDs and settlements expose the same information when the initial roster was recorded. History records include the attempt ID as `id`, both rosters, the vote map, yes/no totals, verdict and subsequent stage. A mission record for the same attempt uses the same ID, its anonymous success/failure counts, threshold, cumulative good/evil score and next captain. `reveal` is the appropriate record with `kind` and an absolute `endsAt` only during the matching reveal phase.
- New rooms use sequential discussion and default to bot speech mode `tts`. V5 lobby hosts may select `voiceMode=free` or `sequential` before the deal. The chosen mode stays fixed during the match. `extraDiscussion` and `voiceDuringVote` remain false. A saved extra discussion advances to the final team with its roster preserved. Explicit prior turn lengths remain in effect. Result reveals use `revealSeconds` (2–30, default 8). The additional independent bot personality is `quiet`. Mobile operating systems and browsers can require a user gesture to enable audible playback.
- Each human registers automatic narration via `setPlayback {enabled:boolean}`. The projection echoes `private.playbackEnabled`. During a bot line, authorized listeners receive `playback:{messageId,speakerId,channel,needsAck,endsAt}`; other channels do not receive the gate. An enrolled listener sends `playbackAck {phaseId,messageId}` on completion, skip, or an explicit failure. Each listener releases only their own seat. Live unfinished audio holds a sequential turn or stage even after the display timer expires. Stale sessions cease holding at the presence timeout. A 120-second upper bound covers stalled audio clients. Explicitly disabling playback removes only that listener's pending wait.
- Each seat receives `conversation:{channel,canPost}`. Clients send `chat {text,channel,phaseId,epoch}`. The server enforces who can post and which channel they can use even when microphone transport is disabled. Everyone can read public history. Directed questions wait for the addressee’s next authorized turn. Public chat may carry `seat`, `phaseId`, `attemptId`, and a bot's `replyTo` referencing a human message. Evil assassination chat and narration are independently filtered before transport and before a bot receives its observation.
- The Worker or practice runtime calls `advanceBots(room,now)` on its normal state refresh. This also advances pure-human speaker and result timers. `advanceClock(room,now)` is the synchronous authority for persisted time transitions. Server callers persist changes under the same room revision as other actions.

## Lobby seating

Seating actions carry the current lobby `phaseId`. Seat numbers run from 1 through `settings.capacity`. The server initially assigns an available chair. Human readiness resets after a completed move or shuffle. Starting the game closes every proposal and locks the numbered seats until the next lobby.

| Action | Server behavior |
| --- | --- |
| `takeSeat {seat,occupant}` | A human moves themself into an empty seat (`occupant:null`) or exchanges with the named AI at that seat. A changed destination returns `SEAT_CHANGED`. |
| `requestSeatSwap {target,seat}` | Ask the named human at that seat to exchange chairs. Each person may participate in one active request. Disjoint pairs may negotiate concurrently. |
| `moveSeat {target,seat,occupant}` | The host moves the named AI into an empty chair or exchanges two AI positions. |
| `shuffleSeats` | The host proposes a random arrangement to every human. The host consents by initiating. The final approval assigns positions across all chairs, including vacant ones. A solo human with AI gets an immediate shuffle. |
| `respondSeatRequest {id,accept}` | A requested participant can approve or decline. Any decline closes the proposal. |
| `cancelSeatRequest {id}` | The initiator can withdraw their active proposal. |

A participant sees `private.seatRequest` as `{id,kind,from,to,fromSeat,toSeat,accepted,required,expiresAt}`. The kind is `swap` or `shuffle`. Both destination fields are null for a shuffle. Accepted and required contain human IDs. This value is null for all other viewers and after 45 seconds. A reconnect restores a still-valid request. Approval revalidates the authenticated participant and the same proposal ID. Public events and records contain no pending request data.

A move by either participant, their departure, a resize or a deal closes their pending swap. Any roster or chair change closes a pending shuffle. Shrinking preserves the chairs of other humans. If one sits outside the proposed capacity they can first move to an available lower chair. The resizing host and AI may be seated in remaining lower chairs. A capacity-only reduction trims excess AI as needed. An explicit impossible roster size returns `INVALID_CONFIG`. Concurrent actions retry against the latest persisted room revision. An outdated seat, conflicting request or closed proposal returns HTTP 409 with `SEAT_CHANGED`, `SEAT_PENDING` or `SEAT_EXPIRED`, respectively.

## Engine adapter
- `createRoom(code, playerId, nickname, options = {}, now = Date.now()) => room`
- `joinRoom(room, playerId, nickname, now = Date.now())` mutates in place, lobby only
- `applyAction(room, playerId, action, now = Date.now())` mutates in place. Only persist after success. If the last player leaves the lobby, `room.players` is empty.
- `viewRoom(room, playerId, now = Date.now()) => view`; nonmembers rejected.
- `touchPlayer(room, playerId, now = Date.now())` refreshes presence and reclaims a temporarily delegated human seat. Active player cutoff 35 seconds. Refresh from a successfully authenticated fetch/heartbeat.
- `QUEST_SIZES` maps 5..10 to arrays. `getDeck(settings)` returns the role IDs for an accepted configuration. `faction(role)` returns good/evil.

## Shared player-specific view (V1 phase example)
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
 private: {role, faction, known:[id], knownRoles:{allyId:roleId}, inspections:[{target,faction}], submitted, voted, assassinTargets:[id]},
 chat: [{id,at,playerId,text} | {id,at,event,data}], // system events structured below
 startedAt,endedAt,winner,ending,targetId,revealed: {playerId:roleId} | null
}
```
Private role/faction are null before starting. `me` is an ID. Phases: lobby, reveal, propose, vote, mission, lady, assassinate, ended. `quest` is 1..5. `team` reflects the current public draft. `ending`: fiveRejections / threeFails / merlinFound / merlinSafe. `gameId` is regenerated on every start. For each phase-sensitive action include the current `phaseId` (opaque string); this blocks stale actions from earlier votes/Quests, even after a round trip or reconnect.
Roles: merlin, percival, loyal, assassin, morgana, mordred, oberon, minion. Presets: basic, recommended, custom; `customRoles` contains optional unique role IDs (percival/morgana/mordred/oberon). Base includes merlin + assassin, with ordinary roles filling remaining slots. Settings may be supplied as a partial object. Changing settings clears ready state. Everyone including host must be ready. Recommended variants can be combined; with Targeting the Lady activates after the second/third/fourth *completed* Quest.
## Shared actions and V1 proposal actions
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
- `GET /api/rooms/:code/state` with `Authorization: Bearer <token>` returns `{code,playerId,state,revision}`. Use the authenticated WebSocket channel wherever available. Fallback HTTP reads maintain presence. Back off on temporary network failures and honor service-specific quota stops.
- `POST /api/rooms/:code/action` with the same header and `{action,requestId}` returns the same shape. Use a new UUID for each new operation; transport retries reuse the original UUID. Include the engine's phaseId inside actions as documented above. A successful leave that removes the seat returns `state: null`.
- Errors use `{error: code}`. Additional adapter codes are ROOM_NOT_FOUND, BUSY, UNAVAILABLE, RATE_LIMIT, ORIGIN and METHOD. Auth and malformed-input errors use ACCESS and BAD_INPUT, respectively. A missing/expired room returns 404, revoked sessions return 403 and transient busy/unavailable responses return 503. Expire inactive rooms after seven days. Rejoin a reserved seat using its original token.

## Authenticated voice signaling

`POST /api/rooms/:code/voice` uses the same seat bearer as game actions. A browser opts in by sending a new random UUID as `clientId` with `join:true`, `config:true`, and the epoch from its own `state.voice`. Each media join/refresh uses a different client ID. New registrations replace older tabs for the same seat. Resume poll/send requests omit `join`. The game state channel remains separate. Quota stops can suspend the affected transport.

```js
{clientId, epoch, after: lastReceivedSignalId, signals: [
  {to: seatId, toClient: recipientClientId, key: crypto.randomUUID(),
   kind: 'offer' /* or 'answer', 'ice' */, data: sdpString /* or RTCIceCandidateInit */}
]}
```

A successful response contains `{voice, peers:[{id,clientId}], signals:[{id,from,fromClient,key,kind,data}]}`. `config:true` requests `iceServers`. `leave:true` removes only the specified client/epoch. A message retry reuses its key. Unavailable/replaced recipient instances get no delivery. Only opted-in humans in the same room, epoch and permitted audience can receive peer IDs or addressed SDP/ICE. The game state and ordinary chat never list enrolled voice clients. Close every old peer connection and detach its tracks on epoch, seat, or session change and on access revocation. A rejected epoch returns STALE_PHASE.

Epochs rotate at phase changes and speaker handoffs. Lobby and postgame allow everyone to send and listen. In sequential mode the Leader sends during initial/final selection and the active seat sends during clockwise discussion. In open mode all seats may speak simultaneously throughout initial selection, discussion and revisions. A `finalTeam` command locks the ballot and moves everyone to silence. Identity confirmation, team voting, vote results, quest execution, quest results and the Lady’s check disable both directions. During assassination, only Evil seats, including Oberon, can enter or discover peers. Bots speak via bilingual narration and consume no microphone connections. After the last speaking turn of a resumed V1 proposal, the leader may confirm the team while voice is silent.

The signaling service checks authenticated room, both seats, tab registrations, phase/turn epoch and eligible audience. In a sequential turn it accepts one audio media section and one-way directions (`sendonly` at the speaker, `recvonly` at the listener, or `inactive`). Two listeners receive no mutual link. A read rechecks room authorization before returning candidate or session data. The service stores no microphone audio. SDP/ICE entries expire after 90 seconds, and voice presence leases last 20 seconds. The receiver must close old peers on revocation. Audio travels directly between browsers or through operator-configured TURN. Modified clients that collude can maintain previously established peer connections outside server control. Revocation at the media server itself would require an SFU or another server-mediated transport.

The optional environment values STUN_URLS and TURN_URLS are comma-separated WebRTC URLs. TURN_SHARED_SECRET is server-only and yields temporary 1-hour coturn REST credentials. Relay credential issuance additionally requires `TURN_COST_MODE=unmetered`, admitted optional voice work and an unpaused relay. The production default uses free STUN discovery and direct connections. Peers behind restrictive NAT, firewalls, or UDP-blocking networks may need TURN TCP/TLS. GitHub Pages can access the HTTPS API under the existing allowed-origin policy.


## Bot and speech settings

Room settings expose the following values for new matches.

| Setting | Values | Default |
| --- | --- | --- |
| botCount | 0 to capacity minus the number of seated humans | 0 |
| botDifficulty | easy, normal, hard, expert | normal |
| botPersonality | random, analytical, aggressive, cautious, sociable, quiet, unpredictable | random |
| botSpeech | text, tts, interactive | tts |
| botSpeed | fast, standard, natural | standard |
| takeover | boolean | false |
| takeoverSeconds | integer, 15–600 | 60 |
| voiceEnabled | boolean | true |
| voiceMode | sequential, free | sequential |
| voiceDuringVote | false | false |
| voiceTurnSeconds | 0 for unlimited, or an integer from 5 to 300 | 0 |

Player records expose isBot, botControlled (temporary caretaker), difficulty, personality and avatar. Permanent bots get a random name and avatar index from 0 through 15. They remain ready. Only humans own room credentials or can become host. When the last human leaves a lobby or ends their session after the match, bot seats are removed with that room.

Lobby hosts change botCount with a partial settings action. The host-only `fillBots` lobby action takes no fields. It fills empty seats using the current room capacity and seated humans on each transaction attempt. Repeating it at a full table preserves the roster and readiness. A botProfile action accepts a target bot seat ID and difficulty, personality, or both. Use target `*` to set all current bots and the defaults for future seats. Individual overrides persist through unrelated settings changes. Kick supports permanent bot seats.

The bot scheduler runs on authenticated room-state polls. Each decision receives a separate copy of its own viewRoom projection. Decisions enter the standard phase, authorization, ballot, team and target checks through applyAction. Human presence, caretaker state, engine actions and the room revision are committed through the same compare-and-swap. A returning human immediately regains the seat and any choices already made remain committed. When everyone closes the room, no background compute is needed; the next authenticated poll resumes the table.

Bot chat records contain `botSpeech:true`, `bilingual:{zh,en}`, `text`, `channel`, `phaseId` and the voice `epoch`. Evil discussion is separately stored and only appears in evil players' projected chat during assassination. Public bot speakers use a bounded number of lines per proposal and can answer directly addressed questions. Bot-led teams appear in the public draft before the vote. System messages botTookOver and humanReturned identify the seat using playerId and name.

Each seat receives `voice:{channel,epoch,mode,canSend,canReceive,speakerId,endsAt}`. The sequential speaker can use `{type:'endVoiceTurn',epoch,phaseId}`. On V1, drafting is allowed during the speaking queue. Final submission waits until the queue ends. Bot speakers obey the same clock. Dictated chat requires interactive mode and `{type:'chat',dictated:true,text,phaseId,epoch,channel:'public'}` under the current public speaking grant. Ordinary text chat in the private assassination channel uses `channel:'evil'` and requires evil faction membership.

## V5 owner resources and admission

`GET /api/admin/resources` and `PATCH /api/admin/resources` accept a separate owner bearer configured by `OWNER_ADMIN_TOKEN`. A room credential does not authorize access. The response contains aggregate activity and a resource list with the reporting source, period, remaining allocation and reset time where known. Daily counters are reservations. Continuous storage uses measured database bytes plus pending reservations. Unavailable external billing totals are null. Disabled resources have source `disabled`. The PATCH allowlist covers `pauseCreate`, `pauseOnline`, `pauseRelay`, `disableOptional`, `maxRooms`, and `thresholds:{warn,restrict,optional,admit}`. Hard envelopes cannot be raised via this API.

Game HTTP errors and corresponding socket messages can return `QUOTA_CREATE`, `QUOTA_OPTIONAL`, `QUOTA_ADMISSION`, `QUOTA_STOPPED` or `QUOTA_ROOMS`. Clients keep the scope of each restriction: a creation limit still permits an existing game, while a full stop suppresses multiplayer attempts and voice retries. Daily limits carry a UTC reset timestamp. Manual, unverified or date-expired hosting has a distinct reason and may have `resetAt:null`. Public static content and local practice operate independently of online admission. [V5 pricing, resource caps and hosting deadline](docs/V5.md)
