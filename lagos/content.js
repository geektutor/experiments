// Content shared by the stage and the phones, so both always show the same thing.
window.BPS_CONTENT = {
  // Step 4: the teaching version of Code.gs (the real one adds caching and more actions).
  backend: [
    { code: "// Code.gs — your whole backend", note: "This file lives inside a Google Sheet: Extensions → Apps Script. No server, no hosting bill." },
    { code: "const sheet = SpreadsheetApp.getActive()", note: "Apps Script already knows which Sheet it belongs to." },
    { code: "                .getSheetByName('Scores');", note: "One tab = one table. Headers: Timestamp, Name, Score, Team." },
    { code: "", note: "" },
    { code: "function doPost(e) {", note: "doPost runs every time a phone sends a score. The name is magic: Apps Script routes POST requests here." },
    { code: "  const data = JSON.parse(e.postData.contents);", note: "The game sends JSON: {name, score, team}." },
    { code: "  sheet.appendRow([new Date(), data.name, data.score, data.team]);", note: "One line writes a row. This is the row you saw appear on screen." },
    { code: "  return json({ ok: true, row: sheet.getLastRow() });", note: "We send back the row number. That's how your phone knew \"you're row #47\"." },
    { code: "}", note: "" },
    { code: "", note: "" },
    { code: "function doGet() {", note: "doGet answers every GET request: our leaderboard API." },
    { code: "  const rows = sheet.getDataRange().getValues().slice(1);", note: "Read every row, skip the header." },
    { code: "  rows.sort((a, b) => b[2] - a[2]);", note: "Sort by score, highest first." },
    { code: "  return json(rows.slice(0, 10));", note: "Top 10 back to every phone and to this screen." },
    { code: "}", note: "" },
    { code: "", note: "" },
    { code: "const json = o => ContentService.createTextOutput(JSON.stringify(o))", note: "ContentService turns any object into an HTTP response." },
    { code: "    .setMimeType(ContentService.MimeType.JSON);", note: "Deploy as a Web app and you get a public URL. That URL is your API." },
  ],
  // Step 6: config as a remote control.
  configCode: [
    { code: "// Config tab: Key | Value", note: "A second tab holds the game's rules." },
    { code: "// timer | 5    chaos | FALSE    mirror | FALSE", note: "Change a cell and every phone obeys within seconds." },
    { code: "", note: "" },
    { code: "function getConfig() {", note: "Phones ask for the config between rounds." },
    { code: "  const rows = SpreadsheetApp.getActive()", note: "" },
    { code: "    .getSheetByName('Config').getDataRange().getValues();", note: "Read the whole tab." },
    { code: "  return Object.fromEntries(rows.slice(1));", note: "Turn rows into {timer: 5, chaos: false}. A CMS in one line." },
    { code: "}", note: "" },
    { code: "", note: "" },
    { code: "// Production tip: CacheService.getScriptCache()", note: "With 500 phones, cache the answer for a few seconds so the Sheet isn't read 500 times." },
  ],
  quiz: {
    q: 'Deploying the web app: which "Who has access" setting lets every phone call it with no login?',
    options: [
      { id: 'A', text: 'Only myself' },
      { id: 'B', text: 'Anyone with a Google account' },
      { id: 'C', text: 'Anyone' },
      { id: 'D', text: 'Anyone within DevFest Lagos' },
    ],
    answer: 'C',
    why: '"Anyone" (with Execute as: Me) means no sign-in and no CORS surprises. The script runs with your permissions, so only expose what you mean to.',
  },
  deploySteps: [
    'Deploy → New deployment',
    'Type: Web app',
    'Execute as: Me',
    'Who has access: Anyone',
    'Copy the /exec URL into your game',
  ],
  ecosystem: [
    { name: 'Sheets', what: 'Your database, admin panel and CMS' },
    { name: 'Gmail', what: 'Send a winner email in one line' },
    { name: 'Calendar', what: 'Book sessions, read schedules' },
    { name: 'Drive', what: 'Store files, generate certificates' },
    { name: 'Docs & Slides', what: 'Generate reports and decks' },
    { name: 'Forms', what: 'Collect input, react on submit' },
    { name: 'UrlFetchApp', what: 'Call any API on the internet' },
    { name: 'Gemini / Vertex AI', what: 'Add AI with one HTTP call' },
    { name: 'Triggers', what: 'Run on a timer or on edit, no cron' },
    { name: 'Web apps', what: 'doGet + doPost = a free public API' },
    { name: 'Add-ons & Chat apps', what: 'Ship tools inside Workspace' },
    { name: 'clasp', what: 'Code locally, TypeScript, Git' },
  ],
  whatIs: [
    'JavaScript that runs on Google\'s servers, not yours',
    'Free with any Google account',
    'Already signed in to Sheets, Gmail, Drive, Calendar…',
    'Deploy once, get a public URL',
  ],
  // Step 7 + take-home. Shared contract goes on top of every prompt.
  contract: `Build a single self-contained index.html browser game, mobile-first, no frameworks, no build step.
At game over, POST JSON {name, score, team, game} to SCRIPT_URL with fetch (method POST, body JSON.stringify, no custom headers).
SCRIPT_URL = "<paste your Apps Script web app URL>"
Then GET SCRIPT_URL + "?game=<game id>" (returns [{name, score, team}]) and show the top 5 as a leaderboard.
Read the player's name and team from localStorage keys 'bps_name' and 'bps_team'; if missing, ask for a name.
Use the DevFest Lagos look: cream background #fff5d4, ink #171717, accent #f9ab00, square buttons, big tap targets.`,
  games: [
    { id: 'typing', name: 'Typing race', emoji: '⌨️', prompt: 'Game id: typing. A 30-second typing speed game. Show short Lagos-flavoured phrases ("traffic for Third Mainland", "NEPA don take light"); score = correct words per minute × 10; highlight errors in red as they type.' },
    { id: 'runner', name: 'Danfo runner', emoji: '🚌', prompt: 'Game id: runner. A canvas endless runner: a yellow danfo bus jumps over potholes and okadas on tap. Speed rises every 10 seconds; score = distance travelled.' },
    { id: 'word', name: 'Daily word', emoji: '🔤', prompt: 'Game id: word. A 5-letter Wordle-style puzzle with 6 guesses and an on-screen keyboard. Score = 100 × guesses left + 100. Pick the word from a fixed list by today\'s date.' },
    { id: 'trivia', name: 'Lagos trivia', emoji: '❓', prompt: 'Game id: trivia. A 10-question rapid-fire Lagos and tech trivia quiz, 8 seconds per question, four options each. Score = correct answers × 100 plus a speed bonus.' },
  ],
};
