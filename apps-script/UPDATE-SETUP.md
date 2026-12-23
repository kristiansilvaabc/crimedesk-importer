# Setting up "Update from source" (Importer v2.0)

This adds an Update screen to the Importer for existing cases. It needs its own
Apps Script, separate from the one the Importer already uses to add new cases.
Your existing import script is not changed.

Test on a **copy** of the Adjourned sheet first (steps 1 to 6). When you're
happy, repeat steps 2 to 6 on the real sheet.

## 1. Make a test copy

In Google Drive, right-click **Adjourned** > **Make a copy**. Keep the copy in
the same folder (My Drive > Melbourne Court > App), so that the script can find
AppSheet's `Documents_Files_` folder.

Note: PDFs saved during testing go into the real `Documents_Files_` folder.
They only add new files there and don't change any existing ones.

## 2. Add the script

**A. If the sheet has no script yet:** open the sheet and go to **Extensions >
Apps Script**. Delete the empty `myFunction`, paste in all of
`apps-script/CrimeDeskUpdate.gs`, and click **Save**.

**B. If Extensions > Apps Script already has code (your import script):**
leave it alone, and make the update script its own project instead.
1. Go to https://script.google.com and click **New project**.
2. Click **Untitled project** at the top and rename it **CrimeDesk Update**.
3. Delete the empty `myFunction` and paste in all of `apps-script/CrimeDeskUpdate.gs`.
4. Near the top, find `var SHEET_ID = '';`. Paste the sheet's ID between the
   quotes. The ID is the long part of the sheet's address between `/d/` and `/edit`.
5. Click **Save**.

## 3. Run setup once

1. In the function menu at the top, pick **setup** and click **Run**.
2. Google asks for permission to use your sheet and Drive. Click **Allow**.
3. Open **Execution log**. It shows:
   - `Secret code: …`
   - `Documents folder found: Documents_Files_`. If it says NOT found, PDF
     saving stays off and everything else still works.

setup also adds a **ChangeLog** tab to the sheet. Every change the Update
screen makes is recorded there, with the old value and the new value.

## 4. Deploy it

1. Click **Deploy > New deployment**, then the gear icon > **Web app**.
2. Set **Execute as** to *Me* and **Who has access** to *Anyone*.
3. Click **Deploy** and copy the **Web app URL**.
4. Add `?k=` and your secret code to the end, for example:
   `https://script.google.com/macros/s/AKfy…/exec?k=3f9c…`

The secret code is what protects your cases. The script ignores any request
without it. Don't share this full address.

## 5. Add it to the Importer

On each device, open the Importer, click **⚙ Configure**, paste the full address
(with `?k=…`) into **Update script address**, and click **Save**.

To test without AppSheet, open:
`https://kristiansilvaabc.github.io/crimedesk-importer/?mode=update&case=<CaseID>`
(For the branch version, open the downloaded `index.html` and add
`?mode=update&case=<CaseID>` to the end of the address in the browser bar.)

## 6. Add the AppSheet button

In the AppSheet editor (for the real app, once you're happy):

1. Go to **Actions > + New action**, and pick the **Cases** table.
2. Name it **Update from source**.
3. Set **Do this** to *App: go to a website* (in some editors it's *External: go to a website*).
4. Set **Target** to:
   `CONCATENATE("https://kristiansilvaabc.github.io/crimedesk-importer/?mode=update&case=", [CaseID])`
5. Set **Position** to *Prominent*, and choose an icon.
6. Save.

## Good to know

- After you apply, tap **Sync** in AppSheet to see the changes.
- A change is skipped if that field was edited after you loaded the case. The
  Update screen says which ones were skipped.
- Nothing is ever deleted. To undo a change, look it up in the ChangeLog tab
  and type the old value back in.
- AppSheet bots don't run for changes the script makes.
- To get a new secret code, run **resetSecret** in the script. Then update the
  address in Configure on each device.
## Installing a newer version of the script

1. Open the **CrimeDesk Update** project, select all the code and paste in the new
   `CrimeDeskUpdate.gs`.
2. If this is its own project and `var SHEET_ID = '';` is blank in the new code,
   paste the sheet ID back between the quotes. (From v2.3, setup remembers it,
   so after this one time you can skip this step.)
3. Click **Save**, pick **setup** next to **Run** and click **Run**. Your secret
   code stays the same.
4. Click **Deploy > Manage deployments**, then the pencil icon. Set **Version**
   to **New version** and click **Deploy**. The address stays the same, so
   Configure doesn't change.
