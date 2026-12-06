# Firebase deployment checklist

**Do not merge into main until a preview deployment passes the acceptance checklist.** The old D1 site remains available. Use a separate Firebase project for testing and do not allow writes to both databases during production cutover.

## 1. Firebase console
- Create a Firebase project and register a Web app.
- Enable Authentication: Email/password and Google providers.
- Add your Cloudflare preview and eventual production hostnames under Authentication > Settings > Authorized domains.
- Create a Cloud Firestore database in production (locked) mode.
- Deploy the repository's firestore.rules and firestore.indexes.json using the Firebase CLI with the explicit project selected. Review the rules before deploying:
  `npx firebase-tools deploy --only firestore --project YOUR_PROJECT_ID`
- Never enable unrestricted test-mode access.

## 2. Cloudflare Pages preview
Build command: `npm run build`, output: `dist`, Node version: 22. Use the feature branch as a preview deployment.
Set the public build variable VITE_FIREBASE_CONFIG to the JSON object from your Firebase Web app configuration. Include apiKey, authDomain, projectId and appId. The browser configuration is not an admin credential.
Set runtime variables FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY to the same project's ID and Web API key.
Set runtime secret FIREBASE_SERVICE_ACCOUNT_JSON to the JSON for a dedicated service account authorized to access Firestore. Follow your project's IAM policies, grant only required privileges (Datastore User for runtime access), and rotate the key if exposed. Never put a service account key in GitHub, client code, or a VITE variable.
Redeploy preview after saving configuration. Verify both build and Pages Functions deployment.

## 3. Existing data migration
If you have no existing D1 data, skip this step. Otherwise make an offline backup of the old database:
`npx wrangler d1 export cricket --remote --output=./migration-backup/legacy.backup.sql`
Use your actual D1 database name and create the local backup directory first. This SQL export contains sensitive user data. Do not upload it or share it.
Run locally with Node 22.13 or later:
`node scripts/migrate-d1.mjs ./migration-backup/legacy.backup.sql`
This dry run validates source relationships and reports counts without writing to Firebase.
For the actual migration, stop old-site writes and obtain a fresh backup. Install the local migration dependencies using `npm install --prefix scripts`. Use a separate appropriately authorized migration service account with Auth administration and Firestore data permissions. Set GOOGLE_APPLICATION_CREDENTIALS to its private JSON file locally, then:
`node scripts/migrate-d1.mjs ./migration-backup/legacy.backup.sql --apply YOUR_PROJECT_ID`
The importer checks for conflicting accounts and documents before writing, creates missing records, and verifies copied records. It is not a cross-service atomic transaction: if interrupted, rerun against the same unchanged export before allowing users to edit migrated data.
Passwords, sessions, and old invitations are deliberately not imported. Existing users reset their password and verify email. Owners must link existing player profiles using verified email invitations. Legacy viewer roles remain viewers until promoted by the owner. Old matches appear as historical records, not fabricated scorecards.
Keep the original D1 backup and deployment until migration is confirmed; rollback after new writes requires reconciling those writes.

## 4. Mandatory acceptance checks
- Register, verify email, sign in, sign out, reset password, Google sign-in.
- Invite a player by email, verify a different email cannot accept the invitation.
- Confirm teams and toss; player starts a match and automatically becomes umpire.
- On two separate devices, score several balls and observe the live score.
- Turn off internet, score balls, reload the app and reconnect. Verify no lost or duplicate deliveries.
- Attempt transfer while pending offline events exist: must be blocked.
- Transfer after synchronization; old account and old device must be rejected by the server.
- Lock innings and verify target, batting/bowling totals and immutable previous innings.
- Complete chase and verify result, career statistics, award and sharing.
- Verify unrelated accounts cannot read private records or write scores directly.
- Test on real Android, iPhone, and desktop browsers. Web Locks and Wake Lock support vary; unsupported scoring devices are blocked rather than risking concurrent edits.
- Check score recovery after an interrupted transfer or failed response; do not delete unsynchronized local journals.

Only merge after these checks pass, configure production separately, and verify the deployed site. Live Firebase integration has not been certified merely by passing pure scoring tests.
