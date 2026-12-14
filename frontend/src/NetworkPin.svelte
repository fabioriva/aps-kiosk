<script>
  import PinKeys from './PinKeys.svelte';

  let { locale, disabled, onSubmit, onCancel, children } = $props();
  const keys = [...'1234567890', '⌫'];
  const messages = {
    it: {
      title: 'Inserisci il PIN di rete', entered: 'Cifre inserite', backspace: 'Cancella ultima cifra',
      cancel: 'Annulla', invalid: 'PIN errato.', locked: 'Troppi tentativi. Riprova tra un minuto.',
      unavailable: 'Accesso locale non disponibile.', error: 'Impossibile verificare il PIN.',
    },
    en: {
      title: 'Enter the network PIN', entered: 'Digits entered', backspace: 'Delete last digit',
      cancel: 'Cancel', invalid: 'Incorrect PIN.', locked: 'Too many attempts. Try again in a minute.',
      unavailable: 'Local access unavailable.', error: 'Could not verify the PIN.',
    },
  };
  let text = $derived(messages[locale]);
  let digits = $state('');
  let busy = $state(false);
  let error = $state('');

  async function press(key) {
    if (disabled || busy) return;
    error = '';
    digits = key === '⌫' ? digits.slice(0, -1) : digits + key;
    if (digits.length !== 3) return;

    busy = true;
    try {
      const status = await onSubmit(digits);
      if (status >= 300) error = { 401: 'invalid', 403: 'unavailable', 429: 'locked' }[status] ?? 'error';
    } finally {
      digits = '';
      busy = false;
    }
  }
</script>

<PinKeys title={text.title} entered={text.entered} count={digits.length} {keys}
  busy={busy || disabled} onKey={press} deleteLabel={text.backspace} error={error ? text[error] : undefined}>
  {@render children?.()}
  <button type="button" disabled={busy} onclick={onCancel}>{text.cancel}</button>
</PinKeys>

<style>
  button {
    margin-top: .75rem;
    min-height: 3rem;
    padding: .5rem 1rem;
    border: 1px solid var(--control-border);
    border-radius: .5rem;
    background: var(--control-background);
    color: var(--text);
    font: inherit;
  }
</style>
