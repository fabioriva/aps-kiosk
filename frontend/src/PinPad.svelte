<script>
  import PinKeys from './PinKeys.svelte';

  let { locale, uid, step } = $props();

  const keys = [...'123C456D789EA0BF'];
  const messages = {
    it: {
      title: 'Inserisci il PIN',
      waiting: 'In attesa dell’esito del PLC…',
      uncertain: 'Attendi il reset del PLC e ripresenta la tessera.',
      error: 'Il PLC non ha confermato il tasto.',
      entered: 'Cifre inserite',
    },
    en: {
      title: 'Enter the PIN',
      waiting: 'Waiting for the PLC result…',
      uncertain: 'Wait for the PLC to reset, then present your card again.',
      error: 'The PLC did not acknowledge the key.',
      entered: 'Digits entered',
    },
  };
  let text = $derived(messages[locale]);
  let acknowledged = $state(0);
  let current = $derived(step === null ? null : Math.max(step, acknowledged));
  let busy = $state(false);
  let errorAt = $state(undefined);

  async function press(key) {
    if (busy || current === null || current >= 3) return;
    const submittedStep = current;
    busy = true;
    errorAt = undefined;
    try {
      const response = await fetch('/api/kiosk/key', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, step: submittedStep, uid }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Key not acknowledged');
      const result = await response.json();
      acknowledged = result.pinStep;
    } catch {
      errorAt = submittedStep;
    } finally {
      busy = false;
    }
  }
</script>

<PinKeys title={current === null ? text.uncertain : current >= 3 ? text.waiting : text.title}
  entered={text.entered} count={current} {keys} {busy} onKey={press}
  error={errorAt === current ? text.error : undefined} />
