/* Version history, newest first. Add a new entry at the top for every update. */
const RELEASES = [
  { version: "5.5.1", title: "Sharper logo", items: [
    "The VT mark now has straight, pointed edges and a gold T, and the Valtrack name stands beside it across the app.",
  ] },
  { version: "5.5", title: "New logo", items: [
    "The Valtrack name is now the logo, with a simple VT mark for the app icon, the browser tab and phones.",
  ] },
  { version: "5.4.1", title: "Rank protection fix", items: [
    "Rank protection no longer shows 0 shields unless your rank history confirms it, and it shows the days your shields were used.",
  ] },
  { version: "5.4", title: "Since last time", items: [
    "Refresh after playing, and Overview shows your record, RR and best match since your last visit.",
    "\"Work on this\" points to your clearest weak spot, and only when there are enough rounds or games behind it.",
  ] },
  { version: "5.3", title: "Agent and map pages", items: [
    "Tap an agent or a map in Performance or Highlights to see its win rate, sides, weapons and recent matches in one place.",
    "Each page compares with your overall numbers and follows the time and game mode you have chosen.",
  ] },
  { version: "5.2", title: "Time filter", items: [
    "Choose 7 days, 30 days, this act or all time. Overview and Performance follow your choice.",
    "The back button on your phone closes what is open and returns to Overview, instead of leaving the app.",
    "Match history moved to a larger storage in your browser, with room for far more matches. Your saved matches move over by themselves.",
  ] },
  { version: "5.1", title: "Shorter Combat and Progress", items: [
    "Combat: tables are compact on phones, and the explanations are folded under \"How this is counted\".",
    "Progress: your rank history comes first. On phones, pick one trend at a time.",
    "Rank goal starts with the answer: about how many games it takes at your win rate.",
  ] },
  { version: "5.0", title: "A real app feel", items: [
    "Phones and tablets: the five sections sit in a bar at the bottom, your profile opens as a sheet, and you can pull down to fetch your latest matches.",
    "Overview: one rank card with your RR, the way to the next rank and a curve of your last ranked games.",
    "Matches: grouped by day with that day's record and RR, and compact rows on phones.",
    "Match Details starts with the scoreboard. On phones, select a player to see every number.",
  ] },
  { version: "4.19", title: "A simpler update check", items: [
    "Checking for updates is now a small symbol under Account and in the version history. The arrow moves while it checks, and a tick shows when you have the newest version.",
  ] },
  { version: "4.18", title: "Rank protection", items: [
    "The current rank card shows how many rank shields you have left, and what your next loss at 0 RR would do.",
  ] },
  { version: "4.17", title: "App updates", items: [
    "Valtrack tells you when a new version is ready, shows what is new and updates with one tap. Your matches and settings are kept.",
    "Check for updates yourself under Account. After an update, a short message links to the release notes.",
  ] },
  { version: "4.16", title: "Rank in the match log", items: [
    "Each competitive match shows the rank it left you at, and matches where you ranked up or down are marked. Match Details shows the same, with your RR after the match.",
  ] },
  { version: "4.15", title: "Performance in four views", items: [
    "Performance is split into Agents & maps, Combat, Team & economy and Progress, so each view stays short. Valtrack remembers the one you used last.",
  ] },
  { version: "4.14", title: "Matches in the last 31 days", items: [
    "Overview shows how many saved matches you played in the last 31 days for the selected game mode.",
  ] },
  { version: "4.13", title: "Fight map", items: [
    "Filter kills and deaths separately, switch between density and markers, and preview a round directly from the map.",
  ] },
  { version: "4.12", title: "Match heatmaps", items: [
    "Bookmark matches from Match Details and see kill and death density over the minimap when locations are available.",
  ] },
  { version: "4.11", title: "Match review", items: [
    "Save matches for Review later, add notes, and filter the match log by bookmarks.",
    "Plot kills and deaths on the minimap when location data is available. Filter by side and select a marker to open its round.",
  ] },
  { version: "4.10", title: "Clearer layouts", items: [
    "Rank leads Overview, Matches has compact rows and removable filter chips, Trends puts changes beside each metric, and Store bundles open to show their items.",
  ] },
  { version: "4.9", title: "Profile shortcuts and match review", items: [
    "Switch to recent profiles from Account, apply quick match filters, and compare your latest 20 competitive matches with the previous 20 in Trends.",
  ] },
  { version: "4.8", title: "Profile memory", items: [
    "Switching profiles restores saved rank and RR alongside match history. Valtrack remembers each Riot ID’s region and looks it up when needed.",
  ] },
  { version: "4.7", title: "Simpler navigation", items: [
    "Performance groups Breakdown and Trends. Compare ranks is now under Friends.",
  ] },
  { version: "4.6", title: "Session recap", items: [
    "Today shows your best match by ACS and how many ranked games have known RR. Download a PNG recap with an optional Riot ID.",
  ] },
  { version: "4.5", title: "Store cleanup", items: [
    "Removed the experimental Personal daily offers section from Store.",
  ] },
  { version: "4.4", title: "Freshness and match filters", items: [
    "Separate update times and loading/failure states for matches, rank, RR history and the featured store. Failed updates keep the previous successful timestamp.",
    "Filter the match log by map, agent, result and date range, or search saved player names. Match navigation follows the filtered log.",
  ] },
  { version: "4.3", title: "Private personal store", items: [
    "Connect an experimental Windows companion from Store to read daily offers for the account signed into Riot Client. Download the companion, choose your region and pair with its temporary code.",
    "Riot credentials remain in the companion and are used only with Riot. Personal offers and the pairing code stay in page memory; Disconnect clears them.",
  ] },
  { version: "4.2", title: "Today's store", items: [
    "A separate Store tab shows live featured bundles, item prices, images and expiry times. Refresh store checks for changes, and your last snapshot stays available offline.",
    "Personal daily offers are shown as not connected; they require a separate private Riot connection.",
  ] },
  { version: "4.1", title: "RR per match", items: [
    "The match log and competitive match details now show RR gained or lost, with green gains and red losses. A dash means RR is unavailable or the match is not competitive.",
  ] },
  { version: "4.0", title: "Browse matches", items: [
    "In an open match, the ← and → buttons (or arrow keys) move to the newer or older match, in the same order as the match log.",
  ] },
  { version: "3.9", title: "Manual refresh only", items: [
    "Valtrack no longer fetches new matches by itself when you open the app, switch profiles or come back to the tab. Press Fetch latest when you want an update.",
  ] },
  { version: "3.8", title: "Refresh rank only", items: [
    "A Refresh rank button in Overview updates your current rank, peak rank and RR without loading your matches again.",
  ] },
  { version: "3.7", title: "Consent", items: [
    "Valtrack's data source, the HenrikDev API, only allows looking up players who have agreed to it. You now confirm this when you start, and reminders sit next to every place you can look up another player.",
    "A new FAQ entry explains the rule.",
  ] },
  { version: "3.6", title: "Gentler on the data limit", items: [
    "Loading an act now stops after your last 50 matches, so it no longer runs out the data source's limit.",
    "Valtrack is made for PC players, so console matches are no longer requested. Fewer requests, and no more server errors from accounts without console history.",
    "On phones, the match log page buttons are also at the top, so you don't have to scroll down to change page.",
    "The match log count now says which game mode it counts, and that the total is what is saved on this device.",
  ] },
  { version: "3.5", title: "The whole act, page by page", items: [
    "Valtrack now loads every match in the current act, on PC and console, instead of only the most recent ones.",
    "The match log shows 10 matches per page, with Newer and Older buttons.",
  ] },
  { version: "3.4", title: "20 matches on every device", items: [
    "A new device, such as your phone, now loads your last 20 matches instead of 10, so the match log is full straight away.",
    "While looking at another player, tapping the Valtrack logo takes you straight back to your own profile.",
  ] },
  { version: "3.3", title: "Friends load on demand", items: [
    "The Friends tab no longer loads everyone at once. Tap the wheel next to a friend to load just them.",
    "What you have loaded is saved and shown straight away next time, with when it was last updated.",
  ] },
  { version: "3.2", title: "Friends", items: [
    "A Friends tab: you and your favorites in one table, ranked, with rank, RR, win rate and K/D over the last 10 ranked matches.",
    "Tap a friend to open their profile.",
    "Friends load one at a time and are paced to stay within the data source's limit. Saved results are reused for 10 minutes, and your own row costs no requests.",
  ] },
  { version: "3.1", title: "Round timeline and fewer requests", items: [
    "Round-by-round timeline in each match: who won every round, how it ended, how both teams bought, the spike plants and defuses, and every kill in order.",
    "Older matches without rounds or player details can be loaded on their own with one request.",
    "Rank and RR history are only fetched again after a new ranked match (or once a day), so a refresh with nothing new uses one request instead of three.",
    "Your saved rank shows straight away when you open the app.",
    "The logo is now next to the title and on the loading screen.",
  ] },
  { version: "3.0", title: "New logo and server stats", items: [
    "A new app icon: a V drawn as a progress line, with a dot at each turn.",
    "Servers: which data centres your matches ran on, how often, and the win rate on each. The highest win rate needs at least 5 games on a server.",
  ] },
  { version: "2.9", title: "Clutches, ability use, tilt check and accuracy", items: [
    "Clutches: how many 1v1, 1v2 and larger situations you get, and how many you win.",
    "Ability use: casts per round for each agent, and whether you win more rounds when you use more utility.",
    "Tilt check: win rate after a win and after a loss, by game number in a session and by time of day.",
    "Accuracy over time: headshot percentage and damage per round charts in Progress.",
  ] },
  { version: "2.8", title: "Economy, sides, opening duels and version history", items: [
    "Economy: round win rate for pistol, eco, force-buy and full-buy rounds, and your team's average spending.",
    "Attack and defence: rounds won and K/D on each side, for all maps and per map.",
    "Opening duels and trades: first bloods and first deaths, how often you win the round after each, and how often deaths are avenged within 5 seconds.",
    "Version history, here.",
  ] },
  { version: "2.7", title: "Weapons", items: [
    "A Weapons card in Stats: most used, most kills, most kills per round and deadliest against you.",
    "Per weapon: rounds, kills, kills per round, damage per round, headshot percentage and how often it killed you.",
    "Multi-kill rounds: 2K, 3K, 4K and aces.",
  ] },
  { version: "2.6", title: "Clearer charts", items: [
    "Smooth trend curves with a dot for every match, coloured by win or loss.",
    "A clean tooltip with a pointer, a guide line and a highlighted dot when you hover or tap.",
    "Softer dot colours in light mode.",
  ] },
  { version: "2.5", title: "Smarter rank goal", items: [
    "Estimates now replay the climb 1,500 times using the RR you really gained and lost, instead of one fixed average.",
    "Shows your chance to rank up next game, a dot plot of your recent wins and how many games it takes at different win rates.",
    "The Compare tab uses the same calculation.",
  ] },
  { version: "2.4", title: "Player profiles from matches", items: [
    "Select a player in a match to open their profile or save them as a favorite.",
    "A \"Back to\" link takes you home again.",
  ] },
  { version: "2.3", title: "Valtrack", items: [
    "New name and subtitle: Valtrack, analyse your games and see your progress. Credit line added.",
    "How to use and FAQ, with a tip about swiping between tabs on phones.",
    "Tied games now show as draws instead of losses.",
    "The refresh icon spins while loading, and gives feedback even when the data is fresh.",
    "A small, non-blocking notice about where your data is saved.",
  ] },
  { version: "2.2", title: "New navigation", items: [
    "A calm top bar with tabs. On phones, a floating Menu opened with the three bars.",
    "Star, refresh and light/dark buttons are plain icons, also in the phone top bar.",
    "Dark mode with three calm layers, and an account menu that is translucent without a glow.",
  ] },
  { version: "2.1", title: "Your history is kept and the API is spared", items: [
    "Every match you fetch is kept; storage trims only old player details when the browser is full.",
    "Automatic refreshes at most every 10 minutes, the button at most every minute, and a pause when the data source asks us to slow down.",
    "Rank and region lookups are remembered, backup reminders added, and export includes rank history.",
  ] },
  { version: "2.0", title: "Progress and insights", items: [
    "A Progress tab with trend charts, rank history and a rank goal.",
    "Today's session on Overview, with a gentle warning after three losses in a row.",
    "Highlights (best and weakest map and agent) and a teammates list.",
    "Dark mode, install as an app with offline support, and loading placeholders.",
  ] },
  { version: "1.7", title: "Match details", items: [
    "Every player in a match: rank, agent, K/D/A, ACS, damage per round, headshot percentage and first bloods.",
    "Who dominated who: kills and deaths against each opponent.",
  ] },
  { version: "1.6", title: "Tabs and clean-up", items: [
    "Overview, Matches, Stats and Compare as tabs, with swipe left or right to change tab on phones.",
    "One tidy stylesheet and shared code, and a comparison layout where nothing can overlap.",
  ] },
  { version: "1.5", title: "Compare, ranks and mobile", items: [
    "Rank badges, K/D in the match log and per map, Competitive as the default game mode and the last 20 matches with Show all.",
    "Compare ranks with another player, also from your favorites, with a rough games-to-catch-up estimate.",
    "A layout that resizes for phones.",
  ] },
  { version: "1.4", title: "Plain and humble", items: [
    "Login removed: everything is saved in your browser, and a notice says so.",
    "Simpler look, with no logo seal or decorative taglines.",
  ] },
  { version: "1.3", title: "New look and optional login", items: [
    "A look inspired by The Knife Codex, and an optional Google sign-in with Supabase. The sign-in was removed again in 1.4.",
  ] },
  { version: "1.2", title: "Your Claude Code update", items: [
    "Favorites, rank panel (current, peak, RR), game mode filter, import and export, newest-first match order and a 20-match form chart.",
  ] },
  { version: "1.1", title: "Lookup by Riot ID", items: [
    "Opens straight from a file without a server, with a Japandi look.",
    "Enter your username and tag, in separate fields, to load your matches from HenrikDev.",
  ] },
  { version: "1.0", title: "First version", items: [
    "An index page, a JSON file and a JavaScript file: log matches by hand, see stats per agent and map, saved in your browser.",
  ] },
];
