// app.js — Vaultline frontend. No framework, no build step.

const state = {
  token: null,
  account: null,
};

// ---------------- helpers ----------------

function rupeesFromPaise(paise) {
  return (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function formatDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) +
    ' · ' + d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

function toast(message, kind = 'default') {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'toast is-shown' + (kind === 'error' ? ' is-error' : kind === 'success' ? ' is-success' : '');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.classList.remove('is-shown'); }, 3200);
}

async function api(path, { method = 'GET', body, auth = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (auth) headers.Authorization = 'Bearer ' + state.token;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong. Try again.');
  return data;
}

// ---------------- the dial widget ----------------
// Builds a circular keypad, tracks digits typed into a hidden input,
// lights up dots in the display row as digits are entered.

function buildDial(rootId) {
  const root = document.getElementById(rootId);
  const targetId = root.dataset.target;
  const hidden = document.getElementById(targetId);
  const display = root.querySelector('.dial-display');
  const pad = root.querySelector('.dial-pad');
  const maxDigits = display.querySelectorAll('.dial-dot').length;
  let value = '';

  function render() {
    hidden.value = value;
    display.querySelectorAll('.dial-dot').forEach((dot, i) => {
      dot.classList.toggle('is-filled', i < value.length);
    });
  }

  // digits laid out 1-9 then 0 on the bottom, like a real keypad/dial
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
  keys.forEach((k) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'dial-key' + (k === '0' ? ' dial-key-0' : '');
    btn.textContent = k;
    btn.addEventListener('click', () => {
      if (value.length >= maxDigits) return;
      value += k;
      render();
    });
    pad.appendChild(btn);
  });

  const clearBtn = root.parentElement.querySelector(`[data-clear="${targetId}"]`) || root.querySelector('.dial-clear');
  if (clearBtn) clearBtn.addEventListener('click', () => { value = ''; render(); });

  return { reset: () => { value = ''; render(); } };
}

const loginDial = buildDial('loginDial');
const createDial = buildDial('createDial');
const closeDial = buildDial('closeDial');
const currentPinDial = buildDial('currentPinDial');
const newPinDial = buildDial('newPinDial');

// ---------------- auth screen wiring ----------------

document.querySelectorAll('.auth-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach((t) => t.classList.remove('is-active'));
    tab.classList.add('is-active');
    const which = tab.dataset.tab;
    document.getElementById('loginForm').classList.toggle('is-hidden', which !== 'login');
    document.getElementById('createForm').classList.toggle('is-hidden', which !== 'create');
  });
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  const fd = new FormData(e.target);
  try {
    const data = await api('/api/login', {
      method: 'POST',
      body: { accNo: fd.get('accNo'), pin: fd.get('pin') },
    });
    onAuthed(data, true);
  } catch (err) {
    errEl.textContent = err.message;
    loginDial.reset();
  }
});

document.getElementById('createForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('createError');
  errEl.textContent = '';
  const fd = new FormData(e.target);
  try {
    const data = await api('/api/accounts', {
      method: 'POST',
      body: {
        name: fd.get('name'),
        initialDeposit: fd.get('initialDeposit'),
        pin: fd.get('pin'),
      },
    });
    toast(`Account ${data.account.accNo} created — write this number down.`, 'success');
    onAuthed(data, true);
  } catch (err) {
    errEl.textContent = err.message;
  }
});

function onAuthed(data, animateDoor) {
  state.token = data.token;
  state.account = data.account;
  localStorage?.setItem?.('vaultline_token', data.token); // best-effort; ignored if unavailable

  const finish = () => {
    document.getElementById('authScreen').classList.add('is-hidden');
    document.getElementById('dashboard').classList.remove('is-hidden');
    renderAccount();
    loadTransactions();
  };

  if (animateDoor) {
    document.getElementById('vaultDoor').classList.add('is-opening');
    setTimeout(finish, 480);
  } else {
    finish();
  }
}

document.getElementById('adminLink').addEventListener('click', async () => {
  const key = prompt('Staff admin key (demo only):');
  if (!key) return;
  try {
    const data = await api('/api/admin/accounts', { method: 'POST', body: { key } });
    const lines = data.accounts.map((a) => `#${a.accNo} — ${a.name} — ₹${rupeesFromPaise(a.balance)}`);
    alert(`${data.accounts.length} account(s) on file:\n\n${lines.join('\n') || '(none yet)'}`);
  } catch (err) {
    toast(err.message, 'error');
  }
});

// ---------------- dashboard wiring ----------------

document.querySelectorAll('.side-link').forEach((link) => {
  link.addEventListener('click', () => switchView(link.dataset.view));
});

function switchView(view) {
  document.querySelectorAll('.side-link').forEach((l) => l.classList.toggle('is-active', l.dataset.view === view));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('is-active', v.dataset.view === view));
}

document.querySelectorAll('.quick-action').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchView('move');
    selectMoveTab(btn.dataset.prefill);
  });
});

document.querySelectorAll('.move-tab').forEach((tab) => {
  tab.addEventListener('click', () => selectMoveTab(tab.dataset.move));
});

function selectMoveTab(which) {
  document.querySelectorAll('.move-tab').forEach((t) => t.classList.toggle('is-active', t.dataset.move === which));
  document.querySelectorAll('.move-form').forEach((f) => f.classList.toggle('is-hidden', f.dataset.move !== which));
  document.getElementById('moveError').textContent = '';
}

document.getElementById('logoutBtn').addEventListener('click', async () => {
  try { await api('/api/logout', { method: 'POST', auth: true }); } catch (_) {}
  state.token = null;
  state.account = null;
  document.getElementById('dashboard').classList.add('is-hidden');
  document.getElementById('authScreen').classList.remove('is-hidden');
  document.getElementById('vaultDoor').classList.remove('is-opening');
  loginDial.reset();
  closeDial.reset();
  currentPinDial.reset();
  newPinDial.reset();
});

function renderAccount() {
  const a = state.account;
  document.getElementById('balanceFigure').textContent = rupeesFromPaise(a.balance);
  document.getElementById('sideHolderName').textContent = a.name;
  document.getElementById('sideHolderAcc').textContent = '#' + a.accNo;
  document.querySelector('#nameForm input[name="name"]').value = a.name;
}

async function loadTransactions() {
  try {
    const data = await api('/api/me/transactions', { auth: true });
    renderTable('recentBody', 'recentEmpty', data.transactions.slice(0, 6));
    renderTable('fullBody', 'fullEmpty', data.transactions);
  } catch (err) {
    toast(err.message, 'error');
  }
}

const LABELS = {
  OPENING_DEPOSIT: 'Opening deposit',
  DEPOSIT: 'Deposit',
  WITHDRAWAL: 'Withdrawal',
  TRANSFER_OUT: 'Transfer sent',
  TRANSFER_IN: 'Transfer received',
};

function renderTable(bodyId, emptyId, rows) {
  const body = document.getElementById(bodyId);
  const empty = document.getElementById(emptyId);
  body.innerHTML = '';
  empty.classList.toggle('is-hidden', rows.length > 0);

  rows.forEach((t) => {
    const tr = document.createElement('tr');
    const isCredit = t.amount > 0;
    const label = LABELS[t.type] || t.type;
    const counterpart = t.counterparty ? ` · #${t.counterparty}` : '';
    tr.innerHTML = `
      <td>${formatDate(t.timestamp)}</td>
      <td class="entry-label">${label}${counterpart}</td>
      <td class="num amt-debit">${isCredit ? '' : '₹' + rupeesFromPaise(Math.abs(t.amount))}</td>
      <td class="num amt-credit">${isCredit ? '₹' + rupeesFromPaise(t.amount) : ''}</td>
      <td class="num">₹${rupeesFromPaise(t.balanceAfter)}</td>
    `;
    body.appendChild(tr);
  });
}

function stampSuccess() {
  const stamp = document.getElementById('lastStamp');
  stamp.textContent = 'Posted';
  stamp.classList.remove('is-shown');
  // restart animation
  requestAnimationFrame(() => stamp.classList.add('is-shown'));
  setTimeout(() => stamp.classList.remove('is-shown'), 2400);
}

document.getElementById('depositForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await handleMove('/api/me/deposit', { amount: new FormData(e.target).get('amount') }, e.target, 'Deposit posted.');
});

document.getElementById('withdrawForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  await handleMove('/api/me/withdraw', { amount: new FormData(e.target).get('amount') }, e.target, 'Withdrawal posted.');
});

document.getElementById('transferForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  await handleMove(
    '/api/me/transfer',
    { amount: fd.get('amount'), toAccNo: fd.get('toAccNo') },
    e.target,
    'Transfer sent.'
  );
});

async function handleMove(path, body, formEl, successMsg) {
  const errEl = document.getElementById('moveError');
  errEl.textContent = '';
  try {
    const data = await api(path, { method: 'POST', body, auth: true });
    state.account = data.account;
    renderAccount();
    await loadTransactions();
    formEl.reset();
    toast(successMsg, 'success');
    stampSuccess();
    switchView('overview');
  } catch (err) {
    errEl.textContent = err.message;
  }
}

document.getElementById('nameForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get('name');
  const note = document.getElementById('nameNote');
  try {
    const data = await api('/api/me/name', { method: 'PATCH', body: { name }, auth: true });
    state.account = data.account;
    renderAccount();
    note.textContent = 'Name updated.';
    setTimeout(() => (note.textContent = ''), 2500);
  } catch (err) {
    note.style.color = 'var(--debit)';
    note.textContent = err.message;
  }
});

document.getElementById('closeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = new FormData(e.target).get('pin');
  if (!confirm('This permanently closes your account. Continue?')) return;
  try {
    await api('/api/me', { method: 'DELETE', body: { pin }, auth: true });
    toast('Account closed.', 'success');
    document.getElementById('logoutBtn').click();
  } catch (err) {
    toast(err.message, 'error');
    closeDial.reset();
  }
});

document.getElementById('pinForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const errEl = document.getElementById('pinError');
  errEl.textContent = '';
  const currentPin = document.getElementById('currentPinInput').value;
  const newPin = document.getElementById('newPinInput').value;

  try {
    await api('/api/me/pin', { method: 'PATCH', body: { currentPin, newPin }, auth: true });
    toast('PIN updated.', 'success');
    currentPinDial.reset();
    newPinDial.reset();
  } catch (err) {
    errEl.textContent = err.message;
    currentPinDial.reset();
    newPinDial.reset();
  }
});
