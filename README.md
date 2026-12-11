# APS Kiosk

Prima versione per il collaudo in sola lettura del PLC. Express espone lo stato
su `GET /api/kiosk/state` e serve la build statica Svelte in produzione.

Richiede Node.js 22.12+ della serie 22 oppure Node.js 24 o successivo.
Imposta `IP`, `RACK`, `SLOT`, `DB_NR` e `DB_START` in `.env` usando
la configurazione PLC del kiosk esistente. `DB_AMOUNT` vale 20 byte e
`POLL` vale 200 ms se omessi.

```sh
npm ci
npm run dev
```

Apri `http://127.0.0.1:5173`. Per la build locale esegui `npm run build`
e `npm start`, poi apri `http://127.0.0.1:9999`.
