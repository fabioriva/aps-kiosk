<script>
  import { onMount } from 'svelte';
  import FaceAction from './FaceAction.svelte';

  const MOTION_POLL_MS = 1000;
  const IDLE_PAUSE_MS = 30000;

  let { prompt, locale, faceId, faceAccess } = $props();
  let failed = $state(false);
  let video = $state();
  let idleSince;
  let timer;
  const controller = new AbortController();

  function stopPolling() {
    controller.abort();
    clearTimeout(timer);
  }

  function updatePlayback(state) {
    if (!video) return;
    if (state === 'idle') {
      const now = performance.now();
      idleSince ??= now;
      if (now - idleSince >= IDLE_PAUSE_MS && !video.paused) video.pause();
    } else {
      idleSince = undefined;
      if (video.paused) void video.play().catch(() => {});
    }
  }

  async function pollMotion() {
    let state;
    try {
      const response = await fetch('/api/kiosk/camera/motion', {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(1500)]),
      });
      if (response.ok) state = (await response.json())?.state;
    } catch {
      // A missing reading is treated as unavailable.
    }

    if (controller.signal.aborted) return;
    updatePlayback(state);
    timer = setTimeout(pollMotion, MOTION_POLL_MS);
  }

  onMount(() => {
    if (!controller.signal.aborted) void pollMotion();
    return stopPolling;
  });

  function videoFailed() {
    failed = true;
    stopPolling();
  }
</script>

<section>
  {#if !failed}
    <video bind:this={video} src="/sotefin.mp4" autoplay loop muted playsinline aria-hidden="true"
      onerror={videoFailed}></video>
  {/if}
  <h2>{prompt}</h2>
  {#if faceId}<FaceAction {locale} {faceAccess} />{/if}
</section>

<style>
  section {
    align-self: center;
    display: grid;
    justify-items: center;
    gap: 1rem;
    min-width: 0;
    text-align: center;
  }

  video {
    display: block;
    width: 100%;
    max-height: 56dvh;
    object-fit: contain;
  }

  h2 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 4rem);
  }
</style>
