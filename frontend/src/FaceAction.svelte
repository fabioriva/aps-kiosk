<script>
  import { onDestroy, tick } from 'svelte';
  import { formatMessage, getMessages } from './i18n/index.js';

  let { locale, pin, onBack, onAccessPhase, faceAccess = false } = $props();
  let text = $derived(getMessages(locale).faceId);
  const keys = [...'1234567890', '⌫'];
  const controller = new AbortController();
  let userId = $state('');
  let confirming = $state(false);
  let pendingOperation = $state(null);
  let outcome = $state(null);
  const waitingForPlc = $derived(outcome?.state === 'access_sent');
  const busy = $derived(pendingOperation !== null || waitingForPlc);
  let expiry;

  function type(key) {
    userId = key === '⌫' ? userId.slice(0, -1) : (userId + key).slice(0, 8);
    outcome = null;
  }

  async function operate(operation) {
    if (busy || (onBack && !userId)) return;
    if (operation === 'remove' && !confirming) return;
    clearTimeout(expiry);
    confirming = false;
    pendingOperation = operation;
    outcome = null;
    try {
      if (operation === 'access' && onAccessPhase) {
        const preview = await fetch('/api/kiosk/camera/face/preview', {
          method: 'POST',
          headers: { 'X-APS-Network': '1' },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(750)]),
        }).catch(() => null);
        if (preview?.ok && !controller.signal.aborted) {
          onAccessPhase('preview');
          await tick();
        }
      }
      const response = await fetch(`/api/kiosk/camera/face/${operation}`, {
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

      if (outcome.state === 'enrolled' || outcome.state === 'removed') userId = '';
      if (!onBack && !controller.signal.aborted) {
        expiry = setTimeout(() => {
          if (waitingForPlc) onAccessPhase?.(null);
          outcome = null;
        }, 5000);
      }
    } catch {
      if (!controller.signal.aborted) outcome = { state: 'unavailable' };
    } finally {
      if (operation === 'access' && !controller.signal.aborted) {
        onAccessPhase?.(waitingForPlc ? 'waiting' : null);
      }
      pendingOperation = null;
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
        <button type="button" disabled={busy || confirming} aria-label={key === '⌫' ? text.backspace : undefined}
          onclick={() => type(key)}>{key}</button>
      {/each}
    </div>
  {/if}

  <p class="result" role="status">
    {#if pendingOperation !== null}
      {pendingOperation === 'remove' ? text.removing : text.capturing}
    {:else if outcome?.state === 'matched'}
      {formatMessage(text.matched, { id: outcome.userId })}
    {:else if outcome}
      {text[outcome.state] ?? text.unavailable}
    {/if}
  </p>

  {#if confirming}
    <p>{formatMessage(text.confirmRemoval, { id: userId })}</p>
    <div class="actions">
      <button type="button" onclick={() => operate('remove')}>{text.remove}</button>
      <button type="button" onclick={() => confirming = false}>{text.cancel}</button>
    </div>
  {:else}
    <div class="actions">
      <button type="button" disabled={busy || (onBack && !userId)}
        onclick={() => operate(onBack ? 'enroll' : faceAccess ? 'access' : 'recognize')}>
        {onBack ? text.enroll : faceAccess ? text.access : text.recognize}
      </button>
      {#if onBack}
        <button type="button" disabled={busy || !userId}
          onclick={() => { outcome = null; confirming = true; }}>{text.remove}</button>
        <button type="button" disabled={busy} onclick={onBack}>{text.back}</button>
      {/if}
    </div>
  {/if}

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
  .result { min-height: 1.4em; margin: 0 0 .5rem; }
</style>
