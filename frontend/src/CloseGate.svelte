<script>
  import { onDestroy } from 'svelte';

  let { locale, uid, closeMesg } = $props();
  const messages = {
    it: {
      closed: 'Cancello chiuso, rilascia il pulsante',
      closing: 'Cancello in chiusura',
      opening: 'Cancello in apertura',
      hold: 'Tieni premuto il pulsante per chiudere',
      close: 'Chiudi',
      error: 'Comando di chiusura interrotto',
    },
    en: {
      closed: 'Gate closed, release the button',
      closing: 'Gate closing',
      opening: 'Gate opening',
      hold: 'Press and hold the button to close',
      close: 'Close',
      error: 'Close command interrupted',
    },
  };
  const gateStates = { 1: 'closed', 3: 'closing', 4: 'opening' };
  let text = $derived(messages[locale]);
  let pressed = $state(false);
  let failed = $state(false);
  let active = null;

  async function send(action, gesture) {
    const response = await fetch('/api/kiosk/close', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, id: gesture.id, uid: gesture.uid }),
      signal: AbortSignal.timeout(600),
      keepalive: action === 'release',
    });
    if (!response.ok) throw new Error('Close command interrupted');
  }

  async function release() {
    const gesture = active;
    if (!gesture || gesture.released) return;
    gesture.released = true;
    pressed = false;
    clearTimeout(gesture.timer);
    try {
      await send('release', gesture);
    } catch {
      failed = true;
    } finally {
      active = null;
    }
  }

  async function renew(action, gesture) {
    try {
      await send(action, gesture);
      if (!gesture.released) {
        gesture.timer = setTimeout(() => renew('hold', gesture), 120);
      }
    } catch {
      if (!gesture.released) {
        failed = true;
        void release();
      }
    }
  }

  function begin(input) {
    if (active) return;
    active = { id: crypto.randomUUID(), uid, input, released: false };
    failed = false;
    pressed = true;
    void renew('press', active);
  }

  function pointerDown(event) {
    if (event.button !== 0 || active) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    begin(event.pointerId);
  }

  function pointerUp(event) {
    if (active?.input === event.pointerId) void release();
  }

  function keyDown(event) {
    if (event.key !== ' ' && event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) begin(event.key);
  }

  function keyUp(event) {
    if (active?.input === event.key) {
      event.preventDefault();
      void release();
    }
  }

  onDestroy(release);
</script>

<svelte:window onblur={release} onpagehide={release} />

<section>
  <h2 aria-live="polite">{text[gateStates[closeMesg] ?? 'hold']}</h2>
  <button
    type="button"
    class:pressed
    onpointerdown={pointerDown}
    onpointerup={pointerUp}
    onpointercancel={pointerUp}
    onlostpointercapture={pointerUp}
    onkeydown={keyDown}
    onkeyup={keyUp}
    onblur={release}
  >{text.close}</button>
  {#if failed}<p role="alert">{text.error}</p>{/if}
</section>

<style>
  section {
    align-self: center;
    text-align: center;
  }

  h2 {
    max-width: 32ch;
    margin: 0 auto;
    font-size: clamp(1.8rem, 5vw, 5rem);
    line-height: 1.15;
  }

  button {
    min-width: min(70vw, 16rem);
    min-height: 5rem;
    margin-top: clamp(1.5rem, 6vh, 4rem);
    padding: .6em 1em;
    border: 0;
    border-radius: .5rem;
    background: var(--primary-background);
    color: var(--primary-text);
    font: 700 clamp(1.5rem, 3vw, 3rem) system-ui;
    touch-action: none;
    user-select: none;
  }

  button.pressed { background: var(--primary-pressed); }

  p {
    color: var(--status-warning);
    font-size: clamp(1rem, 2vw, 1.5rem);
  }
</style>
