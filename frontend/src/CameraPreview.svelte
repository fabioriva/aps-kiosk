<script>
  import { onMount } from 'svelte';
  import { getMessages } from './i18n/index.js';

  let { locale, pin, onBack } = $props();
  const text = $derived(getMessages(locale).camera);
  let ready = $state(false);
  let failed = $state(false);

  onMount(() => {
    const controller = new AbortController();
    void open(controller.signal);
    return () => controller.abort();
  });

  async function open(signal) {
    try {
      const response = await fetch('/api/kiosk/camera/session', {
        method: 'POST',
        headers: { 'X-APS-Network': '1', 'X-APS-Network-PIN': pin },
        signal: AbortSignal.any([signal, AbortSignal.timeout(3000)]),
      });
      if (!signal.aborted) {
        ready = response.ok;
        failed = !response.ok;
      }
    } catch {
      if (!signal.aborted) failed = true;
    }
  }

  function stream(image) {
    image.src = '/api/kiosk/camera/stream.mjpg';
    return { destroy: () => image.removeAttribute('src') };
  }
</script>

<section>
  <h2>{text.title}</h2>
  {#if failed}
    <p role="alert">{text.unavailable}</p>
  {:else if ready}
    <img use:stream alt={text.preview} width="640" height="480" onerror={() => failed = true} />
  {:else}
    <p role="status">{text.loading}</p>
  {/if}
  <button type="button" onclick={onBack}>{text.back}</button>
</section>

<style>
  section {
    display: grid;
    justify-items: center;
    align-content: center;
    gap: 1rem;
    text-align: center;
  }

  h2, p {
    margin: 0;
  }

  img {
    width: min(100%, 640px, 72vh);
    height: auto;
    transform: scaleX(-1);
  }

  button {
    min-height: 44px;
    padding: .5rem 1rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: inherit;
    font: inherit;
  }
</style>
