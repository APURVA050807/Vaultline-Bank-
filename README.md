# Vaultline — Bank Account Management System

A full-stack rewrite of a console-based bank account manager: Node/Express
API backend, hashed PINs, an append-only transaction ledger, and a
custom-designed web frontend (vault door + passbook-ledger visual identity,
no UI framework).

## Why this exists

The original version was a single C file using `fread`/`fwrite` on a binary
struct, storing PINs as plain integers. This rewrite keeps the same core
domain (accounts, deposits, withdrawals, transfers, balances) but fixes the
issues that matter for a real system and gives it an interface worth
showing.

## What changed from the original, and why

| Issue in the original | Fix here |
|---|---|
| PINs stored as plain integers | PINs hashed with bcrypt before storage |
| Balances as `double` (float drift) | Balances stored as integer paise |
| Account numbers reused after deletion | A separate monotonic counter (`meta.json`) means a retired account number is never reissued |
| No transaction history | Every deposit/withdrawal/transfer is an immutable ledger entry, used to render account history |
| Raw struct written to disk (not portable, no error checking) | JSON storage with write-then-rename to avoid partial writes, every read failure caught |
| Everything in one file | Routes / data access / frontend are separated |
| Console-only interface | REST API + browser frontend |

## What this is *not*

This is a demonstration project, not production banking software:

- **No real database** — `server/db.js` reads/writes JSON files. Fine for a
  demo, not for concurrent multi-user load. Swapping in SQLite/Postgres
  means replacing this one file; the routes don't need to change.
- **Sessions are in-memory** — restarting the server logs everyone out.
  A real app would use signed cookies or JWTs with expiry.
- **Admin key is a hardcoded demo password** (`admin123`, override with the
  `ADMIN_KEY` environment variable) — a real staff-facing view needs its own
  authenticated accounts, not a shared secret.
- **No HTTPS/TLS setup** — assumed to run behind a reverse proxy in any real
  deployment.

Be ready to name these tradeoffs out loud if asked — that's a stronger
answer than pretending the demo is production-grade.

## Project structure

```
bank-app/
  server/
    index.js       — Express app, all routes
    db.js           — JSON file persistence
  public/
    index.html      — markup for auth + dashboard
    styles.css       — visual design (vault door, passbook ledger)
    app.js            — frontend logic, no framework, no build step
  data/              — created on first run (accounts.json, transactions.json, meta.json)
  package.json
```

## Running it

```bash
npm install
npm start
```

Then open **http://localhost:3000**.

- "Start a new account" creates an account number, set a 4–6 digit PIN.
- "Open my account" logs in with that account number + PIN.
- The "Staff ledger view" link on the login screen is a read-only admin
  view, gated by the demo admin key above.

## API summary

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/accounts` | — | Create account |
| POST | `/api/login` | — | Log in, returns a token |
| POST | `/api/logout` | token | Invalidate the session |
| GET | `/api/me` | token | Current account details |
| GET | `/api/me/transactions` | token | Full ledger for this account |
| PATCH | `/api/me/name` | token | Rename account holder |
| POST | `/api/me/deposit` | token | Deposit funds |
| POST | `/api/me/withdraw` | token | Withdraw funds |
| POST | `/api/me/transfer` | token | Transfer to another account number |
| DELETE | `/api/me` | token + PIN | Close account (number retired permanently) |
| POST | `/api/admin/accounts` | admin key | List all accounts + transactions |

## Design notes

The visual identity is built around the literal subject — a vault and a
passbook — rather than a generic dashboard look:

- **PIN entry is a dial**, not a plain password field — digits arranged in
  a keypad circle, dots filling in as you type, matching the "combination
  lock" idea.
- **Successful login splits the vault door open** into the dashboard.
- **The ledger view uses tabular monospace figures** with separate debit
  and credit columns, the way a real passbook is laid out, instead of a
  single signed "amount" column.
- Palette: deep navy vault panels, brass accents, parchment ledger
  background, forest green for credits, rust for debits.
