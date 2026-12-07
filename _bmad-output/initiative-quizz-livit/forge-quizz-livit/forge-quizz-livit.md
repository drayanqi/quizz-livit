---
idea: "A Kahoot-like live quiz, built one-shot for a single corporate evening event, must feel super snappy for players"
goal: "Clarify and understand the idea: pin down terms, boundaries, and assumptions"
status: hardened
---

## Locked

- Classic Kahoot game loop: question + 4 answer choices on the projected screen, 15 s timer, players tap on their phone, score weights accuracy + answer speed, then correct-answer reveal + standings, host chains to the next question
- Every question has exactly ONE correct answer out of 4 choices — no open-ended or poll questions
- ~40 players, single room, one evening
- Venue connection is average at best — preload everything heavy (questions, media, avatars) when players enter the lobby; per-question network traffic stays minimal (answer in, next-question trigger out)
- Players scan a QR code that opens the website directly on the quiz in question (no room code to type)
- Player onboarding: enter a name, then pick one of ~a dozen cartoonish mini avatars
- Players never authenticate: name + avatar displayed, but identity is a UUID in localStorage
- Host animates from a laptop that is projected to the room (laptop = the big screen)
- Content is written by a non-developer admin — the app needs an admin editor
- Question shape: photo displayed large + question text + 4 answer choices + mark which one is correct
- Admin can create as many quizzes as they want; a quiz holds ~40 questions
- Admin area protected by a single shared password — no accounts, no emails
- Rejoin after a drop: reopen the URL, retype nothing — the localStorage UUID recovers avatar and score; missed questions score 0
- No nickname moderation; single game at a time; no prize management; no music/sound
- Post-quiz recap is IN: each player sees, per question, whether they were right and at what position they answered, etc. — exact shape to be redefined during planning
- Player UI entirely in French; everything runs in the browser, web responsive, no native app

## Rejected

- Open-ended / poll questions — every question has exactly one correct answer out of 4 choices
- Nickname moderation — 40 colleagues, one evening, nothing to moderate
- Prizes management, music/sound — manual, outside the app
- Multiple simultaneous games — one room, one game

## Weak points

- Avatar assets "found on the web": licensing unresolved — must be free-to-use, sourced before build
- QR code implies a stable public URL reachable from the venue — hosting/availability must be settled
- Admin editor (photo upload, quiz management) adds real scope to a one-shot
- Admin-uploaded photos have no size limit yet — a huge photo would kill the lobby preload promise
- localStorage identity: changing phone or clearing the browser loses the player's identity and score — accepted for one evening
