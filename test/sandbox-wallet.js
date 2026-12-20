// Injected by `bun run sandbox` only (never part of dist/safe-sync.html): seeds the app's draft
// for the local chains, and adds an EIP-6963 wallet that signs with the local test accounts.
// In the full sandbox (real chain ids) it also hides other wallets: a real wallet would send executions
// to the real networks. The simple sandbox uses local-only chain ids, so real wallets are fine there.
// It behaves like MetaMask where it matters: lowercase accounts, a typed data chainId must match the chain's,
// one confirmation per request (with a short delay), and rejections (code 4001).
;(() => {
  const cfg = window.__SANDBOX__
  if (localStorage.getItem('safesync:sandbox-run') !== cfg.runId) {
    for (const k of Object.keys(localStorage)) if (k.startsWith('safesync:')) localStorage.removeItem(k)
    localStorage.setItem('safesync:draft', JSON.stringify(cfg.draft))
    localStorage.setItem('safesync:sandbox-run', cfg.runId)
  }

  // Delegate typed data has no chain ID and won't request a switch. Start on a real sandbox chain in both modes.
  let chain = Number(Object.keys(cfg.rpcs)[0]), account = cfg.accounts[1].address, rejectNext = false
  const listeners = {}
  const emit = (event, value) => (listeners[event] || []).forEach(f => f(value))
  const fail = (message, code) => Object.assign(new Error(message), { code })
  const confirm = () => new Promise((resolve, reject) => setTimeout(() => {
    if (rejectNext) { rejectNext = false; box.querySelector('input').checked = false; reject(fail('User rejected the request.', 4001)) } else resolve()
  }, cfg.fast ? 0 : 700))
  const rpc = async (method, params) => {
    const res = await fetch(cfg.rpcs[chain], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
    const j = await res.json()
    if (j.error) throw fail(j.error.message, j.error.code)
    return j.result
  }

  const provider = {
    async request({ method, params = [] }) {
      switch (method) {
        case 'eth_requestAccounts': case 'eth_accounts': return [account.toLowerCase()]
        case 'eth_chainId': return '0x' + chain.toString(16)
        case 'wallet_switchEthereumChain': {
          const id = parseInt(params[0].chainId, 16)
          if (!cfg.rpcs[id]) throw fail(`Unrecognized chain ID ${params[0].chainId}`, 4902)
          chain = id; emit('chainChanged', params[0].chainId); return null
        }
        case 'wallet_addEthereumChain': return null
        case 'eth_signTypedData_v4': {
          const data = JSON.parse(params[1])
          // Only a domain with a chain id must match (a Safe service delegate signature has none, to serve every chain).
          if (data.domain.chainId !== undefined && Number(data.domain.chainId) !== chain) throw fail(`Provided chainId "${data.domain.chainId}" must match the active chainId "${chain}"`, -32602)
          await confirm()
          return rpc(method, [account, params[1]])
        }
        case 'eth_sendTransaction': await confirm(); return rpc(method, [{ ...params[0], from: account }])
        default: return rpc(method, params)
      }
    },
    on(event, f) { (listeners[event] = listeners[event] || []).push(f) },
    removeListener(event, f) { listeners[event] = (listeners[event] || []).filter(g => g !== f) },
  }

  const info = { uuid: '00000000-0000-4000-8000-000000000000', name: 'Sandbox wallet', icon: 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 1 1%22%3E%3Crect width=%221%22 height=%221%22 fill=%22%23f0b45a%22/%3E%3C/svg%3E', rdns: 'local.safesync.sandbox' }
  const announce = () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: Object.freeze({ info, provider }) }))
  window.addEventListener('eip6963:requestProvider', announce)
  // Capture runs before the app's listener, so other wallets' announcements never reach it.
  if (cfg.walletOnly) window.addEventListener('eip6963:announceProvider', e => { if (e.detail?.info?.rdns !== info.rdns) e.stopImmediatePropagation() }, true)
  announce()

  const box = document.createElement('div')
  // A small, distinct developer strip. It reserves its own space so the app's controls stay reachable.
  box.className = 'sandbox-wallet'
  box.innerHTML = `<style>
    .sandbox-wallet {
      font: 500 12px var(--mono, monospace); letter-spacing: -.02em; position: fixed; bottom: 0; left: 0; right: 0; z-index: 99;
      background: #fff1d2; color: #623f08; border-top: 1px solid #edcd89;
      display: flex; align-items: center; justify-content: center; gap: 14px;
      padding: 4px 12px max(4px, env(safe-area-inset-bottom));
    }
    .sandbox-wallet label { flex: none; display: flex; align-items: center; gap: 7px; cursor: pointer; }
    .sandbox-picker { display: grid; position: relative; max-width: 44vw; }
    .sandbox-picker select, .sandbox-picker span {
      font: inherit; color: inherit; background: #fffaf0; border: 1px solid #e0c07e; border-radius: var(--control);
      padding: 5px 7px; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; width: 100%;
    }
    .sandbox-picker span { display: none; }
    .sandbox-wallet input { flex: none; margin: 0; width: 16px; height: 16px; accent-color: #9e5a01; }
    @media (max-width: 610px) {
      .sandbox-wallet { gap: 8px; padding-inline: 6px; }
      .sandbox-wallet b span, .sandbox-wallet label span { display: none; }
      .sandbox-wallet label { gap: 4px; white-space: nowrap; }
      .sandbox-picker { flex: 0 1 160px; min-width: 0; max-width: none; overflow: hidden; }
      .sandbox-picker:focus-within { outline: 2px solid currentColor; outline-offset: 1px; }
      .sandbox-picker select { position: absolute; inset: 0; height: 100%; opacity: 0; font-size: 16px; }
      .sandbox-picker span { display: block; padding: 8px 20px 8px 7px; }
      .sandbox-picker::after {
        content: ''; position: absolute; right: 9px; top: calc(50% - 4px); width: 5px; height: 5px; pointer-events: none;
        border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg);
      }
    }
    [data-theme="dark"] .sandbox-wallet { background: #312616; color: #ffd18c; border-color: #634e2c; }
    [data-theme="dark"] .sandbox-picker :is(select, span) { background: #47351c; border-color: #73562a; }
  </style><b>Sandbox<span> wallet</span></b>
    <div class="sandbox-picker"><select aria-label="Sandbox account"></select><span aria-hidden="true"></span></div>
    <label><input type="checkbox" aria-label="Reject next request">Reject next<span>request</span></label>`
  const select = box.querySelector('select')
  for (const a of cfg.accounts) select.add(new Option(`${a.label} · ${a.address.slice(0, 6)}…${a.address.slice(-4)}`, a.address))
  select.value = account
  // On narrow screens show the role only. The native chooser always lists the addresses too.
  const showRole = () => { box.querySelector('.sandbox-picker span').textContent = cfg.accounts[select.selectedIndex]?.label ?? '' }
  showRole()
  select.onchange = () => { account = select.value; showRole(); emit('accountsChanged', [account.toLowerCase()]) }
  box.querySelector('input').onchange = e => (rejectNext = e.target.checked)
  // Outside <body>, which the app renders into, with room below the page so it never covers the app's buttons.
  addEventListener('DOMContentLoaded', () => {
    document.documentElement.appendChild(box)
    const room = () => {
      const root = document.documentElement.style
      root.setProperty('--sandbox-room', box.offsetHeight + 'px')
      root.paddingBottom = 'var(--sandbox-room)'
    }
    room(); new ResizeObserver(room).observe(box)
  })
})()
