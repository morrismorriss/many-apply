# Changelog

What's new in Many Apply, newest version first. Dates are the day each version came out.

## [Unreleased]

### Added

- **Move folder…** in Settings moves your vault somewhere else on your computer: another folder, another drive, or in or out of Google Drive, Dropbox or OneDrive. Nothing is overwritten, and when it goes to another drive every file is checked before the old folder is removed.

### Changed

- **Change folder…** in Settings is now called **Use a different folder…**. It works as before.
- Settings has more space below the Settings and Import toggle.
- This changelog is easier to read: bigger versions start with a one-line summary, long entries are shorter, and release dates are corrected.
- Behind the scenes: the largest code files are now split into smaller ones. Nothing looks or works differently.

## [0.10.4] - 2026-12-31

### Changed

- If your vault folder is missing, for example on a drive that isn't connected, the app says so. Before, it could make a new, empty vault in its place.

### Security

- Many Apply can now only reach the vault that's open, and a file you import or export only once. It used to keep access to everything you'd ever picked.
- Your vault should open as usual after updating. If the app asks you to choose it again, nothing in it has changed.

## [0.10.3] - 2026-12-31

Fixes for losing edits made outside the app, such as in Obsidian.

### Added

- This changelog. New releases now show what changed, above the install steps.

### Fixed

- Linux: a workaround for the blank or flickering window on computers with NVIDIA graphics. The README explains how to turn it off.
- Opening a draft no longer undoes edits you made to it elsewhere, such as in Obsidian or on another computer. If you've typed in both places, both versions are kept. Budgets, CVs and submitted text work the same way.
- A draft or budget that can't be read now says so. It used to open blank, and could then replace the real one.
- Notes on Library answers, work samples and documents no longer show old text after an edit elsewhere, or save it over the new text.
- Editing an application, client, funder, donor or anything in the Library no longer undoes a change made to the same file elsewhere moments before. Both changes are kept. If you changed the same field in both places, the app's version is saved and the other goes in the vault's trash folder.
- Changes made elsewhere right after you saved something in the app now show up. They used to be missed until the next change.
- Typing something that isn't a number into an amount keeps the old amount. It used to save 0 or clear it. You can also type 5k for 5,000.

## [0.10.2] - 2026-12-27

### Changed

- Dates have a clear button (×), and pressing Esc while editing a date or text field puts back what was there.
- "Start next cycle" only appears on the latest application in a series. Older ones tell you the next cycle is already tracked.

### Fixed

- Editing a deadline no longer leaves you with two copies of the same application.
- The Import screen is no longer cut off on the right.

## [0.10.1] - 2026-12-26

Applications that repeat every year. Not released on its own: these changes came out with 0.10.2.

### Added

- Annual renewals: set an application to repeat every year and Many Apply works out the next expected deadline, then reminds you in the Pipeline, Dashboard and Calendar.
- "Start next cycle" copies an application's details, questions, drafts and budget into a new one for next year.

### Changed

- Import moved from the sidebar into Settings.

## [0.10.0] - 2026-12-23

### Added

- Marking an application as submitted completes its linked Todoist tasks. If some can't be completed, the app tells you how many.

## [0.9.2] - 2026-12-15

### Changed

- New app icon that matches Many Write and Many Produce.

## [0.9.1] - 2026-11-25

### Added

- The browser extension works in Firefox as well as Chrome.

## [0.9.0] - 2026-11-23

Safer files and a more private browser extension.

### Added

- You can turn the browser extension's access on or off in Settings.
- If a screen crashes, you see a message instead of a blank window.

### Fixed

- Applications created already in Planning now get their Todoist tasks.
- Dates that aren't real dates no longer break the calendar, Dashboard timeline or Todoist tasks.
- The import history no longer crashes.
- Importing donors keeps their existing gifts and touchpoints when rows are merged.

### Security

- File names and paths that point outside your vault are refused.
- The extension's pairing code is kept in your computer's keychain.
- Anything the browser extension sends is checked before it's saved.

## [0.8.0] - 2026-11-22

### Added

- One application can be for several clients, and counts for each of them in filters, reports and CVs.
- The browser extension lets you choose which clients an opportunity is for.

### Changed

- Saving an opportunity for several clients makes one shared application instead of a copy for each.

## [0.7.0] - 2026-11-22

Opportunities for several clients, and funder contacts.

### Added

- Choose several clients when you add an opportunity or save one from a feed.
- Contact name, email and phone for funders.
- Delete a funder, with undo. Its applications keep the funder's name.

### Fixed

- Downloading the browser extension from Settings now works in the desktop app.

## [0.6.0] - 2026-11-22

### Added

- Tick several donors, or all of them, and mark their gifts thanked in one go.
- Donor imports can be undone later, from Import → Past imports.
- A donor can give to you and to any of your clients, with each gift marked for one of them.

## [0.5.1] - 2026-11-22

### Added

- Your own CV gets a Freelance grant writing section, listing awards you won for clients.

### Changed

- Opportunity feeds open as a full page, with longer previews. Items older than 60 days or past their deadline drop off.
- Clients moved up the sidebar, under Dashboard, and the sidebar is evenly spaced.

## [0.5.0] - 2026-11-22

CVs that fill themselves in, Library budgets and donor exports. Includes 0.4.1, which was not released on its own.

### Added

- Awarded applications go on the CV automatically. You can take one off and add it back.
- Budgets in the Library that aren't tied to an application.
- Donors can be filtered by client, imported to a client, and exported to CSV.
- A "No reporting needed" checkbox for awarded applications.
- Choose who a feed item is saved for.

### Changed

- Documents moved into the Library, and the sidebar has a new order.
- Applications are tagged with their client everywhere, including Me.
- Moving things to the trash is faster and offers Undo instead of asking first.
- Opening a vault is faster.
- Menus stay open and follow their button while you scroll.

### Security

- The browser extension listener refuses requests from web pages, and pauses after repeated wrong pairing codes.
- CSV exports can't run as formulas when opened in a spreadsheet.
- Feeds over 5 MB are refused.

## [0.4.0] - 2026-11-22

A CV builder, attachments for applications and new reports.

### Added

- CV builder: one CV per client, with a live preview and Word export.
- Materials: attach Library answers, work samples, documents and other files to an application.
- Move answers, work samples and documents between folders. Applications that use them stay linked.
- Import donors and gifts from a CSV.
- New reports: Year in review, Individual giving and Document readiness. Any report can be hidden.
- Download the Chrome extension from Settings.

### Changed

- The Grants.gov feed was removed because it no longer works.

### Fixed

- Menus are no longer cut off inside panels.
- Clicking "Save to Research" more than once no longer saves duplicates.

## [0.3.0] - 2026-11-22

Work samples, documents and opportunity feeds.

### Added

- Work samples: images, video, audio, documents and links, with previews.
- "Export for review" saves an application's questions and drafts as a Word document.
- Documents: contracts, tax and legal files, with warnings before they expire.
- Opportunity feeds from RSS and Atom sites.
- Choose your own chart and status colors.

### Fixed

- "501(c)(3)" no longer shows as "501©(3)".

## [0.2.0] - 2026-11-22

Donors, time tracking and safer imports.

### Added

- Individual Giving: keep track of donors, gifts, thank-yous and follow-ups.
- A time tracker for each application.
- Check, edit or remove rows before importing a CSV.
- A place to keep the text you submitted with each application.

### Changed

- Charts and statuses use neutral greys.

### Fixed

- Dragging a CSV onto the import screen now works.

## [0.1.1] - 2026-11-22

### Fixed

- Choosing a vault folder now works in the desktop app.
- If a folder can't be opened, you see why, and your previous vault stays open.

## [0.1.0] - 2026-11-22

The first version.

### Added

- Research, track and write grant applications in a folder of plain files on your computer.
- Dashboard, Research, Pipeline, Calendar, Library, Funders, Clients and Reports.
- A draft editor with word and character limits, and a budget builder.
- CSV import with a preview and undo.
- Optional one-way Todoist sync.
- A Chrome extension that saves the page you're on as an opportunity.
