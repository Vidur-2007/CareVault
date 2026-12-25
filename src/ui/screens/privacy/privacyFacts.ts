// What the privacy page (/privacy) says, one statement at a time, each with the file of the code it
// is taken from. Change the code and its statement together; privacy.test.ts checks that every
// file named here exists. What the code cannot show (a provider's own logs and backups) is in
// NOT_CONFIRMED, said as such.

export interface PrivacyFact {
  text: string;
  /** The files of this repository the statement is taken from. */
  from: readonly string[];
}

export interface PrivacySection {
  id: string;
  title: string;
  facts: readonly PrivacyFact[];
}

export const PRIVACY_SECTIONS: readonly PrivacySection[] = [
  {
    id: 'device',
    title: 'What stays on this device',
    facts: [
      { text: 'Every person, record, photo, medicine and test result is kept in this browser’s own storage on this device. CareVault has no account. The only copies are the ones you make: a backup file, and the encrypted passport of a share link.', from: ['src/core/v2/db/schema.ts', 'src/core/v2/backup/backup.ts', 'src/core/v2/share/client.ts'] },
      { text: 'Home readings and handover notes are kept in this browser too, and are part of a backup. When the records are encrypted, these are sealed with them.', from: ['src/ui/features/readings/readings.ts', 'src/ui/features/handoff/notes.ts', 'src/core/v2/backup/backup.ts', 'src/ui/lib/localStore.ts'] },
      { text: 'Reading a photo on this device, the default, sends nothing anywhere.', from: ['src/ui/lib/readerText.ts'] },
      { text: 'A backup is a file made on this device and encrypted with your passphrase. It goes only where you save it.', from: ['src/core/v2/backup/backup.ts'] },
      { text: 'The privacy activity list, kept on this device, records each time something left it: when, whose records and how many, never a value, a question or a key.', from: ['src/contract/activity.ts'] },
      { text: 'Lock and encrypt, when you turn it on, encrypts every record, photo and medicine on this device (AES-GCM) under a key that only your passphrase or your recovery code opens. While the app is locked the key is not in memory. Without it, anyone who can use this browser, or copy its files, can read the records.', from: ['src/core/v2/vault/keys.ts', 'src/core/v2/vault/sealing.ts', 'src/ui/lib/appLock.ts'] },
    ],
  },
  {
    id: 'render',
    title: 'What goes to the CareVault server (Render)',
    facts: [
      { text: 'A share link, only when you make one. The passport is encrypted on this device (AES-GCM, 256-bit). Its key is the part of the link after “#”, which browsers never send to a server. The server keeps only the encrypted passport, in a Supabase database; without Supabase, in a file on the server that lasts until it restarts.', from: ['src/core/share/crypto.ts', 'src/core/v2/share/client.ts', 'server/share.ts', 'server/index.ts'] },
      { text: 'A share link lasts one day at most. Turning it off deletes it at once. A link that opens only once loses its passport when it is opened. An expired link no longer opens. It is deleted from the store within about a minute by the reminder sender (below), or otherwise with the next share request.', from: ['server/share.ts', 'server/localShareStore.ts', 'server/pushRun.ts'] },
      { text: 'An Ask question about the records, only after you have seen what will be sent and tapped Send. The device chooses which of this person’s records go, only those the question needs, and replaces the names (doctors’ too) and other details it knows with placeholders first. The server passes it to the model and keeps nothing.', from: ['src/contract/askMask.ts', 'src/ui/screens/ask/CloudPreview.tsx', 'server/ask.ts'] },
      { text: 'A photo for cloud reading, when the server has it turned on and you choose it. You crop it and cover the name, phone number and address first. Nothing is stored and request bodies are never logged.', from: ['server/extract.ts', 'server/readHandwriting.ts'] },
      { text: 'To keep within its free limits, the server counts AI and share requests by connection address and by browser, per hour and per day. Both are stored only as keyed hashes (HMAC-SHA-256), in Supabase, and deleted after two days. A cookie, cv_ai_limit, holds a random number for the count by browser, for two days.', from: ['server/usage.ts', 'server/index.ts'] },
      { text: 'When AI needs a sign-in code, a sign-in cookie lasts 12 hours.', from: ['server/aiAccess.ts'] },
      { text: 'Dose reminders by push, only when you turn them on in Settings: this device’s push subscription (the address of its browser’s push service, and two keys), its time zone, and the reminder times (which meal times, at what time, on which weekdays), with, for today, the times already logged. They are kept in Supabase under a hash of a random device id. Never a name, a medicine, a record or a profile.', from: ['src/ui/lib/push.ts', 'server/push.ts', 'server/schema.sql'] },
      { text: 'Every reminder says only “A dose is due. Open CareVault to see which.” Logging the doses of a time cancels its reminder, and a time is never sent twice.', from: ['server/pushSend.ts', 'public/push-sw.js', 'server/push.ts'] },
      { text: 'A reminder can come late, or not at all: when the phone is saving battery, has no connection, or the push service or CareVault’s server is down. Do not rely on it alone.', from: ['src/ui/lib/push.ts', 'server/push.ts'] },
    ],
  },
  {
    id: 'modal',
    title: 'What goes to Modal',
    facts: [
      { text: 'The private model that answers Ask runs on CareVault’s own Modal account, with a second copy on another account for when the first fails. It gets only what the server passes on: the masked question and the chosen records. Request logging is off and nothing is written to disk.', from: ['server/askModel.ts', 'deploy/modal/ask_qwen.py'] },
      { text: 'The handwriting reader, when cloud reading is on, runs on Modal too. It gets the covered photo; requests are not logged and nothing is kept.', from: ['server/readHandwriting.ts', 'deploy/modal/read_vision.py'] },
      { text: 'The reminder sender runs on Modal once a minute. It reads the reminder devices from Supabase, sends each reminder that is due, deletes expired share links, and prints counts only.', from: ['deploy/modal/push_cron.py', 'server/pushRun.ts'] },
      { text: 'A copy of the app hosted on Modal itself keeps its encrypted share links in a Modal volume, with the same one-day limit.', from: ['deploy/modal/web.py', 'server/localShareStore.ts'] },
    ],
  },
  {
    id: 'push',
    title: 'What goes to your browser’s push service',
    facts: [
      { text: 'Only with dose reminders on: the reminder, encrypted for your browser, through the push service your browser uses (Google for Chrome and Android, Mozilla for Firefox, Apple for Safari, Microsoft for Edge). It sees that a message was sent to this browser, and when, but not its words.', from: ['server/pushSend.ts', 'server/push.ts'] },
    ],
  },
  {
    id: 'huggingface',
    title: 'What goes to Hugging Face',
    facts: [
      { text: 'Nothing of yours. If you turn on the assistant on this device, about 1 GB of public model files is downloaded once from Hugging Face (and its program from GitHub) and kept in this browser. The page may fetch only those files there.', from: ['src/ui/screens/settings/OnDeviceModelSection.tsx', 'server/index.ts'] },
    ],
  },
  {
    id: 'gemini',
    title: 'What goes to Google Gemini',
    facts: [
      { text: 'A general health question, not about anyone’s records, when the server has Gemini set up: the question only, with the names the device knows masked, and no records.', from: ['src/contract/askMask.ts', 'server/ask.ts'] },
    ],
  },
  {
    id: 'delete',
    title: 'How to delete it',
    facts: [
      { text: 'On this device: Settings, “Delete from this device”, for one person or everything. It turns the share links off first, and also removes the readings and handover notes.', from: ['src/ui/screens/settings/DeviceSection.tsx', 'src/ui/features/forget.ts'] },
      { text: 'A share link: turn it off in the passport’s share list, and it is deleted from the server at once. Otherwise it deletes itself within a day.', from: ['server/share.ts', 'src/ui/screens/passport/shareLinks.ts'] },
      { text: 'Dose reminders: turn them off in Settings, or delete everything, and the server’s copy is deleted at once; when this device is offline, the next time CareVault opens. A device unused for 60 days, or whose push subscription has ended, is deleted on its own, and the times sent or logged after three days.', from: ['src/ui/lib/push.ts', 'src/ui/screens/settings/DoseRemindersSection.tsx', 'server/push.ts'] },
      { text: 'Ask questions and cloud reading: CareVault’s server and models keep nothing, so there is nothing to delete.', from: ['server/ask.ts', 'server/extract.ts'] },
      { text: 'The request counts delete themselves after two days. The cookie goes when you clear this site’s cookies.', from: ['server/usage.ts'] },
      { text: 'The privacy activity list: Settings, Privacy activity, Clear. The model on this device: Settings, “Remove the downloaded model”.', from: ['src/ui/screens/PrivacyActivityScreen.tsx', 'src/ui/screens/settings/OnDeviceModelSection.tsx'] },
    ],
  },
];

/** What the code cannot show: said plainly, not promised. */
export const NOT_CONFIRMED: readonly string[] = [
  'Render, Supabase, Modal, Hugging Face and GitHub keep their own logs of requests (for example the connection address and the time). How long is set by them, not by CareVault’s code.',
  'What Google, Mozilla, Apple or Microsoft keep about a push message they carried (for example when, and to which browser) is set by them.',
  'Whether Supabase’s own backups keep a deleted share link (still encrypted) for a time.',
  'What Google keeps of a question sent to Gemini, and whether it uses it, is set by Google’s terms for the server’s API key, not by CareVault’s code.',
  'Which of these the server you use has turned on (cloud reading, Gemini, the backup model) depends on its settings. The app says where a question goes before it is sent.',
];
