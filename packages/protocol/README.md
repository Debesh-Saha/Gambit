# @repo/protocol

The message names that the websocket server (`apps/ws`) and the frontend share.
Change a name here and rebuild: `npm run build -w @repo/protocol`.

## Client sends

| Message | Meaning |
| --- | --- |
| `init_game` | Find a random opponent |
| `cancel_search` | Stop searching |
| `resume_game` | Am I already in a game? |
| `join_room` | Load or watch a game by id |
| `move`, `exit_game` | Play a move, resign |
| `offer_draw`, `accept_draw`, `decline_draw` | Draw flow |
| `abort_game` | Cancel a game before move 2 |
| `offer_rematch`, `accept_rematch`, `decline_rematch` | Rematch flow |
| `create_invite`, `cancel_invite`, `join_invite` | Invite link flow |

## Server sends

| Message | Meaning |
| --- | --- |
| `game_added`, `match_found`, `search_cancelled` | Search progress |
| `init_game` | Game starts (players, clock, abort timer) |
| `active_game` | You are already playing, go there |
| `game_joined`, `game_not_found` | Reply to `join_room` |
| `move`, `game_ended`, `game_aborted` | Game events |
| `opponent_disconnected`, `opponent_reconnected` | Connection events |
| `draw_offered`, `draw_declined` | Draw events |
| `rematch_offered`, `rematch_declined`, `rematch_unavailable` | Rematch events |
| `invite_created`, `invite_cancelled`, `invite_invalid` | Invite events |
| `game_alert`, `game_notice` | Short text for the screen |

`init_game` and `move` go both ways: the client asks, the server announces.