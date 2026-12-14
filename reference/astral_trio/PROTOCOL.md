# Astral Trio 0.8.1 network protocol

Protocol version 9 uses ENet over UDP. The room listens on the host at
`127.0.0.1` on the configured UDP port (default `39731`). The host's Playit tunnel forwards the public UDP endpoint to this address.
All three games must use the same build, gameplay mods and protocol version.

## Transport and ordering

Each ENet packet carries one UTF-8 JSON object. Channel 0 uses reliable ordered delivery.
Channel 1 uses sequenced, unreliable delivery for disposable previews.
The receiver limits guest packets and previews to 1,024 bytes, and reliable server packets to 262,144 bytes.
The server identifies the sender by its admitted peer. Seat 1 is the host. Seats 2 and 3 are guests.

| Field | Meaning |
| --- | --- |
| `id` | Guest request number. Starts at 1 per seat and survives a transport reconnect. |
| `seq` | Host command number, starting at 1. Only committed gameplay and campaign commands advance it. |
| `epoch` | Latest command number known to the sender. The host rejects stale battle requests. |
| `control` | Host assignment revision. Incremented on each control update. |
| `serial` | Increasing preview number from the acting seat. Stale packets are discarded within the same epoch and assignment. |
| `revision` | Version of a lobby or phase snapshot that requires a receipt. |
| `rng` | Four decimal strings for the global seed and the world, reward and battle generator states. |
| `digest` | SHA-256 of the JSON game record, calculated locally on each seat after execution. |

ENet reliability and application receipts serve different purposes. A request receipt means the host processed the request.
The sender waits for the host's command before spending a Move or Scroll. Only a committed command requires everyone to return an execution digest.

## Admission and lobby

| Direction | Envelope or action | Effect and acknowledgment |
| --- | --- | --- |
| Guest to host | `{version, code, attempt, resume}` | Eight-character code and a random 32-character per-client token. The same running client reuses the token on retry. |
| Host to guest | `{seat, committed, digest}` | Assign a seat or restore it at the last committed step. A rejection uses `end`. |
| Host to guests | `{state:{online}}` | Seat membership, including reserved seats. No application receipt. |
| Guest to host | `{choice:{action,value}}` | `portrait` selects a zero-based index in the sender's column. `cycle` moves by +1 or -1. The host checks unlocks. No application receipt. |
| Host to guests | `{state}` | Roster browsing updates. Fields include phase, online seats, jobs, job IDs, unlocks, code, leader and Scrolls as applicable. |
| Host to guests | `{state,revision}` | Membership or phase change. The guest replies with `{snapshot_ack:revision}`. Only the current revision clears the wait. |
| Host local | `start` | Confirm the full roster after both guests acknowledge admission. The host selects leader and difficulty. The next battle opens with that run state. |

The host's local requests use the same validation path. The guest profile is temporary.
The host writes the campaign saves.

## Disposable battle previews

The actor renders immediately and sends the latest preview at most once every 45 ms.
The host checks the acting seat, epoch and control revision and forwards valid previews to the other guest.
The host sends its own previews directly. Preview packets use no request ID, execution digest, acknowledgment timer or replay queue.

| Channel 1 kind | Fields in addition to `seat,epoch,control,serial,kind` | Effect |
| --- | --- | --- |
| `hover` | `actor,skill,skill_id,value,path` | Show the target tile and the ordered route. |
| `skill` | Same as hover, with `value=-1` when no tile is targeted | Switch the skill preview. |
| `scroll` | `value,spell` | Preview the inventory slot and its spell ID. |
| `unscroll` | `value` | Clear the Scroll preview and restore the delegated actor, if any. |

Tile IDs index the battle map sorted by coordinate Y and then X. A route excludes the start tile.
Indices are zero-based. A delayed or dropped preview can leave spectators one preview behind until the next update.
The final request contains all required targeting data. Screen coordinates and screenshots stay local.

## Requests and action ownership

Channel 0 requests use `{id,epoch,control,action,value,args}`. The host handles each new sequential ID once.
It replies with `{ack:id}` even for a rejected action or the most recent duplicate. Only accepted actions produce a control update or command.

| Action | Who | Value and arguments | Result |
| --- | --- | --- | --- |
| `pick` | Host | Candidate seat | Local highlight only. |
| `delegate` | Host | Confirmed available seat | Reliable control update. |
| `cancel` | Acting seat | 0 | Clear targeting and retain control. |
| `target` | Acting seat | 0 | Select the assigned champion again if it has a usable Move. |
| `end_action` | Acting seat | 0 | Release the assignment and return control to the host. |
| `move` | Acting seat | Target index. Args contain `kind=move,actor,skill,skill_id,value,path`. | Host validates actor, skill, path and target and commits the Move. |
| `cast` | Acting seat or idle host | Inventory slot. Args contain `kind=scroll,value,spell`. | Host checks the slot, spell ID and casting conditions and commits the Scroll once. |
| `next_turn` | Host | 0 | Advance a depleted team turn after the active player hands back control. |

A control update uses `{control:{action,seat,value,args,online,rng,epoch,control,owner,assigned}}`.
The host remembers the latest control update until the next command completes.
The game record includes the controlling seat (`owner`) and champion role (`assigned`). Both are zero between assignments.
After takeover the host can control another role. Each Move and Scroll retains both fields until handoff or battle end.
The original game determines Move availability and Scroll consumption after each effect.
These updates travel in order and require no execution digest. Each guest control request gets an individual receipt.

## Commands, completion and recovery

| Envelope | Direction and behavior |
| --- | --- |
| `{command:{seq,control,action,seat,value,args,online,rng}}` | Host to guests. Execute `move`, `cast` or `next_turn` from the supplied arguments. |
| `{command:{seq,control,action:"open",run,instant,online,rng}}` | Host to guests. Load a battle from the host run before scenario generation. |
| `{command:{seq,control,action,run,options,rng}}` | Host to guests. Apply `camp` rewards, upgrades or offers, or `finish` results. |
| `{done:seq,digest}` | Guest to host. Record the matching step once, after simulation and animation settle. |
| `{release:seq}` | Host to guests. All reserved participants agree on the result. Allow the next command. |
| `{failed:seq}` | Guest to host. Execution failed. Stop the session. |
| `{end:reason}` | Host to guest. Reject admission or close the session. |
| ENet disconnect data `1234` | Guest to host. Deliberate Leave releases the seat for host takeover. |

The host keeps at most one uncommitted command. After a transport interruption, the guest checks the committed step and digest.
The host resends the current snapshot, assignment and outstanding command when applicable.
A client that already executed the command resends its digest. The guest also retries an outstanding request with its original ID.
A stale assignment or preview cannot overwrite a later decision. A digest mismatch stops the session.

The common acknowledgment deadline is 20 seconds. A pending action shows a wait notice after six seconds.
An idle room can reconnect indefinitely. A running client retains its seat token in memory.
The host can remove an unresponsive lobby seat. A battle command timeout ends the session.

## Host control page

The local browser uses TCP on `127.0.0.1:39732`. GET / loads the control page, GET /dashboard.js loads its script,
and GET /status returns the current room fragment. POST /assign/{token}/{epoch}/{seat} selects and delegates an available seat.
The server checks the local Host header, same-origin POST, room token, step and availability.
