// db.js — tiny JSON-file persistence layer.
// Not a real database. Good enough for a demo; swap for Postgres/SQLite in production.

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const META_FILE = path.join(DATA_DIR, 'meta.json');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');
const TX_FILE = path.join(DATA_DIR, 'transactions.json');

function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(META_FILE)) writeJSON(META_FILE, { nextAccNo: 1001 });
  if (!fs.existsSync(ACCOUNTS_FILE)) writeJSON(ACCOUNTS_FILE, []);
  if (!fs.existsSync(TX_FILE)) writeJSON(TX_FILE, []);
}

function readJSON(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function writeJSON(file, data) {
  // write-then-rename keeps a crash from corrupting the file mid-write
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

ensureStore();

// ---------- Accounts ----------

function getAccounts() {
  return readJSON(ACCOUNTS_FILE);
}

function saveAccounts(accounts) {
  writeJSON(ACCOUNTS_FILE, accounts);
}

function findByAccNo(accNo) {
  return getAccounts().find((a) => a.accNo === accNo);
}

function nextAccNo() {
  const meta = readJSON(META_FILE);
  const n = meta.nextAccNo;
  meta.nextAccNo = n + 1;
  writeJSON(META_FILE, meta); // account numbers are never reused, even after deletion
  return n;
}

// ---------- Transactions (the ledger) ----------

function getTransactions(accNo) {
  const all = readJSON(TX_FILE);
  return accNo ? all.filter((t) => t.accNo === accNo) : all;
}

function appendTransaction(tx) {
  const all = readJSON(TX_FILE);
  all.push(tx);
  writeJSON(TX_FILE, all);
}

module.exports = {
  getAccounts,
  saveAccounts,
  findByAccNo,
  nextAccNo,
  getTransactions,
  appendTransaction,
};
