# APS Kiosk

Express espone lo stato del PLC su `GET /api/kiosk/state`, riceve le letture
RFID su `POST /api/kiosk/tag` e serve la build statica Svelte in produzione.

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

## RFID

Se il lettore usa `localhost:3000`, imposta `PORT=3000` e punta Chromium
a `http://127.0.0.1:3000`. Copia dal kiosk esistente gli offset in byte
`OFFSET_UID` (8 byte), `OFFSET_DATA` (4 byte per le tessere con dati) e
`OFFSET_BITS` (bit 0 del watchdog). Con `OFFSET_UID` vuoto la rotta RFID
risponde con `503`.

Il lettore invia JSON con `uid` e `data`. Il valore `"00000000"` in `data`
indica una lettura di solo UID, come un campo vuoto o assente. L’API risponde
`200` quando ha scritto l’UID sul PLC, `400` per input non valido, `409` se il PLC
sta ancora elaborando il tag precedente e `503` se la scrittura non è disponibile.

Per il collaudo usa una tessera di prova e verifica il cambio di stato sulla
pagina. La risposta HTTP conferma la scrittura, mentre l’esito dell’accesso
arriva dallo stato PLC.
