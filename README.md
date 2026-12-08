# Junk Bros Lawn Care FL

Phone-first route and money tracker. Saved on the phone, synced to a Google Sheet.

## Setup

1. Make a Google Sheet, open Extensions > Apps Script, paste in `apps-script/Code.gs`, save.
2. Project Settings > Script properties: add `OWNER_KEY` and `CREW_KEY` (plus `MANAGER_KEY` for a manager), all different long random passwords.
3. Deploy > New deployment > Web app. Execute as **Me**, access **Anyone**. Copy the `/exec` URL.
4. GitHub repo Settings > Pages > deploy from `main`, root.
5. On each phone: add the site to the home screen, open it, Settings, paste the URL and key.

The crew key shows only the route. The manager key adds the client list. Only the owner key sees money. Never put keys or client details in this repo, and do not share the Sheet with crew.

## Updating

`Code.gs` changes: paste it in, then Deploy > Manage deployments > Edit > New version (same URL).

## Drive inbox

Keep a folder named `JB Lawn Inbox` at the top of My Drive. Run `setupInbox` once in the Apps Script editor to approve Drive access. Do not share the folder.
