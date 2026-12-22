<script>
  import PinKeys from './PinKeys.svelte';
  import { getMessages } from './i18n/index.js';

  let { locale, uid, step, faceAttemptId } = $props();

  const keys = [...'123C456D789EA0BF'];
  let text = $derived(getMessages(locale).pinPad);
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
        body: JSON.stringify({ key, step: submittedStep, uid, faceAttemptId }),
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
