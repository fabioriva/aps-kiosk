<script>
  let { locale, uid, step } = $props();

  const messages = {
    it: {
      questions: [
        'Confermi che non ci sia nessuno nell’area o nel veicolo?',
        'Confermi che gli specchietti laterali siano chiusi?',
        'Confermi che portiere e bagagliaio siano chiusi?',
      ],
      yes: 'Sì',
      no: 'No',
      cancel: 'Annulla',
      waiting: 'In attesa del PLC…',
      uncertain: 'Annulla e ripresenta la tessera per ripetere le conferme.',
      error: 'Il PLC non ha confermato la risposta.',
    },
    en: {
      questions: [
        'Can you confirm that nobody is in the area or vehicle?',
        'Can you confirm that the side mirrors are folded?',
        'Can you confirm that the doors and boot are closed?',
      ],
      yes: 'Yes',
      no: 'No',
      cancel: 'Cancel',
      waiting: 'Waiting for the PLC…',
      uncertain: 'Cancel and present your card again to repeat the confirmations.',
      error: 'The PLC did not acknowledge the answer.',
    },
  };

  let acknowledgedStep = $state(0);
  let busy = $state(false);
  let errorAt = $state(undefined);
  let text = $derived(messages[locale]);
  let current = $derived(step === null ? null : Math.max(step, acknowledgedStep));

  async function submit(answer) {
    if (busy || current >= text.questions.length || (answer && current === null)) return;
    const submittedStep = current;
    busy = true;
    errorAt = undefined;
    try {
      const response = await fetch('/api/kiosk/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer, step: submittedStep, uid }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Confirmation failed');
      const result = await response.json();
      acknowledgedStep = result.confirmationStep;
    } catch {
      errorAt = submittedStep;
    } finally {
      busy = false;
    }
  }
</script>

<section>
  <h2 aria-live="polite">
    {current === null ? text.uncertain : (text.questions[current] ?? text.waiting)}
  </h2>
  {#if current === null || current < text.questions.length}
    <div class="actions">
      <button type="button" class="no" disabled={busy} onclick={() => submit(false)}>
        {current === null ? text.cancel : text.no}
      </button>
      {#if current !== null}
        <button type="button" class="yes" disabled={busy} onclick={() => submit(true)}>
          {text.yes}
        </button>
      {/if}
    </div>
    {#if errorAt === current}
      <p role="alert">{text.error}</p>
    {/if}
  {/if}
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

  .actions {
    display: flex;
    justify-content: center;
    flex-wrap: wrap;
    gap: clamp(1rem, 4vw, 3rem);
    margin-top: clamp(1.5rem, 6vh, 4rem);
  }

  button {
    min-width: min(40vw, 12rem);
    min-height: 4.5rem;
    padding: .6em 1em;
    border: 0;
    border-radius: .5rem;
    color: var(--decision-text);
    font: 700 clamp(1.5rem, 3vw, 3rem) system-ui;
  }

  .no { background: var(--reject-background); }
  .yes { background: var(--accept-background); }
  button:disabled { opacity: .55; }

  p {
    color: var(--status-warning);
    font-size: clamp(1rem, 2vw, 1.5rem);
  }
</style>
