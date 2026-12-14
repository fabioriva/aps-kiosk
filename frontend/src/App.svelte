<script>
  import { onMount } from 'svelte';
  import Confirmation from './Confirmation.svelte';
  import CloseGate from './CloseGate.svelte';
  import PinPad from './PinPad.svelte';
  import Outcome from './Outcome.svelte';
  import NetworkStatus from './NetworkStatus.svelte';
  import Presentation from './Presentation.svelte';
  import italianFlag from './assets/flag-it.png';
  import britishFlag from './assets/flag-gb.png';

  const NETWORK_HOLD_MS = 3000;
  const languages = [
    { code: 'it', name: 'Italiano', flag: italianFlag },
    { code: 'en', name: 'English', flag: britishFlag },
  ];

  const pages = {
    12: 'writeTag',
  };
  const connectionLabels = {
    online: 'PLC ONLINE',
    offline: 'PLC OFFLINE',
    waiting: 'PLC WAITING',
    http: 'SERVER OFFLINE',
  };
  const messages = {
    it: {
      waiting: 'In attesa del PLC', online: 'PLC connesso', offline: 'PLC non raggiungibile',
      http: 'Server locale non raggiungibile', swipe: 'Presenta la tessera',
      writeTag: 'Scrittura tessera',
      page: 'Pagina PLC', card: 'Tessera', network: 'Configurazione di rete', language: 'Lingua',
    },
    en: {
      waiting: 'Waiting for PLC', online: 'PLC connected', offline: 'PLC unreachable',
      http: 'Local server unreachable', swipe: 'Present your card',
      writeTag: 'Write tag',
      page: 'PLC page', card: 'Card', network: 'Network configuration', language: 'Language',
    },
  };
  let state = $state({ status: 'waiting', values: null });
  let logoUnavailable = $state(false);
  let locale = $state('it');
  let lastPlcLanguage;
  let text = $derived(messages[locale]);
  let online = $derived(state.status === 'online');
  let localNetwork = $state(false);
  let localNetworkChange = $state(false);
  let canOpenNetwork = $derived(state.status !== 'http' && (!online || state.values?.page === 1));
  let networkHoldTimer;
  let networkPointer;

  function updatePlcLanguage(lang) {
    if ((lang !== 0 && lang !== 1) || lang === lastPlcLanguage) return;
    lastPlcLanguage = lang;
    locale = lang === 0 ? 'en' : 'it';
  }

  function cancelNetworkHold() {
    clearTimeout(networkHoldTimer);
    networkPointer = undefined;
  }

  function startNetworkHold(event) {
    if (!event.isPrimary || event.button !== 0) return;
    networkPointer = event.pointerId;
    networkHoldTimer = setTimeout(() => {
      cancelNetworkHold();
      if (canOpenNetwork) localNetwork = true;
    }, NETWORK_HOLD_MS);
  }

  function trackNetworkHold(event) {
    if (event.pointerId !== networkPointer) return;
    const { left, top, right, bottom } = event.currentTarget.getBoundingClientRect();
    if (event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom) {
      cancelNetworkHold();
    }
  }

  $effect(() => {
    document.documentElement.lang = locale;
  });

  $effect(() => {
    if (!canOpenNetwork) cancelNetworkHold();
    if (!localNetworkChange && online && state.values?.page !== 1) localNetwork = false;
  });

  onMount(() => {
    const controller = new AbortController();
    let timer;

    async function poll() {
      try {
        const response = await fetch('/api/kiosk/state', {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(2500)]),
        });
        if (!response.ok) throw new Error('HTTP');
        const next = await response.json();
        if (controller.signal.aborted) return;
        state = next;
        if (next.status === 'online') updatePlcLanguage(next.values?.lang);
      } catch {
        if (!controller.signal.aborted) state = { ...state, status: 'http' };
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(poll, 200);
      }
    }

    poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
      cancelNetworkHold();
    };
  });
</script>

<svelte:window onblur={cancelNetworkHold} />

<main>
  <header>
    <div>
      <h1>{state.kioskName ?? 'APS Kiosk'}</h1>
      <div class="languages" role="group" aria-label={text.language}>
        {#each languages as { code, name, flag } (code)}
          <button type="button" lang={code} aria-label={name} aria-pressed={locale === code}
            onclick={() => locale = code}>
            <img src={flag} alt="" width="26" height="18" />
            {code.toUpperCase()}
          </button>
        {/each}
      </div>
    </div>
    {#if logoUnavailable}
      <p class="manufacturer">Sotefin SA</p>
    {:else}
      <div class="manufacturer">
        <img src="/sotefin_signature.png" alt="Sotefin SA" width="2172" height="724"
          onerror={() => logoUnavailable = true} />
      </div>
    {/if}
    <span class="connection-status" role="status" lang="en" class:online class:offline={state.status === 'offline'}>
      <span>{connectionLabels[state.status]}</span>
    </span>
  </header>
  {#if canOpenNetwork && !localNetwork}
    <button class="network-corner" type="button" tabindex="-1" aria-label={text.network}
      onpointerdown={startNetworkHold} onpointermove={trackNetworkHold}
      onpointerup={cancelNetworkHold} onpointercancel={cancelNetworkHold}
      onpointerleave={cancelNetworkHold} oncontextmenu={event => event.preventDefault()}></button>
  {/if}
  {#if localNetwork}
    <NetworkStatus {locale} active={state.status !== 'http'} onExit={() => localNetwork = false}
      bind:localChange={localNetworkChange} />
  {:else if online && state.values.page === 1}
    <Presentation prompt={text.swipe} />
  {:else if online && state.values.page === 7}
    {#key state.values.uid}
      <Confirmation {locale} uid={state.values.uid} step={state.confirmationStep ?? null} />
    {/key}
  {:else if online && state.values.page === 2}
    {#key state.values.uid}
      <CloseGate {locale} uid={state.values.uid} closeMesg={state.values.closeMesg} />
    {/key}
  {:else if online && state.values.page === 3}
    {#key state.values.uid}
      <PinPad {locale} uid={state.values.uid} step={state.pinStep ?? null} />
    {/key}
  {:else if online && (state.values.page === 4 || state.values.page === 5)}
    <Outcome {locale} page={state.values.page} errorMesg={state.values.errorMesg}
      successMesg={state.values.successMesg} card={state.values.card} />
  {:else if state.values?.page === 11}
    <NetworkStatus {locale} active={online} />
  {:else}
    <h2>{online ? text[pages[state.values.page] ?? 'swipe'] : text[state.status]}</h2>
  {/if}
  {#if online}
    <dl>
      <div><dt>{text.page}</dt><dd>{state.values.page}</dd></div>
      <div><dt>{text.card}</dt><dd>{state.values.card}</dd></div>
      <div><dt>UID</dt><dd>{state.values.uid}</dd></div>
    </dl>
  {/if}
</main>

<style>
  :global(html.kiosk),
  :global(html.kiosk *) {
    cursor: none;
  }

  :global(body) {
    margin: 0;
    background: var(--page-background);
    color: var(--text);
    font-family: system-ui, sans-serif;
  }

  main {
    position: relative;
    display: grid;
    grid-template-rows: auto 1fr auto;
    box-sizing: border-box;
    min-height: 100dvh;
    padding: clamp(1rem, 4vw, 4rem);
  }

  .network-corner {
    position: absolute;
    top: 0;
    right: 0;
    width: 6rem;
    height: 6rem;
    opacity: 0;
    touch-action: none;
    user-select: none;
  }

  header {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: baseline;
    gap: clamp(.5rem, 2vw, 2rem);
  }

  p.manufacturer {
    margin: 0;
    font-size: clamp(1.25rem, 3vw, 1.75rem);
    font-weight: 700;
    text-align: center;
    text-transform: uppercase;
  }

  div.manufacturer {
    --emblem-end: 23%;
    position: relative;
    top: -8px;
    justify-self: center;
    align-self: start;
    width: min(100%, clamp(10rem, 29vw, 17rem));
  }

  .manufacturer img {
    display: block;
    width: 100%;
    height: auto;
  }

  /* Invert only the lettering area on dark themes. */
  :global(html:not([data-theme='light'])) .manufacturer img {
    clip-path: inset(0 calc(100% - var(--emblem-end)) 0 0);
  }

  :global(html:not([data-theme='light'])) div.manufacturer::after {
    position: absolute;
    inset: 0;
    background: url('/sotefin_signature.png') center / 100% 100% no-repeat;
    clip-path: inset(0 0 0 var(--emblem-end));
    filter: invert(1);
    content: '';
  }

  h1, h2, dd {
    margin: 0;
  }

  .languages {
    display: flex;
    flex-wrap: wrap;
    gap: .5rem;
    margin-top: .5rem;
  }

  .languages button {
    display: inline-flex;
    align-items: center;
    gap: .4rem;
    min-height: 44px;
    padding: .35rem .75rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: inherit;
    font: inherit;
    touch-action: manipulation;
  }

  .languages img {
    object-fit: contain;
  }

  .languages button[aria-pressed='true'] {
    border-color: var(--selected-border);
    background: var(--selected-background);
  }

  .connection-status {
    display: grid;
    place-items: center;
    justify-self: end;
    box-sizing: border-box;
    min-height: 2.125rem;
    max-width: 100%;
    padding: .3rem .65rem;
    color: var(--status-warning);
    border: 1px solid currentColor;
    border-radius: .5rem;
    background: color-mix(in srgb, currentColor 12%, var(--page-background));
    font-size: clamp(.875rem, 2.2vw, 1.25rem);
    font-weight: 700;
    line-height: 1.2;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .connection-status > span {
    text-box: trim-both cap alphabetic;
  }

  .connection-status.online {
    color: var(--status-ok);
  }

  .connection-status.offline {
    color: var(--status-error);
  }

  h2 {
    align-self: center;
    font-size: clamp(2rem, 7vw, 7rem);
    text-align: center;
  }

  dl {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    align-items: baseline;
    gap: 1rem 2rem;
    text-align: center;
  }

  dt {
    color: var(--text-muted);
  }

  dd {
    font-size: clamp(1rem, 3vw, 2rem);
    font-variant-numeric: tabular-nums;
  }
</style>
