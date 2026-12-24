# Push reminders: checks on real phones

Run these on the deployed site after DEPLOY.md part 6, with `/api/health` showing `"push":true`.
Use the sample family or invented data only. Set one reminder time two or three minutes ahead
(Settings, Dose reminders, The times) so you need not wait.

## Android (Chrome)

1. Open the site in Chrome. In Settings, Dose reminders, check that no permission prompt has
   appeared yet. Tap **Remind me when a dose is due**: Chrome asks for notifications only now. Allow.
2. Set a time a few minutes ahead for a meal time that has an unlogged medicine today.
3. Close the tab and swipe Chrome away from recent apps. Lock the phone.
4. At that time a notification comes: "CareVault", "A dose is due. Open CareVault to see which."
   Nothing else: no medicine, name or time. Tapping it opens CareVault.
5. Within the same 30 minutes, wait a few minutes more: no second notification for that time.
6. Set another time ahead, then log every dose due then (Doses) before it comes. Close Chrome.
   No notification comes for that time.
7. Turn reminders off. In Supabase's table editor, `push_devices` no longer has the row.
8. Turn reminders on again, then Settings, Delete from this device, everything. The row is gone again.

## iPhone (iOS 16.4 or later, Safari)

1. Open the site in Safari. Settings, Dose reminders shows the steps to add CareVault to the Home
   Screen, and no switch to turn reminders on. No prompt appears.
2. Save a backup (Settings, Backup). Add CareVault to the Home Screen (Share, Add to Home Screen).
3. Open it from the Home Screen. It starts empty: restore the backup, or load the sample family.
4. Settings, Dose reminders: tap **Remind me when a dose is due**. iOS asks for notifications only
   now. Allow.
5. Set a time a few minutes ahead, as above. Swipe the app away and lock the phone.
6. At that time: "A dose is due. Open CareVault to see which." on the lock screen, nothing more.
   Tapping it opens CareVault.
7. Repeat steps 5 and 6 of Android (no second notification; a logged time sends none) and step 7
   (turning off deletes the row).

## If nothing comes

- Settings says "CareVault's server is not sending reminders just now": the sender on Modal has not
  run for ten minutes. Check Modal's dashboard (Apps, carevault-push).
- The phone is in Battery Saver, Focus or Do Not Disturb, or the browser's notifications are off in
  the phone's settings.
- The time was more than 30 minutes before the phone came online: that reminder is not sent.
