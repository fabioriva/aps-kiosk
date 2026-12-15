<script>
  import { formatMessage, getMessages } from './i18n/index.js';

  let { locale, page, errorMesg, successMesg, card } = $props();

  const errorKeys = {
    0: 'generic',
    1: 'invalidParkingId',
    2: 'invalidCardNumber',
    3: 'cardAlreadyInOperation',
    4: 'entryNotPermitted',
    5: 'exitNotPermitted',
    6: 'exitQueueFull',
    7: 'cardInExitQueue',
    8: 'entryUnavailable',
    9: 'exitUnavailable',
    10: 'invalidPin',
    11: 'questionsNotConfirmed',
    12: 'systemUnavailable',
  };
  const successKeys = {
    0: 'generic',
    1: 'entryRequest',
    2: 'entryStarted',
    3: 'exitRequestConfirmed',
    4: 'entryInProgress',
    5: 'exitInProgress',
  };

  let catalog = $derived(getMessages(locale).outcome);
  let isError = $derived(page === 4);
  let success = $derived(catalog.successes[successKeys[successMesg]]);
  let message = $derived(isError
    ? formatMessage(catalog.errors[errorKeys[errorMesg]] ?? catalog.errors.generic, { card })
    : success ?? catalog.unknown);
</script>

<h2 aria-live="polite" class:error={isError} class:success={!isError && success}>
  {#if isError || success}
    <svg viewBox="0 0 64 64" width="128" height="128" fill="none"
      stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="32" cy="32" r="27" />
      {#if isError}
        <path d="M22 22l20 20m0-20L22 42" />
      {:else}
        <path d="M19 32l9 9 17-18" />
      {/if}
    </svg>
  {/if}
  {message}
</h2>

<style>
  h2 {
    align-self: center;
    justify-self: center;
    max-width: 32ch;
    margin: 0;
    font-size: clamp(2rem, 7vw, 7rem);
    line-height: 1.15;
    text-align: center;
  }

  svg {
    display: block;
    width: clamp(4rem, 14vmin, 8rem);
    height: auto;
    margin: 0 auto .75rem;
  }

  .error { color: var(--status-error); }
  .success { color: var(--status-ok); }
</style>
