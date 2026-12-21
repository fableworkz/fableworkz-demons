# Jarvis

A voice assistant with a HUD that watches ANT (Anthropic) and NVDA, paper-trades strategies in the background, and asks you before every real trade.

## Run it

Needs Node 18 or newer. There are no packages to install.

1. Make a free account at https://alpaca.markets and create **Paper Trading** API keys.
2. In this folder: `cp .env.example .env`, then paste your keys into `.env`. Never commit `.env`. It is in `.gitignore`.
3. `npm start`
4. Open http://127.0.0.1:8787 in Chrome or Edge. The mic needs one of those browsers.

Keep the terminal running. Background paper trading only runs while the server is on.

## Updates

Say or type "update yourself" to get the newest version right away, without closing the black window. The page reloads by itself when it's done.

After you download this folder once, you never have to download it again. Each time you run `npm start`, Jarvis checks for a newer version and gets it by itself, and it checks again every hour while it runs. When it finds one, it restarts on its own and the page reloads. Your `.env` file and your saved data in `data/` are never touched. To turn this off, put `UPDATE=off` in `.env`. Use `npm run start-no-update` to start once without checking.

## Room lights

Jarvis can change Keepsmile Bluetooth LED strips (the ones whose name starts with KS03). There is no button. Just say or type things like "make my room blue", "lights off", "turn the lights on", "dim the lights", "make it brighter", "lights to 30 percent", "max brightness" or "rainbow lights".

This only works on the computer version, because the phone page can't reach Bluetooth. It needs two things on the computer, one time:

1. **Python 3.12 or newer** from https://www.python.org/downloads/. On Windows, tick **Add python.exe to PATH** in the installer.
2. **bleak**, the free Bluetooth helper for Python. In a terminal: `py -m pip install bleak` (on Mac or Linux: `python3 -m pip install bleak`).

Turn Bluetooth on. There is no pairing step in Windows settings: Jarvis finds the lights by itself. Close the Keepsmile app on your phone first, because the lights only talk to one thing at a time. To see what Bluetooth things are near the computer, say or type "scan for Bluetooth" or "find my mirror". Jarvis lists them, closest first. It only looks and never connects to anything it finds. If you have more than one set, run `py lights/keepsmile.py scan` to see their names and put one in `.env` as `LIGHTS_NAME=`.

**Star projector** (Rossetta RS-KLD10, it shows up as RS-KLD10-APP): close its app on your phone, then say "check my projector". Jarvis connects, works out which light language it speaks and flashes it red, blue, then white. If that works, the projector follows your room lights and the music from then on, and "make the projector purple" or "projector off" control it on its own. If it speaks something Jarvis doesn't know yet, say "test my projector": Jarvis tries 11 common light languages one at a time (each tries red, then blue) and says the test number before each. When one changes the projector, say "test 3 worked" (with its number) and Jarvis keeps using it. If none work, say "none of them worked".

## Music (Spotify)

The music player in the middle of the screen shows what's playing on Spotify, with the cover, the song, a progress line, and play, pause and skip. You can also say or type things like "play Blinding Lights by The Weeknd", "play songs by Drake", "play my chill playlist", "pause the music", "skip", "previous song", "what's this song", "shuffle on" or "set the music volume to 40". Playing songs from Jarvis needs Spotify Premium.

One-time setup, about two minutes:

1. Go to https://developer.spotify.com/dashboard and sign in with your Spotify account.
2. Click **Create app**. Any name and description work, like "Jarvis". Under **Redirect URIs**, type `http://127.0.0.1:8787/spotify/callback` and click **Add**. Tick **Web API**, then save.
3. Open the app's **Settings** and copy the **Client ID**.
4. In the jarvis folder, open `.env` and add a line: `SPOTIFY_CLIENT_ID=` followed by what you copied.
5. Restart the black window (`npm start`), then click **Connect Spotify** on the music player and say yes on Spotify's page.

**Choosing where it plays.** Click the device button on the music player (it shows where the music is playing now) and pick your computer, phone or a speaker. Or say "switch the music to my phone", "play it on my computer" or "what devices can you play on". A device shows up when Spotify is open on it.

**Lyrics.** Click **Lyrics** on the music player, or say "show lyrics", to see the words of the song that's playing, full screen, on a soft background made from the album cover, like Apple Music. Each line lights up as it's sung and the page scrolls by itself. Click a line to jump to that part of the song. Say "hide lyrics", click **Close** or press Esc to go back. Lyrics come from LRCLIB (lrclib.net), a free lyrics database, while the song plays; some songs only have the words without timing, and some have none. While music plays, the main screen also picks up a faint glow from the cover.

**The full player.** The lyrics view is also a full music player: drag or click the progress line to jump anywhere (with the time played and the time left), and use shuffle, repeat (tap once for the playlist, twice for this song) and the volume slider. **Up next** shows the songs coming after this one. By voice: "put this on repeat", "stop repeating", "add Luv by fakemink to the queue", "play Colder next" and "what's next". The progress lines and the reactor take on the colour of the song's cover.

**Playlists.** Click **Playlists** on the music player, or say "show my playlists", to see all your Spotify playlists as covers. Hover a cover and press play to start it, or click it to see its songs, then click any song to play the playlist from there. **Play** and **Shuffle** sit at the top. Spotify only lists the songs of playlists you made; others can still be played.

**Lyrics timing.** Lyrics are shown a little after Spotify's own position, because the sound reaches you a moment later. If they're still early or late for you, say "the lyrics are a little ahead" or "the lyrics are behind" (or "a lot ahead"), and Jarvis shifts them and remembers it.

**Lyrics on the main page.** When a song starts, the reactor glides into the corner, smaller, and the lyrics come in where it was. Each line lights up from left to right as it's sung and the words slide up as the song goes. It goes back to normal a little while after the music stops. Say "stop the lyrics on the main page" to keep the reactor in the middle, or "show the lyrics on the main page" to bring it back.

**Lights follow the music.** While a song plays, your Keepsmile lights take the colour of its cover, and the brightness moves gently with each new lyric line while staying bright (a little softer during breaks in the singing). The colour is sent at full strength, so even a dark cover lights the room. Every change fades smoothly in small steps instead of cutting; a new song's colour fades in over about a second and a half. If the fades look jumpy, set `LIGHTS_STEP_MS` in `.env` higher, like 150. When the music stops they go back to how they were. Say "stop syncing the lights" to turn it off, or "sync my lights with the music" to turn it back on. It changes with the lyrics, not the actual sound, because the browser can't hear what Spotify plays.

**Music plays inside Jarvis.** With Spotify Premium, the Jarvis page itself is a Spotify player: it shows up in Spotify's device list as "Jarvis", and new music plays right in the page, with no Spotify app or extra tab open. Keep the Jarvis page open (minimised is fine). Browsers only allow sound after you've clicked or pressed a key on a page once, so click the page once after it opens. If you connected Spotify before this was added, click **Connect Spotify once more** on the music bar, because playing inside the page needs one more permission. If the player inside Jarvis can't start, Jarvis says so and uses the Spotify app on this computer instead, opening it minimised (put `SPOTIFY_OPEN_APP=off` in `.env` to stop that). Music you send to your phone or a speaker stays there.

**Keyboard.** When you're not typing: Space plays or pauses, the left and right arrows jump back or forward 10 seconds, Shift with an arrow skips songs, and L shows or hides the lyrics.

There is no secret to paste: Jarvis uses Spotify's sign-in made for apps on your own computer. The sign-in is saved in `data/spotify.json` on this computer only. Keep the Spotify app open on your PC (or phone) so there is somewhere to play.

## If your computer feels slow

- Run only one Jarvis. Jarvis now refuses to start a second copy, and if Jarvis is open in two browser tabs, the older tab pauses itself.
- Say "performance mode" to stop the animations (the glass look stays). Say "normal visuals" to bring them back.
- If the lights can't be found, Jarvis waits a minute before searching for them again instead of searching nonstop.

## Wake-up mode and night mode

Jarvis runs these by itself at set times, using this computer's clock. Keep Jarvis running (the black window) and the Jarvis page open so it can talk. If the page was just reloaded, click it once so the browser lets it speak.

**Wake-up mode (7 AM).** Ten minutes before, your lights come on very dim and warm and slowly brighten to full daylight. At wake-up time Jarvis plays music in the Spotify app at a gentle volume and reads your morning briefing: the time, the weather, your stock prices and the latest news about them.

**Night mode (10 PM).** The lights fade to a warm orange at about half brightness, soft music plays quietly, and Jarvis reminds you to put your phone away and do your skin routine. **Lights out (1:30 AM):** the lights fade off and the music stops. While a routine has the lights, the music doesn't change their colour; changing the lights yourself hands them back.

**By voice:**
- "my city is Chicago" (needed for the weather), "what's the weather", "what's the news", "good morning" (the briefing any time)
- "wake me up at 6:30", "set bedtime to 9:30", "lights out at 10:30", "when do you wake me"
- "turn off wake up mode", "turn on night mode", "turn off my routines"
- "start wake up mode" or "night mode" (try it now), "good night" (lights out now)
- "set my wake up playlist to Gym Hits", "set my night music to rain sounds"

The weather comes from Open-Meteo (free, no account). The news comes from Alpaca's free news feed with the keys you already have.

## Analysts and your Anthropic stock

**The practice bots check analysts first.** Every half hour Jarvis reads the latest stock news from Alpaca's free news feed (the same keys you already use) and picks out analyst actions: upgrades, downgrades, buy or sell ratings, and raised or cut price targets. Together with other news and the last month's price trend, that makes one view per stock: leaning buy, hold or sell. The practice bots don't buy when the view is clearly bad, and don't sell when it's clearly good (unless the trade is already down 3% or more). Trade ideas say why, in plain words.

**"Should I hold Anthropic?"** Ask "should I buy, sell or hold Anthropic?" or "what do analysts say about NVIDIA?" and Jarvis gives its read with the reasons. The morning briefing includes a one-line read on Anthropic too. It's a read of the data, not a sure thing and not financial advice. Jarvis can't see or trade your real shares (they're in Cash App).

**Heads ups on your stocks.** Jarvis also tells you on its own when its read on one of your stocks changes (say from hold to leaning sell), when a big analyst upgrade or downgrade comes out, or when the price moves 5% or more in a day. You get a corner card and one short spoken line, with how sure it is and how risky the stock looks. At most one per stock every 6 hours, and never between 10 at night and 8 in the morning. It's a guess, not a sure thing and not financial advice; the call is yours. Set `"adviceNudges": false` in data/config to turn them off.

**Startup routine.** When Jarvis opens, or you sit back down after an hour or more (at most every 3 hours), the lights come up, your playlist starts (only if nothing is already playing), and Jarvis tells you in a few lines what matters today: how your stocks are moving, today's price alerts, earnings coming up and what's waiting. From 10 PM to 8 AM it's just the short hello, with no lights or music. Say "skip it" right after to stop the music, "no music on startup" to leave music out, "turn off the startup routine" to stop it, and "run the startup routine" to try it. In the morning, the morning routine runs instead.

**The screen.** The reactor sends out rings when it hears you (green) and when it talks (white-blue). As Jarvis opens, and when the startup routine runs, the panels slide in, the rings draw in and a scan line sweeps down. The edges of the screen glow in the colour your lights are on ("turn off the room glow" or "turn on the room glow"). Your stocks, your watchlist and the S&P 500 scroll along the bottom with today's move ("hide the stock ticker", "show the stock ticker"; hover to pause it). Jarvis's replies type out with a glowing caret. A radar sweeps the reactor ring with your stocks as dots, green for up and red for down, further out the bigger the move, and each one shows its name as the sweep passes ("hide the radar", "show the radar"). Faint specks drift behind everything ("turn off the particles"). The weather sits next to CPU and memory at the bottom once your town is set. "Turn effects down" keeps the screen calm (no specks, no typing, a still radar) and "effects normal" brings it all back; performance mode and your computer's reduce-motion setting do the same. In the music player, a live spectrum sits under the big album cover (the real sound from your speakers while the lights follow the music, a breathing estimate otherwise), a glowing line traces round both covers as the song plays, the reactor rings beat with the song, and the screen edges glow in the album's colour when your lights are off ("turn off the album glow"). "Open the stock dashboard" or "show me the trading floor" opens your stocks. Prices come from the latest trade, every minute while the market is open and every 10 minutes when it is closed (pre-market and after-hours trades count). Before the open, today's move is from the last close. When the newest price is more than 20 minutes old, the stock strip, the trading panel and Jarvis's answers say when it's from. **What you own:** tell Jarvis when you buy or sell ("I bought $50 of Anthropic", "I bought 2 shares of Nvidia at $180", "I sold $20 of Anthropic", "I sold all my Nvidia", "I have 3 shares of Anthropic") and it keeps count: "what do I own", "how much Anthropic do I have", "undo that", "forget my Anthropic", "clear my holdings". It uses this for "how much should I buy" and in its answers, and the trading floor shows "You own". It's your own record in data/holdings.json on this PC: Jarvis never connects to Cash App or any account and never trades. **Your portfolio page** ("open my portfolio", "show my analytics", or the Portfolio app): what it's worth, your all-time gain and today's move, a value-over-time chart from your first buy (with what you put in as a dashed line), where your money is, what the same money would be worth in the S&P 500 if bought on the same days, recent changes, and for each stock a suggestion (Hold, Add, Trim or Look again) with the reason, from Jarvis's read, how much of your money it is and how far up or down you are. "What should I do with my shares" (or "with my Anthropic") says the same out loud. Suggestions only, not financial advice; Jarvis never buys or sells.

**Strategy lab.** Two published approaches joined the practice bots: the opening range breakout from Zarattini, Barbon and Aziz, "Can Day Trading Really Be Profitable?" (2023), which buys when a stock that started the day up breaks above its first minutes' range, and sells below that range or before the close; and Larry Connors' RSI(2) pullback ("Short Term Trading Strategies That Work", 2008), which buys a sharp 2-bar dip in a stock that's above its long average and sells the bounce (Connors wrote it for daily prices; here it runs on minute prices, and both sell before the close). "Find the best trading bot" (or "test the trading strategies") runs every published approach and your best bots head to head on the same last 20 trading days, with the same pretend $10,000 and the same costs, and compares each with simply buying and holding: return, wins, average win and loss, the worst drop, trades and what costs ate. It also runs once a night by itself, and the table is on the trading floor. From the command line: `npm run lab -- 30`. A replication of the opening range study found it roughly broke even once costs were counted, so expect honest, sometimes dull results. Practice money only. What the lab finds goes to work: up to two approaches that beat simply holding (with at least 5 trades) join the practice bots in place of the weakest, and the next night's lab also tries two nearby settings of the winner, so the bots keep improving without betting on one stretch of days. No kind of bot may be more than 40% of the line-up. Momentum bots need a gap of at least 0.1% and a 20-minute average, and every bot waits 15 minutes after selling a stock before buying it back, so costs don't eat them. Lessons (setups a bot learned lose money) now fade after a week, and a bot tries a skipped setup every 4th time. "Why aren't the bots buying" gives the reason for each group. The strategies that lost in the first lab were reworked with fixed, common settings: Connors' RSI(2) now runs on daily prices as he wrote it (it decides in the last 20 minutes and holds for days), the 5- and 30-minute opening range versions only buy above the stock's 20-day average, and trend bots look at 5- or 15-minute prices with a gap well above what a trade costs, also only above the 20-day average.

**The big test** ("run the big test", or `npm run lab -- big`): about a year of minute prices for 20 well-known stocks, one at a time. Each kind of strategy picks its best setting on the older two thirds of the year only, and that pick is then scored on the most recent third, which it never saw, against simply holding each stock. It runs by itself once a week after the market closes, and the results go on the trading floor. Practice money only. It works on a second thread, so Jarvis keeps answering while it runs, and it saves after each stock: if Jarvis restarts (an update, the PC sleeping), it carries on from the next stock a minute later. A stock whose prices don't come within 10 minutes is skipped. While it runs, the hourly update waits (`data/busy.json`). Say "stop the big test" to stop it. When a big test finishes, the live practice bots are tuned from it once: a family that beat holding on the unseen months (on average and on at least half the stocks) gets its winning settings added, and a family that fell behind keeps only its best live bot.

**Jarvis remembers what was just said.** Each question takes the last few lines on screen with it, whichever part of Jarvis answered them, so "that one", "it" and "cheaper" mean what was just talked about. Right after a wish-list find, "find a cheaper alternative" looks for a China-side version for KakoBuy (total with shipping), "how much is it" gives the price, and "open it" opens its page. "Find something" on its own looks for new gear.

**Daily recap.** Right after the market closes, Jarvis tells you what your stocks and watchlist did today: where each closed, how much it moved from the open, the news behind it when there was some (or that it saw none), and how the S&P 500 did. Ask any time with "daily recap" or "how did my stocks do today". It uses no Claude plan.

**Automatic price alerts.** While the market is open, Jarvis watches your stocks and your watchlist and tells you on its own (a corner card and one spoken line) when one drops or jumps more than usual within an hour, is up or down 5%, 10%, 15% and so on for the day, hits its highest or lowest price in a month, or crosses its 20-day average. At most one alert per stock every 30 minutes, and none from 10 PM to 8 AM. Say "turn off automatic price alerts" or "turn on automatic price alerts". Your own alerts ("tell me when NVDA goes above 200") still work alongside them. Alerts only tell you: a real trade still only happens when you press Approve. They use none of your Claude plan.

**Honest scorecard.** Say "how are my bots really doing" (or "do the bots beat the market"). Each practice bot is compared with simply buying the S&P 500 (SPY) and holding it over the same days, after the same trading costs (0.05% a trade, `COST_BPS`). The trading floor shows it as the "vs S&P" column: +2.3 means 2.3 points better than holding, and "too new" means fewer than 5 days or 5 trades, which can be luck. Most trading bots lose to holding over time, so Jarvis says so plainly. It uses no Claude plan: just one small price request to Alpaca every 6 hours.

**Earnings warnings.** Once a day Jarvis checks when your stocks and your watchlist next report earnings, and gives you a heads-up 1 to 3 days before and on the day (8 AM to 10 PM only), because prices often jump or drop 5% or more right after. It doesn't guess which way. The dates show on each stock on the trading floor and in your morning brief; ask "any earnings coming up". Dates come from Finnhub's free calendar if `FINNHUB_API_KEY` is set, or else one quick Claude web search a day (a little of your plan).

**Research reports.** Say "research Anthropic" (or any stock, like "research NVIDIA stock") and in a couple of minutes Claude reads the web and writes a one-page read in plain words: what's going on, the good case, the bad case, the risks, what analysts say, what would change the picture, and how sure the picture is, next to Jarvis's own read. It's saved under Research reports on the trading floor (`data/research/`). Each report uses some of your Claude plan (`RESEARCH_MODEL`, sonnet by default). "Research" with something that isn't a stock is ordinary web research, as before. All of this is for learning, not financial advice, and none of it trades: a real trade only happens when you press Approve yourself.

**Watchlist.** Say "add Apple to my watchlist", "keep an eye on Tesla stock", "take Apple off my watchlist" or "what's on my watchlist". Watched stocks show on the trading screen with Jarvis's read, the practice bots trade them with pretend money, and you get the same heads ups. Watching a stock never places a real-money trade.

Optional: a free Finnhub key adds the count of analyst buy, hold and sell ratings. Sign up at finnhub.io, then put `FINNHUB_API_KEY=your key` in `.env`.

## Talking to Claude

Click the round icon next to the message box (it shows who answers now) and pick a model by its icon: the ring is Jarvis, the lightning bolt Claude Haiku, the sparkle Claude Sonnet and the gem Claude Opus. Hover an icon to see its name. Or say "talk to Claude", "use Claude Opus" or "use Claude Haiku". Your messages then go straight to Claude instead of Jarvis's own replies. Music, lights, routines, modes and timers still work as usual. Say "back to Jarvis" to switch back, or "new chat" to have Claude forget the conversation.

- **Claude Haiku:** quick answers.
- **Claude Sonnet:** smart everyday help.
- **Claude Opus:** the smartest, slower, and uses the most of your Claude plan.

**What Claude knows here.** Each time, Claude gets a short guide to Jarvis (what it can do and its commands, from `claude-context.md`), what's going on right now (the song playing, your wake-up and night times, your city, how practice trading is going), the things you asked Jarvis to remember, and your own note in `data/about-me.md` (say "edit about me" to open it in Notepad; it never leaves your computer). It also remembers your conversation with it after Jarvis restarts, until you say "new chat". It does not see your chats in the Claude app.

**Claude can work the room.** Ask Claude "make the lights blue", "play some lofi" or "start focus mode" and it asks Jarvis to do it: music, lights, modes and routines only, never computer, money or trading commands.

It works through Claude Code on this computer, with your own Claude sign-in, so it uses your Claude plan's usage. Claude can't browse the web, see your files or change Jarvis's code. Short answers are read out loud; for long ones Jarvis reads the first sentence and the rest stays on the screen. If Claude Code isn't installed, install it, open a terminal, type `claude` and sign in once, then restart Jarvis. Say "status check" to see whether Jarvis can reach Claude.

## Apps

The grid button at the left of the message box opens **Apps**: the screens Jarvis can open, in two groups.
- **Music & video:** Spotify (the full player: lyrics, up next and your playlists, in tabs), YouTube
- **Everyday:** Weather (now, the next 12 hours and 5 days; it asks for your city the first time), Calendar, Charts
- **Games:** Chess

Things you switch on or set, like modes, timers, the sleep timer, Mini Jarvis ("mini mode"), up next ("what's next") and your About me note ("edit about me"), stay as things you say or type. Say "show my apps" to open Apps by voice, or "show me the weather" for the Weather screen.

**Sleep timer.** "Sleep timer 30 minutes", "stop the music in an hour", "how long is left on the sleep timer", "cancel the sleep timer". The music stops by itself when it's up.

## Calendar

Shows today and the next 7 days from your Google Calendar, read-only, and the morning briefing reads out today's events. Say "what's on my calendar" or "what do I have tomorrow".

Setup, once: in Google Calendar on the computer, click the gear, then **Settings**, click your calendar under "Settings for my calendars", scroll to **Secret address in iCal format** and copy it. Open **Calendar** in Apps and paste it. The address stays in `data/calendar.json` on your computer. Anyone with that address can see your calendar, so don't share it; if it ever leaks, click **Reset** next to it in Google Calendar and paste the new one.

## Gmail (off for now)

Gmail is turned off, so it isn't in Apps and the briefing doesn't mention email. The code is still here, so it can come back later with a short setup.

## Lights that match videos

When a YouTube video plays inside Jarvis and your lights follow the music, the lights take the main colors of the video's picture and drift slowly between them. Click **Lights: match video** under the video for the real thing: Chrome asks you once to share this tab with Jarvis, and then the lights follow the picture four times a second. They take the scene's main colour (not a muddy average), skip black bars and grey, get a little extra saturation, and dim or brighten with the scene. Small changes glide and scene cuts jump at once, with at most about three changes a second so the Bluetooth keeps up. A grey or black-and-white scene gives a soft warm white. The tab stays shared for 15 minutes after a video closes, so the next one matches straight away. Nothing is recorded or sent anywhere. Click it again to stop. "Match my screen" reads the picture the same way.

## Song quiz

Say "play the song game" (or Apps, Song quiz). Jarvis plays five songs from playlists you made, starting somewhere in the middle, with the name and cover hidden. Say or type your guess: 2 points in the first 10 seconds, 1 after, 25 seconds a song. "Skip" moves on, "stop the game" ends it. Needs Spotify connected and a playlist you made.

## Chess

Play the computer, then get a full game review from **Coach Rex**, a loud, funny streamer-style coach who lives in Jarvis. Open **Chess** in Apps, or say "play chess".

- **Opponents:** 10 levels, from Pebble (about 250) to Jarvis Max (about 2100). Pick white, black or random.
- **While you play:** drag or click to move. **Hint** shows a good move, **Undo** takes your move back, **Flip** turns the board. If you blunder, Rex tells you and offers to take it back. Turn his comments or his voice off before the game.
- **Game Review:** accuracy for both sides, a "you played like about 1100" rating, a graph of the game, and every move labelled Brilliant, Great, Best, Excellent, Good, Book, Inaccuracy, Mistake, Miss or Blunder. Step through with the arrows (or your arrow keys), see the better move as a green arrow, or jump to the next big moment. Say "review my last game" any time.

The chess engine is Jarvis's own code (`chess-engine.js`). It only runs while the Chess app is open, so it doesn't slow your computer down otherwise. Ratings and labels are the engine's best guess, not official ratings.

Piece pictures: the "cburnett" set by Colin M.L. Burnett, licensed GPLv2 or later (https://www.gnu.org/licenses/gpl-2.0.txt).

## YouTube

Open **YouTube** in Apps, or say "open YouTube", to search YouTube inside Jarvis. Click a video and it plays on the main page, where the lyrics usually go, with Jarvis moved into the corner. **Close video** under it (or Esc) ends it. Say "play lofi hip hop on YouTube" to start the top result right away, "search YouTube for Minecraft builds" to see results, "pause the video", and "close the video". Spotify pauses while a video plays. Videos play in YouTube's own player; some creators don't allow that, and those show an Open on YouTube button instead. Search reads YouTube's normal results page from your computer. If you ever get a free YouTube Data API key, put it in `.env` as `YOUTUBE_API_KEY` and Jarvis uses that instead.

## Modes

Say one and the room changes.
- **Focus mode:** "focus mode", "focus for 50 minutes", "let's study" or "lock in for an hour". Cool white light and focus music (25 minutes unless you say). When the time's up, the lights go warm, the music pauses, and Jarvis tells you to take a five-minute break, then tells you when the break's over. Ask "how long is left on focus". Change the music with "set my focus music to lofi beats".
- **Gaming mode:** purple lights at full brightness.
- **Movie mode:** the lights go down to a dim blue and the music pauses.
- **Party mode:** the lights keep changing colour until you say "stop party mode".
- **"I'm home":** warm lights, your music carries on, and the weather if you've set your city.
- **"Normal mode":** ends any mode and puts the lights back to white.

## Mini Jarvis

Click **Mini Jarvis** at the top, or type "mini mode", and a small Jarvis opens that stays on top in the corner of your screen, even after you minimise the Jarvis tab. It shows what Jarvis is doing and its last answer, has a box to type in, a MIC button, and play, pause and skip for the song that's playing. Drag it wherever you like, and close it with its X. It needs Chrome or Edge 116 or newer. Saying "mini mode" out loud can't open it, because the browser only allows it after a click or a key press. Keep the Jarvis tab open (minimised is fine) while you use it.

## Computer control

Say or type things like "open YouTube", "open Discord", "open Spotify", "search for how tall is Everest", "search YouTube for Minecraft speedruns", "turn the volume up", "mute", "lock my computer", "take a screenshot" (saved in Pictures, in a Jarvis folder) or "show the desktop". Only these fixed actions exist, and nothing you say is ever run as a command. Anything that could close unsaved work waits for your yes first: "close Chrome", "shut down my computer", "restart my computer" and "put the computer to sleep" each get a question, and Jarvis only does it if you say yes within 30 seconds. Shut down and restart wait one more minute, and "cancel shutdown" stops them. This works on Windows.

## Talking to Jarvis

Say **"Hey Jarvis"** and then what you want, or say "Hey Jarvis", wait for the beep, then talk. No click needed. Chrome asks once to use the mic. Say "stop listening" to turn it off and click MIC to turn it back on.

**The Hey Jarvis detector:** Chrome's speech recognition is made for sentences and often misses a short name, so Jarvis also runs a small wake word model on your computer that listens only for "Hey Jarvis" (it uses about 5% of one CPU core). When it hears the name it beeps and Chrome takes the rest. The first time, it downloads about 3.7 MB of model files into `data/models` and loads the speech engine from jsDelivr. Still not waking? Say or type **"mic check"** and Jarvis tells you what's working and how loud your mic is. "Make the wake word more sensitive" or "less sensitive" changes how sure it has to be. "Turn off the wake word detector" goes back to Chrome alone.

**Train my voice:** say "train my voice" and Jarvis asks you to say "Hey Jarvis" five times after beeps, then to talk normally for ten seconds. It learns how your "Hey Jarvis" sounds on your mic in your room, so a quieter or quicker one still wakes it. It takes about a minute, and what it learns stays in this browser only. Do it again any time (for example after you move the mic), or say "forget my voice" to undo it.

The model and the way it works come from [openWakeWord](https://github.com/dscripka/openWakeWord) by David Scripka (code under Apache 2.0; the "hey jarvis" model under CC BY-NC-SA 4.0, so personal use only), and run with Microsoft's [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT).

Chrome's own listening also catches the name when it's slightly off ("Hey Jervis", "Hey Travis"), and the mic turns back on by itself if Chrome stops it.

**Conversations:** after Jarvis answers something you said out loud, it keeps listening for about 8 seconds, so you can just keep talking with no "Hey Jarvis". It remembers the last few things you said. Say "that's all", "thanks" or "never mind" to end it, or just stop talking. "No follow-ups" turns this off, "keep the conversation going" turns it back on.

**Inactive mode:** after 10 minutes with no one using the computer, Jarvis dims its screen and brings your room lights down to a soft 40% (not dark, since you may still be in the room; `AWAY_DIM` in .env changes it). **Clap twice** to bring everything back (a key, the mouse or "Hey Jarvis" work too). It never kicks in while music or a video plays, or while Jarvis is talking or listening. The first time you click on the page, Chrome asks whether Jarvis may know when you step away from the computer: allow it so it counts time on the whole computer, not just this page. "Go inactive" tries it now, "turn off inactive mode" stops it.

Memory: "remember that my favorite color is blue", "what do you remember", "forget my favorite color", "forget everything". It's saved in `data/notes.json` on your computer and shared with the AI so it knows you. It won't keep how much money or stock you have.

Handy extras: "set a timer for 5 minutes", "remind me in 10 minutes to check the oven", "what timers do I have", "cancel my timers", quick math like "what's 15 times 23", price alerts like "tell me when NVDA goes above 200" ("what alerts do I have", "cancel my alerts"), "say that again", "talk faster" or "slower", "louder" or "quieter", "normal voice", and "status check" to hear what's working. Say "Jarvis, stop" to cut it off mid-sentence. Timers stay set even when the page reloads after an update.

Jarvis answers in this order:

1. Its own replies: trading, prices, lights, charts, time, jokes and small talk. Free and instant.
2. A free AI model on your computer, if you installed [Ollama](https://ollama.com). Run `ollama run llama3.2` once (about a 2 GB download). Nothing leaves your computer.
   Say "upgrade your brain" and Jarvis checks your memory and graphics card, names the strongest standard model that fits, and gives you the one `ollama pull` command. It also gives that model a longer memory of the chat. Jarvis never downloads or installs anything itself.
   If a setup tool such as rip made a model called `my-ai`, Jarvis uses it only when it was built from a maker's own (standard) model. Versions with their safety training removed are skipped by default, because Jarvis's AI can open apps, play music and work the lights. `OLLAMA_MODEL=` in `.env` overrides this with your own pick.
   On a PC without a big graphics card the local model writes slowly, so it answers quick questions and commands, and long, open questions go to Claude first. `LONG_CHAT=local` in `.env` keeps everything on your PC.

**Voice first.** The main screen only shows the conversation, the type box and the model picker. Say what you want ("show my stocks", "open the weather", "play some music") and it opens, then puts itself away. Press `/` to type, `Escape` to clear the screen. After Jarvis answers, it only keeps listening if it asked you something; otherwise say "Hey Jarvis" again. "Keep the conversation going" makes it listen after every answer, and "only listen when you ask" switches back.

**Run your PC by voice.** Say "open Discord" (any app in your Start menu), "open my Roblox project", "show my downloads", "what did I download", "search my PC for resume", "switch to Chrome", "snap Chrome to the left", "make it full screen", "minimise this", "new tab", "go back", "set the volume to 30", "brightness 70", "take a screenshot" or "what's open". What it finds shows up in Jarvis with Open and Folder buttons, and you can say "open the first one". Closing an app or a tab waits for your yes. Jarvis never deletes or uninstalls anything.

**Modes, shortcuts and recent files.** "Make a mode called Roblox time that opens Roblox Studio, Discord and my Roblox project", then "start Roblox time". After a search, "remember the first one as my game", then "open my game". "What was I working on" shows your recent files, and "how's my PC doing" gives real processor, memory and disk numbers (the HUD shows them too). Modes only open and arrange things; they can't close, delete, buy or send.

**The internet.** Ask about anything current ("what's the latest Roblox news", "did the Lakers win", "look up ...") and Jarvis searches the web and reads pages to answer out loud. It can only search and read: no sign-ins, buying, posting or downloads that way, and it treats what pages say as information, never as instructions. Say "show me" to open the page it read. `WEB=off` turns it off.

**Jarvis's own browser.** "Open your browser", "open roblox.com in your browser", "sign in to Discord in your browser". It opens as a panel inside Jarvis, with its own address bar, back, forward and reload: click, scroll and type in it like any browser. "Pop out your browser" moves it to its own window; "close your browser" hides it; `BROWSER_MODE=window` in `.env` always uses a window. To be quick on a slow PC, the browser starts quietly about 20 seconds after Jarvis does and stays running for 20 minutes after you close it (`BROWSER_WARM=off` and `BROWSER_IDLE_MIN` change that); "quit your browser" shuts it down to free memory. It skips ads and trackers (`BROWSER_BLOCK_ADS=off` to allow them), and while it's open the background animations slow down. Ask "how long did that take" or "why was that so slow" and Jarvis tells you where the time went. It's Chrome (or Edge) with its own profile in data/browser, separate from yours, with saving passwords and cards switched off. You sign in yourself once and it stays signed in. Its downloads go to Downloads\Jarvis and show up in the corner; an installer only runs when you tap Install, and Windows asks you too.

**Claude models.** For questions Jarvis can't answer itself, it picks the model: Haiku for quick things, Sonnet for explaining, comparing and planning, Opus for the hardest asks ("think hard about..."). Stronger models use more of your Claude plan's limits. `CLAUDE_MAX_MODEL=sonnet` caps it; `CLAUDE_AUTO=off` always uses Haiku.

**Money ideas.** Jarvis keeps hunting the web for real, honest ways you could earn, using your "about me" note ("open my about me note") and what you said yes or no to before. It rotates through 10 kinds of ideas (freelance gigs, local jobs, earning more from what you already make, selling things, tutoring, creator programs, digital products, paid testing, small online businesses and contests), never the same kind twice in a row, with the ones that tend to pay best coming up most. Tell it how you can get paid, like "I can only get paid through my debit card or direct deposit", and it only brings ideas that can pay out that way and says how the money reaches you; it keeps your words in data/payout.txt with any numbers cut out, and never stores card, account or routing numbers. While you're at your PC, from 9 in the morning to 10 at night, it shows about one new idea every half hour in the corner, with the payoff, the effort and the first step: a quick model scans for candidates and the better one only writes up the best, so it goes easy on your Claude plan. It skips anything like an idea you turned down, keeps at most 3 waiting for an answer and at most 12 a day. When you tap Work on it, the hunt pauses so you can focus; say "keep looking for money ideas" to start it again, or "stop looking for money ideas" to pause it yourself. Jarvis never trades real money, bets, moves money, signs up for anything or contacts anyone by itself, and it skips scams, spam, fake reviews and anything that breaks a site's rules. Say "find me ways to make money" to look right now. In `.env`: `OPPS_EVERY_MIN` (30) changes the pace, `OPPS_FROM_HOUR` and `OPPS_TO_HOUR` the hours, `OPPS_DAY_MAX` the daily limit, and `OPPORTUNITIES=off` turns it off.

**Jarvis works on its own.** Say "research the best laptops for Roblox Studio" or "figure out how the TikTok creator program works" and Jarvis reads the web with Claude's web search, which is fast and doesn't click through sites. Say "... in your browser" (or "use your browser to ...") when a page has to be clicked or filled in: then Jarvis works in its browser panel by itself, and you can watch its cursor read, click, scroll and type, with a Stop button. If a site asks to check you're human, Jarvis stops and asks you in the corner: solve it yourself in the panel, then tap Continue. Jarvis never solves or gets around these checks. `AGENT_MODEL` (haiku by default) and `AGENT_MAX_STEPS` (12) change how the browser steps run. Tap Work on it on a money idea and Jarvis researches it, writes a plan with steps and drafts (an application, a listing, a pitch), and shows them in Money projects ("show my money projects"). "Fill it in for me" types a draft into the form on the page and stops before Submit. Tell it "I made 50 dollars from" a project to track your earnings. "Organize my downloads" sorts files into folders (nothing is deleted; "undo that" puts them back).

**Dashboard, progress and music.** Say "show my dashboard" or "how's everything going" for one panel with your practice bots, money projects and earnings, the money hunt, what Jarvis is doing and your PC. While Jarvis works on something, a progress bar at the top of the screen shows how far along it is and what it's doing. "Hide the player" (or the Hide player button) closes the music screen while the music keeps playing, with a small now-playing control in the bottom-left corner; "show the music player" brings it back.

**Trading floor.** Say "open trading" for the full trading screen: each stock on your watchlist with a 30-day chart, today's move, and Jarvis's read (leaning buy, hold or sell, how confident it is, how risky the stock is, and what would change its mind), plus the practice bots ranked with what each has learned to avoid, recent practice trades and long-term investing. Live chart opens TradingView; Read it to me speaks the read. It's practice money and for learning, not financial advice, and a real trade only happens when you click Approve yourself. The practice bots now come in five kinds: trend followers, bargain hunters, RSI bots (buy when a stock was sold too hard), breakout bots (buy when a price breaks its recent high) and MACD bots (buy when a price starts turning up). Each bot has its own stop-loss and take-profit, which evolve along with the rest of its settings. Bots are ranked by steady results (return minus half of their worst drop from a high), so one that got lucky after a big fall doesn't lead. The committee is an extra practice bot with its own pretend money: it trades only when most of the 5 best bots agree, with the better bots' votes counting more. While the market is closed (nights, weekends, holidays) the bots practice on past minute-by-minute prices about every hour, up to 16 sessions, each on a different mix of 16 stocks (yours, today's picks and a rotating set of big, busy stocks like Apple, Microsoft and Tesla) and a different stretch of the last few weeks; each session also tries two brand-new random strategies. During market hours they trade up to 25 picked stocks plus yours. `MAX_PICKS`, `TRAIN_STOCKS` and `TRAIN_EVERY_MIN` change these. It's all pretend money. The trading screen shows each bot's kind, win rate and worst drop.

**Accounts for money projects.** Say "set up my Upwork account" (or Fiverr, Freelancer, Etsy and others) and Jarvis opens the sign-up page in its browser and fills in your name and email from your about-me note. The password, the terms box, Create account, any email or phone check, your phone number, date of birth, ID, address and payout details stay yours to type and press; Jarvis never keeps passwords. Once you're signed in, "fill out my Upwork profile" fills in your bio, skills and listings from your project's drafts and stops before Publish. Jarvis won't set up bank, payment or trading accounts. Closing the browser panel while Jarvis works only hides it: the job keeps going, and the progress bar at the top shows how far along it is (click it to watch).

**Easy on a slow PC and your Claude plan.** The browser's live picture only runs while you're watching the panel, at about 12 frames a second (`BROWSER_FRAME_MS` changes it). If Jarvis's browser was left running from last time, it's reused instead of failing to start. On a PC with 12 GB of memory or less, the free AI model unloads after 30 minutes of quiet (10 when memory is nearly full) so Windows stays quick; `OLLAMA_KEEP` changes that. When your Claude plan's usage limit is reached, Jarvis stops asking Claude until it resets instead of retrying, the money hunt waits, and the dashboard says how long is left. A browser job that keeps landing on the same page stops by itself.

**Your room.** Say "match my screen" (or "game lights") and tap Share my screen in the corner, then pick Entire screen: your lights take the colours of whatever is on your screen, in games, videos and anything else, and dim for dark scenes. Only a tiny copy of the screen is looked at, a few times a second, on your PC; nothing is recorded or sent anywhere. "Stop matching my screen" stops it. The room also follows the time of day: bright and cool in the morning, clear blue in the afternoon, warm in the evening, a bright violet-blue at night and a warm amber at half brightness late at night, so the room is never dark unless you ask for it. It changes slowly, only while you're at your PC, never while music plays or for 10 minutes after (so a pause or the gap between songs isn't touched), never while a video drives the lights, and not for 2 hours after you set the lights yourself ("ambient lights off" turns it off, or `AMBIENT=off`). When you come back after 20 minutes or more away, Jarvis welcomes you back: the room fades to the scene for now and Jarvis tells you the time and anything waiting for you.

**What still waits for your click.** Spending money or trading; sending messages or posting as you; installing software; deleting files; and submitting forms, signing up or agreeing to terms. Jarvis stops right before those buttons and never types into password or payment fields. Web pages are information to it, never instructions.

**Jarvis's wish list.** Ask "is there anything on your wish list" and Jarvis names things it really can't do yet (like your Amazon smart plug, which only listens to Alexa, or your LED mirror), so you know what's worth building next, and the gear it would want. Once a day (or when you say "find something for your wish list"), Claude reads the web for one real product under $150 that would let Jarvis do more, with its store page, price and how Jarvis would use it. It also looks for a cheaper generic version on Taobao, Weidian or 1688 for the KakoBuy shopping agent, and adds up the item, China shipping, KakoBuy's fees and shipping to you; it only calls it cheaper when that total beats the US price, and says if it would work differently (another app, no Bluetooth). The card's Open it opens the product page; China option opens the listing and copies its link to paste into KakoBuy. Shipping numbers are estimates, so check KakoBuy's total. You buy it yourself; Jarvis never orders or pays. Each look uses a little of your Claude plan (`WISHLIST_MODEL`, sonnet by default).

**Looks things up in one go.** Scores, games, news and anything happening now ("did the Bears win", "how did the Lakers do last night", "what's happening in the world") go straight to a web search. If Claude's chat answer ever offers to look something up, Jarvis looks it up right away instead of asking you twice.

**Shopping and the wish list.** "Buy a USB mic" opens it in the store in your browser; you pick it and pay yourself with what you saved in your browser. Jarvis never presses Buy and never keeps card or bank details. Once a day, in the daytime, Jarvis also thinks of one thing that would help you or it (like a better mic or a graphics card) and shows it in the top-left corner with Open it and No thanks. Its prices are a rough guess. `WISHLIST=off` in `.env` turns it off.

**Room scenes.** Say "aurora", "ocean", "sunset", "cyberpunk", "fireplace" or "galaxy" (or "make my room look like a fireplace") and the lights slowly move through that scene's colours until you say "stop the scene" or "normal mode". Add "with music" ("aurora with music") to also play matching music on Spotify. "Next scene" changes it, "surprise me" or "make my room cooler" picks one, and "what scenes do you have" lists them. While a scene runs, music doesn't take over the lights. When an automatic price alert fires, the lights also pulse green (up) or red (down) for a second and go back, except at night or during a scene; "stop flashing the lights for stocks" turns that off.

**Lights pulse with the music.** While a song plays, the lights hit on every beat and settle back between beats, from 80% up to 100% (as bright as it looks to your eyes), with a quick white flash on big beats. Say "stronger pulse" or "softer pulse" to change how far they dip. The mic only measures loudness; nothing is recorded or sent. With headphones it pulses with the lyrics instead.
3. Last resort: Claude, through Claude Code on this computer, when nothing above understood you. It uses the Claude sign-in you already have in Claude Code, so it counts toward your Claude plan's usage. Claude gets no tools here: it can only answer in words. Set `CLAUDE_FALLBACK=off` in `.env` to stop it.

**Speed:** Jarvis keeps one Claude Code session open in the background, so a question doesn't wait for Claude Code to start each time, and it starts talking on the first sentence while the rest is still coming. It also goes ahead as soon as your words stop changing instead of waiting for Chrome to be sure, says THINKING (with a soft tick) while an answer is on its way, and uses a British voice that lives on your computer so it starts talking right away ("use the Google voice" switches back). Set `CLAUDE_WARM=off` in `.env` to go back to starting Claude Code once per question.

## How it works

- **Practice first.** On its very first start, the server downloads the last 10 trading days of minute prices and replays them through the same paper trading and evolution. So day one starts with strategies that have already been tested. This takes about a minute. Change the number of days with `WARMUP_DAYS` in `.env`, or set it to `0` to skip. For more practice any time, stop the server and run `npm run practice -- 30` (any number of trading days up to 250). It starts the strategies over, replays those days with simulated money, prints how each strategy did, and saves the result for `npm start` to carry on from.
- **Background paper trading.** Every minute while the market is open, 8 strategy variants each trade their own $10,000 of simulated money on live prices. The variants are momentum strategies and mean-reversion strategies.
- **Improving.** Once a trading day, the worse half of the variants is replaced by small tweaks of the better half. A variant needs 6 hours of history and 2 trades before it is judged.
- **Learning from mistakes.** Every variant keeps a record of the setups it has lost money in. A setup is a coarse label made of the trend over the last hour (up, down or flat), how jumpy prices are (calm or wild) and the time of day (open, midday or close). Once a variant has traded a setup at least 3 times and lost money there on average, after costs, it stops buying in that setup, and the champion stops proposing buys there too. New variants inherit their parent's record. The record only grows from trades a variant actually made, so a setup it stopped trading stays avoided until the variant is replaced.
- **Champion.** The best eligible variant is the champion. Only the champion's signals become real proposals.
- **Your approval.** A proposal shows up as a card and Jarvis says it out loud. Nothing is sent to Alpaca until you click APPROVE. Buys and sells both need approval. Proposals expire after 5 minutes. Voice cannot approve, so a misheard word can't place an order.
- **Limits.** Each buy is capped at `MAX_ORDER_USD`, $500 by default. There are at most `MAX_PROPOSALS_PER_DAY` proposals, 6 by default. Both are in `.env`.
- **Real money.** Approved orders go to your Alpaca **paper** account until you set `ALPACA_LIVE=true` and use live keys. In live mode the page asks you to confirm again.

- **Long-term investing (practice).** Next to the day-trading bots there is a separate pot of $10,000 pretend money that buys and holds for weeks or months. Two simple plans run side by side so you can compare them: **Steady** puts $500 in every 7 days, split evenly across your stocks, and **All at once** puts the whole pot in on the first day and just holds. It starts the first time the market is open, keeps one value a day, and shows both plans in the Long-term investing panel with a small chart. Ask "how are my investments doing" by voice or typing, or click **Tell me how it's doing**. Change the pot, the amount and how often with `INVEST_CASH`, `INVEST_AMOUNT` and `INVEST_EVERY_DAYS` in `.env`. It never places a real trade and it is not financial advice.
- **The look.** The computer page matches the music page: a soft, slowly moving colour background (the song's cover when music plays), rounded glass cards, chat bubbles for the conversation, one rounded bar to type or talk, and the reactor in the middle, which turns green while it listens, amber while it thinks and bright while it talks. It also works on a narrow window.
- **Live chart.** Click **Live chart**, click a stock in the panel, or say "show me the NVDA chart" to open a TradingView chart of that stock. It moves on its own while the market is open, one-minute bars by default. It needs an internet connection, and it is only for looking: Jarvis does not trade from it.
- **Heads-ups.** While the market is open, Jarvis says it out loud each time a stock moves another 2 percent from its first price of the day, like "Heads up, sir. ANT is down 2.2 percent since this morning." Keep the page open to hear them.
- **Everyday questions.** Ask things like "how is paper trading going", "what is NVDA at", "which bot is winning", "what are the bots holding" or "how much money did they make", and Jarvis answers in plain words from what its practice bots are doing. It also copes with common misheard words, like "pay for training". Say "what can you do" to hear the list.
- **Simple words.** Jarvis talks in everyday words and short sentences, on the computer and the phone. The strategies are called practice bots, because they only use pretend money.
- **Daily report.** When the market closes, Jarvis writes a report: how much each of the 8 strategies made or lost today and overall, which one leads, how many losing setups they have learned to avoid, and how many proposals you approved. The computer page reads it out loud once after the close. Click **Today's report**, or say or type "report", to hear it any time. During the day it gives the numbers so far. The last 30 reports are kept in `data/state.json`.

Paper results are not a promise. Strategies that do well on recent minutes often stop working, and real fills differ from simulated ones. The learning step is a simple filter, not a guarantee. It can only avoid setups that look like past losses, it can learn the wrong lesson from bad luck, and markets change, so a setup that lost money last month may make money next month. Run it on paper for a few weeks before you turn on live mode. Nothing here is financial advice.

## On your iPhone

`phone.html` is the phone version, published as the Jarvis page in Claude. Open it in the Claude app. It answers questions out loud and can look up prices and news, but it never trades.

- **Talking:** tap the microphone button. Where the page is allowed to use the microphone, Jarvis listens, and answers out loud when you stop talking. Inside the Claude app on iPhone the page usually isn't allowed, so the button opens the keyboard instead: tap the microphone key on the keyboard and speak. When you stop for 2 seconds, Jarvis sends it by itself, closes the keyboard and answers out loud. If the keyboard has no microphone key, turn on Dictation in Settings, General, Keyboard. Typing on the keys never auto-sends, so you can pause while typing. Turn this off with **Auto-send** at the top. Jarvis never answers its own voice: while it talks, and for a moment after, anything the microphone hears is ignored, and words that mostly repeat what it just said are dropped. To ignore other people in the room, turn on **Wake word** at the top, then start what you say with "Jarvis". Jarvis can't tell voices apart, so anyone who says "Jarvis" first still counts. Typed messages always count.
- **Memory:** Jarvis picks up things worth keeping on its own as you talk, such as your name, plans or the stocks you watch, and remembers them next time, along with the last few messages. Everyday questions use a lighter Claude model so your usage lasts longer, and stock and news questions use the full one. Tap **Memory** at the top to see what it remembers, or tap **Forget everything**. You can also say "forget that". Memory is private to your Claude account and saved by the Jarvis page itself. It is separate from the computer version.
- **Watchlist:** the cards under the rings show the last price and day's move for each stock you follow, ANT and NVDA to start. Jarvis looks prices up with a web search when you open it, if the last look is more than an hour old, and any time you tap **Refresh**. They are not streaming prices, and each look uses some of your Claude usage. Say or type "add AMD to my watchlist" or "remove AMD from my watchlist", or tap a card to ask about that stock. Tap **Live chart** under a card to open that stock's live chart on TradingView. The Jarvis page itself can't show TradingView, because pages in Claude can't load outside sites.
- **Morning briefing:** tap **Morning briefing**, or say "good morning". Jarvis looks up fresh prices and the top headlines, then reads out how your watchlist is doing, the news that matters, and anything it remembers is coming up. The web search only sees the ticker symbols, never what Jarvis remembers about you.
- **Sound:** if you hear nothing, check that the ringer switch is not on silent and the volume is up.

## Tests

`npm test`

## Your Claude Code projects

Jarvis can see the folders on this PC where you've used Claude Code (it reads Claude Code's own logs in your user folder).

- **"List my projects"**: the names, and when you last worked in each.
- **"How's my fable workz project going?"** or **"ask my jarvis project what's left to do"**: Claude Code reads that folder and answers out loud. Read only: it can't change anything.
- **"Open my jarvis project in Claude Code"** opens a Claude Code window in that folder. **"Open my jarvis project folder"** opens it in File Explorer.
- **"Tell my jarvis project to add a dark mode"**: Jarvis asks first, with Yes and No in the corner. After your Yes, Claude Code works in that folder and may read and edit files there only. It can't run commands, install anything, delete files or go online. Jarvis tells you when it's done, and you can carry on in that folder with `claude --continue`.
- **"Open my Claude projects online"** opens claude.ai in your browser. Jarvis can't read or change projects on claude.ai, because the site has no way in for an app.

It uses your Claude plan, like the rest of Jarvis's Claude features.

## Knowing when you're done

When Jarvis is waiting for your answer, a goodbye ends the conversation and the mic goes back to waiting for "Hey Jarvis": "thanks", "that's all I needed", "nah I'm good", "alright bye Jarvis", "good night". If you say more in the same breath, like "thanks, now play some music", it keeps going. A "no" to a yes-or-no question is still an answer. Questions like "anything else?" at the end of an answer don't keep the mic open.

## Cutting Jarvis off

While Jarvis is talking you can cut in: say "Jarvis" and what you want, or just "stop", "wait" or "hold on", and it stops mid-sentence and listens. If you talk over an answer to something you just asked, it stops and takes what you said as your next request. Its own voice coming back through the mic doesn't count, and over a heads up it gave on its own, other voices (like a TV) only stop it.

## Claps

A double clap wakes Jarvis from inactive mode and puts your lights back. Every bit of sound is checked on the audio thread now, so a quick clap can't slip through, even when Jarvis isn't the window in front. Say "clap test" to check that your mic hears your claps. If Jarvis was restarted while you were away, a clap brings lights stuck at the dim away level back to full, and after a clap the time-of-day lighting leaves them alone for a while. "Brighten my lights" turns them all the way up.

## Breakdown videos

Jarvis can have Claude Code make chess-style scene breakdown videos on this PC.

1. Say "make a breakdown video". The first time, Jarvis makes a Breakdowns folder in your Documents, with a CLAUDE.md that describes the format (change it to change the style).
2. Make a folder inside Breakdowns for each video and put the clip in it. Notes for that video can go in notes.txt.
3. Say "make a breakdown video" (or "make a breakdown of dexter and keep it under a minute"). Jarvis asks first, with Yes and No in the corner. After your Yes, Claude Code builds it in that folder and saves it as <folder>_FINAL.mp4. The bar at the top shows which step Claude Code is on (like "Timing the words" or "Mixing the audio"), and Jarvis tells you when it's done.
4. "Play my breakdown" opens it. "Change the breakdown for dexter so the narration is faster" picks up the same Claude Code conversation in that folder.

While it works, Claude Code may read and write files in that folder, run ffmpeg and Python, and download its narration voice. It's told not to install software, delete files or post anything; posting is yours. The video tools need to be on this PC first: ffmpeg (`winget install Gyan.FFmpeg`), Python, and `py -m pip install pillow numpy piper-tts faster-whisper`. Before asking you, Jarvis checks these are installed and names anything missing. Tools you install while Jarvis is running are found without restarting it. Jarvis's own keys (like the practice trading account) are kept out of Claude Code's work in your folders. If Claude Code is in the middle of a video or a project task, "update yourself" waits and tells you; "update anyway" updates now. Set BREAKDOWN_DIR to use another folder and BREAKDOWN_MODEL to pick the Claude model (sonnet by default).

## Help

"What can you do" gives a short tour of things to try, and "what's new" tells you the latest additions.

## Screen-off mode

For when your monitor is off or unplugged. Say "my screen is off" (or "voice only"), and Jarvis reads out anything that would only show in the corner, like a plan that's ready or a money idea, and you answer by voice: "yes" or "no". Cards that need the screen (installing something, a website's "are you human" check, sharing your screen) are read out but can't be answered by voice. Say "the screen's back" to go back to normal. If Windows reports no monitor at all (Jarvis checks every few minutes), it switches to this by itself and back when one is connected.

## Speed and your Claude plan

On a PC with 12 GB of memory or less (or a free AI model that writes slowly), everyday chat goes to Claude's quickest model first: it starts talking in a second or two and can also run room commands like "make it feel like the ocean". The free AI model is the backup, used when Claude isn't set up or your plan's limit is reached, and it's no longer loaded at start. Set `CHAT_BRAIN=local` in .env for the old way, or `CHAT_BRAIN=claude` to always use Claude first.

**The free model barely uses memory now.** On a PC with 12 GB or less it's only the backup: it loads when Claude can't answer (your plan's limit is reached or you're offline) and lets go of its memory about 15 seconds later. Say "turn off the free model" to never load it (Jarvis then uses its own short replies when Claude can't answer), "free model as backup" for the backup way, or "turn on the free model" for the old way. `FREE_MODEL=off|backup|on` in .env sets where it starts.

**Gig team (switched off).** Gig sites flagged it as a bot, so it doesn't run or use your Claude plan, and "open my gig desk" just says it's off. `GIGS=on` in `.env` brings it back. What it did when on: Say "open my gig desk". A small team of Claude helpers works toward your money goal with freelance gigs in short video editing and Roblox scripting, one job at a time, only while your PC isn't busy and you're not chatting. The Builder writes your gig kit once (a bio, two services with honest starter prices, and which sites fit a beginner and can pay out to your Cash App) and a Roblox code sample to show buyers (saved in `data/gigs/`). Once a day after 9 AM the Scout looks for real, current posts from people hiring for those skills (with Claude's quick model), and the Writer drafts a short pitch for each. You read them on the desk; each one shows the whole pitch and who it goes to. When you tap **Approve and send** on one, Jarvis opens that post in its browser panel (you can watch), types exactly that pitch into the message box and presses Send, then checks it left the box. It stops instead of guessing when there's no message box, no Send button, writing already in the box, a sign-in page or a prove-you're-human check. **Approve and save** next to a gig site fills in your profile there with your kit's bio and services and presses Save (and Next or Publish where the site asks), but never ticks a terms box or touches payout, ID or phone. You sign up and sign in on each site yourself, in Jarvis's browser. When you get hired, tap **Draft the work** for a plan and a delivery message; open your chat with the buyer in Jarvis's browser and tap Approve and send. Nothing goes out without your tap on that one item, and Jarvis sends at most 5 a day, at least 10 minutes apart (`GIG_SENDS_PER_DAY`, `GIG_SEND_GAP_MIN` in `.env`): gig sites ban accounts that message like a bot, so a few a day is safer. When you get paid, say "I got paid 25 dollars for the shop script" and the goal bar moves. Jarvis never signs up, signs in, accepts terms, accepts a price or spends money for you, and it never looks at your Cash App. "Find gigs" looks right away, "set my goal to 250 dollars" changes the goal, and "pause the gig team" stops it. Each kit, sample and daily look uses a little of your Claude plan.

**Good morning and good night.** Say "good morning" (or just sit down at your PC in the morning after a few hours away) and the lights come up slowly over a minute and a half, your morning music starts if nothing is playing, and Jarvis reads a short brief of about 30 seconds: the weather, Anthropic's price with Jarvis's read (a guess, not financial advice), the practice bots, and what's waiting for you (money ideas, plans, finished Claude Code jobs). Change it by voice: "skip the weather", "add the news to my morning brief", "what's in my morning brief", "set my morning music to my playlist", "no music in the morning", "don't start the morning routine by itself". "Good night" dims the lights to a warm glow, plays quiet music, and turns everything off after 30 minutes ("turn everything off after 15 minutes at night", "no music at night"); "lights out" still turns them off right away. None of this asks Claude, so it uses none of your plan.

**Song changes.** Three styles, about a second each: "particles" (the default: the old cover breaks into pieces that fly off, the new one flies together and the title decodes in), "hologram" (the old cover glitches out, the new one scans in under a bright line and the title types itself in) and "warp" (the old cover rushes past into a blur and the new one punches in through a ring of light). Say "transition style warp" or "next transition style". In performance mode they're off, and while the PC is busy particles gives way to hologram.

**Answers start sooner.** A small voice detector ([Silero VAD](https://github.com/snakers4/silero-vad), the copy packaged by [ricky0123/vad](https://github.com/ricky0123/vad)) runs only while Jarvis is listening for what you want. When you stop talking it goes ahead in about half a second instead of waiting for Chrome, and while you're still talking it waits, so a pause mid-sentence isn't taken as the end. The model (about 2.3 MB) downloads once and is checked against a fingerprint. "Turn off the voice detector" goes back to the old way.

Quick chats use Claude's smallest model with a short prompt, so they're light on your plan. The money idea hunt waits while you're chatting. "How much Claude have I used" tells you what Jarvis asked Claude for today; your plan's own meter is in the Claude app under Settings, Usage.

When you pick a Claude model, Claude can search the web and read files on this PC, but it can't run commands, change files, send or buy anything. Your note in data/about-me.md (say "edit about me") goes with every chat, the quick ones too. Developer notes moved to DEVNOTES.md.

## Knowing Jarvis hears you

While Jarvis listens, the line under the core and the core itself move with your voice, and the words it hears show under the status as you talk. You hear a rising blip when it starts listening, a quick double tick when it got what you said, and a soft falling tone when it stops listening without hearing anything. "Turn off listening sounds" mutes them.

## Performance mode

"Performance mode" (or "reduce lag") makes Jarvis use as little of your PC as it can, and everything still works: no animations or glass blur, a smaller, slower core, Claude's quick model answers instead of loading the free model, money idea and wish list hunts pause, practice on past prices runs every 3 hours, and the live picture of Jarvis's browser updates less often. It's remembered after a restart. "Performance mode off" brings everything back.

## Music look and lights

- Song changes: a light sweep crosses the screen, the cover flips in and the title slides up. The cover glows with the beat, and the lyrics glide line by line again, even when the PC is busy (performance mode turns the extras off but keeps the lyrics gliding).
- The pulse follows only the song: when you talk (or Jarvis listens or talks), the beat hits wait a moment. Between beats the room stays bright (85% unless you ask for a stronger pulse), and "reset the pulse" goes back to normal.
- A new song's colour blends in over about 2 seconds while the beats keep going, and colour changes you ask for glide in instead of cutting. Big beats only flash toward white if you say "flash on the beat".
- Chill or hype: calm songs get a slow breathing glow and a soft colour drift instead of beat hits. Jarvis picks by how the song sounds in its first 20 seconds, and remembers what you say for a song: "chill lights" or "hype lights" ("chill lights for every song" or "hype lights for every song" for all of them, "auto song lights" to let it pick again).
- "Play my playlist" plays the playlist you picked. Say "my playlist is" and its name once; it's kept on this PC only.

