<script>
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

<section>
  <h2>{current === null ? text.uncertain : current >= 3 ? text.waiting : text.title}</h2>
  {#if current !== null}
    <p class="dots" role="status" aria-label={`${text.entered}: ${current}/3`}>
      <span aria-hidden="true">{'●'.repeat(current)}{'○'.repeat(3 - current)}</span>
    </p>
    {#if current < 3}
      <div class="keys">
        {#each keys as key (key)}
          <button type="button" disabled={busy} onclick={() => press(key)}>{key}</button>
        {/each}
      </div>
      {#if errorAt === current}<p class="error" role="alert">{text.error}</p>{/if}
    {/if}
  {/if}
</section>

<style>
  section {
    align-self: center;
    text-align: center;
  }

  h2 {
    margin: 0;
    font-size: clamp(1.8rem, 5vw, 5rem);
  }

  .dots {
    margin: .5rem 0 1rem;
    font-size: clamp(1.5rem, 4vh, 3rem);
    letter-spacing: .3em;
  }

  .keys {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: clamp(.4rem, 1vw, .8rem);
    width: min(100%, 38rem);
    margin-inline: auto;
  }

  button {
    min-height: clamp(3rem, 9vh, 6rem);
    border: 1px solid #536474;
    border-radius: .5rem;
    background: #263848;
    color: #f0f5fa;
    font: 650 clamp(1.4rem, 4vh, 2.8rem) system-ui;
    touch-action: manipulation;
  }

  button:active { background: #3c5871; }
  button:disabled { opacity: .65; }
  .error { color: #ffca89; }
</style>
