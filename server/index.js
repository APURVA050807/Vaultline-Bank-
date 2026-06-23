const express = require('express');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = process.env.PORT || 3000;

// Demo-only admin password. In a real system this would be a proper
// authenticated staff account, not a shared secret in the source.
const ADMIN_KEY = process.env.ADMIN_KEY || 'admin123';

app.use(express.json());
app.use(express.static(path.join(__dirname, '..', 'public')));

// In-memory session map: token -> accNo. Lost on server restart by design —
// this is a demo auth layer, not a production session store.
const sessions = new Map();

function issueToken(accNo) {
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, accNo);
  return token;
}

function requireAuth(req, res, next) {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  const accNo = sessions.get(token);
  if (!accNo) return res.status(401).json({ error: 'Not signed in. Please log in again.' });
  req.accNo = accNo;
  next();
}

function publicAccount(a) {
  const { pinHash, ...rest } = a;
  return rest;
}

function rupees(paise) {
  return Math.round(paise) / 100;
}

const PIN_RE = /^[0-9]{4,6}$/;

// ---------- Account creation ----------

app.post('/api/accounts', (req, res) => {
  const { name, pin, initialDeposit } = req.body || {};

  if (typeof name !== 'string' || name.trim().length < 2) {
    return res.status(400).json({ error: 'Enter a name with at least 2 characters.' });
  }
  if (typeof pin !== 'string' || !PIN_RE.test(pin)) {
    return res.status(400).json({ error: 'PIN must be 4 to 6 digits.' });
  }
  const deposit = Number(initialDeposit);
  if (!Number.isFinite(deposit) || deposit < 0) {
    return res.status(400).json({ error: 'Initial deposit cannot be negative.' });
  }

  const accNo = db.nextAccNo();
  const account = {
    accNo,
    name: name.trim(),
    balance: Math.round(deposit * 100), // stored in paise to avoid float drift
    pinHash: bcrypt.hashSync(pin, 10),
    createdAt: new Date().toISOString(),
  };

  const accounts = db.getAccounts();
  accounts.push(account);
  db.saveAccounts(accounts);

  if (account.balance > 0) {
    db.appendTransaction({
      id: crypto.randomUUID(),
      accNo,
      type: 'OPENING_DEPOSIT',
      amount: account.balance,
      balanceAfter: account.balance,
      timestamp: account.createdAt,
    });
  }

  const token = issueToken(accNo);
  res.status(201).json({ account: publicAccount(account), token });
});

// ---------- Login ----------

app.post('/api/login', (req, res) => {
  const { accNo, pin } = req.body || {};
  const account = db.findByAccNo(Number(accNo));

  // Same error for "no such account" and "wrong pin" — don't help an
  // attacker enumerate valid account numbers.
  if (!account || !bcrypt.compareSync(String(pin || ''), account.pinHash)) {
    return res.status(401).json({ error: 'Account number or PIN is incorrect.' });
  }

  const token = issueToken(account.accNo);
  res.json({ account: publicAccount(account), token });
});

app.post('/api/logout', requireAuth, (req, res) => {
  const token = (req.headers.authorization || '').replace('Bearer ', '');
  sessions.delete(token);
  res.json({ ok: true });
});

// ---------- Authenticated account routes ----------

app.get('/api/me', requireAuth, (req, res) => {
  const account = db.findByAccNo(req.accNo);
  if (!account) return res.status(404).json({ error: 'Account no longer exists.' });
  res.json({ account: publicAccount(account) });
});

app.get('/api/me/transactions', requireAuth, (req, res) => {
  const txs = db.getTransactions(req.accNo).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  res.json({ transactions: txs });
});

app.patch('/api/me/name', requireAuth, (req, res) => {
  const { name } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2) {
    return res.status(400).json({ error: 'Enter a name with at least 2 characters.' });
  }
  const accounts = db.getAccounts();
  const account = accounts.find((a) => a.accNo === req.accNo);
  account.name = name.trim();
  db.saveAccounts(accounts);
  res.json({ account: publicAccount(account) });
});

app.post('/api/me/deposit', requireAuth, (req, res) => {
  const amount = Math.round(Number(req.body?.amount) * 100);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Enter an amount greater than zero.' });
  }

  const accounts = db.getAccounts();
  const account = accounts.find((a) => a.accNo === req.accNo);
  account.balance += amount;
  db.saveAccounts(accounts);

  db.appendTransaction({
    id: crypto.randomUUID(),
    accNo: req.accNo,
    type: 'DEPOSIT',
    amount,
    balanceAfter: account.balance,
    timestamp: new Date().toISOString(),
  });

  res.json({ account: publicAccount(account) });
});

app.post('/api/me/withdraw', requireAuth, (req, res) => {
  const amount = Math.round(Number(req.body?.amount) * 100);
  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Enter an amount greater than zero.' });
  }

  const accounts = db.getAccounts();
  const account = accounts.find((a) => a.accNo === req.accNo);

  if (amount > account.balance) {
    return res.status(400).json({ error: 'Insufficient balance for this withdrawal.' });
  }

  account.balance -= amount;
  db.saveAccounts(accounts);

  db.appendTransaction({
    id: crypto.randomUUID(),
    accNo: req.accNo,
    type: 'WITHDRAWAL',
    amount: -amount,
    balanceAfter: account.balance,
    timestamp: new Date().toISOString(),
  });

  res.json({ account: publicAccount(account) });
});

app.post('/api/me/transfer', requireAuth, (req, res) => {
  const toAccNo = Number(req.body?.toAccNo);
  const amount = Math.round(Number(req.body?.amount) * 100);

  if (!Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Enter an amount greater than zero.' });
  }
  if (toAccNo === req.accNo) {
    return res.status(400).json({ error: "You can't transfer to your own account." });
  }

  const accounts = db.getAccounts();
  const from = accounts.find((a) => a.accNo === req.accNo);
  const to = accounts.find((a) => a.accNo === toAccNo);

  if (!to) return res.status(404).json({ error: 'Destination account number not found.' });
  if (amount > from.balance) return res.status(400).json({ error: 'Insufficient balance for this transfer.' });

  from.balance -= amount;
  to.balance += amount;
  db.saveAccounts(accounts);

  const ts = new Date().toISOString();
  db.appendTransaction({
    id: crypto.randomUUID(), accNo: from.accNo, type: 'TRANSFER_OUT',
    amount: -amount, balanceAfter: from.balance, timestamp: ts, counterparty: to.accNo,
  });
  db.appendTransaction({
    id: crypto.randomUUID(), accNo: to.accNo, type: 'TRANSFER_IN',
    amount, balanceAfter: to.balance, timestamp: ts, counterparty: from.accNo,
  });

  res.json({ account: publicAccount(from) });
});

app.patch('/api/me/pin', requireAuth, (req, res) => {
  const { currentPin, newPin } = req.body || {};
  const accounts = db.getAccounts();
  const account = accounts.find((a) => a.accNo === req.accNo);

  if (!bcrypt.compareSync(String(currentPin || ''), account.pinHash)) {
    return res.status(401).json({ error: 'Current PIN is incorrect.' });
  }
  if (typeof newPin !== 'string' || !PIN_RE.test(newPin)) {
    return res.status(400).json({ error: 'New PIN must be 4 to 6 digits.' });
  }
  if (newPin === currentPin) {
    return res.status(400).json({ error: 'New PIN must be different from the current one.' });
  }

  account.pinHash = bcrypt.hashSync(newPin, 10);
  db.saveAccounts(accounts);
  res.json({ ok: true });
});

app.delete('/api/me', requireAuth, (req, res) => {
  const { pin } = req.body || {};
  const accounts = db.getAccounts();
  const account = accounts.find((a) => a.accNo === req.accNo);

  if (!bcrypt.compareSync(String(pin || ''), account.pinHash)) {
    return res.status(401).json({ error: 'PIN is incorrect.' });
  }

  db.saveAccounts(accounts.filter((a) => a.accNo !== req.accNo));
  // Account number is never reissued — db.nextAccNo() keeps incrementing
  // from a separate counter, so this account number is retired for good.

  res.json({ ok: true });
});

// ---------- Admin (read-only, demo purposes) ----------

app.post('/api/admin/accounts', (req, res) => {
  if (req.body?.key !== ADMIN_KEY) {
    return res.status(401).json({ error: 'Incorrect admin key.' });
  }
  const accounts = db.getAccounts().map(publicAccount);
  const transactions = db.getTransactions();
  res.json({ accounts, transactions });
});

app.listen(PORT, () => {
  console.log(`Vaultline running at http://localhost:${PORT}`);
});
