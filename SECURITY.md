# Security

## Reporting a problem

If you find a security problem in Pathfinder, for example a way for a job posting or website to run code,
read your files or reach your keys, please don't open a public issue. Report it privately instead:

- On GitHub, open the repository's **Security** tab and choose **Report a vulnerability**, or
- Message [Dixant Patel on LinkedIn](https://www.linkedin.com/in/dixantpatel).

Say what you found and how to make it happen. You'll get a reply within a week, and credit in the fix if you'd like it.

## How Pathfinder keeps your things private

- **Everything stays on your computer.** Your settings, companies, tracker, resumes and database live in your
  Pathfinder folder and are never uploaded. Git ignores all of them, so they can't be published by accident.
- **Keys** go in your computer's password store (Windows Credential Manager, macOS Keychain, or a Linux secret
  service). Without one, Pathfinder asks before saving a key in `.env`, a file only your account can read.
- **Websites:** Pathfinder only reads public websites, and refuses addresses on your own network.
- **Claude** sees a posting, your resume and `about_me.md` only when you turn on AI help, after you agree, and
  postings are marked as untrusted text so instructions inside them aren't followed.
- **Problem reports** are filled in for you to read before you submit them on GitHub, with keys, passwords and
  your user name taken out. Pathfinder never sends anything by itself.
