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

<h2 aria-live="polite" class:error={isError} class:success={!isError && success}>{message}</h2>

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

  .error { color: var(--status-error); }
  .success { color: var(--status-ok); }
</style>
