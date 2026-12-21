<script>
  import { onDestroy } from 'svelte';
  import { formatMessage, getMessages } from './i18n/index.js';

  let { locale, pin, onBack } = $props();
  let text = $derived(getMessages(locale).faceId);
  const keys = [...'1234567890', '⌫'];
  const controller = new AbortController();
  let userId = $state('');
  let busy = $state(false);
  let outcome = $state(null);
  let expiry;

  function type(key) {
    userId = key === '⌫' ? userId.slice(0, -1) : (userId + key).slice(0, 8);
    outcome = null;
  }

  async function capture() {
    if (busy || (onBack && !userId)) return;
    clearTimeout(expiry);
    busy = true;
    outcome = null;
    try {
      const response = await fetch(`/api/kiosk/camera/face/${onBack ? 'enroll' : 'recognize'}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-APS-Network': '1',
          ...(onBack ? { 'X-APS-Network-PIN': pin } : {}),
        },
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(7000)]),
        body: JSON.stringify(onBack ? { userId } : {}),
      });
      if ([401, 403, 429].includes(response.status)) outcome = { state: 'denied' };
      else if (!response.ok) outcome = { state: 'unavailable' };
      else outcome = await response.json();

      if (outcome.state === 'enrolled') userId = '';
      if (!onBack && !controller.signal.aborted) {
        expiry = setTimeout(() => outcome = null, 5000);
      }
    } catch {
      if (!controller.signal.aborted) outcome = { state: 'unavailable' };
    } finally {
      busy = false;
    }
  }

  onDestroy(() => {
    controller.abort();
    clearTimeout(expiry);
  });
</script>

<div class="face">
  {#if onBack}
    <h2>{text.enrollment}</h2>
    <p>{text.userId} <strong>{userId || '—'}</strong></p>
    <div class="keys">
      {#each keys as key (key)}
        <button type="button" disabled={busy} aria-label={key === '⌫' ? text.backspace : undefined}
          onclick={() => type(key)}>{key}</button>
      {/each}
    </div>
  {/if}

  <div class="actions">
    <button type="button" disabled={busy || (onBack && !userId)} onclick={capture}>
      {onBack ? text.enroll : text.recognize}
    </button>
    {#if onBack}
      <button type="button" disabled={busy} onclick={onBack}>{text.back}</button>
    {/if}
  </div>

  <p class="result" role="status">
    {#if busy}
      {text.capturing}
    {:else if outcome?.state === 'matched'}
      {formatMessage(text.matched, { id: outcome.userId })}
    {:else if outcome}
      {text[outcome.state] ?? text.unavailable}
    {/if}
  </p>
</div>

<style>
  .face { text-align: center; width: min(100%, 25rem); margin-inline: auto; }
  h2 { margin: 0; }
  strong { font-size: 1.4em; }
  .keys, .actions { display: grid; gap: .5rem; margin-bottom: .5rem; }
  .keys { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .keys button:nth-last-child(2) { grid-column: 2; }
  .actions { grid-auto-flow: column; grid-auto-columns: 1fr; }
  button {
    min-height: 3rem;
    padding: .4rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: var(--text);
    font: inherit;
    touch-action: manipulation;
  }
  button:enabled:active { background: var(--control-pressed); transform: translateY(2px); }
  button:disabled { opacity: .6; }
  .result { min-height: 1.4em; margin: 0; }
</style>
