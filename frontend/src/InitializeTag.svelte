<script>
  import { onDestroy } from 'svelte';
  import { getMessages } from './i18n/index.js';

  let { locale, pin, onBack } = $props();
  const text = $derived(getMessages(locale).rfid);
  const keys = [...'1234567890', '⌫'];
  const controller = new AbortController();
  let parkId = $state('');
  let tagNr = $state('');
  let field = $state('parkId');
  let busy = $state(false);
  let result = $state('');
  const ready = $derived(/^\d{2}$/.test(parkId) && /^\d{4}$/.test(tagNr));

  function type(key) {
    const value = field === 'parkId' ? parkId : tagNr;
    const limit = field === 'parkId' ? 2 : 4;
    const next = key === '⌫' ? value.slice(0, -1) : (value + key).slice(0, limit);
    if (field === 'parkId') {
      parkId = next;
      if (next.length === limit && key !== '⌫') field = 'tagNr';
    } else tagNr = next;
  }

  async function initialize(event) {
    event.preventDefault();
    if (busy || !ready) return;
    busy = true;
    result = '';
    try {
      const response = await fetch('/api/kiosk/rfid/initialize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-APS-Network': '1',
          'X-APS-Network-PIN': pin,
        },
        body: JSON.stringify({ parkId, tagNr }),
        signal: controller.signal,
      });
      result = {
        200: 'written', 401: 'denied', 403: 'denied', 409: 'conflict',
        422: 'unverified', 429: 'denied', 503: 'unavailable', 504: 'timeout',
      }[response.status] ?? 'unverified';
    } catch {
      if (!controller.signal.aborted) result = 'unverified';
    } finally {
      busy = false;
    }
  }

  onDestroy(() => controller.abort());
</script>

<section>
  <h2>{text.title}</h2>
  <form onsubmit={initialize}>
    <fieldset disabled={busy}>
      <div class="fields">
        <button type="button" aria-pressed={field === 'parkId'} onclick={() => field = 'parkId'}>
          {text.parkId} <strong>{parkId || '––'}</strong>
        </button>
        <button type="button" aria-pressed={field === 'tagNr'} onclick={() => field = 'tagNr'}>
          {text.tagNr} <strong>{tagNr || '––––'}</strong>
        </button>
      </div>
      <div class="keys">
        {#each keys as key (key)}
          <button type="button" aria-label={key === '⌫' ? text.backspace : undefined}
            onclick={() => type(key)}>{key}</button>
        {/each}
      </div>
    </fieldset>
    <p role="status">{busy ? text.present : result ? text[result] : text.prepare}</p>
    <div class="actions">
      <button type="submit" disabled={busy || !ready}>{text.title}</button>
      <button type="button" disabled={busy} onclick={onBack}>{text.back}</button>
    </div>
  </form>
</section>

<style>
  section { align-self: center; justify-self: center; width: min(100%, 30rem); text-align: center; }
  h2 { margin: 0 0 1rem; font-size: clamp(1.5rem, 4vw, 3rem); }
  fieldset { border: 0; padding: 0; margin: 0; min-width: 0; }
  .fields, .keys, .actions { display: grid; gap: .5rem; }
  .fields, .actions { grid-template-columns: repeat(2, 1fr); }
  .keys { grid-template-columns: repeat(3, 1fr); margin-top: .5rem; }
  .keys button:nth-last-child(2) { grid-column: 2; }
  strong { display: block; font-size: 1.4em; }
  button {
    min-height: 3rem;
    padding: .35rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: var(--text);
    font: inherit;
  }
  button[aria-pressed='true'] {
    background: var(--selected-background);
    border-color: var(--selected-border);
  }
</style>
