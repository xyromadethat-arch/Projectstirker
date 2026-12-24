# PROJECT: STRIKER server, Phase 6.4 + accounts

## Status
- `npm test`: 58 checks pass (29 multiplayer, 29 account, security and upgrade).
- Account screens checked in headless Chromium with 3D rendering stubbed out; their looks and phone layout are NOT checked.
- **Public internet play, Docker build and Render deploy: NOT TESTED.** Phase 6.4 stays open until the friend test passes.

## Upgrading from the email version
The server upgrades the database by itself on first start. Usernames, passwords, recovery codes, sessions and progress are kept; emails are removed.
Players who logged in by email must now use their username.
It first writes a backup beside the database (`striker.db.before-no-email-<time>`). **The backup still contains emails**: delete it once you are satisfied.
Deploy to the SAME service and disk, so the existing database is found. To roll back, stop the server, restore the backup over `striker.db` (remove `striker.db-wal` and `-shm`) and deploy the old code.

## Accounts
- Online play needs a login; local 1v1 and 2v2 do not. Open the game from the server's address, not as a local file.
- Passwords: salted scrypt. Sessions: 30 days, HttpOnly SameSite=Strict cookie, stored hashed.
- Recovery: a one-time code shown at sign-up. There is no other way to reset a password. Losing both password and code loses the account.
- Guest progress (in the browser) and account progress are separate. Guest progress is not imported, because it can be edited.
- Account Puzzle Pieces come from online wins (1 per 5) and redeem codes. Local matches earn nothing while logged in.
- Codes: set `CODES=WELCOME:5,LAUNCH:10` (name:pieces), once per account.
- Spins, pity, equips and unlock checks all run on the server.

## Deploy (Render, paid Starter plan + 1 GB disk; check current price)
The free plan erases files on restart, which would delete every account.
1. Push the CONTENTS of this folder to a GitHub repository (`server.js` at the top level).
2. On render.com: New > Blueprint, pick the repository. Enter `CODES` or leave it blank.
   (By hand: Docker web service, disk mounted at `/data`, `NODE_ENV=production`, `DB_PATH=/data/striker.db`, health check `/health`.)
3. Open `/health`, then on your computer (Node 22.13+): `npm run check -- https://<name>.onrender.com` (makes two temporary accounts and deletes them).

Keep one instance. Back up the database (disk snapshots).

## Settings (all optional)
| Variable | Default | Meaning |
|---|---|---|
| DB_PATH | data/striker.db | database file |
| CODES | none | redeem codes |
| PORT | 8080 | set by most hosts |
| HOST | all interfaces | bind address |
| HOLD_MS | 30000 | time a disconnected player's seat is kept |
| IDLE_MS | 20000 | silence before a connection is dropped |
| MAX_ROOMS / MAX_CONN | 50 / 300 | limits |
| ALLOWED_ORIGINS | any | comma list, e.g. `https://<name>.onrender.com` (blocks opening the HTML as a local file) |
| NODE_ENV | | `production` disables test commands. Never set STRIKER_TEST publicly |

## Test with friends (this is the Phase 6.4 gate)
Use two devices on DIFFERENT networks, e.g. your computer on home Wi-Fi and a second computer on a phone hotspot.
Both open `https://<name>.onrender.com`, choose Play Online and create separate accounts.

| # | Do | Expect | Pass? |
|---|---|---|---|
| 1 | A: Create Private Room. B: enter code, Join | both lists show both players | |
| 2 | Change team and character, Ready | both screens match | |
| 3 | B on the other team. A: Start | both enter the match | |
| 4 | Move, dash, pass, shoot, tackle | the other screen shows the same | |
| 5 | Use skills and awakening | visible on both | |
| 6 | Watch keepers, score a goal | same saves, score, timer | |
| 7 | B turns network off for 10 s, then on | CPU covers, B gets player back | |
| 8 | B reloads the page, opens Play Online | B rejoins the same seat | |
| 9 | B switches to another tab for 1 min, returns | B still in the match | |
| 10 | B stays offline past full time, reconnects | B lands in the lobby or sees the room expired | |
| 11 | Win 5 online matches, then log in on another device | 1 Puzzle Piece and progress are there | |
| 12 | Note the ping badge and how laggy it feels | | |

Record both devices, networks, ping and any failures.

## Known limitations
- No client-side prediction: your own player responds after roughly your ping plus about 90 ms.
- About 120 KB/s download per player (about 1 Mbps). Watch mobile data.
- The page is about 14 MB compressed, so the first load is slow.
- A reload rejoins only in the same tab, within 30 s.
- Touch controls were not checked; test on computers first.
- Two cooperating accounts could trade wins to farm Puzzle Pieces.
- Gacha rules and character list are read from `striker.html` by the server.
- Node may print a warning that SQLite is experimental.
- No matchmaking yet.
