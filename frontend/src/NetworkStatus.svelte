<script>
  import { onMount } from 'svelte';

  let { locale } = $props();
  const labels = {
    it: {
      title: 'Configurazione di rete',
      interface: 'Interfaccia',
      profile: 'Profilo attivo',
      addresses: 'Indirizzi IPv4 e prefisso',
      gateway: 'Gateway',
      dns: 'Server DNS',
      loading: 'Lettura configurazione di rete…',
      error: 'Configurazione di rete non disponibile',
      refresh: 'Aggiorna',
    },
    en: {
      title: 'Network configuration',
      interface: 'Interface',
      profile: 'Active profile',
      addresses: 'IPv4 addresses and prefix',
      gateway: 'Gateway',
      dns: 'DNS servers',
      loading: 'Reading network configuration…',
      error: 'Network configuration unavailable',
      refresh: 'Refresh',
    },
  };
  let text = $derived(labels[locale]);
  let network = $state(null);
  let loading = $state(true);
  let failed = $state(false);
  const controller = new AbortController();

  async function refresh() {
    loading = true;
    failed = false;
    try {
      const response = await fetch('/api/kiosk/network', { signal: controller.signal });
      if (!response.ok) throw new Error('Network configuration unavailable');
      network = await response.json();
    } catch {
      if (!controller.signal.aborted) {
        network = null;
        failed = true;
      }
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    refresh();
    return () => controller.abort();
  });
</script>

<section>
  <h2>{text.title}</h2>
  {#if loading}
    <p role="status">{text.loading}</p>
  {:else if failed}
    <p role="alert">{text.error}</p>
  {:else if network}
    <dl>
      <dt>{text.interface}</dt><dd>{network.interface}</dd>
      <dt>{text.profile}</dt><dd>{network.profile ?? '—'}</dd>
      <dt>{text.addresses}</dt><dd>{network.addresses.join(', ') || '—'}</dd>
      <dt>{text.gateway}</dt><dd>{network.gateway ?? '—'}</dd>
      <dt>{text.dns}</dt><dd>{network.dns.join(', ') || '—'}</dd>
    </dl>
  {/if}
  <button type="button" disabled={loading} onclick={refresh}>{text.refresh}</button>
</section>

<style>
  section {
    align-self: center;
    width: min(100%, 42rem);
    justify-self: center;
  }

  h2 {
    margin: 0 0 1rem;
    font-size: clamp(1.5rem, 4vw, 3rem);
  }

  dl {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
    gap: .8rem 1rem;
    font-size: clamp(1rem, 2vw, 1.5rem);
  }

  dt { color: #b7c6d4; }
  dd { margin: 0; overflow-wrap: anywhere; }

  button {
    min-height: 3rem;
    padding: .5rem 1rem;
    border: 1px solid #536474;
    border-radius: .5rem;
    background: #263848;
    color: #f0f5fa;
    font: inherit;
  }
</style>
