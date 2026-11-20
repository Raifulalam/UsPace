# Couples App: Phase 1 (secure backend foundation)

Monorepo layout (only `apps/api` exists so far):

```
apps/api         Express + Mongoose + Socket.IO        <- Phase 1 + 2a (E2EE server side)
packages/crypto  libsodium E2EE primitives (client)    <- Phase 2a
packages/canvas-core  pure canvas logic + validation   <- Phase 3 (tested without a browser)
packages/space-core   anniversary maths, avatars, chat-extras helpers <- Phase 7
apps/android     Kotlin live wallpaper                 <- see apps/android/README.md
apps/web         Next.js + Tailwind                    <- Phase 2b (key storage, UI)
apps/mobile      Expo (only if native features are needed)
```

## Run

```bash
npm install                 # at repo root (npm workspaces)
cd apps/api
cp .env.example .env        # set JWT_ACCESS_SECRET and MONGODB_URI
npm run dev                 # Node >= 20.6 (uses --env-file)
npm test                    # spins up an in-memory MongoDB

# web (second terminal)
cd ../web && cp .env.example .env.local && npm run dev   # http://localhost:3000
(cd ../../packages/crypto && npm test)
```

## Status (honest)

| Area | State |
|---|---|
| Register / login / logout / refresh rotation + reuse detection / lockout / age gate | Implemented, tests written, **not yet executed** |
| Email verification | Token flow implemented; **mailer is a stub** (needs SES/Postmark/etc.) |
| Couple room + invitation (create, accept, confirm, reject, revoke, leave) | Implemented, tests written, **not yet executed** |
| Socket.IO auth + server-derived room join + typing/presence | Implemented, tests written, **not yet executed** |
| E2EE server side: devices, room-key envelopes, key versioning, encrypted messages (REST + socket), recovery blob | Implemented, tests written, **not yet executed** |
| E2EE client crypto (`packages/crypto`): wrap/unwrap, AEAD with bound AAD, padding, safety number, recovery key | Implemented, tests written, **not yet executed** |
| Web app (`apps/web`): auth, couple onboarding, device approval, recovery key, safety number, encrypted real-time chat with hearts | Implemented (Phase 2b), **never built or run**; typecheck blocked on missing dependencies |
| Live Love Canvas (Phase 3): encrypted ops, server-ordered seq, live previews, undo/redo, clear, text, stickers, backgrounds, PNG download, favorites, reconnect replay | Implemented. `canvas-core` tests **pass (11/11, run)**. API canvas tests + crypto test + the UI are **not yet run** |
| Android live wallpaper (`apps/android`): partner's canvas live on the phone, encrypted on-device, hidden on lock screen by default | Written, **not compiled or run** (no Android SDK here). Shared drawing-rule cases pass in JS (41/41); the Kotlin port runs the same cases via `./gradlew test` |
| Encrypted media + Our Memories, **server side (Phase 4a)**: per-file keys, chunked authenticated file encryption, exact-size uploads, atomic storage quota, refcounted deletion, sweeps, memories (type/date/album/favorites/cursor paging), albums | Implemented. **Run & passing:** storage driver 7/7, media rules 10/10. **Written, not yet run:** API tests (media, memories), file-encryption tests |
| Encrypted media + Memories **web UI (Phase 4b)**: attach photos/videos, record voice notes, thumbnails + on-demand decrypt/play, EXIF stripping, Our Memories timeline (filters, client-side search, albums, favorites, storage bar), save from chat, save drawing | Written. Pure helpers tested (media-core 13/13). **UI never built or run** |
| Account safety (Phase 5a): password reset, change password, session list/revoke/sign-out-everywhere, account deletion (14-day grace, restorable), data export, blocking, abuse reports, invitation limits (10/day), permanent-deletion job | Written (server + web Settings, forgot/reset/restore pages). **Run & passing:** privacy helpers + storage 10/10. **Not yet run:** API tests (account, retention), all UI |
| Super Admin dashboard (Phase 6): separate admin app + API with mandatory authenticator-app (TOTP) login, recovery codes, role-based permissions, tamper-evident audit log, user/room/report management, abuse view, alerts, platform settings (maintenance mode, feature switches, limits, theme, legal links), admin account management | Written. **Run & passing:** TOTP against the RFC 6238 vectors, permissions, audit hash-chain, secret encryption (19/19 with storage+privacy). **Not yet run:** admin API tests, admin app UI |
| Home screen + chat extras (Phase 7): Our Space home (avatars, anniversary countdown, latest chat, favourite memories, activity, quick actions, room name/theme/date), light/dark + 3 room themes, reactions, replies, edit (24 h), pin (max 5), unread badges, "Seen" receipts (reciprocal, opt-out), room-wide disappearing-message timer, stickers, in-chat search, date dividers | Written. **Run & passing:** space-core 10/10 (anniversary/leap-day maths, helpers). **Not yet run:** API tests (chat extras) and all UI |
| Voice and video calls (Phase 8): one-to-one WebRTC, ring/answer/decline/cancel/no-answer, mute, camera on/off, switch camera, duration, reconnect with ICE restart, TURN credentials, call history with per-person hide, offline-partner handling, admin call stats | Written. **Run & passing:** call rules, TURN credentials, setup-message validation (unit: 12 + 5). **Not yet run:** API/socket tests (calls), the call screens, and any real-device call |
| Couple experiences (Phase 9): daily question, quizzes, love notes (scheduled/surprise), milestones, shared mood, virtual gifts, "Together" tab | Written. **Run & passing:** question bank/shuffle, quiz validation and scoring, note/milestone/mood validation, countdown maths (space-core 18/18). **Not yet run:** API tests (games) and all UI |
| Password reset, device/session list, account deletion/export, MFA | Phase 1b |
| Chat, canvas, memories, media, calls, admin, subscriptions, web UI | Not started |

The code was syntax-checked with `node --check` only. Dependencies could not be installed in the
authoring sandbox (no network), so run `npm install && npm test` and send me any failures.

## Security design in brief

- Passwords: bcrypt (cost 12), 10-char minimum, 72-byte cap. Unknown-user logins do a dummy hash compare.
- Access JWT (15 min, HS256 pinned) + opaque refresh token in an httpOnly, SameSite=Strict cookie scoped to
  `/api/v1/auth`, stored only as a SHA-256 hash, rotated on every use. Replay revokes the device family.
- Access tokens carry `tokenVersion`; the user is reloaded on each request, so suspension is immediate.
- No endpoint accepts a couple id. The room is always derived from the authenticated user, and queries
  include `members: userId`. Non-members get 404, not 403, to avoid confirming existence.
- Invitation codes: 10 chars from a 30-symbol alphabet (~49 bits), stored hashed, expire in 72 h,
  single use, rate-limited (10 attempts/hour), and **require inviter confirmation** before anyone joins.
- Strict zod schemas reject unknown fields (no role injection) and non-string values (no `$gt` operators).
- Sockets: JWT handshake auth; clients never name rooms; membership re-verified every 15 s and on sensitive events.

## Data retention (to be enforced by a Phase 6 job)

Closed couples: content purged 30 days after closure (grace period for reconciliation). Resolved
invitations auto-delete 30 days after expiry (TTL index). Deleted accounts: personal data removed
within 30 days; audit logs and payment records kept as legally required.

## End-to-end encryption design

- The server stores: device **public** keys, encrypted room-key envelopes, opaque message ciphertext, and
  routing metadata (who, when, size, kind, key version). It never holds a private key or room key.
- Every message is bound by AEAD associated data to couple, sender, clientMsgId, keyVersion and kind, so
  the server cannot replay, re-attribute or move ciphertext. Payloads are padded to 128-byte blocks.
- Revoking a device bumps `couple.keyVersion`; sends with a stale version get `409 KEY_VERSION_STALE`
  until a remaining device uploads envelopes for the new version. Old envelopes are kept so history stays readable.
- **New devices must never receive keys automatically.** The client UI must show the new device's label and
  safety number and require approval on an existing device (a stolen session could otherwise register a device
  and be handed the key).
- Clients must compare the **safety number** (`safetyNumber()`) out of band to detect a malicious server
  substituting device keys. Without this check E2EE only protects against passive database leaks.
- libsodium keys are raw bytes in JS memory, stored in IndexedDB. They are NOT browser-non-extractable keys, so an XSS
  bug exposes them. Phase 2b adds a strict CSP and an optional device passcode. Native apps should use the OS keystore.
- Recovery: a random 256-bit key (shown once, 13 groups of 4) encrypts room keys into a blob stored server-side.
  Lose both devices and the recovery key and history is unrecoverable by design.
- Not E2EE (by nature): server-side search, moderation of content, malware scanning of uploads, and push-notification text.

## Web app notes (Phase 2b)

- Access token is held in memory only; the refresh token is an httpOnly SameSite=Strict cookie. In production
  the web app and API must share a registrable domain (e.g. app.example.com and api.example.com).
- First key: created by exactly one device (earliest device of the member with the smallest user id) to avoid split-brain.
  Every other device waits for approval from a trusted device, or restores with the recovery key.
- Removing a device rotates the room key to devices that already held the previous key.
  The recovery backup becomes stale after rotation until refreshed in Security (needs the existing recovery key).
- Known limits: CSP still allows inline scripts (Next bootstrap); no nonce-based CSP yet. If a revoker's client closes
  mid-rotation, the room can be stuck until the partner re-rotates (recovery path not built). Partner device keys are
  trusted via server registry + safety-number comparison (no automatic pinning/warning on change yet).
- Not built yet: dashboard/"Our Space" home, canvas, memories, calls, games, settings, light/dark toggle (follows OS), animations beyond hearts.

## Live Love Canvas (Phase 3)

- Every drawing action (stroke, text, sticker, undo, redo, clear, background) is an **op**, encrypted client-side with the room key
  and bound by AAD to couple, canvas, sender, op id and key version. The server stores ciphertext and assigns each op a
  monotonically increasing `seq` (the single source of drawing order). Clients rebuild the picture with `computeScene()`.
- **Live previews** (the partner's in-progress stroke, text as it is typed) travel as encrypted, volatile, never-stored socket events.
  On commit, the preview is replaced by the persisted op. A relaying server could replay old previews; they are cosmetic only.
- Reconnects: the client re-joins and fetches `GET /canvases/:id/ops?since=<lastSeq>` until caught up; duplicates are ignored by seq.
- Undo/redo are per-user (you can only undo your own work). `clear` wipes everything before it for both partners and is not undoable.
- Decrypted payloads are validated (`validateOp`) before drawing, because a partner's client is not trusted to be well-formed.
- Limits: 20,000 ops per canvas, 50 canvases per couple, strokes auto-split at 1,500 points. Opening a canvas replays all its ops
  (snapshot compaction is not built yet). Delete = archive for both partners; ciphertext purge belongs to the Phase 6 retention job.
- What the server can still do: see timing/size/count of ops, drop or delay ops. It cannot read or forge them.
- Not built: saving artwork into Memories (Phase 4; favorites and PNG download work now), stylus pressure curves, shapes tool.

Run the pure-logic tests anywhere with Node: `cd packages/canvas-core && npm test`.

## Encrypted media and memories (Phase 4a, server side)

- Every file gets its own random key. The file is encrypted in the browser in 1 MiB authenticated chunks (libsodium secretstream);
  truncation, reordering, insertion and bit-flips are detected. The server stores only ciphertext and never learns type, name or content.
- The file key, mime type, name, dimensions and thumbnail reference live in a **descriptor** inside an encrypted message or memory
  (`validateDescriptor` in `packages/media-core` sanitises it after decryption). File type is decided by **content sniffing**, never by extension;
  SVG, HTML, executables and HEIC are rejected. Browsers only render decrypted bytes via allow-listed image/video/audio types.
- Upload flow: `POST /media {kind,sizeBytes}` reserves the exact ciphertext size against the couple's quota (atomic, so two uploads cannot both squeeze past it) ->
  `PUT /media/:id/blob` streams exactly that many bytes (anything else is rejected and nothing is kept) -> attach the id to a message or memory.
- Download is `GET /media/:id/blob`: membership is part of the query, response is always `application/octet-stream` + `nosniff` + attachment.
  Signed URLs are unnecessary because the browser fetches with its auth header and decrypts locally.
- The server refcounts files through plaintext `mediaIds` on messages and memories (it learns *which* files belong together, not what they are).
  Deleting the last reference frees the file and refunds quota. A sweep (every 30 min) frees uploads abandoned for 1 h and files unreferenced for 24 h.
- Quota: 1 GiB per couple by default (`FREE_STORAGE_BYTES`, per-couple override `storageQuotaBytes` for premium plans).
- Memories keep type, event date, album, media ids, favorites and canvas id readable by the server (needed to filter, order and refcount);
  titles, captions, letters and descriptors are encrypted and bound by AAD to couple, creator, memory id, key version and type.
  **Search is client-side** (the server cannot read text), so the client loads and decrypts pages to search.
- `downloadLocked` is advisory: it hides download buttons, but cannot stop a partner who can already decrypt the file.
- Not possible with E2EE: server-side malware scanning (the server only sees ciphertext). Mitigations are content sniffing, a strict allow-list and never executing or inlining decrypted data.
- Local disk storage is used in dev. For production, add an S3-compatible driver with the same `put/createReadStream/delete` interface (deployment phase).

Plain-Node tests (no database): `cd apps/api && npm run test:unit`.

## Photos, videos, voice notes and Our Memories (Phase 4b, web)

- Files are validated by **content**, photos are re-drawn through a canvas so EXIF (GPS, camera, time) is removed, a 320 px thumbnail is
  made, then everything is encrypted with a fresh per-file key in the browser before upload. Limits: image 25 MB, video 100 MB, audio 25 MB.
- Thumbnails decrypt automatically; the full file downloads and decrypts only when you tap it. Decrypted bytes are only given to
  `<img>`, `<video>` or `<audio>` with an allow-listed type.
- Voice notes ask for the microphone only when you tap record; a denied permission shows a clear message and everything else still works.
- Memories search runs on your device over decrypted text. Up to 3,000 recent memories are fetched per view.
- Known limits: no inline editing of a memory's text yet (API supports it), no HEIC (iPhone photos are normally converted to JPEG by the browser picker),
  no resumable uploads (a failed upload retries from the start), videos are decrypted fully in memory before playback (hence the 100 MB cap).

## Account safety and data protection (Phase 5a)

- **Password reset:** the reset page never reveals whether an email has an account; links last 1 hour, work once, and sign out every device.
  Resetting a password does not affect end-to-end encryption keys (they live on your devices). In development the email is not sent: the link is printed in the API console
  (`[mailer:dev] password reset for ... http://localhost:3000/reset?token=...`). A real mail provider is still needed for production.
- **Sessions:** each sign-in is listed by friendly device name and a coarse network (the last part of the address is hidden); revoke one or all.
  Changing the password signs out all other devices and keeps this one.
- **Deleting an account:** needs the password. The room closes immediately for both partners; the account can be restored for 14 days;
  after that it is permanently erased. A closed room's content (messages, drawings, memories, files, key envelopes) is permanently erased 30 days after closing.
  Abuse reports are kept for safety/legal reasons. The job runs every 6 hours and refuses to touch any live account.
- **Blocking:** a blocked person (either direction) cannot use your invitation codes and is never told they are blocked. Unknown usernames behave identically (no way to probe who exists).
- **Reports:** categories, optional details, optional evidence the reporter chooses to paste. Because content is encrypted the team cannot see messages; evidence cannot be verified. Max 5 reports/day. They are read in the admin dashboard (next phase).
- **Export:** account facts, devices, sessions, counts. Message/memory contents are encrypted and cannot be exported by the server.

Plain-Node tests (no database): `cd apps/api && npm run test:unit`.

## Super Admin dashboard (Phase 6)

**Separate by design.** Admins are a different account type (own collection, own login, own token secret and audience, own web app on its own origin, `apps/admin`, port 3001).
A hijacked couples-app session can never become an admin session, and a vulnerability in the couples app cannot reach the admin app's memory or cookies.

**Setup**
1. In `apps/api/.env` add `ADMIN_JWT_SECRET` and `ADMIN_MFA_KEY` (two different random strings of 32+ characters), and optionally `ADMIN_ORIGIN` (default `http://localhost:3001`). Without both secrets the admin API stays off.
2. Create the first superadmin: `cd apps/api && npm run create-admin -- you@company.com`. It prints a one-time link (valid 48 h).
3. Start the admin app: `cd apps/admin && cp .env.example .env.local && npm run dev`, then open the link. Choose a password (12+ chars), register an authenticator app, save the 10 recovery codes.

**Sign-in security**
- Password, then a 6-digit authenticator code (or a single-use recovery code). TOTP follows RFC 6238 and is verified against the official test vectors; a code can never be used twice.
- The authenticator seed is stored AES-256-GCM encrypted with `ADMIN_MFA_KEY`, so a database leak alone cannot generate codes.
- 5 failures lock the account for 15 minutes; failures, lockouts, new-network sign-ins and refresh-token reuse are logged and shown under Safety -> alerts.
- Access tokens last 10 minutes; the session ends after 30 idle minutes or 8 hours total; the browser signs out after 25 idle minutes. The refresh cookie is httpOnly, SameSite=Strict and only sent to `/api/v1/admin/auth`.

**Roles** (least privilege, `apps/api/src/admin/permissions.js`)
- *superadmin*: everything, including settings, audit log, admin accounts and full email addresses.
- *moderator*: users, rooms, reports (suspend/reactivate/handle), abuse and alerts; email addresses are masked.
- *support*: read-only users, rooms and reports; masked emails.
- **No role can read messages, memories, drawings, files, calls or locations.** Those are end-to-end encrypted, no such permission exists, and room/user detail screens return counts and metadata only.

**Audit log.** Every admin action (including viewing a user, room or report) is recorded with who, what, when, from where and a required written reason for suspensions.
Entries are chained by hash, the model refuses edits and deletes, and "Verify integrity" detects edited, removed or reordered entries.
Truncating the *end* of the log is only caught by comparing the chain head you saved earlier (the verify result shows the current head).

**What it can do.** Overview (users, couples, active/online users, pending invitations, reports, storage, service health); search/suspend/reactivate users (signs them out everywhere immediately);
search/suspend/reactivate rooms (the room becomes unusable for both partners, nothing is deleted; they see a "room is paused" notice); review and resolve reports; heavy-inviter and most-reported lists;
maintenance mode (the app answers 503 with your message; the admin app stays reachable); feature switches (chat, canvas, memories, uploads take effect immediately); limits (invitations/reports per day, free storage); theme, app name, logo and legal links (served publicly at `/api/v1/config`).

**Not in this phase.** Subscription management and payment status (needs a payment provider first); notification templates (arrive with push notifications); a manual "erase now" for deletion requests
(deletion already runs automatically on the schedule above); QR code for authenticator enrolment (the setup key and an `otpauth://` link are shown instead).

## Our Space home and chat extras (Phase 7)

**Encryption stays intact.** Reaction emoji, edited text, sticker choice and "which message I'm replying to" are all inside encrypted payloads (bound by AAD to couple, message and sender).
The server only learns that *someone reacted/edited/pinned message X*, how far each person has read, and when messages expire.

- **Reactions:** one per person per message (tap again to remove, pick another to replace). Only an allow-list of emoji is ever displayed, even if a modified client sends something else.
- **Replies:** the quote is looked up locally; if the original is not loaded it shows "Earlier message".
- **Edit:** the sender can edit text or a media caption for 24 hours; the message is re-encrypted under the same message id and shows "edited".
- **Pins:** either partner, up to 5 per room, listed in the header and jumpable.
- **Unread and "Seen":** the server stores how far each person has read (forward only). "Seen" is reciprocal: if either of you turns read receipts off in Settings, neither sees the other's, while your own unread count keeps working.
- **Disappearing messages:** a room-wide timer (off, 1 hour, 24 hours, 7 days, 30 days) enforced by the server: new messages get an expiry no later than the timer, and clients cannot choose a longer one.
  It cannot stop a partner copying or screenshotting a message first, and the screen says so.
- **Stickers:** a built-in emoji pack. **GIF search is not included** on purpose: it needs an external provider, and every search would reveal what you type to that provider. Decide on a provider first.
- **Search:** runs on your device over decrypted messages ("Include older" loads more history first).
- **Home:** anniversary countdown handles Feb 29 (falls on Feb 28 in non-leap years) and uses your own calendar day. Dates in the future count down to the date.
- **Appearance:** Light / Dark / follow-device (button in the header) and three room themes (Rose, Lavender, Midnight) chosen on the Home screen; both partners see the room theme. Your light/dark choice is remembered on this browser only.
- **Not yet on the Home screen:** the daily question and call buttons (they arrive with those features).

## Voice and video calls (Phase 8)

**How it stays private.** Audio and video go directly between the two phones, encrypted by WebRTC (DTLS-SRTP). If a direct path is impossible they go through a TURN relay, which only ever sees ciphertext.
The server rings the other phone, enforces who may answer, keeps the history, and relays the *setup* messages (SDP and network candidates). Those are **additionally encrypted with your room key**, bound to the call and sender.
That stops the server from swapping the connection fingerprints (a man-in-the-middle attack) and hides your network addresses from it. Setup messages are validated again after decryption.
**Nothing is recorded, and there is no recording feature.** The microphone and camera are requested only when you start or accept a call. If you deny permission you get a clear message and can try a voice-only call.

**Behaviour**
- One call per room at a time (enforced by a database constraint, so two simultaneous "call" taps cannot both ring).
- Rings for 45 seconds, then it becomes a missed call for both. If your partner is not online it is recorded as missed immediately and you are told so.
- A second device of the same person stops ringing when the first answers. A busy device auto-declines a second call.
- If a connection drops, the caller tries to repair it (ICE restart); after 20 seconds the call ends. If someone's last connection drops for 15 seconds the server ends the call. Calls the server loses track of are closed by a sweep.
- History shows who called, when, the type and duration, never content. Each person can remove entries from their own list; an entry is deleted for good once both have removed it. Closed rooms' history is erased with the room.
- The admin "calls" feature switch turns calling off immediately; the admin overview shows call counts and calls in progress (no content).

**You need a relay server for real-world use.** Public STUN (default: Google's, which does see your phones' addresses; use your own for more privacy) is enough on home Wi-Fi, but many mobile carriers and offices block direct connections.
Run coturn (free) on a small server with a public IP and a domain:

```
# /etc/turnserver.conf
listening-port=3478
tls-listening-port=5349
fingerprint
use-auth-secret
static-auth-secret=<the same value as TURN_SECRET in apps/api/.env>
realm=turn.example.com
total-quota=100
stale-nonce
no-multicast-peers
no-cli
# never relay to private networks (stops your relay being used to reach internal services)
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
cert=/etc/letsencrypt/live/turn.example.com/fullchain.pem
pkey=/etc/letsencrypt/live/turn.example.com/privkey.pem
min-port=49160
max-port=49200
```
Open the firewall for UDP 3478, TCP+UDP 5349 and UDP 49160-49200, then set in `apps/api/.env`:
`TURN_URLS=turn:turn.example.com:3478,turns:turn.example.com:5349` and `TURN_SECRET=<same secret>`. Credentials handed to phones expire after `TURN_TTL_SECONDS` (default 1 hour).
A managed service (Twilio, Cloudflare, Metered) also works if it supports time-limited credentials; adapt `buildIceServers` in `apps/api/src/calls/rules.js`.

**Limits to know about**
- **Never tested on real phones or networks.** Test calls between two different networks (Wi-Fi to mobile data) on Android, iPhone and desktop before launch. Safari and iOS have quirks; a manual test plan is part of the deployment phase.
- Browsers need HTTPS (or localhost) to allow the camera and microphone.
- Incoming calls ring only while the app is open. Ringing a closed or locked phone needs push notifications (a later phase) or a native app.
- One-to-one only: no group calls, screen sharing or recording.
- Call state (ring timers) lives in the server's memory, which is fine for one server. Several servers need a shared store (Redis), covered in the deployment phase.

## Couple experiences (Phase 9)

All content is end-to-end encrypted (answers, quiz questions and answers, guesses, notes, milestone titles, moods). Each ciphertext is bound by AAD to the room, its kind, its owner and ids, and the key version.
What the server DOES see: that an answer/note/guess exists, who wrote it and when, a milestone's date and repeat rule, and a note's delivery time.
The fairness rules are enforced by the server using only ciphertext:

- **Daily question.** A bank of 60 questions; both partners get the same one each day (seeded by the room) and none repeats until all have been asked. You can answer only today's question
  (any time zone). **Your partner's answer is released to you only after you have answered yours**, so nobody can copy. You can edit your answer until both of you have answered, then it is final.
  Drafts stay on your device only (browser storage). Past answers collect in a history with favourites (★, personal to each person).
- **Quizzes.** One person writes (or picks) multiple-choice questions and answers them; the partner guesses. The creator's **true answers are locked on the server until the guesses are stored**,
  then released, and both see the score. Preset sets plus your own questions (up to 12, 2-4 options each). Fun, not a compatibility test. Guesses are final.
  *Limit:* a partner's app can always decrypt anything in the room, so the gating protects against casual peeking, not a deliberately modified client.
- **Love notes.** Text, an optional sticker or gift, an optional photo, delivered now, tomorrow morning, on your anniversary, or at a chosen time up to a year ahead. **Until delivery the server
  withholds the note (and its existence) from the recipient.** A scheduled note can be cancelled any time before it arrives; a delivered note cannot be unsent (the recipient can hide their own copy).
  Delivery runs every 30 seconds. Recipients see new notes the next time the app refreshes (a push notification is part of the notifications phase).
- **Milestones.** Shared dates (one-off or yearly) with countdowns, plus your anniversary automatically. Either partner can remove one. Up to 50.
- **Mood.** Each person sets an emoji (and up to 60 characters); only your partner sees it.
- **Gifts.** Eight gift emoji sent from the sticker panel in Chat; they arrive with the hearts animation.
- **Admin.** The "games" feature switch turns all of these off immediately. Closed rooms' game data is erased with the room.
- **Not included yet:** reminders for milestones and notifications for new notes (they need push notifications), synchronized movie playback, shared playlists, voice rooms, screen sharing.
