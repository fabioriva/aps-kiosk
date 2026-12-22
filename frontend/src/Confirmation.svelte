<script>
  import { getMessages } from './i18n/index.js';

  let { locale, uid, step, faceAttemptId } = $props();

  const questionKeys = ['areaClear', 'mirrorsFolded', 'doorsAndBootClosed'];

  let acknowledgedStep = $state(0);
  let pendingAnswer = $state(null);
  const busy = $derived(pendingAnswer !== null);
  let errorAt = $state(undefined);
  let text = $derived(getMessages(locale).confirmation);
  let current = $derived(step === null ? null : Math.max(step, acknowledgedStep));

  async function submit(answer) {
    if (busy || current >= questionKeys.length || (answer && current === null)) return;
    const submittedStep = current;
    pendingAnswer = answer;
    errorAt = undefined;
    try {
      const response = await fetch('/api/kiosk/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answer, step: submittedStep, uid, faceAttemptId }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) throw new Error('Confirmation failed');
      const result = await response.json();
      acknowledgedStep = result.confirmationStep;
    } catch {
      errorAt = submittedStep;
    } finally {
      pendingAnswer = null;
    }
  }
</script>

<section>
  <h2 aria-live="polite">
    {current === null ? text.uncertain : (text.questions[questionKeys[current]] ?? text.waiting)}
  </h2>
  {#if current === null || current < questionKeys.length}
    <div class="actions">
      <button type="button" class="no" class:pending={pendingAnswer === false} disabled={busy} onclick={() => submit(false)}>
        {current === null ? text.cancel : text.no}
      </button>
      {#if current !== null}
        <button type="button" class="yes" class:pending={pendingAnswer === true} disabled={busy} onclick={() => submit(true)}>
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
  button:enabled:active, button.pending {
    transform: translateY(2px);
    box-shadow: inset 0 2px 0 rgb(0 0 0 / .3);
    filter: brightness(1.25);
  }

  p {
    color: var(--status-warning);
    font-size: clamp(1rem, 2vw, 1.5rem);
  }
</style>
