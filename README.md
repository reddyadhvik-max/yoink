# Yoink

**Free games, claimed for you.** Yoink is a Windows app that watches the stores for games that are free to keep, claims them or tells you about them, and lists everything you own across stores in one place.

![Yoink showing current free games](docs/free-now.png)

## What it does

- **Finds giveaways** every 15 minutes on Steam, Epic Games, GOG, itch.io, IndieGala and others. Free weekends, demos and free-to-play games are skipped.
- **Claims them** on Steam and GOG without you doing anything.
- **Alerts you** with a Windows notification, and on Discord if you want.
- **Lists your library** from Steam, Epic and GOG together, with PC or phone, single-player or multiplayer, and how many can play.

| Store | What happens |
|---|---|
| Steam, GOG | Claimed automatically |
| Epic Games | You get an alert. One button opens every giveaway where you're logged in, and you click **Get** |
| itch.io, IndieGala, Stove, Steam key drops and others | You get an alert with a link |

## Install

You need Windows 10 or 11 (64-bit) with Microsoft Edge, which comes with Windows.

1. Download **Yoink-Setup** from the [latest release](https://github.com/reddyadhvik-max/yoink/releases/latest).
2. Run it. Windows may say **"Windows protected your PC"**, because the app isn't signed with a paid certificate. If you trust where you got it, click **More info**, then **Run anyway**.
3. Yoink opens by itself. Later, find it in the Start menu.

## Set up

Open the **Setup** tab:

1. Click **Log in** next to a store. An Edge window opens that only Yoink uses.
2. Log in and tick **Remember me**.
3. **Close that Edge window.** Yoink can't continue until you do. After a few seconds the store shows as connected.
4. Repeat for the other stores you use.
5. Turn on **Start with Windows**, so Yoink comes back after a restart.

**Epic library:** your Epic games are read from the Epic Games Launcher on your PC. If the list is empty, open the launcher once and let it load your library.

**Discord alerts (optional):** in a server you manage, go to Server settings > Integrations > Webhooks > New webhook, copy the URL, and paste it into Setup. Treat that URL like a password: anyone who has it can post to your channel.

## Using it

- **Free now** shows current giveaways. After claiming one yourself, press **Got it** to add it to your library. **Hide** only removes it from the list. It doesn't claim it.
- **Library** can be searched and filtered by store, platform and number of players.
- **Activity** shows what Yoink found, claimed or had trouble with.
- **Updates** shows what changed in each version. When a new one is out, you get a notification and a **New** label there.
- Closing the window keeps Yoink running in the tray, next to the clock. Right-click the icon to quit.
- An Edge window may appear for a moment while Yoink claims a game or refreshes your library. Leave it alone and it closes itself.

![The library with player info](docs/library.png)

## Good to know

- **Your accounts, your risk.** Stores may not allow automated claiming in their terms. To play it safe, turn off **Claim automatically** in Setup and Yoink will only send alerts.
- **It doesn't spend money.** On Steam it only presses "Add to Account" on items that are 100% off. On GOG it only uses the store's own giveaway link.
- **It doesn't get around captchas** or hide that it's automated. That's why Epic needs a click from you.
- **Your PC has to be on.** Nothing is checked while it's off or asleep.
- **Player counts** are the most players in one match, which can be more than a party allows. They're matched by title, so an obscure game may be wrong.

## Privacy

Yoink has no server and no account of its own. Everything stays on your PC in `%APPDATA%\Yoink`, including the logged-in Edge profile, so **never share that folder**. You type passwords into the store's own page, and Yoink doesn't read or save them.

It contacts the stores, [GamerPower](https://www.gamerpower.com) for giveaways, [PCGamingWiki](https://www.pcgamingwiki.com) and Steam for player info (they receive the titles being looked up), GitHub to check for updates, and Discord if you add a webhook.

## Problems

| Problem | Fix |
|---|---|
| Store still says "Not connected" | Close the whole Edge login window, then press **Recheck logins and library** |
| It keeps signing out | Log in again with **Remember me** ticked |
| Epic says the content is unavailable | Try the game in your normal browser or the Epic launcher |
| No notifications | Press **Send a test** in Setup, then check Windows Settings > System > Notifications and Do not disturb |
| A claim failed | Look in **Activity** for the reason. Stores change their pages, so please open an issue with that text |

**Update:** open the **Updates** tab, download the new version and run it over the old one. Your data stays. Yoink never installs updates by itself.
**Uninstall:** turn off **Start with Windows**, then uninstall it from Windows Settings > Apps. Delete `%APPDATA%\Yoink` to remove your data as well.

## For developers

Needs [Node.js](https://nodejs.org) 24 or newer.

```sh
git clone https://github.com/reddyadhvik-max/yoink.git
cd yoink
npm install
npm start
```

| Command | What it does |
|---|---|
| `npm test` | Runs the tests |
| `npm run check` | Prints current giveaways and claims nothing |
| `npm run build` | Builds `dist/Yoink-win32-x64/Yoink.exe` (quit Yoink first) |
| `npm run installer` | Builds the installer in `release/` |

| File | Job |
|---|---|
| `src/main.js` | Window, tray and notifications |
| `src/engine.js` | The loop: find, claim, sync, alert |
| `src/sources.js` | Reads the giveaway feeds |
| `src/stores.js` | Login check, library and claiming for each store |
| `src/info.js` | Platform and player info |
| `src/updates.js` | Checks GitHub for new versions |
| `src/api.js`, `public/` | What the window can ask for, and the window itself |

When run from the project, data is kept in `data/`, which git ignores.

### Releasing an update

1. Raise `version` in `package.json`, commit and push.
2. Run `npm run installer`.
3. Run `gh release create v1.2.3 release/Yoink-Setup-1.2.3.exe --title "Yoink 1.2.3" --notes "- What changed"`, using the new version number.

Everyone's app notices within about 6 hours. The release notes are what they see in the **Updates** tab.

## Credits

Giveaway data from [GamerPower](https://www.gamerpower.com), player counts from [PCGamingWiki](https://www.pcgamingwiki.com). [free-games-claimer](https://github.com/vogler/free-games-claimer) was a helpful reference for how the stores' claim pages behave.

Yoink isn't affiliated with Valve, Epic Games, GOG or any other store.
