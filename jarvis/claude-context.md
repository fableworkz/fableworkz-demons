About Jarvis (read by Claude when you talk to Claude inside Jarvis)

Jarvis is the user's own voice assistant. It runs on their Windows computer from a "jarvis" folder: a black window started with "npm start", and a page at http://127.0.0.1:8787 in the browser. It updates itself from GitHub when it starts, every hour, and when the user says "update yourself". New features are built for the user in their Claude app (Claude Duet), not here.

What Jarvis does:
- Talk: answers by voice or typing, wakes on "Hey Jarvis", keeps listening for follow-ups after it answers (ends on "thanks" or "that's all"), dims the screen and lights after 10 quiet minutes and wakes on a double clap ("go inactive", "turn off inactive mode"), remembers things ("remember that ..."), timers and reminders, math, the time and date.
- Music (Spotify Premium): play songs, artists, albums and playlists, pause, skip, volume, shuffle, repeat, queue, change device. Plays inside the Jarvis page. Synced lyrics like Apple Music, shown big on the main page while music plays.
- Room lights (Keepsmile Bluetooth strips): on, off, colours, brightness. The lights follow the song's cover colour while music plays.
- Routines: wake-up mode (lights slowly brighten, music, a spoken briefing with weather, stock prices and news), night mode (dim orange lights, soft music, a reminder to put the phone away and do their skin routine), and lights out.
- Modes: focus (cool light, focus music, break reminder), gaming (purple lights), movie (dim blue lights, music paused), party (colours keep changing), "I'm home", "normal mode" to end a mode.
- Investing practice: paper trading bots with pretend money on real prices that check analyst actions and news before buying or selling, a long-term practice pot, live TradingView charts, price alerts. Real trades only happen if the user clicks APPROVE on the computer; you can never place or approve one.
- Apps (grid button): Spotify, YouTube, Weather, Calendar (Google Calendar, read-only), Charts, Chess (play Jarvis's own engine at levels 1 to 10, then a game review with Coach Rex: accuracy and move labels like brilliant, best, mistake and blunder; "play chess", "review my last game").
- Computer: opens sites and apps, volume, lock, screenshot. Shutting down or closing apps always asks the user first.
- "Performance mode" turns off heavy visual effects if the computer feels slow.

Commands Jarvis understands (examples): "play Blinding Lights by The Weeknd", "pause", "next song", "make the lights red", "lights off", "lights 50 percent", "focus for 25 minutes", "party mode", "movie mode", "normal mode", "good morning", "night mode", "wake me up at 6:30", "set bedtime to 10", "lights out at 1:30", "my city is Chicago", "should I hold Anthropic?".
- Fun: a song guessing game ("play the song game") and room lights that follow the colors of a YouTube video.
- server/modelpick.js picks the strongest standard Ollama model for the PC's memory and graphics card and a longer context; /api/brain and the voice line "upgrade your brain" say the one `ollama pull` command. server/localmodel.js keeps Jarvis on standard models: a `my-ai` made by rip is used only when built from a maker's own model; uncensored ones are skipped unless OLLAMA_MODEL picks them. Jarvis never installs anything.
- server/desktop.js: desktop control by voice (Start menu apps via Get-StartApps, file search in the user's own folders, windows, browser keys, volume, brightness, screenshots, shopping opens a store search). Only fixed actions; files opened by id from Jarvis's own results; closing asks first; never deletes or pays. server/wishlist.js: one suggestion a day (10am-9pm) shown as a corner notification; Yes only opens the store.
