import { mount } from 'svelte';
import App from './App.svelte';
import './theme.css';

const params = new URLSearchParams(window.location.search);
const theme = params.get('theme');

document.documentElement.classList.toggle('kiosk', params.get('kiosk') === '1');
document.documentElement.dataset.theme = ['light', 'original'].includes(theme) ? theme : 'graphite';

mount(App, { target: document.getElementById('app') });
