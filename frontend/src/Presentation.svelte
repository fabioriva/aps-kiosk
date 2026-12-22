<script>
  import { onMount } from 'svelte';
  import { cameraStream } from './camera-stream.js';
  import FaceAction from './FaceAction.svelte';

  const MOTION_POLL_MS = 1000;
  const FACE_BOX_POLL_MS = 150;
  const IDLE_PAUSE_MS = 30000;

  let { prompt, locale, faceId, faceAccess } = $props();
  let accessPhase = $state(null);
  let cameraFailed = $state(false);
  const preview = $derived(accessPhase === 'preview' && !cameraFailed);
  let faceBox = $state(null);
  let failed = $state(false);
  let video = $state();
  let idleSince;
  let timer;
  const controller = new AbortController();

  function stopPolling() {
    controller.abort();
    clearTimeout(timer);
  }

  function syncPlayback() {
    if (!video) return;
    const idle = idleSince !== undefined && performance.now() - idleSince >= IDLE_PAUSE_MS;
    if (accessPhase || idle) video.pause();
    else if (video.paused) void video.play().catch(() => {});
  }

  function setAccessPhase(phase) {
    accessPhase = phase;
    cameraFailed = false;
    syncPlayback();
  }

  $effect(() => {
    if (!preview) return;
    const boxController = new AbortController();
    let next;

    async function pollFaceBox() {
      let box = null;
      try {
        const response = await fetch('/api/kiosk/camera/face/box', {
          headers: { 'X-APS-Network': '1' },
          signal: AbortSignal.any([boxController.signal, AbortSignal.timeout(750)]),
        });
        if (response.ok) box = (await response.json()).box;
      } catch {
        // The preview stays visible if the box is unavailable.
      }

      if (boxController.signal.aborted) return;
      faceBox = box;
      next = setTimeout(pollFaceBox, FACE_BOX_POLL_MS);
    }

    void pollFaceBox();
    return () => {
      boxController.abort();
      clearTimeout(next);
      faceBox = null;
    };
  });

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
    if (state === 'idle') idleSince ??= performance.now();
    else idleSince = undefined;
    syncPlayback();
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
    <video bind:this={video} src="/sotefin.mp4" autoplay loop muted playsinline hidden={accessPhase !== null} aria-hidden="true"
      onerror={videoFailed}></video>
  {/if}
  {#if preview}
    <div class="camera-preview" aria-hidden="true">
      <img use:cameraStream={'/api/kiosk/camera/face/preview.mjpg'} alt="" width="640" height="480"
        onerror={() => cameraFailed = true} />
      {#if faceBox}
        <div class="face-box"
          style:left={`${faceBox[0] * 100}%`} style:top={`${faceBox[1] * 100}%`}
          style:width={`${faceBox[2] * 100}%`} style:height={`${faceBox[3] * 100}%`}></div>
      {/if}
    </div>
  {/if}
  {#if accessPhase !== 'waiting'}<h2>{prompt}</h2>{/if}
  {#if faceId}<FaceAction {locale} {faceAccess} onAccessPhase={setAccessPhase} />{/if}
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

  video, img {
    display: block;
    width: 100%;
    height: auto;
    max-height: 56dvh;
    object-fit: contain;
  }

  video[hidden] { display: none; }
  .camera-preview {
    position: relative;
    width: min(100%, calc(56dvh * 4 / 3));
    overflow: hidden;
    transform: scaleX(-1);
  }

  .face-box {
    position: absolute;
    box-sizing: border-box;
    border: 2px solid yellow;
    box-shadow: 0 0 0 1px #101820, inset 0 0 0 1px #101820;
    pointer-events: none;
  }

  h2 {
    margin: 0;
    font-size: clamp(2rem, 5vw, 4rem);
  }
</style>
