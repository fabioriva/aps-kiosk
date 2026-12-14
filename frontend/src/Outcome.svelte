<script>
  let { locale, page, errorMesg, successMesg, card } = $props();

  const catalogs = {
    "it": {
      "errors": [
        "Errore",
        "Id parcheggio non valido",
        "Numero di tessera non valido",
        "Numero di tessera già in operativa",
        "Entrata non consentita",
        "Uscita non consentita",
        "Coda di uscita piena",
        "Tessera {card} nella coda di uscita",
        "Sistema non disponibile per l'entrata",
        "Sistema non disponibile per l'uscita",
        "Codice pin non valido",
        "Domande non confermate",
        "Sistema non disponibile"
      ],
      "successes": [
        "Ok",
        "Richiesta di entrata",
        "Entrata iniziata",
        "Uscita confermata",
        "Entrata in corso",
        "Uscita in corso"
      ],
      "unknown": "Esito non disponibile"
    },
    "en": {
      "errors": [
        "Error",
        "Invalid parking id",
        "Invalid card number",
        "Card number already in operation",
        "Entry not permitted",
        "Exit not permitted",
        "Exit queue is full",
        "Card {card} already in the exit queue",
        "System not available for entry",
        "System not available for exit",
        "Wrong pin code",
        "Questions not confirmed",
        "System not available"
      ],
      "successes": [
        "Success",
        "Entry request",
        "Entry started",
        "Exit started",
        "Entry in progress",
        "Exit in progress"
      ],
      "unknown": "Status unavailable"
    }
  };
  let catalog = $derived(catalogs[locale]);
  let isError = $derived(page === 4);
  let success = $derived(catalog.successes[successMesg]);
  let message = $derived(isError
    ? (catalog.errors[errorMesg] ?? catalog.errors[0]).replace('{card}', String(card))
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
