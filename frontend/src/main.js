import { mount } from 'svelte';
import App from './App.svelte';

const kiosk = new URLSearchParams(window.location.search).get('kiosk') === '1';
document.documentElement.classList.toggle('kiosk', kiosk);

mount(App, { target: document.getElementById('app') });
