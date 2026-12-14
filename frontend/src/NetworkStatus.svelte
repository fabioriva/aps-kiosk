<script>
  import { onDestroy, tick, untrack } from 'svelte';
  import NetworkPin from './NetworkPin.svelte';

  let { locale, active, onExit, localChange = $bindable(false) } = $props();
  const labels = {
    it: {
      title: 'Configurazione di rete',
      interface: 'Interfaccia',
      profile: 'Profilo attivo',
      addresses: 'Indirizzi IPv4 e prefisso',
      gateway: 'Gateway',
      dns: 'Server DNS',
      loading: 'Lettura configurazione di rete…',
      error: 'Configurazione di rete non disponibile',
      refresh: 'Aggiorna', exit: 'Esci',
      edit: 'Modifica', method: 'Configurazione IPv4', auto: 'Automatica (DHCP)',
      manual: 'Manuale', cancel: 'Annulla', apply: 'Applica',
      confirm: 'Applicare la configurazione Ethernet?',
      saving: 'Applicazione e verifica del PLC…', saved: 'Configurazione salvata',
      applying: 'Configurazione Ethernet in corso…',
      trial: 'Conferma entro {seconds} s per salvare la configurazione.',
      keep: 'Conferma e salva', restore: 'Ripristina',
      expired: 'Tempo scaduto. Verifica la configurazione con Aggiorna.',
      invalid: 'Verifica indirizzi IPv4, prefissi e separatori.',
      conflict: 'Profilo o pagina cambiati. Aggiorna la configurazione.',
      restored: 'Configurazione precedente ripristinata da NetworkManager.',
      saveError: 'Salvataggio non riuscito. Aggiorna per verificare la configurazione.',
      clear: 'Svuota', backspace: 'Cancella ultimo carattere',
      addressesHint: 'es. 192.168.20.10/24', dnsHint: 'IPv4 separati da virgole',
      autoDns: 'Vuoto per usare i DNS del DHCP',
    },
    en: {
      title: 'Network configuration',
      interface: 'Interface',
      profile: 'Active profile',
      addresses: 'IPv4 addresses and prefix',
      gateway: 'Gateway',
      dns: 'DNS servers',
      loading: 'Reading network configuration…',
      error: 'Network configuration unavailable',
      refresh: 'Refresh', exit: 'Exit',
      edit: 'Edit', method: 'IPv4 configuration', auto: 'Automatic (DHCP)',
      manual: 'Manual', cancel: 'Cancel', apply: 'Apply',
      confirm: 'Apply the Ethernet configuration?',
      saving: 'Applying and checking PLC connection…', saved: 'Configuration saved',
      applying: 'Updating Ethernet configuration…',
      trial: 'Confirm within {seconds} s to save the configuration.',
      keep: 'Confirm and save', restore: 'Restore',
      expired: 'Time expired. Select Refresh to check the configuration.',
      invalid: 'Check IPv4 addresses, prefixes and separators.',
      conflict: 'The profile or page changed. Refresh the configuration.',
      restored: 'NetworkManager restored the previous configuration.',
      saveError: 'Could not save. Refresh to check the configuration.',
      clear: 'Clear', backspace: 'Delete last character',
      addressesHint: 'e.g. 192.168.20.10/24', dnsHint: 'Comma-separated IPv4 addresses',
      autoDns: 'Leave blank to use DHCP DNS servers',
    },
  };
  let text = $derived(labels[locale]);
  let network = $state(null);
  let loading = $state(true);
  let failed = $state(false);
  let draft = $state(null);
  let confirming = $state(false);
  let saving = $state(false);
  let trialId = $state(null);
  let accessPin = '';
  let unlocked = $state(false);
  let askingSavePin = $state(false);
  let remaining = $state(0);
  let countdown;
  const url = $derived(onExit ? '/api/kiosk/network?view=local' : '/api/kiosk/network');
  let result = $state('');
  let field = $state('addresses');
  let addressInput = $state();
  let gatewayInput = $state();
  let dnsInput = $state();
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', '/', ',', '⌫'];
  const controller = new AbortController();

  function pinHeaders(pin) {
    return pin ? { 'X-APS-Network-PIN': pin } : {};
  }

  async function refresh(pin = accessPin) {
    loading = true;
    failed = false;
    try {
      const response = await fetch(url, {
        headers: { 'X-APS-Network': '1', ...pinHeaders(pin) },
        signal: controller.signal,
      });
      if (!response.ok) {
        network = null;
        failed = true;
        return response.status;
      }
      network = await response.json();
      return response.status;
    } catch {
      if (!controller.signal.aborted) {
        network = null;
        failed = true;
      }
      return 503;
    } finally {
      loading = false;
    }
  }

  async function unlock(pin) {
    const status = await refresh(pin);
    if (status === 200 && !controller.signal.aborted) {
      accessPin = pin;
      unlocked = true;
    }
    return status;
  }

  function requestRefresh() {
    if (onExit && !accessPin) unlocked = false;
    else void refresh();
  }

  function edit() {
    draft = { ...network.settings };
    selectMethod();
    result = '';
  }

  function selectMethod(method = draft.method) {
    field = method === 'manual' ? 'addresses' : 'dns';
  }

  function confirm(event) {
    event.preventDefault();
    if (active && !saving) confirming = true;
  }

  async function type(key) {
    const input = { addresses: addressInput, gateway: gatewayInput, dns: dnsInput }[field];
    if (!input || input.disabled) return;
    const value = draft[field];
    const start = input.selectionStart ?? value.length;
    const end = input.selectionEnd ?? value.length;
    const after = key === '⌫' && start === end ? Math.max(0, start - 1) : start;
    const insertion = key === '⌫' ? '' : key;
    const next = key === '' ? '' : value.slice(0, after) + insertion + value.slice(end);
    if (next.length > input.maxLength) return;
    draft[field] = next;
    await tick();
    const cursor = key ? after + insertion.length : 0;
    input.setSelectionRange(cursor, cursor);
  }

  async function save() {
    if (!active || saving) return;
    confirming = false;
    if (onExit && !accessPin) {
      unlocked = false;
      return;
    }
    const headers = { 'Content-Type': 'application/json', 'X-APS-Network': '1', ...pinHeaders(accessPin) };
    accessPin = '';
    saving = true;
    result = '';
    try {
      if (onExit) localChange = true;
      const response = await fetch(url, {
        method: 'PUT',
        headers,
        body: JSON.stringify(draft.method === 'auto' ? { ...draft, addresses: '', gateway: '' } : draft),
        signal: controller.signal,
      });
      if (response.status === 202) {
        const { id, expiresInMs, network: effective } = await response.json();
        if (controller.signal.aborted) return;
        draft = null;
        network = effective;
        beginCountdown(id, expiresInMs);
      } else if (response.ok) {
        draft = null;
        result = 'saved';
        if (active) await refresh();
      } else if (onExit && [401, 403, 429].includes(response.status)) {
        unlocked = false;
      } else {
        result = { 400: 'invalid', 409: 'conflict', 422: 'restored' }[response.status] ?? 'saveError';
      }
    } catch {
      if (!controller.signal.aborted) result = 'saveError';
    } finally {
      saving = false;
      if (!trialId) localChange = false;
    }
  }

  function beginCountdown(id, duration) {
    trialId = id;
    const deadline = performance.now() + duration;
    remaining = Math.ceil(duration / 1000);
    countdown = setInterval(() => {
      remaining = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
      if (remaining === 0) void finishTrial(false);
    }, 200);
  }

  async function finishTrial(save, pin) {
    if (saving || !trialId) return 409;
    saving = true;
    try {
      const response = await fetch(`/api/kiosk/network/trial/${trialId}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-APS-Network': '1', ...pinHeaders(pin) },
        body: JSON.stringify({ save }),
        signal: controller.signal,
      });
      if (save && [401, 403, 429].includes(response.status)) return response.status;

      if (!save || !response.ok) network = null;
      result = response.ok ? (save ? 'saved' : 'restored')
        : { 409: 'expired', 422: 'restored' }[response.status] ?? 'saveError';
      closeTrial();
      return response.status;
    } catch {
      if (!controller.signal.aborted) {
        network = null;
        result = 'saveError';
        closeTrial();
      }
      return 503;
    } finally {
      saving = false;
    }
  }

  function closeTrial() {
    clearInterval(countdown);
    trialId = null;
    askingSavePin = false;
    localChange = false;
  }

  $effect(() => {
    if (active && !untrack(() => saving || draft || trialId || (onExit && !accessPin))) refresh();
  });

  onDestroy(() => {
    accessPin = '';
    clearInterval(countdown);
    controller.abort();
  });
</script>

{#if onExit && !unlocked}
  <NetworkPin {locale} disabled={!active} onSubmit={unlock} onCancel={onExit} />
{:else if askingSavePin && trialId}
  <NetworkPin {locale} disabled={!active || !remaining} onSubmit={pin => finishTrial(true, pin)}
    onCancel={() => askingSavePin = false}>
    <p>{text.trial.replace('{seconds}', remaining)}</p>
  </NetworkPin>
{:else}
<section>
  <h2>{text.title}</h2>
  {#if saving}
    <p role="status">{onExit ? text.applying : text.saving}</p>
  {:else if draft}
    <form onsubmit={confirm}>
      <fieldset disabled={!active || confirming}>
        <label>{text.method}
          <select bind:value={draft.method} onchange={event => selectMethod(event.currentTarget.value)}>
            <option value="auto">{text.auto}</option>
            <option value="manual">{text.manual}</option>
          </select>
        </label>
        {#if draft.method === 'manual'}
          <label>{text.addresses}
            <input bind:this={addressInput} bind:value={draft.addresses} onfocus={() => field = 'addresses'}
              inputmode="none" spellcheck="false" placeholder={text.addressesHint} maxlength="160" required />
          </label>
          <label>{text.gateway}
            <input bind:this={gatewayInput} bind:value={draft.gateway} onfocus={() => field = 'gateway'}
              inputmode="none" spellcheck="false" maxlength="15" />
          </label>
        {/if}
        <label>{text.dns}
          <input bind:this={dnsInput} bind:value={draft.dns} onfocus={() => field = 'dns'} inputmode="none"
            spellcheck="false" placeholder={draft.method === 'auto' ? text.autoDns : text.dnsHint} maxlength="135" />
        </label>
      </fieldset>
      <fieldset class="keypad" disabled={!active || confirming}>
        {#each keys as key (key)}
          <button type="button" aria-label={key === '⌫' ? text.backspace : undefined}
            onclick={() => type(key)}>{key}</button>
        {/each}
        <button type="button" onclick={() => type('')}>{text.clear}</button>
      </fieldset>
      <div class="actions">
        {#if confirming}
          <p>{text.confirm}</p>
          <button type="button" disabled={!active} onclick={save}>{text.apply}</button>
          <button type="button" onclick={() => confirming = false}>{text.cancel}</button>
        {:else}
          <button type="submit" disabled={!active}>{text.apply}</button>
          <button type="button" onclick={() => { draft = null; result = ''; requestRefresh(); }}>{text.cancel}</button>
        {/if}
      </div>
    </form>
  {:else}
    {#if loading}
      <p role="status">{text.loading}</p>
    {:else if failed}
      <p role="alert">{text.error}</p>
    {:else if network}
      <dl>
        <dt>{text.interface}</dt><dd>{network.interface}</dd>
        <dt>{text.profile}</dt><dd>{network.profile ?? '—'}</dd>
        <dt>{text.addresses}</dt><dd>{network.addresses.join(', ') || '—'}</dd>
        <dt>{text.gateway}</dt><dd>{network.gateway ?? '—'}</dd>
        <dt>{text.dns}</dt><dd>{network.dns.join(', ') || '—'}</dd>
      </dl>
    {/if}
    <div class="actions">
      {#if trialId}
        <p>{text.trial.replace('{seconds}', remaining)}</p>
        <button type="button" disabled={!active || !remaining} onclick={() => askingSavePin = true}>{text.keep}</button>
        <button type="button" disabled={!active} onclick={() => finishTrial(false)}>{text.restore}</button>
      {:else}
        <button type="button" disabled={loading || !active} onclick={requestRefresh}>{text.refresh}</button>
        {#if network?.settings}
          <button type="button" disabled={loading || !active} onclick={edit}>{text.edit}</button>
        {/if}
        {#if onExit}
          <button type="button" onclick={onExit}>{text.exit}</button>
        {/if}
      {/if}
    </div>
  {/if}
  {#if result === 'saved'}
    <p role="status">{text[result]}</p>
  {:else if result}
    <p role="alert">{text[result]}</p>
  {/if}
</section>
{/if}

<style>
  section {
    align-self: center;
    width: min(100%, 52rem);
    justify-self: center;
  }

  h2 {
    margin: 0 0 1rem;
    font-size: clamp(1.5rem, 4vw, 3rem);
  }

  dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
    gap: .8rem 1rem;
    font-size: clamp(1rem, 2vw, 1.5rem);
  }

  dt { color: var(--text-muted); }
  dd { margin: 0; overflow-wrap: anywhere; }

  form {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, .8fr);
    align-items: start;
    gap: 1rem;
  }

  fieldset {
    display: grid;
    gap: .5rem;
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  label { display: grid; gap: .25rem; }
  input, select {
    box-sizing: border-box;
    width: 100%;
    min-height: 2.75rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    padding: .45rem .6rem;
    background: var(--input-background);
    color: var(--text);
    font: inherit;
  }

  .keypad { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .keypad button { padding-inline: .2rem; }
  .actions {
    grid-column: 1 / -1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: .5rem;
  }
  .actions p { width: 100%; margin: 0; }

  @media (max-width: 540px) {
    form { grid-template-columns: 1fr; }
  }

  button {
    min-height: 3rem;
    padding: .5rem 1rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: var(--text);
    font: inherit;
  }
</style>
