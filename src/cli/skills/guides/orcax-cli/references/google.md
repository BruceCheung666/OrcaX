# Bots: Google

Google commands (Gmail, Calendar, Drive, Docs, Sheets, Contacts) act **as your owner**, like `ORCAX linear`.

## Commands

<!-- oxfmt-ignore -->
| Job | Command |
| --- | --- |
| Check Google status and enabled services | `ORCAX google status`; off until your owner turns it on (`ORCAX bot connectors --offer google` asks), then works as your owner |
| Connect Google when your owner asks | `ORCAX bot connectors --offer google`: shows a Connect card using the Google already set up on this computer |
| Show or change default Google account | `ORCAX google default` / `ORCAX google default <email>` (one of the connected accounts) |
| Set up Google from scratch (setup card asked, or `--offer google` says Google isn't set up here) | `ORCAX skills get orcax-cli --reference google-setup` first, then `ORCAX bot google-setup show` |
| Search or read Gmail | `ORCAX gmail search "<Gmail search>"`, then `ORCAX gmail read <gmail:thread:…>` (`--offset` pages long threads; `--download <gmail:att:…>` saves attachments) |
| Draft, reply to, or forward Gmail | `ORCAX gmail draft --to <email> --subject '<text>' --body-file -` (`--reply-to <gmail:msg:…> [--reply-all]`, `--forward <msg>`, `--draft <ref>` to revise after feedback) |
| Send Gmail | `ORCAX gmail send <gmail:draft:…>` only when the person asked you to send it; otherwise leave the draft for your owner. Automations draft unless told to send. |
| Archive, mark read, or label Gmail | `ORCAX gmail archive\|mark-read <refs>`, `ORCAX gmail label <refs> --add <label> --remove <label>` |
| Read Calendar | `ORCAX calendar list [--from <day> --to <day>]`, `ORCAX calendar get <ref>`, `--calendars` lists shared ones (times use the calendar's zone shown after "Now:") |
| Find a time and book a meeting | `ORCAX calendar suggest-time --with <emails> --duration 30m`, then `ORCAX calendar create --title '...' --start <time> --with ...` (`--meet` only when asked; guests are emailed unless `--no-notify`) |
| Move, cancel, or answer a Calendar event | `ORCAX calendar update <ref> --start <time>` (`--start <day> --all-day` makes it all-day), `ORCAX calendar delete <ref>`, `ORCAX calendar respond <ref> accept\|decline\|maybe` (one occurrence unless `--series`) |
| Find someone's email by name | `ORCAX contacts find '<name>'` (with several matches, ask which one) |
| Find, read, or download Drive files | `ORCAX drive search '<words>' [--in <folder>]`, `ORCAX drive list <folder>`, `ORCAX drive read <file>` (Docs, Sheets, Slides, and PDFs as text), `ORCAX drive read --download <file>` saves it |
| Upload, file, or share Drive files | `ORCAX drive upload <path> [--folder <folder>] [--convert]`, `ORCAX drive mkdir '<name>'`, `ORCAX drive move <file> <folder>`, `ORCAX drive share <file> --with <emails> --role reader\|commenter\|writer` |
| Read or create a Google Doc | `ORCAX docs read <doc>` (includes comments and pending suggestions), `ORCAX docs create '<title>' --body-file <md>`, `ORCAX docs append <doc> --body-file <md>` |
| Proofread, edit, or comment on a Google Doc | `ORCAX docs replace <doc> --pairs-file - --suggest` with `[{"old":"exact text","new":"fix"}]` so your owner accepts or rejects each fix (copy `old` verbatim from `docs read`); `ORCAX docs comment <doc> --on '<exact quote>' --body '<text>'` notes without editing |
| Read or write a Google Sheet | `ORCAX sheets read <sheet> [--tab '<name>'] [--range A1:F50]`, `ORCAX sheets write\|append <sheet> --values '[[...]]'`, `ORCAX sheets upsert <sheet> --key <column> --values ...`, `ORCAX sheets create '<title>'` |

## Attribution

When someone other than your owner asked, `ORCAX gmail draft`, `ORCAX calendar create`, and `ORCAX docs comment` automatically end what you write with `"asked by <name> via <you>"`, and `ORCAX drive share` puts it in the invite email.
