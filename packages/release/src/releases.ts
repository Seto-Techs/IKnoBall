/**
 * The changelog, and with it the version of every app in the monorepo.
 *
 * This is the single source of truth for versioning: `RELEASES[0]` is what is
 * live, and `bun run version:sync` copies that version into every `package.json`
 * so the backend, the frontend and the worker can never disagree. A release is
 * one entry here — no separate bump step, no per-app versions.
 *
 * Newest first, strictly. Dates are the day the release went out, in UTC.
 */

export type ChangeKind = 'added' | 'improved' | 'fixed';

export interface ReleaseChange {
  kind: ChangeKind;
  /**
   * One sentence, written for a player rather than for a developer.
   *
   * No implementation detail: not what a query joined on, not a column name, a
   * cache, a table, or a screen width. Say what a player saw and what they see
   * now, and leave how it works out of it.
   */
  text: string;
}

export interface Release {
  /** Semver, and the version every app in the repo reports. */
  version: string;
  /** `YYYY-MM-DD`. */
  date: string;
  /** The one line the What's New dialog leads with. */
  headline: string;
  changes: ReleaseChange[];
}

export const RELEASES: Release[] = [
  {
    version: '0.6.2',
    date: '2026-12-09',
    headline: 'The NBA Cup final now reads like the NBA Cup final.',
    changes: [
      {
        kind: 'fixed',
        text: 'NBA Cup games carry an NBA Cup badge with the round, such as Championship or East Group A, instead of being labelled as playoffs.',
      },
      {
        kind: 'fixed',
        text: 'A future game whose teams were still to be decided now shows the matchup and tip-off before game day, instead of staying TBD until the day it is played.',
      },
      {
        kind: 'fixed',
        text: 'A game page now uses the same Eastern date as the slate, so a late tip-off no longer jumps to the next day.',
      },
    ],
  },
  {
    version: '0.6.1',
    date: '2026-12-05',
    headline: 'The morning recap now covers both games.',
    changes: [
      {
        kind: 'added',
        text: 'The daily recap card shows both of the day’s games side by side: the chain on the left, the chart on the right. The chart half leads with the answer, then who solved it and in how many guesses, so a server can compare without opening the app.',
      },
      {
        kind: 'improved',
        text: 'Both halves of the card stop at the top three. The two columns read as one list, so they agree on how many rows to show — and the card still fits a phone-sized chat.',
      },
      {
        kind: 'fixed',
        text: 'The first Shot Chart board anyone could open was numbered #6, counting five days the game did not exist. It is #1 now, and every board after it moves down to match.',
      },
      {
        kind: 'fixed',
        text: 'Opening Shot Chart could land on an error instead of a board. It now draws from every finished season back to 2019-20, which also fills in the older seasons on player pages.',
      },
    ],
  },
  {
    version: '0.6.0',
    date: '2026-12-01',
    headline: 'One season of shot zones, and six guesses to name the shooter.',
    changes: [
      {
        kind: 'added',
        text: 'A new daily game: Shot Chart. One player’s season is drawn as twelve shot zones — makes, attempts, and how each spot compares with the league that same year. The chart and the season are the whole clue: name the shooter in six guesses.',
      },
      {
        kind: 'added',
        text: 'A wrong guess buys the next clue — position, then points, rebounds, assists, and finally the team. The shooting line is free, because the chart already adds up to it.',
      },
      {
        kind: 'added',
        text: 'Shot Chart is in the Discord Activity too, with the same board, the same guesses and the same record as the site. It is the third card on the home screen, beside your picks and Lebronnect.',
      },
      {
        kind: 'fixed',
        text: 'On the site, a name you had already guessed stayed in the suggestion list, so the same wrong answer could be spent twice. It drops out now.',
      },
    ],
  },
  {
    version: '0.5.8',
    date: '2026-11-26',
    headline: 'The morning recap keeps its card, even on a quiet night.',
    changes: [
      {
        kind: 'fixed',
        text: 'The Lebronnect recap card went missing whenever the board landed at midnight ET, because the next day’s puzzle had not been opened yet, and on any night nobody in the server played. The card is drawn either way now — without a chain to point at when there is not one, and saying so when nobody played.',
      },
      {
        kind: 'added',
        text: 'On a day the NBA does not play, the chain still runs — and its card now reaches your server too, instead of the channel going quiet until the next slate.',
      },
    ],
  },
  {
    version: '0.5.7',
    date: '2026-11-26',
    headline: 'Tonight’s slate stays on screen until the night is over.',
    changes: [
      {
        kind: 'fixed',
        text: 'After about seven in the evening, the app had already moved on to the next day: the league-wide page skipped ahead to a later date, and the Activity showed a slate that had not started yet while the games you were watching were still going. The night you are in stays up now until its last game is final.',
      },
      {
        kind: 'fixed',
        text: 'The next seven days gave a tip-off time that was hours out for anyone not on the east coast, while still calling it ET. Every tip-off now reads the east-coast time it says it is.',
      },
    ],
  },
  {
    version: '0.5.6',
    date: '2026-11-25',
    headline: 'The daily board lands at midnight ET, not at lunch the next day.',
    changes: [
      {
        kind: 'improved',
        text: 'A slate that finished at 10:15 pm ET used to wait until noon the next day. Your server’s board now posts at midnight ET — or fifteen minutes after the last game goes final, if that is later — so the night’s result is waiting when the day turns over.',
      },
    ],
  },
  {
    version: '0.5.5',
    date: '2026-11-24',
    headline:
      'The page scrolls again from inside a game card, and the daily recap names who made the board.',
    changes: [
      {
        kind: 'fixed',
        text: 'With a finger on the middle of a game card, scrolling stopped working and the page would not move. It moves now, and the card still scrolls while it has somewhere to go.',
      },
      {
        kind: 'improved',
        text: 'The daily recap names the players on each board — the top five — and says how many more played that day.',
      },
    ],
  },
  {
    version: '0.5.4',
    date: '2026-11-24',
    headline:
      'IKnoBall works on a phone: the way back is yours again, and every pick shows its tick.',
    changes: [
      {
        kind: 'fixed',
        text: 'On a phone, the back button sat underneath Discord’s own controls, so a screen had no way out of it. It clears them now.',
      },
      {
        kind: 'fixed',
        text: 'The tick beside a pick no longer gets clipped by the edge of the card.',
      },
    ],
  },
  {
    version: '0.5.3',
    date: '2026-11-24',
    headline:
      'Type /iknoball and the game opens: your server’s board, everyone’s board, and the whole day at a glance.',
    changes: [
      {
        kind: 'fixed',
        text: 'The game opens when you type /iknoball. It used to start and then sit on a blank screen with no pictures, and now it loads.',
      },
      {
        kind: 'improved',
        text: 'Home is three doors — Prediction, Lebronnect, and what is coming next — over today’s games, with the tip-off countdown and your streak.',
      },
      {
        kind: 'added',
        text: 'The leaderboard has two boards side by side — your server and everyone — each in flat and weighted scoring, so you can see where you stand in the room you are actually in.',
      },
      {
        kind: 'improved',
        text: 'Lebronnect tells you how long the chain is open, so the day turning over is never a surprise.',
      },
      {
        kind: 'improved',
        text: 'The daily board arrives fifteen minutes after the last game of the slate goes final, or at noon ET, whichever is later — instead of an hour each server had to set.',
      },
      {
        kind: 'fixed',
        text: 'Pictures in the daily recap keep the jersey instead of cropping down to the face.',
      },
    ],
  },
  {
    version: '0.5.2',
    date: '2026-11-18',
    headline:
      'The daily board comes with the day’s LeBronnect recap, and a button to play the next one.',
    changes: [
      {
        kind: 'added',
        text: 'Your server’s daily board now carries a LeBronnect recap: the top five players in your server that day, best chain first, each with their picture and their five blocks, so you can compare runs without leaving the message.',
      },
      {
        kind: 'added',
        text: 'A Play Now button under the recap opens the game right in the channel.',
      },
      {
        kind: 'improved',
        text: 'The recap pictures yesterday’s chain and today’s, with both players’ faces and names, so you can see what everyone was chasing and what is waiting for you.',
      },
    ],
  },
  {
    version: '0.5.1',
    date: '2026-11-18',
    headline: 'The leaderboard posts itself every day, and picks live in the Activity.',
    changes: [
      {
        kind: 'improved',
        text: 'Your server gets the leaderboard every day at the hour you set with /setup, for the last slate that finished. It no longer waits on someone making a pick, so a quiet night still ends with a board.',
      },
      {
        kind: 'improved',
        text: 'Picks are made in the Activity now — type /iknoball in a channel — so the bot posts one leaderboard a day instead of a wall of pick cards.',
      },
    ],
  },
  {
    version: '0.5.0',
    date: '2026-11-17',
    headline:
      'Play IKnoBall inside Discord: picks, LeBronnect and the leaderboard, one command away.',
    changes: [
      {
        kind: 'added',
        text: 'Type /iknoball in a channel and the game opens right there. Picks, LeBronnect and the leaderboard all live inside Discord, so you never have to leave the conversation to play.',
      },
      {
        kind: 'added',
        text: 'Your Discord account signs you in on its own. If you have linked it with /link, the activity opens straight onto your own picks and chain, with no password and no second login.',
      },
      {
        kind: 'improved',
        text: 'Each pick shows both teams with their records and how long is left before tip-off, so you can decide without opening anything else.',
      },
    ],
  },
  {
    version: '0.4.1',
    date: '2026-11-14',
    headline:
      'A career table that shows every shirt, and a LeBronnect chain that survives a closed tab.',
    changes: [
      {
        kind: 'added',
        text: 'LeBronnect keeps your chain. Close the tab halfway through and it is still there when you come back, picking up from the player you last added instead of starting you over.',
      },
      {
        kind: 'added',
        text: 'Every season in a player’s career table now shows the clubs he turned out for, with a colour and a logo beside the year, so a season split between two teams reads at a glance without opening it.',
      },
      {
        kind: 'fixed',
        text: 'A season row only opens now when the player really did change teams. A season he spent in one place used to offer a dropdown that opened onto a single team repeating the row above it.',
      },
      {
        kind: 'fixed',
        text: 'Brooklyn’s share of a traded season shows the Nets properly — their name, colour and logo — instead of a bare grey code with nothing beside it.',
      },
      {
        kind: 'fixed',
        text: 'A deploy can no longer leave the app sitting on old scores. If the season-history import it runs on boot hits a snag, everything else now starts anyway, so box scores, odds and settlement keep updating.',
      },
    ],
  },
  {
    version: '0.4.0',
    date: '2026-11-13',
    headline: 'LeBronnect lands: two players, and every teammate between them.',
    changes: [
      {
        kind: 'added',
        text: 'LeBronnect is a new daily game — two players, and you bridge them through teammates — where every link has to be real, a link you get right shows the seasons the two shared, and a chain that finishes over par comes back with the shortest route.',
      },
    ],
  },
  {
    version: '0.3.5',
    date: '2026-11-05',
    headline: 'The recap finally lands, and every card says what it pays.',
    changes: [
      {
        kind: 'fixed',
        text: 'The recap now posts once the last game of the night goes final. It never had — it looked for picks in a place they were never written, found none, and said nothing, so since 0.3.1 the night ended with an empty channel.',
      },
      {
        kind: 'added',
        text: 'A card that goes out before the odds are up now fills in its “+N pts” line as soon as a price lands, instead of going out without one and staying that way.',
      },
      {
        kind: 'improved',
        text: 'A card whose line moves before tip-off now updates to the points it actually pays, so the number you pick on is the number on the card.',
      },
      {
        kind: 'improved',
        text: 'The logo’s O is a basketball now rather than a globe, and the letters sit at uneven heights on purpose instead of looking like a few of them slipped.',
      },
    ],
  },
  {
    version: '0.3.4',
    date: '2026-11-03',
    headline: 'The next slate actually arrives — every day, in every server.',
    changes: [
      {
        kind: 'fixed',
        text: 'The next slate now arrives on its own once the night is done. It had never once managed it: it stopped before it ever got as far as reading the schedule, so since 0.3.1 no server rolled onto the next slate.',
      },
      {
        kind: 'fixed',
        text: 'A server in a timezone ahead of New York now gets the slate ahead, not the one that already tipped off. A 9 a.m. post in Jakarta is 10 p.m. the night before in New York, and the bot used to aim at that night — when every game was already over.',
      },
      {
        kind: 'improved',
        text: 'A day the league is off now says so — “No NBA games on Nov 3. The next slate is Nov 4.” — once, instead of leaving the channel silent next to a bot that is working fine.',
      },
    ],
  },
  {
    version: '0.3.3',
    date: '2026-11-02',
    headline: 'The slate turns over on its own, and a closed card looks closed.',
    changes: [
      {
        kind: 'fixed',
        text: 'The next slate now turns over in every server, every night. Some servers were being read as though they had never posted at all, so the night ended with no next slate, no recap, and a pick count of zero.',
      },
      {
        kind: 'fixed',
        text: 'A server that falls a day behind now catches up by itself, onto the next day that still has a game to pick, instead of asking for a night that had already tipped off over and over until morning.',
      },
      {
        kind: 'improved',
        text: 'A card that has closed now looks closed: a 🔒 on the title and a grey bar, so a game that has started no longer reads like one still waiting on you. A finished card keeps both, and shows the final score.',
      },
      {
        kind: 'improved',
        text: 'On a laptop, the dashboard stops squeezing the middle of the page, and a leaderboard row keeps a long username whole instead of chopping it.',
      },
    ],
  },
  {
    version: '0.3.2',
    date: '2026-10-31',
    headline: 'The card tells you how each side is going, and the board knows your name.',
    changes: [
      {
        kind: 'added',
        text: 'Each side of a matchup now shows its record, its last five results, and what a correct pick is worth — so the card is something to decide on, not just a fixture.',
      },
      {
        kind: 'improved',
        text: 'The card is tighter: the teams, the tip-off and both sides’ numbers, with the clutter gone so a long tip-off no longer spills onto a second line.',
      },
      {
        kind: 'fixed',
        text: 'Every game on the slate posts as its own card above its own buttons, so you no longer have to work out which pair of buttons belongs to which game.',
      },
      {
        kind: 'fixed',
        text: '/leaderboard now ranks everyone in the server, including the people who signed in with Discord and never typed /link. If you are outside the top ten, your own row is added underneath.',
      },
    ],
  },
  {
    version: '0.3.1',
    date: '2026-10-31',
    headline: 'The slate comes to you, and the site tells you it is on Discord.',
    changes: [
      {
        kind: 'added',
        text: 'The next slate posts itself the moment the last game of the night settles — no waiting for the morning. A card per game for the day ahead, in the channel you already set.',
      },
      {
        kind: 'added',
        text: 'A recap when the day ends: the server’s board as it stood once the last game went final, so the night’s result is the last thing in the channel rather than something you go looking for.',
      },
      {
        kind: 'added',
        text: 'The site now says so. If you have not tried the bot, the front page has an invite, and the footer has it on every page after you sign in.',
      },
      {
        kind: 'improved',
        text: 'Adding the bot asks for five permissions and nothing else: post in the channel you choose, and make a thread when a day is busy enough to need one.',
      },
    ],
  },
  {
    version: '0.3.0',
    date: '2026-10-30',
    headline: 'IKnoBall is on Discord, so picking comes to you.',
    changes: [
      {
        kind: 'added',
        text: 'The day’s slate posts in your server as one card per game — both teams, their records and form, and a tip-off that shows in your own timezone.',
      },
      {
        kind: 'added',
        text: 'Tap a team to pick. The confirmation is yours alone and disappears on its own, so the channel stays a channel and not a wall of receipts.',
      },
      {
        kind: 'added',
        text: 'Cards lock at tip-off. Once a game starts its buttons stop working, so nobody picks a side with the result already in hand.',
      },
      {
        kind: 'added',
        text: '/picks shows what you have open and what has settled, without leaving Discord.',
      },
      {
        kind: 'added',
        text: '/leaderboard ranks the members of the server you are in — its own board, not the whole site’s.',
      },
      {
        kind: 'added',
        text: 'Your Discord picks land on your IKnoBall account. Sign in with Discord and it is already done; otherwise /link connects the two, and the points show up on the web with everything else.',
      },
      {
        kind: 'added',
        text: 'Server admins pick the channel and the hour the slate arrives with /setup, so the bot posts where you want it and nowhere else.',
      },
      {
        kind: 'added',
        text: 'A Discord page in your settings to link and unlink the account from the web.',
      },
    ],
  },
  {
    version: '0.2.0',
    date: '2026-10-28',
    headline: 'IKnoBall gets a version, and tells you what changed.',
    changes: [
      {
        kind: 'added',
        text: 'Release notes. Every update now has a version, and this is where what changed shows up the first time you open the app after one.',
      },
      {
        kind: 'improved',
        text: 'Rankings is built for a phone — standings and both boards stack instead of squeezing into a row.',
      },
      {
        kind: 'fixed',
        text: 'Standings now read the record straight from the final scores, so a result shows up the day it happens instead of a week later.',
      },
      {
        kind: 'fixed',
        text: 'Season stats update a couple of hours after a game ends, once the numbers behind them are in, instead of grabbing a box score that is still being filled in.',
      },
      {
        kind: 'fixed',
        text: 'The prediction panel speaks plainly now: points and scoring, with no bookmaker words.',
      },
      {
        kind: 'fixed',
        text: 'Onboarding’s team picker works on a phone, and coming back from a game keeps the slate day you were on.',
      },
    ],
  },
  {
    version: '0.1.0',
    date: '2026-10-22',
    headline: 'Where IKnoBall starts.',
    changes: [
      {
        kind: 'added',
        text: 'A dashboard built on your team: the slate, recent form, standings and the rest of the league at a glance.',
      },
      {
        kind: 'added',
        text: 'Two prediction boards — Flat and Weighted — scored off the points each pick is worth.',
      },
      {
        kind: 'added',
        text: 'Rankings for standings and the league leaderboards.',
      },
      {
        kind: 'added',
        text: 'Player pages with season splits and a shot-zone chart.',
      },
      {
        kind: 'added',
        text: 'Box scores for every final game.',
      },
      {
        kind: 'added',
        text: 'An account page for your avatar, your password, and the devices you are signed in on.',
      },
      {
        kind: 'added',
        text: 'Support us, terms of service and a privacy policy.',
      },
    ],
  },
];
